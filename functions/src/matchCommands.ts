import { randomInt } from "node:crypto";
import { UNLIMITED_DEADLINE_AT, dealDurationMs, dealTimingOf, matchCountFor, normalizeGameplayConfig, seriesWinner } from "../../domain/gameplayConfig";
import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { crownWinGain, displayCosmetics, isPerfectRun, normalizeSeason, readPlayerCosmetics, seasonPointsFor, normalizeEventVersion, resolveEventProgress, scoreEventRun, shouldReplaceEntry, splitCrownLoss, spendEnergy, stageMatchRules, type EnergyState, type EventLeaderboardEntry, type PlayerCosmetics, type Reward, type ServerBotDifficulty, type StageMatchRules } from "../../domain";
import { applyReward, asObject, boundedNumber, db, economyFrom, integer, ledger, requireUid, requiredString, runIdempotent, stableId } from "./core";
import type { DocumentReference, DocumentSnapshot, Transaction } from "./firestoreTypes";
import { GAME_CONFIG } from "../../config/gameConfig";
import { POWER_CARDS_BY_ID } from "../../config/powerCards";
import { PowerRuntimeState } from "../../engine/power/runtimeState";
import { getPowerModule, listPowerModules } from "../../config/powers/registry";
import type { PowerScript } from "../../engine/power/types";
import type { PlayRestriction, PowerStateAdapter } from "../../engine/power/adapter";
import { canActivatePower } from "../../engine/power/canActivate";
import { pushPowerHistory, runPowerActivation } from "../../engine/power/activate";
import { resolveTargets } from "../../engine/power/targets";
import { powerAnimationBudgetMs } from "../../engine/power/animBudget";
import { ensurePowerCatalogFresh } from "./powerCatalog";
import { botChooseCard } from "../../engine/bot";
import {
  botPowerActivationChance,
  botPowerTargetCount,
  hasInteractiveChoice,
  isBotPlayablePower,
  selectBotPowerLoadout,
} from "../../engine/botPowers";
import { lastCardDoubles, nextTrickSeat } from "../../engine/rules";
import { applyTrickPowerRewards, consumeNextCardModifiers } from "../../engine/power/rewards";
import { buildEngineGameState, loadEngineState, persistEngineState, redactActivationForBroadcast } from "./powerCommands";
import type { Card as EngineCard, MatchEventOutcome, PowerCardActivation, PowerCardId, TurnDirection } from "../../types/game";

type MatchMode = "bot" | "online" | "friends" | "event";
type Suit = "♥" | "♦" | "♣" | "♠";
interface ServerCard { id: string; suit: Suit; value: number; rank: string; color: string }
export interface MatchParticipant { uid: string; name: string; emoji: string; bot: boolean; crowns: number; boss?: boolean; avatarUrl?: string; cosmetics?: PlayerCosmetics }

/** Règles figées au lancement de la table, communes aux quatre modes. */
export interface MatchTableRules {
  matchCount: number;
  maxEquippedPowers: number;
  powersDisabled: boolean;
  turnSeconds: number;
  /** Rythme de la donne copié de runtime_config/gameplay au départ (absent : parties plus anciennes, valeurs du jeu). */
  dealShuffleMs?: number;
  dealRotateMs?: number;
  dealPerCardMs?: number;
  dealFlightMs?: number;
  /** Durée d'annonce des cartes pouvoir & attente minimale IA (copiées au départ, surchargeables temps réel côté client). */
  powerAnnouncementMs?: number;
  botThinkDelayMs?: number;
  /** Table contre l'IA sans limite de temps par tour (runtime_config/gameplay.unlimitedTurnsBot au départ). */
  unlimitedTurns?: boolean;
  botDifficulty: ServerBotDifficulty;
  modifiers: string[];
  boss: { name: string; botLevel: number; avatarUrl: string | null } | null;
}

function matchTurnSeconds(match: { rules?: MatchTableRules | null }) {
  return Number(match.rules?.turnSeconds ?? GAME_CONFIG.turnSeconds) || GAME_CONFIG.turnSeconds;
}

/** Échéance d'un tour de jeu : jamais atteinte dans une table contre l'IA sans limite de temps
 *  (le worker d'auto-play ne joue alors jamais à la place du joueur ; les bots sont enchaînés sans échéance). */
function turnDeadline(rules: Pick<MatchTableRules, "unlimitedTurns"> | null | undefined, deadline: number): number {
  return rules?.unlimitedTurns ? UNLIMITED_DEADLINE_AT : deadline;
}

/** Mouvement de compte d'un joueur sur la manche qui vient de se terminer.
 *  `crownsBefore`/`crownsDelta` restent absents hors match classé (modes bot
 *  et amis), où les couronnes ne bougent pas : l'UI masque alors la ligne. */
export interface MatchSettlementEntry {
  uid: string;
  /** Un bot ne peut pas être ajouté en ami : l'UI masque l'action. */
  bot: boolean;
  /** Mise engagée par ce joueur dans le pot (0 s'il n'a pas contribué). */
  contributed: number;
  /** Solde net de la manche : gain du pot moins la mise, remboursements inclus. */
  nkapDelta: number;
  /** Remboursement Cauris Chanceux déjà compris dans nkapDelta (affiché à part au résultat). */
  refund?: number;
  /** Mise double payée (dernier pli gagné avec un 3), déjà comprise dans nkapDelta. */
  doublePenalty?: number;
  /** Mise double évitée grâce au Totem des Ancêtres. */
  doubleBlocked?: boolean;
  /** Vainqueur : total des mises doubles reçues, déjà compris dans nkapDelta. */
  doubleGain?: number;
  crownsBefore?: number;
  crownsDelta?: number;
}
interface MatchPlay { uid: string; card: ServerCard; turnId: string }
export interface MatchDocument {
  /** Fin prévue de l'animation du dernier pouvoir chez les clients (powerCommands). */
  powerAnimUntil?: number;
  series?: { round: number; total: number; winners: string[] };
  status: string;
  mode: MatchMode;
  rules?: MatchTableRules | null;
  eventRunId?: string | null;
  eventRunIds?: Record<string, string>;
  ranked?: boolean;
  participantUids: string[];
  participants: MatchParticipant[];
  turnIndex: number;
  turnDirection?: TurnDirection;
  leaderIndex: number;
  trickNumber: number;
  trickPlays: MatchPlay[];
  deposits: Record<string, ServerCard[]>;
  equippedPowerCounts?: Record<string, number>;
  turnId: string;
  potNkap: number;
  /** Joueurs ayant abandonné (online/friends) : retirés de la rotation, mais
   *  toujours comptés comme perdants au règlement (mise + couronnes perdues). */
  eliminatedUids?: string[];
  [key: string]: unknown;
}

const SUITS: Array<{ suit: Suit; color: string }> = [
  { suit: "♥", color: "#c1292e" }, { suit: "♦", color: "#c1292e" },
  { suit: "♣", color: "#1e1e1e" }, { suit: "♠", color: "#1e1e1e" },
];

function secureDeck(): ServerCard[] {
  const deck = SUITS.flatMap(({ suit, color }) => Array.from({ length: 8 }, (_, offset) => {
    const value = offset + 3;
    return { id: `${value}${suit}`, suit, value, rank: String(value), color };
  }));
  for (let index = deck.length - 1; index > 0; index -= 1) {
    const swap = randomInt(index + 1);
    [deck[index], deck[swap]] = [deck[swap], deck[index]];
  }
  return deck;
}

function legalCards(hand: ServerCard[], ledSuit: Suit | null) {
  if (!ledSuit) return hand;
  const following = hand.filter((card) => card.suit === ledSuit);
  return following.length > 0 ? following : hand;
}

/* Même sémantique que engine/rules.trickWinner : la couleur demandée est la
   couleur BRUTE de la première carte ; la comparaison honore les
   modificateurs des cartes pouvoir (effectiveSuit / effectiveValue). */
function winnerIndex(plays: MatchPlay[], participants: MatchParticipant[]) {
  const effSuit = (card: ServerCard) => (card as EngineCard).effectiveSuit ?? card.suit;
  const effValue = (card: ServerCard) => (card as EngineCard).effectiveValue ?? card.value;
  const led = plays[0].card.suit;
  let best: MatchPlay | null = null;
  for (const play of plays) {
    if (effSuit(play.card) === led && (!best || effValue(play.card) > effValue(best.card))) best = play;
  }
  const winner = best ?? plays[0];
  return participants.findIndex((participant) => participant.uid === winner.uid);
}

function matchCost(mode: MatchMode) {
  if (mode === "bot") return 5;
  if (mode === "online" || mode === "friends") return 10;
  return 0;
}

/* Budgets d'animation CLIENT inclus dans actionDeadlineAt : le décompte
   affiché — clamp(deadline − now, 0, turnSeconds) — est ainsi synchrone entre
   tous les clients, reste plein pendant le replay/la donne, et atteint 0 au
   moment où le worker d'auto-play peut tirer (matchTimeouts.ts, grâce courte).
   COUPLÉ à GAME_CONFIG.anim (replayBotThinkMax + dropFlight + landSettle + botAfterPlay ;
   trickPause ; dealPerCard/dealFlight) — config/gameConfig.ts. */
const TRICK_PAUSE_MS = GAME_CONFIG.anim.trickPause;
const SERVER_DELIVERY_MARGIN_MS = 2_000;
/** Temps d'ouverture de table en événement PvP (confirmation « Table complète ! » + ouverture des portes). */
const PVP_EVENT_ENTRY_BUDGET_MS = 5_000;
/** Miroir de la fenêtre "dealing" client (AuthoritativeGameSync.beginDealingWindow), au rythme de la donne de la partie. */
function dealBudgetMs(playerCount: number, rules?: Pick<MatchTableRules, "dealShuffleMs" | "dealRotateMs" | "dealPerCardMs" | "dealFlightMs"> | null) {
  const timing = dealTimingOf(rules, {
    perCardMs: GAME_CONFIG.anim.dealPerCard,
    flightMs: GAME_CONFIG.anim.dealFlight,
    shuffleMs: GAME_CONFIG.anim.dealShuffle,
    rotateMs: GAME_CONFIG.anim.dealRotate,
  });
  return dealDurationMs(timing, playerCount, GAME_CONFIG.cardsPerPlayer) + 350;
}

/** Fin de match de salle (settlement, abandon) : la salle redevient
 *  RE-JOUABLE — status "waiting", activeMatchId effacé, invités remis
 *  non-prêts (players[].ready + room_consents). Le flux revanche redevient
 *  alors le flux lobby standard : setRoomReady → startGame → startMatch. */
function resetRoomAfterMatch(
  transaction: Transaction,
  roomRef: DocumentReference,
  room: Record<string, unknown>,
  now: number,
  excludedUids: ReadonlySet<string> = new Set(),
) {
  const previousPlayers = Array.isArray(room.players) ? room.players as Array<Record<string, unknown> & { uid: string }> : [];
  const players = previousPlayers.filter((player) => !excludedUids.has(player.uid));
  if (players.length === 0) {
    transaction.delete(roomRef);
    return { players, hostId: "" };
  }
  const previousHostId = String(room.hostId ?? "");
  const hostId = players.some((player) => player.uid === previousHostId) ? previousHostId : players[0].uid;
  transaction.update(roomRef, {
    status: "waiting",
    activeMatchId: null,
    hostId,
    players: players.map((player) => ({ ...player, ready: player.uid === hostId })),
    playerUids: players.map((player) => player.uid),
    updatedAt: now,
  });
  for (const player of previousPlayers) {
    const consentRef = db.doc(`room_consents/${roomRef.id}_${player.uid}`);
    if (excludedUids.has(player.uid) || player.uid === hostId) transaction.delete(consentRef);
    else transaction.set(consentRef, { roomId: roomRef.id, uid: player.uid, ready: false, updatedAt: now }, { merge: false });
  }
  return { players, hostId };
}

