/* Chemin d'activation COMMUN à tous les syncs (local, serveur, Académie, bac à sable) :
   Écho → Silence → interception (bouclier, masque, miroir ; par joueur pour les effets de groupe)
   → interprétation → application. Chaque sync garde ses vérifications (équipement, usage unique,
   canActivatePower), construit son activation et ses mains révélées à partir du résultat.

   Les protections consommées sont retirées via `adapter.takeEffect` : la liste `effects` reçue
   n'est jamais mutée ici. */

import type { ActivePowerEffect, Card, PowerCardId } from "../../types/game";
import type { PowerStateAdapter } from "./adapter";
import { applyResolvedOps } from "./apply";
import { findBlockingEffect } from "./blocking";
import { isBluff } from "./bluff";
import { checkConditions } from "./conditions";
import { interpretPowerScript, type ResolvedOp } from "./interpret";
import { resolvePlayerRef } from "./targets";
import type { PlayerRef, PowerOp, PowerResolved, PowerRunContext, PowerScript } from "./types";

/** Pouvoir effectivement joué pendant la manche (mémoire de l'Écho du Tam-tam). */
export interface PowerHistoryEntry {
  cardId: PowerCardId;
  seat: number;
}

/** Nombre d'activations gardées en mémoire par manche. */
export const POWER_HISTORY_LIMIT = 8;

export function pushPowerHistory(history: PowerHistoryEntry[] | undefined, entry: PowerHistoryEntry | undefined): PowerHistoryEntry[] {
  const list = history ?? [];
  return entry ? [...list, entry].slice(-POWER_HISTORY_LIMIT) : list;
}

export interface PowerActivationInput {
  cardId: PowerCardId;
  /** Script de la carte jouée (catalogue, ou instantané figé de la partie). */
  script: PowerScript;
  ctx: PowerRunContext;
  /** Effets actifs avant l'activation (lecture seule). */
  effects: ActivePowerEffect[];
  adapter: PowerStateAdapter;
  trickNo: number;
  /** Pouvoirs joués depuis le début de la manche (Écho). */
  history?: PowerHistoryEntry[];
  /** Script d'une autre carte (Écho) : instantané de la partie d'abord, sinon catalogue. */
  scriptOf?(cardId: PowerCardId): PowerScript | undefined;
}

export interface PowerActivationOutcome {
  /** Script réellement joué (celui de la carte copiée pour un Écho). */
  script: PowerScript;
  targets: number[];
  echoOfCardId?: PowerCardId;
  /** Protection qui a contré toute l'activation. */
  blockedBy?: ActivePowerEffect;
  /** "shield" : protection de la cible ; "counter" : Silence du Sorcier ; "reflect" : Miroir du Marabout. */
  blockMode?: "shield" | "counter" | "reflect";
  /** Masque contre une révélation d'une seule cible : rien n'est appliqué, fausse main. */
  bluffedBy?: ActivePowerEffect;
  /** Effet de groupe : joueurs trompés par leur masque (fausse main à leur révélation). */
  bluffedSeats: number[];
  resolved?: PowerResolved;
  /** Ops appliquées (pour un renvoi : celles subies par le lanceur). */
  plan: ResolvedOp[];
  /** Carte consommée ? (contrée = oui ; sans effet concret = non) */
  used: boolean;
  /** Pourquoi rien ne s'est passé (Écho sans pouvoir à copier…). */
  noEffectReason?: string;
  /** Joueurs dont la main est montrée au lanceur (vraie main, ou fausse pour un joueur trompé). */
  revealSeats: number[];
  /** À ajouter à la mémoire de la manche (activation réussie, non secrète). */
  historyEntry?: PowerHistoryEntry;
}

const scriptOps = (script: PowerScript): PowerOp[] => script.steps.flatMap((step) => step.ops ?? []);

export function hasPowerOp(script: PowerScript, op: PowerOp["op"]): boolean {
  return scriptOps(script).some((candidate) => candidate.op === op);
}

/** Références de joueur d'une op (zones comprises). */
function opPlayerRefs(op: PowerOp): PlayerRef[] {
  switch (op.op) {
    case "moveCards": {
      const refs: PlayerRef[] = [];
      if (op.from.zone === "hand" || op.from.zone === "deposit") refs.push(op.from.player);
      if (op.to.zone === "hand" || op.to.zone === "deposit") refs.push(op.to.player);
      return refs;
    }
    case "exchangeCards": return [op.left, op.right];
    case "revealHand":
    case "highlightCard":
    case "blockNextLegalCard":
    case "restrictNextPlay":
    case "timerFreeze":
    case "timerDelta":
    case "boostNextCard":
    case "grantShield":
    case "refundOnLoss":
    case "preventDoublePenalty":
      return [op.player];
    default:
      return [];
  }
}

