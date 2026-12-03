/* ═══════════════ FILE: functions/src/powerCommands.ts ═══════════════
   Cartes pouvoir côté serveur autoritaire. Réutilise le moteur PowerScript
   partagé (engine/power) : le serveur est un "sync" de plus — il convertit
   seat↔uid, exécute le script, persiste les mutations et diffuse l'activation
   résolue pour que chaque client rejoue l'animation générique.

   État moteur d'un match (pioche restante, effets actifs, restrictions,
   pouvoirs consommés) : doc PRIVÉ `matches/{id}/private/__engine` — le
   segment `__engine` n'est jamais un uid participant, donc les règles authz
   (owner-only) le rendent illisible par tous les clients. */

import { randomInt } from "node:crypto";
import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { asObject, db, requireUid, requiredString, runIdempotent, stableId } from "./core";
import type { DocumentData, DocumentReference, Transaction } from "./firestoreTypes";
import { GAME_CONFIG } from "../../config/gameConfig";
import { UNLIMITED_DEADLINE_AT } from "../../domain/gameplayConfig";
import { getPowerModule, listPowerModules } from "../../config/powers";
import { powerDrawPool } from "../../engine/power/draw";
import { ensurePowerCatalogFresh } from "./powerCatalog";
import { canActivatePower } from "../../engine/power/canActivate";
import { pushPowerHistory, revealedHandsOf, runPowerActivation, type PowerHistoryEntry } from "../../engine/power/activate";
import { bluffHand } from "../../engine/power/bluff";
import { resolveTargets } from "../../engine/power/targets";
import { PowerRuntimeState, type PowerRuntimeSnapshot } from "../../engine/power/runtimeState";
import { powerAnimationBudgetMs } from "../../engine/power/animBudget";
import type { PlayRestriction, PowerStateAdapter } from "../../engine/power/adapter";
import type { PowerChoices, PowerScript } from "../../engine/power/types";
import type {
  ActivePowerEffect, Card, GameState, Player, PowerCardActivation, PowerCardId, TurnDirection,
} from "../../types/game";


/* ── État moteur persisté par match ── */

export interface EngineDocument {
  deck: Card[];
  effects: ActivePowerEffect[];
  runtime: PowerRuntimeSnapshot;
  /** uid → cartes pouvoir consommées dans ce match. */
  usedPowers: Record<string, PowerCardId[]>;
  /** Scripts des cartes équipées, figés au lancement de la partie (catalogue dynamique). */
  powerScripts?: Record<PowerCardId, PowerScript>;
  /** Pouvoirs joués pendant la manche (Écho du Tam-tam) — vidé à chaque manche. */
  powerHistory?: PowerHistoryEntry[];
  updatedAt: number;
}

export function engineRef(matchId: string): DocumentReference {
  return db.doc(`matches/${matchId}/private/__engine`);
}

export async function loadEngineState(transaction: Transaction, matchId: string): Promise<EngineDocument> {
  const snapshot = await transaction.get(engineRef(matchId));
  const data = (snapshot.exists ? snapshot.data() : undefined) ?? {};
  return {
    deck: [...((data.deck ?? []) as Card[])],
    effects: [...((data.effects ?? []) as ActivePowerEffect[])],
    runtime: (data.runtime ?? {}) as PowerRuntimeSnapshot,
    usedPowers: { ...((data.usedPowers ?? {}) as Record<string, PowerCardId[]>) },
    ...(data.powerScripts ? { powerScripts: data.powerScripts as Record<PowerCardId, PowerScript> } : {}),
    ...(Array.isArray(data.powerHistory) ? { powerHistory: data.powerHistory as PowerHistoryEntry[] } : {}),
    updatedAt: Number(data.updatedAt ?? 0),
  };
}

export function persistEngineState(transaction: Transaction, matchId: string, engine: EngineDocument, now: number): void {
  transaction.set(engineRef(matchId), clean({ ...engine, updatedAt: now }), { merge: false });
}

/** Supprime récursivement les clés `undefined` (les backends doc les refusent). */
export function clean<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/* ── Construction du GameState moteur (seats = ordre des participants) ── */