function publicState(matchId: string, match: Record<string, unknown>, hand: ServerCard[], equippedPowers: PowerCardId[] = [], temporaryPowers: PowerCardId[] = []) {
  return { matchId, match, hand, equippedPowers, temporaryPowers };
}

export async function setRoomReadyHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const roomId = requiredString(data, "roomId", 96);
  if (typeof data.ready !== "boolean") throw new HttpsError("invalid-argument", "INVALID_READY_STATE");
  const ready = data.ready;
  return runIdempotent(uid, "setRoomReady", data.idempotencyKey, async (transaction, now) => {
    const roomRef = db.doc(`rooms/${roomId}`);
    const roomSnap = await transaction.get(roomRef);
    if (!roomSnap.exists) {
      throw new HttpsError("failed-precondition", "ROOM_NOT_JOINABLE");
    }
    const room = roomSnap.data() as Record<string, unknown>;
    let status = String(room.status ?? "");
    let players = (room.players ?? []) as Array<Record<string, unknown> & { uid: string }>;
    const activeMatchId = typeof room.activeMatchId === "string" ? room.activeMatchId : "";

    // Auto-réparation d'une salle restée `playing` alors que son match est
    // déjà terminal (ancien serveur, redémarrage ou commit partiel historique).
    if (activeMatchId) {
      const activeMatchSnap = await transaction.get(db.doc(`matches/${activeMatchId}`));
      const activeStatus = String(activeMatchSnap.get("status") ?? "");
      if (activeMatchSnap.exists && ["settled", "forfeit", "cancelled"].includes(activeStatus)) {
        const eliminated = new Set<string>((activeMatchSnap.get("eliminatedUids") ?? []) as string[]);
        const reset = resetRoomAfterMatch(transaction, roomRef, room, now, eliminated);
        players = reset.players.map((player) => ({ ...player, ready: player.uid === reset.hostId }));
        status = "waiting";
      }
    }

    const memberUids = players.map((player) => player.uid);
    if (!memberUids.includes(uid) || status !== "waiting") {
      throw new HttpsError("failed-precondition", "ROOM_NOT_JOINABLE");
    }
    if (!players.some((player) => player.uid === uid)) throw new HttpsError("failed-precondition", "ROOM_MEMBERSHIP_MISMATCH");
    transaction.update(roomRef, {
      players: players.map((player) => player.uid === uid ? { ...player, ready } : player),
      updatedAt: now,
    });
    transaction.set(db.doc(`room_consents/${roomId}_${uid}`), { roomId, uid, ready, updatedAt: now }, { merge: false });
    return { roomId, ready };
  });
}