/** Autres joueurs que le lanceur touchés par le script. */
function affectedSeats(script: PowerScript, ctx: PowerRunContext): number[] {
  const refCtx = { activatedBy: ctx.activatedBy, targets: ctx.targets, playerCount: ctx.state.players.length };
  const seats = new Set<number>();
  for (const op of scriptOps(script)) {
    for (const ref of opPlayerRefs(op)) {
      for (const seat of resolvePlayerRef(ref, refCtx)) if (seat !== ctx.activatedBy) seats.add(seat);
    }
  }
  return [...seats].sort((a, b) => a - b);
}

/**
 * Part d'une attaque qu'un Miroir du Marabout peut renvoyer : temps retiré, carte imposée ou verrouillée, carte scellée.
 * Renvoyée telle quelle, elle vise le lanceur d'origine (« target » du script miroir). null = rien à renvoyer.
 */
export function reflectScript(script: PowerScript): PowerScript | null {
  const steps = script.steps.flatMap((step) => {
    const ops = (step.ops ?? []).flatMap((op): PowerOp[] => {
      if (op.op === "timerDelta" && op.player !== "self" && op.seconds < 0) return [{ ...op, player: "target" }];
      if (op.op === "restrictNextPlay" && op.player !== "self") return [{ ...op, player: "target" }];
      if (op.op === "blockNextLegalCard" && op.player !== "self") return [{ ...op, player: "target" }];
      return [];
    });
    return ops.length > 0 ? [{ ops }] : [];
  });
  if (steps.length === 0) return null;
  return { id: script.id, target: { count: "one", chooser: "engine" }, steps };
}

/** Cibles d'un pouvoir rejoué par un Écho : son lanceur d'origine s'il visait quelqu'un, tous les adversaires s'il les visait tous. */
function echoTargets(script: PowerScript, originalSeat: number, activatedBy: number, playerCount: number): number[] {
  switch (script.target.count) {
    case "none": return [];
    case "all_opponents": return Array.from({ length: playerCount }, (_, seat) => seat).filter((seat) => seat !== activatedBy);
    default: return [originalSeat];
  }
}

/** Pouvoir que l'Écho rejoue : le dernier joué par un adversaire pendant la manche, s'il peut se répéter. */
export function resolveEcho(
  history: PowerHistoryEntry[] | undefined,
  activatedBy: number,
  playerCount: number,
  scriptOf: ((cardId: PowerCardId) => PowerScript | undefined) | undefined,
): { script: PowerScript; targets: number[]; cardId: PowerCardId } | { reason: string } {
  const entry = [...(history ?? [])].reverse().find((candidate) => candidate.seat !== activatedBy);
  if (!entry) return { reason: "Aucun pouvoir adverse à faire résonner." };
  const script = scriptOf?.(entry.cardId);
  if (!script) return { reason: "Ce pouvoir ne peut pas résonner." };
  if (hasPowerOp(script, "echoLastPower")) return { reason: "Un écho ne se répète pas." };
  if (script.secret || hasPowerOp(script, "drawPowerCards")) return { reason: "Ce pouvoir ne peut pas résonner." };
  if (script.steps.some((step) => step.choice)) return { reason: "Ce pouvoir demande un choix : il ne résonne pas." };
  return { script, targets: echoTargets(script, entry.seat, activatedBy, playerCount), cardId: entry.cardId };
}

/**
 * Mains montrées au lanceur après l'activation : vraie main (état APRÈS application) ou fausse main pour un joueur
 * trompé par son masque. `revealedHand` = la première (compatibilité), `revealedHandsBySeat` = toutes.
 */
export function revealedHandsOf(
  outcome: PowerActivationOutcome,
  handOf: (seat: number) => Card[],
  fakeHandOf: (seat: number) => Card[],
): { revealedHand?: Card[]; revealedHandsBySeat?: Record<string, Card[]> } {
  if (outcome.blockedBy || outcome.revealSeats.length === 0) return {};
  const bySeat: Record<string, Card[]> = {};
  for (const seat of outcome.revealSeats) {
    const fake = Boolean(outcome.bluffedBy) || outcome.bluffedSeats.includes(seat);
    bySeat[String(seat)] = (fake ? fakeHandOf(seat) : handOf(seat)).map((card) => ({ ...card }));
  }
  return { revealedHand: bySeat[String(outcome.revealSeats[0])], revealedHandsBySeat: bySeat };
}