interface MatchLike {
  status: string;
  participants: Array<{ uid: string; name: string; emoji: string; bot: boolean }>;
  turnIndex: number;
  turnDirection?: TurnDirection;
  leaderIndex: number;
  trickNumber: number;
  trickPlays: Array<{ uid: string; card: Card }>;
  deposits: Record<string, Card[]>;
  potNkap: number;
  eliminatedUids?: string[];
  [key: string]: unknown;
}

export function buildEngineGameState(
  match: MatchLike,
  hands: Map<string, Card[]>,
  pot: number,
  effects: ActivePowerEffect[],
  usedPowers: Record<string, PowerCardId[]>,
): GameState {
  const seatOf = new Map(match.participants.map((participant, index) => [participant.uid, index]));
  const players: Player[] = match.participants.map((participant) => ({
    name: participant.name,
    emoji: participant.emoji,
    isYou: false,
    balance: 0,
    hand: [...(hands.get(participant.uid) ?? [])],
    deposit: [...(match.deposits?.[participant.uid] ?? [])],
    powerActivations: (usedPowers[participant.uid] ?? []).map((cardId) => ({
      cardId,
      activatedByUid: participant.uid,
      trickNo: 0,
      used: true,
      playId: `used-${participant.uid}-${cardId}`,
    })),
  }));
  return {
    phase: match.status === "playing" ? "turns" : "result",
    trickNo: Number(match.trickNumber) + 1,
    trickPlays: (match.trickPlays ?? []).map((play) => ({ playerIdx: seatOf.get(play.uid) ?? -1, card: play.card })),
    leaderIdx: Number(match.leaderIndex),
    turnIdx: Number(match.turnIndex),
    turnDirection: match.turnDirection,
    pot,
    dominantIdx: null,
    banner: "",
    activePowerEffects: [...effects],
    players,
  };
}

/* ── Version broadcast d'une activation : identités des cartes cachées
      expurgées (l'activateur reçoit la version complète via la réponse). ── */

export function redactActivationForBroadcast(activation: PowerCardActivation): PowerCardActivation {
  const { revealedHand: _drop, revealedHandsBySeat: _dropAll, ...rest } = activation;
  void _drop;
  void _dropAll;
  if (!rest.resolved) return clean(rest as PowerCardActivation);
  const moves = rest.resolved.moves?.map((move) => move.hiddenFor
    ? { ...move, cardIds: move.cardIds.map(() => "hidden"), cardSnapshots: undefined }
    : move);
  // Conseil (carte de SA main + raison, Main du Griot) : pour le lanceur seulement (« Pas de ♣ » trahirait sa main).
  // Une carte désignée dans la main d'une cible (Sceau d'Entrave) reste diffusée par sa PLACE seulement : la cible
  // la retrouve dans sa main, les autres ne lisent pas son identité (l'id d'une carte est sa valeur, « 7♥ »).
  const highlight = rest.resolved.highlight?.reason ? undefined
    : rest.resolved.highlight ? { ...rest.resolved.highlight, cardId: "hidden" } : undefined;
  // Cartes lues dans la pioche (Oracle des Cauris) : pour le lanceur seulement ; les autres savent combien.
  return clean({ ...rest, resolved: { ...rest.resolved, moves, highlight, peek: undefined, drawnPowerIds: undefined } } as PowerCardActivation);
}

/** Version renvoyée au LANCEUR : complète, sauf les cartes qu'il ne doit pas voir (main d'un adversaire vers la
 *  pioche, Vent d'Harmattan : `hiddenFor: "all"`). */
export function redactActivationForActivator(activation: PowerCardActivation): PowerCardActivation {
  if (!activation.resolved?.moves?.some((move) => move.hiddenFor === "all")) return activation;
  const moves = activation.resolved.moves.map((move) => move.hiddenFor === "all"
    ? { ...move, cardIds: move.cardIds.map(() => "hidden"), cardSnapshots: undefined }
    : move);
  return clean({ ...activation, resolved: { ...activation.resolved, moves } } as PowerCardActivation);
}