export async function startMatchHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  await ensurePowerCatalogFresh();
  const data = asObject(request.data);
  const mode = requiredString(data, "mode", 16) as MatchMode;
  if (!["bot", "online", "friends", "event"].includes(mode)) throw new HttpsError("invalid-argument", "INVALID_MODE");
  const requestedStake = Number(data.stake ?? 0);
  if (!Number.isInteger(requestedStake) || ![0, 100, 250, 500].includes(requestedStake)) throw new HttpsError("invalid-argument", "INVALID_STAKE");
  const roomId = typeof data.roomId === "string" ? data.roomId : undefined;
  const eventRunId = typeof data.eventRunId === "string" ? data.eventRunId : undefined;
  let matchId = stableId(uid, "match", String(data.idempotencyKey)).slice(0, 40);
  return runIdempotent(uid, "startMatch", data.idempotencyKey, async (transaction, now) => {
    const gameplay = normalizeGameplayConfig((await transaction.get(db.doc("runtime_config/gameplay"))).data());
    let participants: MatchParticipant[] = [];
    let eventRunRefs: DocumentReference[] = [];
    let eventRunSnaps: DocumentSnapshot[] = [];
    let eventRunIds: Record<string, string> = {};
    let eventStake = 0;
    let eventRanked = false;
    let eventIsPvp = false;
    let completeEventMatchmaking: {
      stageIndex: number;
      playersFound: number;
      playersRequired: number;
      players: Array<{ uid: string; name: string; emoji: string }>;
      complete: true;
      updatedAt: number;
    } | null = null;
    /* Règles de la table d'événement (phase 4) : modificateurs, boss, IA. */
    let tableRules: StageMatchRules | null = null;
    let eventQueueRef: DocumentReference | null = null;
    let eventQueueEntries: Array<{ uid: string; runId: string; joinedAt: number }> | null = null;
    let roomRef: DocumentReference | null = null;
    if (mode === "bot") {
      const botCount = integer(data, "botCount", 1, 3);
      const playerSnap = await transaction.get(db.doc(`players/${uid}`));
      participants = [{ uid, name: String(playerSnap.get("name") ?? "Joueur"), emoji: String(playerSnap.get("emoji") ?? "🎴"), bot: false, crowns: Number(playerSnap.get("crowns") ?? 1_000) }];
      participants.push(...Array.from({ length: botCount }, (_, index) => ({ uid: `bot_${matchId}_${index}`, name: ["Massa", "Mami", "Tonton"][index], emoji: ["🧔🏿", "👩🏿", "🧓🏿"][index], bot: true, crowns: 1_000 })));
    } else if (mode === "event") {
      if (!eventRunId) throw new HttpsError("invalid-argument", "EVENT_RUN_REQUIRED");
      const ownRunRef = db.doc(`event_runs/${eventRunId}`);
      const ownRunSnap = await transaction.get(ownRunRef);
      if (!ownRunSnap.exists || ownRunSnap.get("uid") !== uid) throw new HttpsError("failed-precondition", "INVALID_EVENT_RUN");
      const currentMatchId = ownRunSnap.get("currentMatchId");
      if (typeof currentMatchId === "string") {
        const [existingMatch, privateHand] = await Promise.all([
          transaction.get(db.doc(`matches/${currentMatchId}`)),
          transaction.get(db.doc(`matches/${currentMatchId}/private/${uid}`)),
        ]);
        if (existingMatch.exists && privateHand.exists) return publicState(
          currentMatchId,
          existingMatch.data() ?? {},
          privateHand.get("hand") ?? [],
          privateHand.get("equippedPowers") ?? [],
        );
      }
      if (!["active", "matchmaking"].includes(String(ownRunSnap.get("status")))) throw new HttpsError("failed-precondition", "INVALID_EVENT_RUN_STATUS");
      const version = normalizeEventVersion(ownRunSnap.get("versionSnapshot"));
      const stageIndex = Number(ownRunSnap.get("stageIndex") ?? 0);
      const stage = version.stages[stageIndex];
      if (!stage) throw new HttpsError("failed-precondition", "EVENT_STAGE_NOT_FOUND");
      tableRules = stageMatchRules(stage, gameplay.turnSeconds);
      eventStake = tableRules.stakeNkap;
      eventRanked = stage.crownsEnabled === true;
      if (version.mode === "pve") {
        const playerSnap = await transaction.get(db.doc(`players/${uid}`));
        participants = [{ uid, name: String(playerSnap.get("name") ?? "Joueur"), emoji: String(playerSnap.get("emoji") ?? "🎴"), bot: false, crowns: Number(playerSnap.get("crowns") ?? 1_000) }];
        const botCount = Math.max(1, stage.playerCount - 1);
        const boss = tableRules.boss;
        participants.push(...Array.from({ length: botCount }, (_, index): MatchParticipant => (boss && index === botCount - 1
          ? { uid: `bot_${matchId}_${index}`, name: boss.name, emoji: "👑", bot: true, crowns: 1_000, boss: true, ...(boss.avatarUrl ? { avatarUrl: boss.avatarUrl } : {}) }
          : { uid: `bot_${matchId}_${index}`, name: `Gardien ${index + 1}`, emoji: "🥁", bot: true, crowns: 1_000 })));
        eventRunRefs = [ownRunRef];
        eventRunSnaps = [ownRunSnap];
        eventRunIds = { [uid]: eventRunId };
      } else {
        eventIsPvp = true;
        const requiredPlayers = Math.max(2, Math.min(4, Number(stage.playerCount ?? 4)));
        eventQueueRef = db.doc(`event_matchmaking/${version.eventId}_v${version.revision}_s${stageIndex}`);
        const queueSnap = await transaction.get(eventQueueRef);
        const queued = ((queueSnap.get("entries") ?? []) as Array<{ uid: string; runId: string; joinedAt: number }>)
          .filter((entry) => entry.uid !== uid && entry.runId !== eventRunId)
          .slice(0, 12);
        const queuedRefs = queued.map((entry) => db.doc(`event_runs/${entry.runId}`));
        const queuedSnaps = await Promise.all(queuedRefs.map((ref) => transaction.get(ref)));
        const validQueued = queued.filter((entry, index) => {
          const snapshot = queuedSnaps[index];
          return snapshot.exists
            && snapshot.get("uid") === entry.uid
            && snapshot.get("status") === "matchmaking"
            && Number(snapshot.get("stageIndex") ?? -1) === stageIndex
            && !snapshot.get("currentMatchId");
        });
        const entries = [...validQueued, { uid, runId: eventRunId, joinedAt: now }];
        if (entries.length < requiredPlayers) {
          const waitingPlayerSnaps = await Promise.all(entries.map((entry) => transaction.get(db.doc(`players/${entry.uid}`))));
          const waitingPlayers = entries.map((entry, index) => ({
            uid: entry.uid,
            name: String(waitingPlayerSnaps[index]?.get("name") ?? "Joueur"),
            emoji: String(waitingPlayerSnaps[index]?.get("emoji") ?? "🎴"),
          }));
          const matchmakingState = {
            stageIndex,
            playersFound: entries.length,
            playersRequired: requiredPlayers,
            players: waitingPlayers,
            complete: false,
            updatedAt: now,
          };
          transaction.set(eventQueueRef, { eventId: version.eventId, revision: version.revision, stageIndex, entries, updatedAt: now }, { merge: false });
          entries.forEach((entry) => {
            transaction.update(db.doc(`event_runs/${entry.runId}`), { matchmaking: matchmakingState, updatedAt: now });
          });
          return { waiting: true, status: "matchmaking", runId: eventRunId, playersFound: entries.length, playersRequired: requiredPlayers, players: waitingPlayers };
        }
        const group = entries.slice(0, requiredPlayers);
        eventQueueEntries = entries.slice(requiredPlayers);
        const snapshotByRunId = new Map(queued.map((entry, index) => [entry.runId, queuedSnaps[index]]));
        eventRunRefs = group.map((entry) => db.doc(`event_runs/${entry.runId}`));
        eventRunSnaps = group.map((entry) => entry.runId === eventRunId ? ownRunSnap : snapshotByRunId.get(entry.runId)!);
        const playerSnaps = await Promise.all(group.map((entry) => transaction.get(db.doc(`players/${entry.uid}`))));
        participants = group.map((entry, index) => ({
          uid: entry.uid,
          name: String(playerSnaps[index].get("name") ?? "Joueur"),
          emoji: String(playerSnaps[index].get("emoji") ?? "🎴"),
          bot: false,
          crowns: Number(playerSnaps[index].get("crowns") ?? 1_000),
        }));
        completeEventMatchmaking = {
          stageIndex,
          playersFound: requiredPlayers,
          playersRequired: requiredPlayers,
          players: participants.map((participant) => ({ uid: participant.uid, name: participant.name, emoji: participant.emoji })),
          complete: true,
          updatedAt: now,
        };
        eventRunIds = Object.fromEntries(group.map((entry) => [entry.uid, entry.runId]));
        const runAttempts = group.map((entry, index) => `${entry.runId}:${Number(eventRunSnaps[index].get("matchesPlayed") ?? 0)}`).sort();
        const groupId = stableId("event-group", version.eventId, String(version.revision), String(stageIndex), ...runAttempts).slice(0, 40);
        matchId = stableId("event-match", groupId).slice(0, 40);
      }
    } else {
      if (!roomId) throw new HttpsError("invalid-argument", "ROOM_REQUIRED");
      roomRef = db.doc(`rooms/${roomId}`);
      const roomSnap = await transaction.get(roomRef);
      if (!roomSnap.exists || roomSnap.get("hostId") !== uid) throw new HttpsError("permission-denied", "ONLY_HOST_CAN_START");
      if (roomSnap.get("status") !== "playing") throw new HttpsError("failed-precondition", "ROOM_NOT_STARTED");
      const activeMatchId = roomSnap.get("activeMatchId");
      if (typeof activeMatchId === "string" && activeMatchId) {
        const [existingMatch, privateHand] = await Promise.all([
          transaction.get(db.doc(`matches/${activeMatchId}`)),
          transaction.get(db.doc(`matches/${activeMatchId}/private/${uid}`)),
        ]);
        if (existingMatch.exists && privateHand.exists && existingMatch.get("status") === "playing") {
          return publicState(
            activeMatchId,
            existingMatch.data() ?? {},
            privateHand.get("hand") ?? [],
            privateHand.get("equippedPowers") ?? [],
          );
        }
        throw new HttpsError("failed-precondition", "ROOM_ACTIVE_MATCH_INVALID");
      }
      const roomPlayers = (roomSnap.get("players") ?? []) as Array<{ uid: string; name: string; emoji: string }>;
      const memberUids = (roomSnap.get("playerUids") ?? []) as string[];
      const playerUids = roomPlayers.map((player) => player.uid);
      if (roomPlayers.length < 2 || roomPlayers.length > 4
        || new Set(playerUids).size !== roomPlayers.length
        || new Set(memberUids).size !== memberUids.length
        || memberUids.length !== playerUids.length
        || !playerUids.every((participantUid) => memberUids.includes(participantUid))
        || !roomPlayers.some((player) => player.uid === uid)) throw new HttpsError("failed-precondition", "INVALID_ROOM_PLAYERS");
      const guestUids = playerUids.filter((participantUid) => participantUid !== uid);
      const [playerSnaps, consentSnaps] = await Promise.all([
        Promise.all(roomPlayers.map((player) => transaction.get(db.doc(`players/${player.uid}`)))),
        Promise.all(guestUids.map((participantUid) => transaction.get(db.doc(`room_consents/${roomId}_${participantUid}`)))),
      ]);
      if (consentSnaps.some((snapshot, index) => !snapshot.exists
        || snapshot.get("roomId") !== roomId
        || snapshot.get("uid") !== guestUids[index]
        || snapshot.get("ready") !== true)) throw new HttpsError("failed-precondition", "ROOM_PLAYERS_NOT_READY");
      participants = roomPlayers.map((player, index) => ({ ...player, bot: false, crowns: Number(playerSnaps[index].get("crowns") ?? 1_000) }));
    }

    const stake = mode === "friends" ? 0 : mode === "event" ? eventStake : requestedStake;
    if (mode !== "friends" && mode !== "event" && ![100, 250, 500].includes(stake)) throw new HttpsError("invalid-argument", "STAKE_REQUIRED");
    const realParticipants = participants.filter((participant) => !participant.bot);
    const [economySnaps, inventorySnaps, economyConfigSnap, cosmeticSnaps] = await Promise.all([
      Promise.all(realParticipants.map((participant) => transaction.get(db.doc(`economies/${participant.uid}`)))),
      Promise.all(realParticipants.map((participant) => transaction.get(db.doc(`inventories/${participant.uid}`)))),
      transaction.get(db.doc("runtime_config/economy")),
      Promise.all(realParticipants.map((participant) => transaction.get(db.doc(`players/${participant.uid}`)))),
    ]);
    /* Cosmétiques équipés (phase 5) : copiés sur les participants pour être
       vus par tous à la table (cadre, badge, titre, dos de carte). */
    realParticipants.forEach((participant, index) => {
      const cosmetics = readPlayerCosmetics(cosmeticSnaps[index].get("equippedCosmetics"));
      if (Object.keys(cosmetics).length > 0) participant.cosmetics = cosmetics;
    });
    const configuredCosts = (economyConfigSnap.get("matchEnergyCosts") ?? {}) as Partial<Record<MatchMode, number>>;
    const energyCost = mode === "event" ? 0 : Math.floor(boundedNumber(configuredCosts[mode], matchCost(mode), 0, 100));
    const nextEconomies = realParticipants.map((participant, index) => {
      if (!economySnaps[index].exists) throw new HttpsError("failed-precondition", "PLAYER_NOT_INITIALIZED");
      const economy = economyFrom(economySnaps[index].data(), now);
      if (economy.nkap < stake) throw new HttpsError("resource-exhausted", "INSUFFICIENT_NKAP");
      let energy: EnergyState;
      try { energy = spendEnergy(economy.energy, energyCost, now); }
      catch { throw new HttpsError("resource-exhausted", "INSUFFICIENT_ENERGY"); }
      return { ...economy, nkap: economy.nkap - stake, energy };
    });
    const devPowerBypass = process.env.POWERS_DEV_BYPASS === "1";
    const allPowerIds = Object.keys(POWER_CARDS_BY_ID) as PowerCardId[];
    const powersDisabled = tableRules?.powersDisabled === true;
    const botDifficulty: ServerBotDifficulty = tableRules?.botDifficulty ?? (data.difficulty === "easy" || data.difficulty === "hard" ? data.difficulty : "normal");
    const equippedByUid = new Map<string, PowerCardId[]>(realParticipants.map((participant, index) => [
      participant.uid,
      powersDisabled ? [] : devPowerBypass ? allPowerIds : [...new Set((inventorySnaps[index].get("equippedCards") ?? []) as PowerCardId[])].filter((id) => getPowerModule(id)).slice(0, gameplay.maxEquippedPowers),
    ]));
    // Chaque bot reçoit exactement le même nombre de cartes pouvoir que le joueur humain
    // (borné par gameplay.maxEquippedPowers ; 0 si les pouvoirs sont désactivés ou non équipés).
    const humanPowerCount = powersDisabled
      ? 0
      : Math.max(0, ...realParticipants.map((participant) => (equippedByUid.get(participant.uid) ?? []).length));
    const botPowerCount = botPowerTargetCount(humanPowerCount, gameplay.maxEquippedPowers);
    if (botPowerCount > 0) {
      const botAvailableCards = listPowerModules()
        .filter(isBotPlayablePower)
        .map((mod) => mod.def.id);
      participants.forEach((participant, seatIndex) => {
        if (!participant.bot) return;
        equippedByUid.set(
          participant.uid,
          selectBotPowerLoadout({
            count: botPowerCount,
            difficulty: botDifficulty,
            seatIndex,
            availableCards: botAvailableCards,
            seed: now % 97,
          }),
        );
      });
    }
    const equippedPowerCounts = Object.fromEntries(
      participants.map((participant) => [participant.uid, (equippedByUid.get(participant.uid) ?? []).length]),
    );
    const turnSeconds = tableRules?.turnSeconds ?? gameplay.turnSeconds;
    const matchCount = tableRules?.matchCount ?? matchCountFor(gameplay, mode === "event" ? "bot" : mode, participants.length);
    // Temps illimité : tables contre l'IA seulement (les événements gardent leur minuteur).
    const unlimitedTurns = mode === "bot" && gameplay.unlimitedTurnsBot;

    const deck = secureDeck();
    const hands = new Map<string, ServerCard[]>();
    participants.forEach((participant) => hands.set(participant.uid, deck.splice(0, 5)));
    const turnId = stableId(matchId, "turn", "0").slice(0, 24);
    const match = {
      id: matchId, mode, roomId: roomId ?? null, eventRunId: eventRunId ?? null, eventRunIds,
      series: { round: 1, total: matchCount, winners: [] as string[] },
      ranked: mode === "online" || eventRanked,
      status: "playing", participants, participantUids: realParticipants.map((participant) => participant.uid),
      stakeNkap: stake, energyCost, potNkap: mode === "bot" ? stake * participants.length : stake * realParticipants.length,
      leaderIndex: 0, turnIndex: 0, trickNumber: 0, trickPlays: [], deposits: {},
      handCounts: Object.fromEntries(participants.map((participant) => [participant.uid, 5])),
      equippedPowerCounts,
      turnId, turnStartedAt: now, actionDeadlineAt: turnDeadline({ unlimitedTurns }, now + SERVER_DELIVERY_MARGIN_MS + (eventIsPvp ? PVP_EVENT_ENTRY_BUDGET_MS : 0) + dealBudgetMs(participants.length, gameplay) + turnSeconds * 1_000),
      rules: {
        powersDisabled, turnSeconds, matchCount, maxEquippedPowers: gameplay.maxEquippedPowers,
        dealShuffleMs: gameplay.dealShuffleMs, dealRotateMs: gameplay.dealRotateMs,
        dealPerCardMs: gameplay.dealPerCardMs, dealFlightMs: gameplay.dealFlightMs,
        powerAnnouncementMs: gameplay.powerAnnouncementMs, botThinkDelayMs: gameplay.botThinkDelayMs,
        unlimitedTurns,
        botDifficulty,
        modifiers: tableRules?.modifiers ?? [],
        boss: tableRules?.boss ? { name: tableRules.boss.name, botLevel: tableRules.boss.botLevel, avatarUrl: tableRules.boss.avatarUrl ?? null } : null,
      },
      missedTurns: Object.fromEntries(realParticipants.map((participant) => [participant.uid, 0])),
      result: null, settlementId: null, createdAt: now, updatedAt: now,
    };
    realParticipants.forEach((participant, index) => {
      const ref = db.doc(`economies/${participant.uid}`);
      transaction.set(ref, nextEconomies[index], { merge: false });
      ledger(transaction, participant.uid, stableId(participant.uid, "match-start", matchId), "startMatch", { nkap: -stake, energy: -energyCost }, nextEconomies[index], now, { matchId, mode });
    });
    transaction.create(db.doc(`matches/${matchId}`), match);
    participants.forEach((participant) => transaction.create(db.doc(`matches/${matchId}/private/${participant.uid}`), {
      uid: participant.uid,
      hand: hands.get(participant.uid),
      equippedPowers: equippedByUid.get(participant.uid) ?? [],
      round: 1,
      updatedAt: now,
    }));
    // Pioche restante + état moteur des cartes pouvoir — doc privé illisible
    // par les clients (le segment `__engine` n'est jamais un uid participant).
    /* Scripts des cartes équipées figés pour toute la partie (catalogue
       dynamique : une modification admin ne change pas une partie en cours). */
    const powerScripts: Record<string, PowerScript> = {};
    for (const ids of equippedByUid.values()) for (const id of ids) {
      const card = getPowerModule(id);
      if (card) powerScripts[id] = card.script;
    }
    persistEngineState(transaction, matchId, { deck: deck as EngineCard[], effects: [], runtime: {}, usedPowers: {}, powerScripts, updatedAt: now }, now);
    if (roomRef) transaction.update(roomRef, { activeMatchId: matchId, status: "playing", updatedAt: now });
    if (eventQueueRef && eventQueueEntries) transaction.set(eventQueueRef, { entries: eventQueueEntries, updatedAt: now }, { merge: true });
    eventRunRefs.forEach((ref, index) => transaction.update(ref, {
      status: "active", firstMatchId: eventRunSnaps[index].get("firstMatchId") ?? matchId,
      ticketStatus: eventRunSnaps[index].get("ticketStatus") === "reserved" ? "consumed" : eventRunSnaps[index].get("ticketStatus"),
      currentMatchId: matchId, matchesPlayed: Number(eventRunSnaps[index].get("matchesPlayed") ?? 0) + 1,
      ...(completeEventMatchmaking ? { matchmaking: completeEventMatchmaking } : { matchmaking: null }),
      updatedAt: now,
    }));
    return publicState(matchId, match, hands.get(uid) ?? [], equippedByUid.get(uid) ?? []);
  });
}