export function runPowerActivation(input: PowerActivationInput): PowerActivationOutcome {
  const { cardId, ctx, adapter, trickNo } = input;
  const activatedBy = ctx.activatedBy;
  let script = input.script;
  let targets = ctx.targets;
  let echoOfCardId: PowerCardId | undefined;
  const base = () => ({ script, targets, echoOfCardId, bluffedSeats: [] as number[], plan: [] as ResolvedOp[], revealSeats: [] as number[] });
  const take = (effect: ActivePowerEffect) => adapter.takeEffect((candidate) => candidate === effect);

  // 1. Écho : le script copié remplace celui de la carte (sans pouvoir à copier : carte non consommée).
  if (hasPowerOp(script, "echoLastPower")) {
    const echo = resolveEcho(input.history, activatedBy, ctx.state.players.length, input.scriptOf);
    if ("reason" in echo) return { ...base(), used: false, noEffectReason: echo.reason };
    script = echo.script;
    targets = echo.targets;
    echoOfCardId = echo.cardId;
    const refusal = checkConditions(script.conditions, { ...ctx, targets });
    if (refusal) return { ...base(), used: false, noEffectReason: refusal };
  }
  const runCtx: PowerRunContext = { ...ctx, targets };
  const history = script.secret ? undefined : { cardId: echoOfCardId ?? cardId, seat: activatedBy };

  // 2. Silence du Sorcier d'un autre joueur : la carte est contrée, quelle qu'elle soit.
  // Une activation secrète (Masque du Bluffeur) reste invisible : le silence ne la voit pas.
  const counter = script.secret ? undefined : input.effects.find((effect) => effect.counterNext && effect.activatedBy !== activatedBy);
  if (counter) {
    take(counter);
    return { ...base(), blockedBy: counter, blockMode: "counter", used: true };
  }

  // 3a. Une seule cible : sa protection contre toute l'activation (masque → fausse main, miroir → renvoi).
  if (targets.length === 1) {
    const blocker = findBlockingEffect(script, targets[0], input.effects);
    if (blocker) {
      take(blocker);
      if (isBluff(blocker, script)) {
        // Rien n'est appliqué : aucune carte de la cible ne doit transiter (échange avant lecture, Mvet du Conteur).
        const resolved: PowerResolved = { targetSeats: [...targets], impact: true };
        return { ...base(), bluffedBy: blocker, resolved, used: true, revealSeats: [targets[0]], historyEntry: history };
      }
      const mirrored = blocker.reflect ? reflectScript(script) : null;
      if (mirrored) {
        const reflectCtx: PowerRunContext = { ...runCtx, activatedBy: targets[0], targets: [activatedBy], choices: undefined, excludedSeats: undefined };
        const outcome = interpretPowerScript(mirrored, reflectCtx);
        if (outcome.resolved.impact) applyResolvedOps(outcome.plan, { cardId, activatedBy: targets[0], trickNo }, adapter);
        return { ...base(), blockedBy: blocker, blockMode: "reflect", resolved: outcome.resolved, plan: outcome.plan, used: true };
      }
      return { ...base(), blockedBy: blocker, blockMode: "shield", used: true };
    }
  }

  // 3b. Effet de groupe : chaque joueur touché oppose sa propre protection (il est épargné, le reste s'applique).
  const protectedSeats: number[] = [];
  const bluffedSeats: number[] = [];
  let firstBlocker: ActivePowerEffect | undefined;
  if (targets.length !== 1) {
    let remaining = input.effects;
    for (const seat of affectedSeats(script, runCtx)) {
      const blocker = findBlockingEffect(script, seat, remaining);
      if (!blocker) continue;
      take(blocker);
      remaining = remaining.filter((effect) => effect !== blocker);
      firstBlocker ??= blocker;
      if (isBluff(blocker, script)) bluffedSeats.push(seat);
      else protectedSeats.push(seat);
    }
  }

  // 4. Interprétation (joueurs épargnés exclus) puis application.
  const outcome = interpretPowerScript(script, { ...runCtx, excludedSeats: [...protectedSeats, ...bluffedSeats] });
  const resolved: PowerResolved = {
    ...outcome.resolved,
    targetSeats: targets.filter((seat) => !protectedSeats.includes(seat)),
    ...(protectedSeats.length > 0 ? { protectedSeats } : {}),
  };
  if (!outcome.resolved.impact && bluffedSeats.length === 0) {
    // Tous les joueurs visés étaient protégés : la carte est contrée (consommée), comme contre une cible unique.
    if (firstBlocker) return { ...base(), blockedBy: firstBlocker, blockMode: "shield", resolved, used: true };
    const noEffectReason = hasPowerOp(script, "drawPowerCards") ? "Pas assez de pouvoirs disponibles pour ce tirage." : undefined;
    return { ...base(), resolved, plan: outcome.plan, used: false, ...(noEffectReason ? { noEffectReason } : {}) };
  }
  if (outcome.resolved.impact) applyResolvedOps(outcome.plan, { cardId, activatedBy, trickNo }, adapter);
  // Un masque n'intercepte qu'une révélation : chaque joueur trompé a donc sa (fausse) main montrée.
  const revealSeats = [...outcome.plan.flatMap((op) => (op.op === "revealHand" ? [op.seat] : [])), ...bluffedSeats];
  return {
    ...base(),
    bluffedSeats,
    resolved,
    plan: outcome.plan,
    used: true,
    revealSeats: [...new Set(revealSeats)],
    historyEntry: history,
  };
}