/* ── Commande usePowerCard ── */

export async function usePowerCardHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const matchId = requiredString(data, "matchId", 96);
  const cardId = requiredString(data, "cardId", 64) as PowerCardId;
  const targetUid = typeof data.targetUid === "string" && data.targetUid.length > 0 ? data.targetUid : undefined;
  const choices = (data.choices && typeof data.choices === "object" && !Array.isArray(data.choices)
    ? data.choices
    : undefined) as PowerChoices | undefined;

  await ensurePowerCatalogFresh();
  const card = getPowerModule(cardId);
  if (!card) throw new HttpsError("invalid-argument", "UNKNOWN_POWER_CARD");
  // Interrupteur d'urgence de l'admin : activation refusée pour tous.
  if (card.def.disabled) throw new HttpsError("failed-precondition", "POWER_CARD_DISABLED");
  const catalogScript = card.script;

  return runIdempotent(uid, "usePowerCard", data.idempotencyKey, async (transaction, now) => {
    const matchRef = db.doc(`matches/${matchId}`);
    const matchSnap = await transaction.get(matchRef);
    if (!matchSnap.exists) throw new HttpsError("not-found", "MATCH_NOT_FOUND");
    const match = matchSnap.data() as MatchLike & { participantUids: string[]; turnIndex: number; actionDeadlineAt: number; handCounts: Record<string, number> };
    if (match.status !== "playing" || !(match.participantUids ?? []).includes(uid)) {
      throw new HttpsError("failed-precondition", "MATCH_NOT_PLAYABLE");
    }
    // Table d'événement « pouvoirs interdits » (phase 4).
    if ((match as { rules?: { powersDisabled?: boolean } | null }).rules?.powersDisabled) throw new HttpsError("failed-precondition", "POWERS_DISABLED");
    const participants = match.participants;
    const seat = participants.findIndex((participant) => participant.uid === uid);
    if (seat < 0) throw new HttpsError("failed-precondition", "NOT_A_PARTICIPANT");
    const eliminated = new Set(match.eliminatedUids ?? []);
    if (eliminated.has(uid)) throw new HttpsError("failed-precondition", "PLAYER_ELIMINATED");

    // Bypass DEV opt-in (server/.env : POWERS_DEV_BYPASS=1) — parité avec
    // DEV.unlimitedPowers côté client : saute équipement + usage unique.
    // L'écriture de usedPowers reste inchangée pour ne pas diverger du moteur.
    const devBypass = process.env.POWERS_DEV_BYPASS === "1";

    // Équipement figé au lancement, même si l'inventaire change pendant la partie.
    const loadoutSnap = await transaction.get(db.doc(`matches/${matchId}/private/${uid}`));
    const equipped = (loadoutSnap.get("equippedPowers") ?? []) as PowerCardId[];
    const originalTemporaryPowers = (loadoutSnap.get("temporaryPowers") ?? []) as PowerCardId[];
    let temporaryPowers = originalTemporaryPowers;
    const isTemporary = temporaryPowers.includes(cardId);
    if (!devBypass && !isTemporary && !equipped.includes(cardId)) throw new HttpsError("failed-precondition", "POWER_NOT_EQUIPPED");

    const engine = await loadEngineState(transaction, matchId);
    /* Instantané de la partie : une carte modifiée dans l'admin pendant une
       partie garde, dans cette partie, le comportement du lancement. */
    const script = engine.powerScripts?.[cardId] ?? catalogScript;
    if (!devBypass && (engine.usedPowers[uid] ?? []).includes(cardId)) {
      throw new HttpsError("failed-precondition", "POWER_ALREADY_USED");
    }

    const privateRefs = participants.map((participant) => db.doc(`matches/${matchId}/private/${participant.uid}`));
    const privateSnaps = await Promise.all(privateRefs.map((ref) => transaction.get(ref)));
    const hands = new Map(participants.map((participant, index) => [
      participant.uid,
      [...((privateSnaps[index].get("hand") ?? []) as Card[])],
    ]));

    let turnDirection = match.turnDirection;
    let pot = Number(match.potNkap ?? 0);
    let effects = [...engine.effects];
    let deck = [...engine.deck];
    const runtime = PowerRuntimeState.fromJSON(engine.runtime);
    let deadlineDelta = 0;
    const touchedHands = new Set<string>();
    const trickNo = Number(match.trickNumber) + 1;

    const requestedSeat = targetUid ? participants.findIndex((participant) => participant.uid === targetUid) : -1;
    if (targetUid && requestedSeat < 0) throw new HttpsError("invalid-argument", "INVALID_TARGET");
    if (targetUid && eliminated.has(targetUid)) throw new HttpsError("failed-precondition", "TARGET_ELIMINATED");

    const buildState = () => {
      const state = buildEngineGameState({ ...match, turnDirection }, hands, pot, effects, devBypass ? {} : engine.usedPowers);
      state.players[seat].equippedPowers = equipped;
      state.players[seat].temporaryPowers = temporaryPowers;
      return state;
    };
    const targets = resolveTargets(script.target, {
      activatedBy: seat,
      playerCount: participants.length,
      requested: requestedSeat >= 0 ? requestedSeat : undefined,
    }).filter((targetSeat) => !eliminated.has(participants[targetSeat]?.uid));
    const ctx = {
      state: buildState(), activatedBy: seat, targets, deck, maxValue: GAME_CONFIG.ranks.max, choices,
      activePlayerCount: participants.filter((participant) => !eliminated.has(participant.uid)).length,
      drawPool: powerDrawPool(listPowerModules()), randomIndex: randomInt,
    };

    const refusal = canActivatePower(script, ctx);
    if (refusal) throw new HttpsError("failed-precondition", refusal);

    const adapter: PowerStateAdapter = {
      maxCardValue: GAME_CONFIG.ranks.max,
      getState: buildState,
      getDeck: () => deck,
      setDeck: (next) => { deck = next; },
      setHand: (targetSeat, hand) => {
        const participant = participants[targetSeat];
        if (!participant) return;
        hands.set(participant.uid, hand);
        touchedHands.add(participant.uid);
      },
      setTurnDirection: (direction) => { turnDirection = direction; },
      setTemporaryPowers: (targetSeat, cards) => { if (targetSeat === seat) temporaryPowers = cards; },
      addPot: (amount) => { pot += amount; },
      multiplyPot: (factor) => { pot *= factor; },
      pushEffect: (effect) => { effects.push(effect); },
      takeEffect: (pred) => {
        const found = effects.find(pred);
        if (found) effects = effects.filter((effect) => effect !== found);
        return found;
      },
      freezeTimer: (targetSeat, untilMs) => {
        runtime.freeze(targetSeat, untilMs);
        if (targetSeat === Number(match.turnIndex)) deadlineDelta += Math.max(0, untilMs - now);
      },
      applyTimerDelta: (targetSeat, seconds) => {
        if (targetSeat === Number(match.turnIndex)) deadlineDelta += seconds * 1_000;
      },
      addPendingTimerPenalty: (targetSeat, seconds) => runtime.addTimerPenalty(targetSeat, seconds),
      setPlayRestriction: (targetSeat, restriction: PlayRestriction) => runtime.setRestriction(targetSeat, restriction),
    };

    // Écho → Silence → interception (bouclier, masque, miroir) → interprétation → application (moteur partagé).
    // Masque du Bluffeur contre une révélation : pas de blocage, une fausse main (bluffedByCardId).
    const outcome = runPowerActivation({
      cardId,
      script,
      ctx,
      effects,
      adapter,
      trickNo,
      history: engine.powerHistory,
      // Écho : script figé de la partie d'abord (la carte copiée est équipée par son lanceur).
      scriptOf: (id) => engine.powerScripts?.[id] ?? getPowerModule(id)?.script,
    });
    const blockedBy = outcome.blockedBy;
    const blockedByCardId = blockedBy?.cardId;
    const bluffedByCardId = outcome.bluffedBy?.cardId;
    const playedScript = outcome.script;
    const revealed = revealedHandsOf(
      outcome,
      (targetSeat) => hands.get(participants[targetSeat]?.uid ?? "") ?? [],
      (targetSeat) => bluffHand(ctx.state, seat, targetSeat) as Card[],
    );

    const consumed = outcome.used;
    const activation: PowerCardActivation = {
      cardId,
      activatedByUid: uid,
      targetUid: outcome.targets[0] !== undefined ? participants[outcome.targets[0]]?.uid : undefined,
      trickNo,
      used: consumed,
      playId: stableId(uid, "power", String(data.idempotencyKey)).slice(0, 32),
      blockedByCardId,
      ...(blockedBy && outcome.blockMode === "counter" ? { counteredByCardId: blockedBy.cardId, blockedByUid: participants[blockedBy.activatedBy]?.uid } : {}),
      ...(blockedBy && outcome.blockMode === "reflect" ? { reflectedByCardId: blockedBy.cardId } : {}),
      ...(outcome.echoOfCardId ? { echoOfCardId: outcome.echoOfCardId } : {}),
      bluffedByCardId,
      consumedCardIds: consumed && !isTemporary ? [cardId] : [],
      resolved: outcome.resolved,
      scriptVersion: 1,
      ...revealed,
    };

    if (consumed) {
      engine.usedPowers[uid] = [...(engine.usedPowers[uid] ?? []), cardId];
      if (isTemporary) temporaryPowers = temporaryPowers.filter((id) => id !== cardId);
    }
    const powerHistory = pushPowerHistory(engine.powerHistory, outcome.historyEntry);
    persistEngineState(transaction, matchId, { ...engine, deck, effects, runtime: runtime.toJSON(), powerHistory }, now);
    if (originalTemporaryPowers !== temporaryPowers) touchedHands.add(uid);
    for (const touchedUid of touchedHands) {
      const index = participants.findIndex((participant) => participant.uid === touchedUid);
      transaction.set(privateRefs[index], {
        uid: touchedUid, hand: hands.get(touchedUid) ?? [], updatedAt: now,
        ...(touchedUid === uid && originalTemporaryPowers !== temporaryPowers ? { temporaryPowers } : {}),
      }, { merge: true });
    }

    // Budget d'animation : annonce + mise en scène du script (même calcul que le replay client).
    // Activation secrète : seul le lanceur la voit, simple annonce.
    const powerAnnounceMs = Number((match.rules as { powerAnnouncementMs?: unknown } | undefined)?.powerAnnouncementMs ?? GAME_CONFIG.anim.powerMax) || GAME_CONFIG.anim.powerMax;
    const animBudgetMs = playedScript.secret ? powerAnnounceMs : powerAnimationBudgetMs(playedScript, powerAnnounceMs);
    const update: DocumentData = clean({
      potNkap: pot,
      turnDirection,
      handCounts: Object.fromEntries(participants.map((participant) => [participant.uid, hands.get(participant.uid)?.length ?? 0])),
      // Un tour sans limite (table contre l'IA réglée ainsi) le reste.
      actionDeadlineAt: Number(match.actionDeadlineAt) >= UNLIMITED_DEADLINE_AT ? UNLIMITED_DEADLINE_AT : Number(match.actionDeadlineAt) + animBudgetMs + deadlineDelta,
      // Fin prévue de l'animation chez les autres clients : le coup suivant en tient compte dans son budget.
      powerAnimUntil: playedScript.secret ? undefined : now + animBudgetMs,
      // Activation secrète (Masque du Bluffeur) : rien n'est diffusé aux autres joueurs.
      recentPowerActivations: playedScript.secret ? undefined : [redactActivationForBroadcast(activation)],
      updatedAt: now,
    });
    transaction.update(matchRef, update);

    return {
      state: {
        matchId,
        match: { ...match, ...update },
        hand: hands.get(uid) ?? [],
        equippedPowers: equipped,
        temporaryPowers,
      },
      // L'attaquant ne doit pas savoir qu'il a été trompé.
      activation: redactActivationForActivator(clean({ ...activation, bluffedByCardId: undefined })),
    };
  });
}