export async function submitGameActionHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const matchId = requiredString(data, "matchId", 96);
  const cardId = requiredString(data, "cardId", 64);
  const suppliedTurnId = requiredString(data, "turnId", 64);
  return runIdempotent(uid, "submitGameAction", data.idempotencyKey, async (transaction, now) => {
    const matchSnap = await transaction.get(db.doc(`matches/${matchId}`));
    if (!matchSnap.exists) throw new HttpsError("not-found", "MATCH_NOT_FOUND");
    const match = matchSnap.data() as MatchDocument;
    if (match.status !== "playing" || !match.participantUids.includes(uid)) throw new HttpsError("failed-precondition", "MATCH_NOT_PLAYABLE");
    if (match.turnId !== suppliedTurnId) throw new HttpsError("aborted", "STALE_TURN");
    if ((match.participants as MatchParticipant[])[match.turnIndex].uid !== uid) throw new HttpsError("failed-precondition", "NOT_YOUR_TURN");
    return performGameAction(transaction, now, matchId, match, {
      actorUid: uid,
      requestedCardId: cardId,
      pick: "random",
      automatic: false,
      actionSeed: String(data.idempotencyKey),
    });
  });
}

export interface GameActionOptions {
  actorUid: string;
  /** null → sélection automatique selon `pick`. */
  requestedCardId: string | null;
  /** "lowest" = carte légale la plus faible (timeout humain, parité
   *  LocalGameSync) ; "random" = comportement bot historique. */
  pick: "random" | "lowest";
  automatic: boolean;
  /** Graine des playIds/docs actions — l'idempotencyKey client, ou une
   *  graine déterministe (matchId+turnId) pour le worker de timeout. */
  actionSeed: string;
  /** Incréments à fusionner dans match.missedTurns (worker de timeout). */
  missedTurnsDelta?: Record<string, number>;
  /** Résout un pli déjà complet sans jouer une carte supplémentaire. */
  skipInitialPlay?: boolean;
}

/** Cœur d'un coup de jeu : joue la carte de l'acteur, enchaîne les bots,
 *  applique restrictions/modificateurs/récompenses des pouvoirs, règle la
 *  manche si terminée et persiste tout. Les GARDES (auth, turnId, tour de
 *  l'acteur) appartiennent aux appelants — submitGameActionHandler et le
 *  worker d'auto-play (functions/src/matchTimeouts.ts). */
export async function performGameAction(
  transaction: Transaction,
  now: number,
  matchId: string,
  match: MatchDocument,
  opts: GameActionOptions,
) {
    const uid = opts.actorUid;
    const matchRef = db.doc(`matches/${matchId}`);
    const participants = match.participants as MatchParticipant[];
    const realParticipants = participants.filter((participant) => !participant.bot);
    const privateRefs = participants.map((participant) => db.doc(`matches/${matchId}/private/${participant.uid}`));
    const runIdsByUid = match.eventRunIds ?? (match.eventRunId ? { [uid]: match.eventRunId } : {});
    const eventRunRefs = realParticipants.map((participant) => runIdsByUid[participant.uid]).filter(Boolean).map((runId) => db.doc(`event_runs/${runId}`));
    const eventInventoryRefs = eventRunRefs.length > 0 ? realParticipants.map((participant) => db.doc(`inventories/${participant.uid}`)) : [];
    const roomRef = typeof match.roomId === "string" && match.roomId ? db.doc(`rooms/${match.roomId}`) : null;
    const [privateSnaps, economySnaps, playerSnaps, eventRunSnaps, eventInventorySnaps, roomSnap] = await Promise.all([
      Promise.all(privateRefs.map((ref) => transaction.get(ref))),
      Promise.all(realParticipants.map((participant) => transaction.get(db.doc(`economies/${participant.uid}`)))),
      Promise.all(realParticipants.map((participant) => transaction.get(db.doc(`players/${participant.uid}`)))),
      Promise.all(eventRunRefs.map((ref) => transaction.get(ref))),
      Promise.all(eventInventoryRefs.map((ref) => transaction.get(ref))),
      roomRef ? transaction.get(roomRef) : Promise.resolve(null),
    ]);
    /* Lignes de classement des participants d'événement : lues ici car une
       transaction lit tout avant d'écrire (mise à jour au règlement). */
    const leaderboardRefs = eventRunSnaps.map((snap, index) => (snap.exists && realParticipants[index]
      ? db.doc(`event_leaderboards/${String(snap.get("eventId"))}/entries/${realParticipants[index].uid}`)
      : null));
    const leaderboardSnaps = await Promise.all(leaderboardRefs.map((ref) => (ref ? transaction.get(ref) : Promise.resolve(null))));
    /* Saison rattachée à l'événement (phase 6) : fiche + progression lues ici. */
    const seasonIdOf = (index: number) => {
      const snap = eventRunSnaps[index];
      const seasonId = snap?.exists ? snap.get("versionSnapshot.seasonId") : null;
      return typeof seasonId === "string" && seasonId ? seasonId : null;
    };
    const seasonReads = await Promise.all(eventRunSnaps.map((_, index) => {
      const seasonId = seasonIdOf(index);
      const participant = realParticipants[index];
      if (!seasonId || !participant) return Promise.resolve(null);
      return Promise.all([transaction.get(db.doc(`seasons/${seasonId}`)), transaction.get(db.doc(`season_progress/${seasonId}_${participant.uid}`))]);
    }));
    const eliminated = new Set<string>(match.eliminatedUids ?? []);
    const hands = new Map(participants.map((participant, index) => [
      participant.uid,
      eliminated.has(participant.uid) ? [] : [...(privateSnaps[index].get("hand") ?? [])] as ServerCard[],
    ]));
    // État moteur des cartes pouvoir : restrictions de jeu, effets actifs,
    // pénalités de timer — même consommation que LocalGameSync.
    const engine = await loadEngineState(transaction, matchId);
    const runtime = PowerRuntimeState.fromJSON(engine.runtime);
    const eliminatedSeats = new Set(participants.flatMap((participant, index) => eliminated.has(participant.uid) ? [index] : []));
    let effects = [...engine.effects].filter((effect) => !eliminatedSeats.has(effect.activatedBy));
    let deck = [...engine.deck];
    let powerHistory = [...(engine.powerHistory ?? [])];
    const usedPowers: Record<string, PowerCardId[]> = { ...engine.usedPowers };
    let turnDirection: TurnDirection | undefined = match.turnDirection;
    let pot = Number(match.potNkap ?? 0);
    const actions: Array<{ uid: string; card: ServerCard; turnId: string; automatic: boolean }> = [];
    const botPowerActivations: PowerCardActivation[] = [];
    let botPowerAnimMs = 0;
    let turnIndex = Number(match.turnIndex);
    let leaderIndex = Number(match.leaderIndex);
    let trickNumber = Number(match.trickNumber);
    let trickPlays = [...(match.trickPlays ?? [])] as MatchPlay[];
    const deposits = { ...(match.deposits ?? {}) } as Record<string, ServerCard[]>;
    let finished = false;
    let finalWinnerIndex = -1;
    let completedTricks = 0;
    /* Carte qui a remporté le dernier pli de la manche (règle du 3 qui double). */
    let lastTrickWin: { seat: number; card: ServerCard } | null = null;

    // Rotation « consciente des éliminés » : un joueur ayant abandonné est
    // sauté (aucune carte), mais ses cartes déjà posées comptent pour le pli.
    const activeParticipants = participants.filter((participant) => !eliminated.has(participant.uid));
    if (activeParticipants.length === 0) throw new HttpsError("failed-precondition", "MATCH_HAS_NO_ACTIVE_PLAYER");
    const trickComplete = () => activeParticipants.every((participant) => trickPlays.some((play) => play.uid === participant.uid));
    const nextSeatToPlay = (fromSeat: number): number =>
      nextTrickSeat(fromSeat, participants.length, turnDirection, (seat) => {
        const { uid: candidate } = participants[seat];
        return !eliminated.has(candidate) && !trickPlays.some((play) => play.uid === candidate);
      });

    const resolveCompletedTrick = () => {
      finalWinnerIndex = winnerIndex(trickPlays, participants);
      // Dernier pli de la manche (toutes les mains vides) : les bonus « si tu gagnes la manche » se règlent maintenant.
      const lastTrick = activeParticipants.every((participant) => (hands.get(participant.uid)?.length ?? 0) === 0);
      if (lastTrick) {
        const winningPlay = trickPlays.find((entry) => entry.uid === participants[finalWinnerIndex]?.uid);
        lastTrickWin = winningPlay ? { seat: finalWinnerIndex, card: winningPlay.card } : null;
      }
      const trickRewards = applyTrickPowerRewards(effects, trickNumber + 1, finalWinnerIndex, pot, lastTrick);
      pot = trickRewards.pot;
      effects = trickRewards.effects;
      leaderIndex = finalWinnerIndex;
      turnIndex = finalWinnerIndex;
      trickPlays = [];
      trickNumber += 1;
      completedTricks += 1;
      finished = activeParticipants.every((participant) => (hands.get(participant.uid)?.length ?? 0) === 0);
    };

    /* Tables d'événement : les bots jouent avec l'IA du jeu local (engine/bot.ts)
       au niveau de la table ou du boss ; ailleurs, comportement historique. */
    const botDifficulty = match.rules?.botDifficulty ?? null;
    const currentBestValue = (ledSuit: string | null) => {
      if (!ledSuit) return null;
      const values = trickPlays.filter((entry) => entry.card.suit === ledSuit).map((entry) => entry.card.value);
      return values.length ? Math.max(...values) : null;
    };
    const play = (actor: MatchParticipant, requestedCardId: string | null, automatic: boolean, pick: "random" | "lowest") => {
      const seat = participants.findIndex((participant) => participant.uid === actor.uid);
      const hand = hands.get(actor.uid) ?? [];
      const ledSuit = trickPlays[0]?.card.suit ?? null;
      const legal = legalCards(hand, ledSuit);
      let card = requestedCardId
        ? hand.find((candidate) => candidate.id === requestedCardId)
        : pick === "lowest"
          ? [...legal].sort((a, b) => a.value - b.value)[0]
          : actor.bot && botDifficulty
            ? hand[botChooseCard(hand as EngineCard[], ledSuit, hand.length === 1, currentBestValue(ledSuit), { difficulty: botDifficulty, seen: Object.values(deposits).flat() as EngineCard[] })]
            : legal[randomInt(legal.length)];
      if (!card || !legal.some((candidate) => candidate.id === card?.id)) throw new HttpsError("failed-precondition", "ILLEGAL_CARD");

      // Restrictions des pouvoirs (Coupe-Circuit, Filet, Sceau…) : carte
      // forcée remplace le choix ; carte verrouillée → refus (le client
      // affiche l'erreur), un bot bascule sur une alternative légale.
      if (runtime.hasRestriction(seat)) {
        const requestedIdx = hand.findIndex((candidate) => candidate.id === card?.id);
        let resolvedIdx = runtime.resolvePlay(seat, hand as EngineCard[], ledSuit, requestedIdx);
        if (resolvedIdx === null && automatic) {
          for (const alternative of legal) {
            const alternativeIdx = hand.findIndex((candidate) => candidate.id === alternative.id);
            if (alternativeIdx === requestedIdx) continue;
            resolvedIdx = runtime.resolvePlay(seat, hand as EngineCard[], ledSuit, alternativeIdx);
            if (resolvedIdx !== null) break;
          }
        }
        if (resolvedIdx === null) throw new HttpsError("failed-precondition", "Cette carte est bloquée — choisis-en une autre.");
        card = hand[resolvedIdx];
      }

      // Modificateurs « prochaine carte » (Éclair, Pagne Changeant).
      const modifiers = consumeNextCardModifiers(effects, seat, card as EngineCard, ledSuit, GAME_CONFIG.ranks.max);
      effects = modifiers.effects;
      const resolvedCard = modifiers.card as ServerCard;

      hands.set(actor.uid, hand.filter((candidate) => candidate.id !== card?.id));
      const turnId = String(match.turnId);
      trickPlays.push({ uid: actor.uid, card: resolvedCard, turnId });
      deposits[actor.uid] = [...(deposits[actor.uid] ?? []), resolvedCard];
      actions.push({ uid: actor.uid, card: resolvedCard, turnId, automatic });
      if (trickComplete()) {
        resolveCompletedTrick();
      } else {
        turnIndex = nextSeatToPlay(seat);
      }
    };

    const maybeActivateBotPower = (bot: MatchParticipant, seat: number) => {
      if (!bot.bot || !botDifficulty || match.rules?.powersDisabled) return;
      const equipped = (privateSnaps[seat]?.get("equippedPowers") ?? []) as PowerCardId[];
      const alreadyUsed = usedPowers[bot.uid] ?? [];
      const unused = equipped.filter((id) => !alreadyUsed.includes(id) && isBotPlayablePower(getPowerModule(id)));
      if (unused.length === 0) return;

      const chancePct = Math.round(botPowerActivationChance(botDifficulty) * 100);
      if (randomInt(100) >= chancePct) return;

      const start = (trickNumber + seat) % unused.length;
      const ordered = [...unused.slice(start), ...unused.slice(0, start)];
      const buildState = () => {
        const state = buildEngineGameState(
          {
            ...match,
            turnIndex: seat,
            leaderIndex,
            trickNumber,
            trickPlays,
            deposits,
            potNkap: pot,
            turnDirection,
          },
          hands as Map<string, EngineCard[]>,
          pot,
          effects,
          usedPowers,
        );
        state.players[seat].equippedPowers = equipped;
        return state;
      };

      for (const cardId of ordered) {
        const script = engine.powerScripts?.[cardId] ?? getPowerModule(cardId)?.script;
        if (!script || hasInteractiveChoice(script)) continue;

        let requestedSeat: number | undefined;
        if (script.target.count !== "none" && script.target.chooser !== "engine") {
          const opponents = participants
            .map((participant, idx) => ({ participant, idx }))
            .filter(({ participant, idx }) => idx !== seat && !eliminated.has(participant.uid));
          if (opponents.length === 0) continue;
          requestedSeat = opponents[randomInt(opponents.length)].idx;
        }

        const targets = resolveTargets(script.target, {
          activatedBy: seat,
          playerCount: participants.length,
          requested: requestedSeat,
        }).filter((targetSeat) => !eliminated.has(participants[targetSeat]?.uid));

        const ctx = {
          state: buildState(),
          activatedBy: seat,
          targets,
          deck,
          maxValue: GAME_CONFIG.ranks.max,
          activePlayerCount: activeParticipants.length,
          randomIndex: randomInt,
        };
        if (canActivatePower(script, ctx)) continue;

        const adapter: PowerStateAdapter = {
          maxCardValue: GAME_CONFIG.ranks.max,
          getState: buildState,
          getDeck: () => deck,
          setDeck: (next) => { deck = next; },
          setHand: (targetSeat, nextHand) => {
            const targetParticipant = participants[targetSeat];
            if (!targetParticipant) return;
            hands.set(targetParticipant.uid, nextHand as ServerCard[]);
          },
          setTurnDirection: (direction) => { turnDirection = direction; },
          setTemporaryPowers: () => { /* bot sans pouvoirs temporaires */ },
          addPot: (amount) => { pot += amount; },
          multiplyPot: (factor) => { pot *= factor; },
          pushEffect: (effect) => { effects.push(effect); },
          takeEffect: (pred) => {
            const found = effects.find(pred);
            if (found) effects = effects.filter((effect) => effect !== found);
            return found;
          },
          freezeTimer: (targetSeat, untilMs) => { runtime.freeze(targetSeat, untilMs); },
          applyTimerDelta: () => { /* bot sans horloge serveur */ },
          addPendingTimerPenalty: (targetSeat, seconds) => runtime.addTimerPenalty(targetSeat, seconds),
          setPlayRestriction: (targetSeat, restriction: PlayRestriction) => runtime.setRestriction(targetSeat, restriction),
        };

        const outcome = runPowerActivation({
          cardId,
          script,
          ctx,
          effects,
          adapter,
          trickNo: trickNumber + 1,
          history: powerHistory,
          scriptOf: (id) => engine.powerScripts?.[id] ?? getPowerModule(id)?.script,
        });
        if (!outcome.used) continue;

        usedPowers[bot.uid] = [...alreadyUsed, cardId];
        powerHistory = pushPowerHistory(powerHistory, outcome.historyEntry);
        const blockedBy = outcome.blockedBy;
        const activation: PowerCardActivation = {
          cardId,
          activatedByUid: bot.uid,
          targetUid: outcome.targets[0] !== undefined ? participants[outcome.targets[0]]?.uid : undefined,
          trickNo: trickNumber + 1,
          used: true,
          playId: stableId(opts.actionSeed, "bot-power", bot.uid, cardId, String(botPowerActivations.length)).slice(0, 32),
          blockedByCardId: blockedBy?.cardId,
          ...(blockedBy && outcome.blockMode === "counter" ? { counteredByCardId: blockedBy.cardId, blockedByUid: participants[blockedBy.activatedBy]?.uid } : {}),
          ...(blockedBy && outcome.blockMode === "reflect" ? { reflectedByCardId: blockedBy.cardId } : {}),
          ...(outcome.echoOfCardId ? { echoOfCardId: outcome.echoOfCardId } : {}),
          bluffedByCardId: outcome.bluffedBy?.cardId,
          consumedCardIds: [cardId],
          resolved: outcome.resolved,
          scriptVersion: 1,
        };
        if (!outcome.script.secret) {
          botPowerActivations.push(redactActivationForBroadcast(activation));
          const powerAnnounceMs = Number(match.rules?.powerAnnouncementMs ?? GAME_CONFIG.anim.powerMax) || GAME_CONFIG.anim.powerMax;
          const botThinkMs = Number(match.rules?.botThinkDelayMs ?? GAME_CONFIG.anim.replayBotThinkMin) || GAME_CONFIG.anim.replayBotThinkMin;
          botPowerAnimMs += botThinkMs + powerAnimationBudgetMs(outcome.script, powerAnnounceMs);
        }
        return;
      }
    };

    if (activeParticipants.length === 1) {
      finalWinnerIndex = participants.findIndex((participant) => participant.uid === activeParticipants[0].uid);
      leaderIndex = finalWinnerIndex;
      turnIndex = finalWinnerIndex;
      trickPlays = [];
      finished = true;
    } else {
      if (opts.skipInitialPlay) {
        if (!trickComplete()) throw new HttpsError("failed-precondition", "TRICK_NOT_COMPLETE");
        resolveCompletedTrick();
      } else {
        play(participants[turnIndex], opts.requestedCardId, opts.automatic, opts.pick);
      }
      while (!finished && participants[turnIndex].bot) {
        maybeActivateBotPower(participants[turnIndex], turnIndex);
        play(participants[turnIndex], null, true, "random");
      }
    }

    const roundFinished = finished;
    const previousSeries = match.series ?? { round: 1, total: 1, winners: [] };
    const series = { ...previousSeries, winners: roundFinished ? [...previousSeries.winners, participants[finalWinnerIndex].uid] : previousSeries.winners };
    const activeUids = participants.filter((participant) => !eliminated.has(participant.uid)).map((participant) => participant.uid);
    finished = roundFinished && (series.round >= series.total || activeUids.length <= 1);
    if (finished) finalWinnerIndex = participants.findIndex((participant) => participant.uid === seriesWinner(series.winners, activeUids));
    const handCounts = Object.fromEntries(participants.map((participant) => [participant.uid, hands.get(participant.uid)?.length ?? 0]));
    const nextTurnId = stableId(matchId, "turn", String(trickNumber), String(actions.length), String(now)).slice(0, 24);
    /* Dernier pli gagné avec un 3 (GAME_CONFIG.lastCardThreeDoubles, annoncé dans les règles) : chaque perdant paie
       une mise de plus au vainqueur, plafonnée à son solde ; Totem des Ancêtres (preventDoublePenalty) en protège.
       En série, seul le dernier pli de la dernière manche compte, et il doit être gagné par le vainqueur du match.
       Hors événements : leurs tables ont leur propre barème. Un 3 boosté (Éclair…) ne double pas : même règle
       que le jeu local (engine/rules.lastCardDoubles). */
    // (affecté dans resolveCompletedTrick : TypeScript ne suit pas l'affectation faite dans la closure)
    const lastWin = lastTrickWin as { seat: number; card: ServerCard } | null;
    const doubled = finished && eventRunSnaps.length === 0
      && lastWin !== null && lastWin.seat === finalWinnerIndex && lastCardDoubles(lastWin.card as EngineCard, GAME_CONFIG);
    const result = finished ? {
      winnerUid: participants[finalWinnerIndex].uid,
      winnerName: participants[finalWinnerIndex].name,
      winnerIsBot: participants[finalWinnerIndex].bot,
      type: "lastTrick", settledAt: now, doubled,
    } : null;

    /* Règlement par joueur, exposé à l'UI pour animer les transferts.
       Les bots y figurent : l'écran de résultat les affiche aussi. En mode
       bot le pot inclut leur mise (financée par la maison, cf. potNkap), donc
       ils comptent comme contributeurs — ailleurs seuls les joueurs réels le
       sont. Les couronnes ne sont renseignées que si le match est classé. */
    const settlementByUid = new Map<string, MatchSettlementEntry>();
    if (finished) {
      const stakePaid = Number(match.stakeNkap ?? 0);
      const winnerUid = participants[finalWinnerIndex].uid;
      const botModeMatch = match.mode === "bot";
      participants.forEach((participant) => {
        const contributed = botModeMatch || !participant.bot ? stakePaid : 0;
        settlementByUid.set(participant.uid, {
          uid: participant.uid,
          bot: participant.bot,
          contributed,
          nkapDelta: (participant.uid === winnerUid ? pot : 0) - contributed,
        });
      });
    }

    if (finished) {
      const winnerUid = participants[finalWinnerIndex].uid;
      realParticipants.forEach((participant, index) => {
        const stats = (playerSnaps[index].get("stats") ?? {}) as { played?: number; won?: number; bestWin?: number };
        const won = participant.uid === winnerUid;
        const gain = won ? pot : 0;
        transaction.set(db.doc(`players/${participant.uid}`), {
          stats: {
            played: Number(stats.played ?? 0) + 1,
            won: Number(stats.won ?? 0) + (won ? 1 : 0),
            bestWin: Math.max(Number(stats.bestWin ?? 0), gain),
          },
          updatedAt: now,
        }, { merge: true });
      });
    }

    /* Perdants : remboursement Cauris Chanceux (refundOnLoss), puis mise double si le dernier pli est gagné avec un 3
       (sauf Totem des Ancêtres). Une seule écriture de solde par joueur. */
    let doubleGain = 0;
    if (finished) {
      const stakeNkap = Number(match.stakeNkap ?? 0);
      const protectedByTotem = (seat: number) => effects.some((effect) => effect.activatedBy === seat && effect.preventDoublePenalty);
      // Mode bot : la maison finance la mise des bots, donc aussi leur mise double.
      if (doubled && stakeNkap > 0 && match.mode === "bot") {
        participants.forEach((participant, seat) => {
          if (!participant.bot || seat === finalWinnerIndex || eliminated.has(participant.uid) || protectedByTotem(seat)) return;
          doubleGain += stakeNkap;
          const settled = settlementByUid.get(participant.uid);
          if (settled) { settled.nkapDelta -= stakeNkap; settled.doublePenalty = stakeNkap; }
        });
      }
      realParticipants.forEach((participant, index) => {
        const seat = participants.findIndex((candidate) => candidate.uid === participant.uid);
        if (seat === finalWinnerIndex || eliminated.has(participant.uid) || stakeNkap <= 0) return;
        const settled = settlementByUid.get(participant.uid);
        const loserEconomy = economyFrom(economySnaps[index].data(), now);
        let touched = false;
        const ratio = effects.find((effect) => effect.activatedBy === seat && effect.refundOnLoss)?.refundOnLoss;
        const refund = ratio ? Math.round(stakeNkap * ratio) : 0;
        if (refund > 0) {
          loserEconomy.nkap += refund;
          touched = true;
          ledger(transaction, participant.uid, stableId(participant.uid, "power-refund", matchId), "powerRefund", { nkap: refund }, loserEconomy, now, { matchId });
          if (settled) { settled.nkapDelta += refund; settled.refund = refund; }
        }
        if (doubled) {
          if (protectedByTotem(seat)) {
            if (settled) settled.doubleBlocked = true;
          } else {
            const paid = Math.max(0, Math.min(stakeNkap, loserEconomy.nkap));
            if (paid > 0) {
              loserEconomy.nkap -= paid;
              doubleGain += paid;
              touched = true;
              ledger(transaction, participant.uid, stableId(participant.uid, "double-penalty", matchId), "doublePenalty", { nkap: -paid }, loserEconomy, now, { matchId });
              if (settled) { settled.nkapDelta -= paid; settled.doublePenalty = paid; }
            }
          }
        }
        if (touched) transaction.set(db.doc(`economies/${participant.uid}`), loserEconomy, { merge: false });
      });
      const winnerSettled = settlementByUid.get(participants[finalWinnerIndex].uid);
      if (winnerSettled && doubleGain > 0) { winnerSettled.nkapDelta += doubleGain; winnerSettled.doubleGain = doubleGain; }
    }

    if (finished && !participants[finalWinnerIndex].bot) {
      const winnerUid = participants[finalWinnerIndex].uid;
      const winnerEconomyIndex = realParticipants.findIndex((participant) => participant.uid === winnerUid);
      const winnerEconomy = economyFrom(economySnaps[winnerEconomyIndex].data(), now);
      winnerEconomy.nkap += pot;
      ledger(transaction, winnerUid, stableId(winnerUid, "match-settle", matchId), "settleMatch", { nkap: pot }, winnerEconomy, now, { matchId });
      if (doubleGain > 0) {
        winnerEconomy.nkap += doubleGain;
        ledger(transaction, winnerUid, stableId(winnerUid, "double-win", matchId), "doubleWin", { nkap: doubleGain }, winnerEconomy, now, { matchId });
      }
      transaction.set(db.doc(`economies/${winnerUid}`), winnerEconomy, { merge: false });
      if (match.ranked === true && realParticipants.length > 1) {
        const crownValues = playerSnaps.map((snap) => Number(snap.get("crowns") ?? 1_000));
        const winnerPlayerIndex = realParticipants.findIndex((participant) => participant.uid === winnerUid);
        const opponentAverage = crownValues.filter((_, index) => index !== winnerPlayerIndex).reduce((sum, value) => sum + value, 0) / (crownValues.length - 1);
        const gain = crownWinGain(crownValues[winnerPlayerIndex], opponentAverage);
        const losses = splitCrownLoss(gain, realParticipants.length - 1);
        let lossIndex = 0;
        realParticipants.forEach((participant, index) => {
          const delta = index === winnerPlayerIndex ? gain : -losses[lossIndex++];
          const crownsAfter = Math.max(0, crownValues[index] + delta);
          transaction.set(db.doc(`players/${participant.uid}`), {
            crowns: crownsAfter,
            placementMatchesRemaining: Math.max(0, Number(playerSnaps[index].get("placementMatchesRemaining") ?? 5) - 1),
            updatedAt: now,
          }, { merge: true });
          const settled = settlementByUid.get(participant.uid);
          if (settled) {
            settled.crownsBefore = crownValues[index];
            /* Le plancher à zéro peut absorber une partie de la perte : on
               expose l'écart réellement appliqué, pas le delta théorique. */
            settled.crownsDelta = crownsAfter - crownValues[index];
          }
        });
        (result as Record<string, unknown>).crownGain = gain;
      }
    }

    /* Attaché après les blocs remboursement et couronnes, qui l'alimentent. */
    if (result) (result as Record<string, unknown>).settlement = [...settlementByUid.values()];

    /* Classement (phase 2) : seul un gain de table change le score. Écrit la
       ligne du joueur si ce parcours est son meilleur, et renvoie le score du
       parcours à stocker sur le run (le client en déduit les points gagnés). */
    const leaderboardUpdate = (index: number, progress: { stageIndex: number; status: string }, losses: number) => {
      const runSnap = eventRunSnaps[index];
      const ref = leaderboardRefs[index];
      if (!runSnap?.exists || !ref) return {};
      const version = normalizeEventVersion(runSnap.get("versionSnapshot"));
      if (!version.leaderboard.enabled) return {};
      const completed = progress.status === "completed";
      const stagesWon = completed ? version.stages.length : progress.stageIndex;
      const revivesUsed = Number(runSnap.get("revivesUsed") ?? 0);
      const breakdown = scoreEventRun({ stagesWon, completed, losses, allowedLosses: version.allowedLosses, revivesUsed }, version.leaderboard);
      const uidForEntry = realParticipants[index].uid;
      const candidate: EventLeaderboardEntry = {
        uid: uidForEntry,
        eventId: version.eventId || String(runSnap.get("eventId")),
        runId: runSnap.id,
        score: breakdown.total,
        stagesWon,
        livesLeft: Math.max(0, version.allowedLosses - losses),
        perfect: completed && isPerfectRun({ losses, revivesUsed }),
        completed,
        durationMs: Math.max(0, now - Number(runSnap.get("createdAt") ?? now)),
        reachedAt: now,
        name: String(playerSnaps[index]?.get("name") ?? "Joueur"),
        emoji: String(playerSnaps[index]?.get("emoji") ?? "🎴"),
        cosmetics: displayCosmetics(readPlayerCosmetics(playerSnaps[index]?.get("equippedCosmetics"))),
        updatedAt: now,
      };
      const existing = leaderboardSnaps[index]?.exists ? leaderboardSnaps[index]!.data() as EventLeaderboardEntry : null;
      if (shouldReplaceEntry(existing, candidate)) transaction.set(ref, candidate, { merge: false });
      return { score: breakdown.total, scoreBreakdown: breakdown };
    };

    /* Points de saison (phase 6) : table gagnée → stage.seasonPoints si la saison est en cours. */
    const seasonUpdate = (index: number, stage: { seasonPoints?: number }) => {
      const reads = seasonReads[index];
      const seasonId = seasonIdOf(index);
      if (!reads || !seasonId) return {};
      const [seasonSnap, progressSnap] = reads;
      if (!seasonSnap.exists) return {};
      const gained = seasonPointsFor(normalizeSeason({ ...seasonSnap.data(), id: seasonId }), Number(stage.seasonPoints ?? 0), now);
      if (gained <= 0) return {};
      const uidForSeason = realParticipants[index].uid;
      transaction.set(db.doc(`season_progress/${seasonId}_${uidForSeason}`), {
        seasonId, uid: uidForSeason, points: Number(progressSnap.get("points") ?? 0) + gained, updatedAt: now,
      }, { merge: true });
      return { seasonPointsEarned: Number(eventRunSnaps[index].get("seasonPointsEarned") ?? 0) + gained, lastSeasonPoints: gained };
    };

    const eventOutcomesByUid: Record<string, MatchEventOutcome> = {};
    if (finished && eventRunSnaps.length > 0) {
      const winnerUid = participants[finalWinnerIndex].uid;
      realParticipants.forEach((participant, index) => {
        const eventRunSnap = eventRunSnaps[index];
        const eventRunRef = eventRunRefs[index];
        const eventInventoryRef = eventInventoryRefs[index];
        const eventInventorySnap = eventInventorySnaps[index];
        if (!eventRunSnap?.exists || !eventRunRef || !eventInventoryRef || !eventInventorySnap) return;
        const version = normalizeEventVersion(eventRunSnap.get("versionSnapshot"));
        const stageIndex = Number(eventRunSnap.get("stageIndex") ?? 0);
        const stage = version.stages[stageIndex];
        const totalStages = version.stages.length;
        const allowedLosses = Number(version.allowedLosses ?? 3);
        const losses = Number(eventRunSnap.get("losses") ?? 0);
        const runId = runIdsByUid[participant.uid] ?? eventRunSnap.id;
        const eventId = version.eventId || String(eventRunSnap.get("eventId") ?? "");
        const stageOrder = stage?.order ?? stageIndex + 1;
        const stageTitle = stage?.title ?? `Table ${stageOrder}`;
        const stageRewards = [...(stage?.reward ?? [])];

        // Un joueur PvP ayant déjà abandonné plus tôt dans ce match a déjà reçu sa défaite : ne pas le pénaliser deux fois.
        const alreadySettledOnAbandon = eliminated.has(participant.uid) && eventRunSnap.get("currentMatchId") !== matchId;
        if (alreadySettledOnAbandon) {
          eventOutcomesByUid[participant.uid] = {
            eventId,
            eventTitle: version.title,
            runId,
            mode: version.mode,
            won: false,
            kind: String(eventRunSnap.get("status")) === "eliminated" ? "eliminated" : "life_lost",
            stageIndex,
            stageOrder,
            stageTitle,
            totalStages,
            losses,
            allowedLosses,
            rewards: [],
            stageRewards,
            grandPrizeWon: false,
          };
          return;
        }

        if (participant.uid !== winnerUid) {
          const progress = resolveEventProgress({ mode: version.mode, won: false, stageIndex, stageCount: totalStages, losses, allowedLosses });
          transaction.update(eventRunRef, {
            losses: progress.losses,
            status: progress.status,
            currentMatchId: null,
            matchmaking: null,
            // Début de la fenêtre « sauver une vie » (phase 4).
            ...(progress.status === "eliminated" ? { eliminatedAt: now } : {}),
            updatedAt: now,
          });
          eventOutcomesByUid[participant.uid] = {
            eventId,
            eventTitle: version.title,
            runId,
            mode: version.mode,
            won: false,
            kind: progress.status === "eliminated" ? "eliminated" : "life_lost",
            stageIndex,
            stageOrder,
            stageTitle,
            totalStages,
            losses: progress.losses,
            allowedLosses,
            rewards: [],
            stageRewards,
            grandPrizeWon: false,
          };
          return;
        }

        if (!stage) return;
        const isFinal = stageIndex >= totalStages - 1;
        const progress = resolveEventProgress({ mode: version.mode, won: true, stageIndex, stageCount: totalStages, losses, allowedLosses });
        const claimed = [...(eventRunSnap.get("claimedRewardKeys") ?? [])] as string[];
        const stageKey = `stage:${stage.id}`;
        const rewards = (!stage.rewardRepeatable && claimed.includes(stageKey)) ? [] : [...stage.reward];
        if (!claimed.includes(stageKey)) claimed.push(stageKey);
        if (isFinal && !claimed.includes("final")) { rewards.push(...version.finalReward); claimed.push("final"); }
        /* Parcours parfait (phase 4) : aucune vie perdue ni rachetée. */
        const perfect = isFinal && isPerfectRun({ losses, revivesUsed: Number(eventRunSnap.get("revivesUsed") ?? 0) });
        if (perfect && !claimed.includes("perfect")) {
          rewards.push(...version.perfectRun.reward);
          claimed.push("perfect");
        }
        const beforeRewards = economyFrom(economySnaps[index].data(), now);
        beforeRewards.nkap += pot;
        let nextEconomy = beforeRewards;
        let nextInventory = eventInventorySnap.data() ?? {};
        for (const reward of rewards) ({ economy: nextEconomy, inventory: nextInventory } = applyReward(nextEconomy, nextInventory, reward, now));
        const lbUpdate = leaderboardUpdate(index, progress, losses) as { score?: number; scoreBreakdown?: unknown };
        const sUpdate = seasonUpdate(index, stage as { seasonPoints?: number }) as { seasonPointsEarned?: number; lastSeasonPoints?: number };
        const previousScore = Number(eventRunSnap.get("score") ?? 0);
        const pointsGained = lbUpdate.score !== undefined ? Math.max(0, Number(lbUpdate.score) - previousScore) : 0;
        const seasonPoints = Number(sUpdate.lastSeasonPoints ?? 0);
        transaction.set(db.doc(`economies/${participant.uid}`), nextEconomy, { merge: false });
        transaction.set(eventInventoryRef, { ...nextInventory, updatedAt: now }, { merge: false });
        transaction.update(eventRunRef, {
          stageIndex: progress.stageIndex,
          status: progress.status,
          claimedRewardKeys: claimed,
          currentMatchId: null,
          matchmaking: null,
          completedAt: isFinal ? now : null,
          ...(perfect ? { perfect: true } : {}),
          ...lbUpdate,
          ...sUpdate,
          updatedAt: now,
        });
        ledger(transaction, participant.uid, stableId(participant.uid, "event-reward", runId, stageKey), "settleEventStage", {
          nkap: nextEconomy.nkap - beforeRewards.nkap,
          cauris: nextEconomy.cauris - beforeRewards.cauris,
        }, nextEconomy, now, { eventRunId: runId, stageIndex, rewards });
        eventOutcomesByUid[participant.uid] = {
          eventId,
          eventTitle: version.title,
          runId,
          mode: version.mode,
          won: true,
          kind: isFinal ? "completed" : "advance",
          stageIndex,
          stageOrder,
          stageTitle,
          totalStages,
          losses,
          allowedLosses,
          rewards,
          stageRewards,
          grandPrizeWon: isFinal,
          ...(perfect ? { perfect: true } : {}),
          ...(pointsGained > 0 ? { pointsGained } : {}),
          ...(seasonPoints > 0 ? { seasonPoints } : {}),
        };
      });
    }

    if (result && Object.keys(eventOutcomesByUid).length > 0) {
      (result as Record<string, unknown>).eventOutcomes = eventOutcomesByUid;
    }

    if (finished) {
      const winnerUid = participants[finalWinnerIndex].uid;
      realParticipants.forEach((participant) => {
        const won = participant.uid === winnerUid;
        const gain = won ? pot : 0;
        const evOutcome = eventOutcomesByUid[participant.uid];
        transaction.create(db.doc(`users/${participant.uid}/matches/${matchId}`), {
          id: matchId, mode: match.mode, stake: Number(match.stakeNkap ?? 0), gain,
          won, winnerName: participants[finalWinnerIndex].name, playersCount: participants.length,
          resultType: "lastTrick", doubles: doubled, roomId: match.roomId ?? null,
          ...(evOutcome ? {
            eventTitle: evOutcome.eventTitle,
            stageTitle: evOutcome.stageTitle,
            eventWonPrize: evOutcome.won && evOutcome.rewards.length > 0,
            eventGrandPrize: evOutcome.grandPrizeWon,
            eventRewards: evOutcome.rewards,
          } : {}),
          createdAt: now,
        });
      });
    }

    // Fin de manche en salle : la salle redevient re-jouable (revanche via le
    // flux lobby standard : setRoomReady → startGame → startMatch).
    if (finished && roomRef && roomSnap?.exists) {
      resetRoomAfterMatch(transaction, roomRef, roomSnap.data() as Record<string, unknown>, now, eliminated);
    }

    participants.forEach((participant, index) => transaction.set(privateRefs[index], { uid: participant.uid, hand: hands.get(participant.uid) ?? [], updatedAt: now }, { merge: true }));
    actions.forEach((action, index) => transaction.create(db.doc(`matches/${matchId}/actions/${stableId(opts.actionSeed, String(index)).slice(0, 32)}`), { ...action, createdAt: now + index }));
    // Pénalité de timer différée (Cri du Chef…) : consommée au début du tour
    // du prochain joueur — parité avec LocalGameSync.startTurnSeconds. À faire
    // AVANT la persistance du runtime pour que la consommation soit durable.
    const nextTurnSeconds = runtime.consumeTimerPenalty(turnIndex, matchTurnSeconds(match), 3);
    // Persistance de l'état moteur des pouvoirs (effets restants, restrictions
    // consommées, pénalités, pouvoirs bot utilisés et pioche éventuelle).
    persistEngineState(transaction, matchId, { ...engine, deck, effects: finished ? [] : effects, runtime: runtime.toJSON(), usedPowers, powerHistory }, now);
    let missedTurns: Record<string, number> | undefined;
    if (opts.missedTurnsDelta) {
      missedTurns = { ...((match.missedTurns as Record<string, number> | undefined) ?? {}) };
      for (const [player, delta] of Object.entries(opts.missedTurnsDelta)) {
        missedTurns[player] = Number(missedTurns[player] ?? 0) + delta;
      }
    }
    // Budget d'animation du batch : le temps que les clients rejouent les
    // coups, le décompte affiché (clampé à turnSeconds) reste plein.
    // Un pouvoir encore en cours d'animation retarde d'autant le replay de ces coups chez les autres.
    const powerAnimLeft = Math.max(0, Number(match.powerAnimUntil ?? 0) - now);
    const botThinkMaxMs = Math.max(
      GAME_CONFIG.anim.replayBotThinkMax,
      (Number(match.rules?.botThinkDelayMs ?? GAME_CONFIG.anim.replayBotThinkMin) || GAME_CONFIG.anim.replayBotThinkMin) + 350,
    );
    const playAnimMs = botThinkMaxMs + GAME_CONFIG.anim.dropFlight + GAME_CONFIG.anim.landSettle + GAME_CONFIG.anim.botAfterPlay;
    const animBudget = powerAnimLeft + botPowerAnimMs + actions.length * playAnimMs + completedTricks * TRICK_PAUSE_MS;
    const update = {
      turnIndex, leaderIndex, trickNumber, trickPlays, deposits, handCounts, potNkap: pot, series,
      ...(turnDirection !== undefined ? { turnDirection } : {}),
      eliminatedUids: [...eliminated],
      // Entre deux manches, l'échéance reste réelle : elle lance la manche suivante.
      turnId: nextTurnId, turnStartedAt: now, actionDeadlineAt: finished || roundFinished
        ? now + SERVER_DELIVERY_MARGIN_MS + animBudget + nextTurnSeconds * 1_000
        : turnDeadline(match.rules, now + SERVER_DELIVERY_MARGIN_MS + animBudget + nextTurnSeconds * 1_000),
      status: finished ? "settled" : roundFinished ? "between_rounds" : "playing", result,
      recentActions: actions.map((action, index) => ({ ...action, playId: stableId(opts.actionSeed, String(index)).slice(0, 32) })),
      ...(botPowerActivations.length > 0 ? { recentPowerActivations: botPowerActivations } : {}),
      // Budget du pouvoir compté une fois (ci-dessus) : ne pas le recompter au coup suivant.
      powerAnimUntil: 0,
      ...(missedTurns ? { missedTurns } : {}),
      settlementId: finished ? stableId("settlement", matchId) : null, updatedAt: now,
    };
    transaction.update(matchRef, update);
    const ownPrivateIndex = participants.findIndex((participant) => participant.uid === uid);
    return publicState(
      matchId,
      { ...match, ...update },
      hands.get(uid) ?? [],
      ownPrivateIndex >= 0 ? privateSnaps[ownPrivateIndex].get("equippedPowers") ?? [] : [],
      ownPrivateIndex >= 0 ? privateSnaps[ownPrivateIndex].get("temporaryPowers") ?? [] : [],
    );
}

export async function reconnectMatchHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  requiredString(data, "idempotencyKey", 160);
  const matchId = requiredString(data, "matchId", 96);
  const [matchSnap, privateSnap] = await Promise.all([db.doc(`matches/${matchId}`).get(), db.doc(`matches/${matchId}/private/${uid}`).get()]);
  if (!matchSnap.exists || !privateSnap.exists || !(matchSnap.get("participantUids") ?? []).includes(uid)) throw new HttpsError("not-found", "MATCH_NOT_FOUND");
  return publicState(matchId, matchSnap.data() ?? {}, privateSnap.get("hand") ?? [], privateSnap.get("equippedPowers") ?? [], privateSnap.get("temporaryPowers") ?? []);
}

/** Nouvelle distribution dans la même table : ni nouvelle mise, ni nouvelle énergie. */
export async function advanceMatchRound(transaction: Transaction, now: number, matchId: string, match: MatchDocument) {
  if (match.status !== "between_rounds") return;
  const series = match.series;
  if (!series || series.round >= series.total) return;
  const engine = await loadEngineState(transaction, matchId);
  const deck = secureDeck();
  const eliminated = new Set(match.eliminatedUids ?? []);
  const active = match.participants.filter((participant) => !eliminated.has(participant.uid));
  const hands = new Map(active.map((participant) => [participant.uid, deck.splice(0, GAME_CONFIG.cardsPerPlayer)]));
  const previousWinner = match.participants.findIndex((participant) => participant.uid === series.winners.at(-1));
  let leaderIndex = (previousWinner + 1) % match.participants.length;
  // Un humain ouvre ; les bots suivants sont enchaînés par performGameAction.
  while (eliminated.has(match.participants[leaderIndex].uid) || match.participants[leaderIndex].bot) leaderIndex = (leaderIndex + 1) % match.participants.length;
  const update = {
    status: "playing", series: { ...series, round: series.round + 1 },
    leaderIndex, turnIndex: leaderIndex, turnDirection: 1, trickNumber: 0, trickPlays: [], deposits: {},
    handCounts: Object.fromEntries(match.participants.map((participant) => [participant.uid, hands.get(participant.uid)?.length ?? 0])),
    turnId: stableId(matchId, "round", String(series.round + 1)).slice(0, 24),
    turnStartedAt: now,
    actionDeadlineAt: turnDeadline(match.rules, now + SERVER_DELIVERY_MARGIN_MS + dealBudgetMs(active.length, match.rules) + matchTurnSeconds(match) * 1000),
    recentActions: [], recentPowerActivations: [], result: null, updatedAt: now,
  };
  transaction.update(db.doc(`matches/${matchId}`), update);
  for (const participant of match.participants) transaction.set(db.doc(`matches/${matchId}/private/${participant.uid}`), { hand: hands.get(participant.uid) ?? [], temporaryPowers: [], round: series.round + 1, updatedAt: now }, { merge: true });
  // Nouvelle manche : protections, restrictions et mémoire des pouvoirs joués (Écho) repartent de zéro.
  persistEngineState(transaction, matchId, { ...engine, deck: deck as EngineCard[], effects: [], runtime: {}, powerHistory: [] }, now);
}

export async function advanceMatchRoundHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const matchId = requiredString(data, "matchId", 96);
  const round = integer(data, "round", 1, 20);
  return runIdempotent(uid, "advanceMatchRound", data.idempotencyKey, async (transaction, now) => {
    const snap = await transaction.get(db.doc(`matches/${matchId}`));
    if (!snap.exists || !(snap.get("participantUids") ?? []).includes(uid)) throw new HttpsError("not-found", "MATCH_NOT_FOUND");
    const match = snap.data() as MatchDocument;
    if ((match.eliminatedUids ?? []).includes(uid)) throw new HttpsError("permission-denied", "PLAYER_ELIMINATED");
    if (match.series?.round === round) await advanceMatchRound(transaction, now, matchId, match);
    return { matchId };
  });
}

export async function abandonMatchHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const matchId = requiredString(data, "matchId", 96);
  return runIdempotent(uid, "abandonMatch", data.idempotencyKey, async (transaction, now) => {
    const matchRef = db.doc(`matches/${matchId}`);
    const matchSnap = await transaction.get(matchRef);
    if (!matchSnap.exists || !(matchSnap.get("participantUids") ?? []).includes(uid)) throw new HttpsError("not-found", "MATCH_NOT_FOUND");
    if (!["playing", "between_rounds"].includes(String(matchSnap.get("status")))) return { matchId, status: matchSnap.get("status") };
    const match = matchSnap.data() as MatchDocument;
    const participants = match.participants as MatchParticipant[];
    const alreadyEliminated = new Set<string>(match.eliminatedUids ?? []);
    if (alreadyEliminated.has(uid)) return { matchId, status: "playing", eliminated: true };

    const eventRunIds = (matchSnap.get("eventRunIds") ?? {}) as Record<string, string>;
    const eventRunId = eventRunIds[uid] ?? matchSnap.get("eventRunId");
    const isEvent = matchSnap.get("mode") === "event";
    const realParticipantCount = participants.filter((participant) => !participant.bot).length;
    const applyQuitterEventLoss = (runRef: DocumentReference | null, runSnap: DocumentSnapshot | null) => {
      if (!runRef || !runSnap?.exists) return;
      const losses = Number(runSnap.get("losses") ?? 0) + 1;
      const maxLosses = Number(runSnap.get("versionSnapshot.allowedLosses") ?? 3);
      // PvP : le run doit rester « matchmaking » pour être accepté dans la
      // file de l'étape suivante (startMatch filtre sur ce statut).
      const playable = runSnap.get("versionSnapshot.mode") === "pvp" ? "matchmaking" : "active";
      const eliminatedNow = losses >= maxLosses;
      transaction.update(runRef, {
        losses,
        status: eliminatedNow ? "eliminated" : playable,
        currentMatchId: null,
        matchmaking: null,
        ...(eliminatedNow ? { eliminatedAt: now } : {}),
        updatedAt: now,
      });
    };

    if (match.mode === "bot" || (isEvent && realParticipantCount <= 1)) {
      let runRef: DocumentReference | null = null;
      let runSnap: DocumentSnapshot | null = null;
      if (eventRunId) {
        runRef = db.doc(`event_runs/${eventRunId}`);
        runSnap = await transaction.get(runRef);
      }
      transaction.update(matchRef, { status: "forfeit", forfeitedBy: uid, forfeitedAt: now, updatedAt: now });
      applyQuitterEventLoss(runRef, runSnap);
      return { matchId, status: "forfeit", eliminated: true };
    }

    const eliminated = new Set(alreadyEliminated).add(uid);
    const activeParticipants = participants.filter((participant) => !eliminated.has(participant.uid));
    if (activeParticipants.length === 0) throw new HttpsError("failed-precondition", "MATCH_HAS_NO_ACTIVE_PLAYER");
    const filteredTrickPlays = (match.trickPlays ?? []).filter((play) => play.uid !== uid);
    const quitterSeat = participants.findIndex((participant) => participant.uid === uid);
    const roomId = typeof match.roomId === "string" && match.roomId ? match.roomId : null;

    const removeQuitterFromRoom = (roomSnap: DocumentSnapshot | null) => {
      if (!roomId || !roomSnap?.exists) return;
      const roomRef = db.doc(`rooms/${roomId}`);
      const room = roomSnap.data() as Record<string, unknown>;
      const players = (Array.isArray(room.players) ? room.players : []) as Array<Record<string, unknown> & { uid: string }>;
      const remainingPlayers = players.filter((player) => player.uid !== uid);
      const previousHostId = String(room.hostId ?? "");
      const hostId = remainingPlayers.some((player) => player.uid === previousHostId) ? previousHostId : remainingPlayers[0]?.uid;
      transaction.update(roomRef, {
        hostId,
        players: remainingPlayers,
        playerUids: remainingPlayers.map((player) => player.uid),
        updatedAt: now,
      });
      transaction.delete(db.doc(`room_consents/${roomId}_${uid}`));
    };

    if (activeParticipants.length === 1) {
      const winner = activeParticipants[0];
      const winnerSeat = participants.findIndex((participant) => participant.uid === winner.uid);
      const state = await performGameAction(transaction, now, matchId, {
        ...match,
        eliminatedUids: [...eliminated],
        trickPlays: filteredTrickPlays,
        turnIndex: winnerSeat,
        leaderIndex: winnerSeat,
      }, {
        actorUid: winner.uid,
        requestedCardId: null,
        pick: "lowest",
        automatic: true,
        actionSeed: stableId(matchId, "abandon", uid, String(now)),
      });
      return { matchId, status: "settled", eliminated: true, winnerUid: winner.uid, state };
    }

    const remainingTrickComplete = activeParticipants.every((participant) => filteredTrickPlays.some((play) => play.uid === participant.uid));
    if (remainingTrickComplete) {
      const quitterRunRef = isEvent && typeof eventRunId === "string" ? db.doc(`event_runs/${eventRunId}`) : null;
      const [roomSnap, quitterRunSnap] = await Promise.all([
        roomId ? transaction.get(db.doc(`rooms/${roomId}`)) : Promise.resolve(null),
        quitterRunRef ? transaction.get(quitterRunRef) : Promise.resolve(null),
      ]);
      const actor = activeParticipants[0];
      const state = await performGameAction(transaction, now, matchId, {
        ...match,
        eliminatedUids: [...eliminated],
        trickPlays: filteredTrickPlays,
      }, {
        actorUid: actor.uid,
        requestedCardId: null,
        pick: "lowest",
        automatic: true,
        actionSeed: stableId(matchId, "abandon-trick", uid, String(now)),
        skipInitialPlay: true,
      });
      if (state.match.status === "playing") {
        removeQuitterFromRoom(roomSnap);
        applyQuitterEventLoss(quitterRunRef, quitterRunSnap);
      } else if (state.match.status === "between_rounds") {
        applyQuitterEventLoss(quitterRunRef, quitterRunSnap);
      }
      return {
        matchId,
        status: state.match.status,
        eliminated: true,
        remainingPlayers: activeParticipants.length,
        state,
      };
    }

    const currentTurnSeat = Number(match.turnIndex);
    const currentTurnEliminated = currentTurnSeat === quitterSeat || eliminated.has(participants[currentTurnSeat]?.uid);
    const nextTurnSeat = currentTurnEliminated
      ? nextTrickSeat(currentTurnSeat, participants.length, match.turnDirection, (seat) => {
        const { uid: candidate } = participants[seat];
        return !eliminated.has(candidate) && !filteredTrickPlays.some((play) => play.uid === candidate);
      })
      : currentTurnSeat;

    const quitterRunRef = isEvent && typeof eventRunId === "string" ? db.doc(`event_runs/${eventRunId}`) : null;
    const [roomSnap, quitterRunSnap] = await Promise.all([
      roomId ? transaction.get(db.doc(`rooms/${roomId}`)) : Promise.resolve(null),
      quitterRunRef ? transaction.get(quitterRunRef) : Promise.resolve(null),
    ]);
    if (roomSnap) removeQuitterFromRoom(roomSnap);
    applyQuitterEventLoss(quitterRunRef, quitterRunSnap);

    const nextTurnId = stableId(matchId, "turn", "abandon", uid, String(now)).slice(0, 24);
    const handCounts = { ...((match.handCounts as Record<string, number> | undefined) ?? {}), [uid]: 0 };
    transaction.set(db.doc(`matches/${matchId}/private/${uid}`), { uid, hand: [], updatedAt: now }, { merge: true });
    transaction.update(matchRef, {
      eliminatedUids: [...eliminated],
      trickPlays: filteredTrickPlays,
      handCounts,
      turnIndex: nextTurnSeat,
      leaderIndex: Number(match.leaderIndex) === quitterSeat ? nextTurnSeat : Number(match.leaderIndex),
      turnId: nextTurnId,
      turnStartedAt: currentTurnEliminated ? now : match.turnStartedAt,
      actionDeadlineAt: currentTurnEliminated ? turnDeadline(match.rules, now + matchTurnSeconds(match) * 1_000) : match.actionDeadlineAt,
      forfeitedBy: [...((match.forfeitedBy as string[] | undefined) ?? []), uid],
      forfeitedAt: now,
      updatedAt: now,
    });
    return { matchId, status: "playing", eliminated: true, remainingPlayers: activeParticipants.length };
  });
}
