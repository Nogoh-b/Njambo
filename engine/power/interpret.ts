/* Interpréteur PUR d'un PowerScript : résout les ops abstraites en un plan
   d'opérations concrètes (seats + index de cartes) sans RIEN muter.

   `resolved.impact === false` ⇒ aucun effet concret : la carte ne doit PAS
   être consommée (ex. Marché de Nuit sans meilleure carte en pioche). */

import type {
  CardSelector,
  PlayerRef,
  PowerResolved,
  PowerRunContext,
  PowerScript,
  PowerScriptTag,
} from "./types";
import { resolvePlayerRef as resolveRefSeats } from "./targets";
import { recommendationReason, selectInDeck, selectInHand, selectManyInHand } from "./selectors";
import { legalCards } from "../rules";
import type { PowerCardId, TurnDirection } from "../../types/game";
import { drawPowerCards } from "./draw";

/** Opération concrète, prête à être appliquée par un PowerStateAdapter. */
export type ResolvedOp =
  /** Échange main↔pioche : hand[handIdx] part au fond de la pioche,
   *  deck[deckIdx] la remplace. */
  | { op: "swapHandDeck"; seat: number; handIdx: number; deckIdx: number }
  | { op: "swapPlayerCards"; leftSeat: number; rightSeat: number; leftIndexes: number[]; rightIndexes: number[] }
  /** Affichage seul — aucune mutation, mais compte comme impact. */
  | { op: "revealHand"; seat: number; durationMs: number }
  | { op: "highlightCard"; seat: number; cardIdx: number; durationMs: number }
  | {
      op: "restrictNextPlay";
      seat: number;
      mode: "forceSelector" | "lockSelector";
      select: CardSelector;
      minLegalChoices?: number;
    }
  | { op: "timerFreeze"; seat: number; durationMs: number }
  /** deferred : le joueur n'est pas au tour → delta appliqué au début de SON tour. */
  | { op: "timerDelta"; seat: number; seconds: number; deferred: boolean }
  | { op: "boostNextCard"; seat: number; valueBonus?: number; suitOverride?: boolean }
  | { op: "potBonus"; amount: number; when: "now" | "winTrick" | "winRound" }
  | { op: "potMultiplier"; factor: number; when: "winTrick" | "winRound" }
  | { op: "grantShield"; seat: number; blocks: PowerScriptTag[]; reflect?: boolean }
  | { op: "refundOnLoss"; seat: number; ratio: number }
  | { op: "preventDoublePenalty"; seat: number }
  /** Silence du Sorcier : `seat` = son propriétaire. */
  | { op: "counterNextPower"; seat: number }
  /** Oracle des Cauris : affichage seul (cartes dans resolved.peek). */
  | { op: "peekDeck"; seat: number; count: number; durationMs: number }
  | { op: "reverseTurnOrder"; direction: TurnDirection }
  | { op: "drawPowerCards"; seat: number; cards: PowerCardId[] };

export function interpretPowerScript(
  script: PowerScript,
  ctx: PowerRunContext,
): { resolved: PowerResolved; plan: ResolvedOp[] } {
  const { state, activatedBy, deck, choices } = ctx;
  // Joueurs épargnés (protégés ou trompés par un masque, effets de groupe) : retirés de toute référence sauf "self".
  const excluded = new Set((ctx.excludedSeats ?? []).filter((seat) => seat !== activatedBy));
  const targets = ctx.targets.filter((seat) => !excluded.has(seat));
  const refCtx = { activatedBy, targets, playerCount: state.players.length };
  const resolvePlayerRef = (ref: PlayerRef, refs: typeof refCtx) =>
    resolveRefSeats(ref, refs).filter((seat) => seat === activatedBy || !excluded.has(seat));
  const plan: ResolvedOp[] = [];
  const moves: NonNullable<PowerResolved["moves"]> = [];
  const resolved: PowerResolved = { targetSeats: [...targets], impact: false };

  for (const step of script.steps) {
    for (const op of step.ops ?? []) {
      switch (op.op) {
        case "moveCards": {
          // Seul le profil main→pioche avec échange existe aujourd'hui
          // (Vent du Nord, Marché de Nuit). Les autres combinaisons
          // (dépôt↔main…) seront ajoutées quand une carte les utilisera.
          if (op.from.zone !== "hand" || op.to.zone !== "deck" || !op.swap) break;
          const seat = resolvePlayerRef(op.from.player, refCtx)[0];
          if (seat === undefined) break;
          const hand = state.players[seat]?.hand ?? [];
          const outIdx = selectInHand(hand, op.select, { state, seat, choices })[0];
          if (outIdx === undefined) break;
          const filter = step.choice?.filter;
          if (filter && op.select.kind === "chosen" && step.choice?.id === op.select.choiceId
            && !selectInHand(hand, filter, { state, seat }).includes(outIdx)) break;
          const deckIdx = selectInDeck(deck, op.swap.incoming, {
            weakestValue: hand[outIdx].value,
            choices,
          });
          if (deckIdx < 0) break; // pas d'échange possible → no-op
          plan.push({ op: "swapHandDeck", seat, handIdx: outIdx, deckIdx });
          // Main d'un adversaire (Vent d'Harmattan) : ni la carte qui part ni celle qui arrive ne sont montrées au lanceur.
          const hiddenFor = seat === activatedBy ? "others" as const : "all" as const;
          moves.push(
            {
              key: "outgoing",
              from: op.from,
              to: op.to,
              cardIds: [hand[outIdx].id],
              cardSnapshots: [{ ...hand[outIdx] }],
              fromCardIndexes: [outIdx],
              hiddenFor,
            },
            {
              key: "incoming",
              from: op.to,
              to: op.from,
              cardIds: [deck[deckIdx].id],
              cardSnapshots: [{ ...deck[deckIdx] }],
              toCardIndexes: [outIdx],
              hiddenFor,
            },
          );
          break;
        }
        case "revealHand": {
          for (const seat of resolvePlayerRef(op.player, refCtx)) {
            if (state.players[seat]) plan.push({ op: "revealHand", seat, durationMs: op.durationMs });
          }
          break;
        }
        case "highlightCard": {
          const seat = resolvePlayerRef(op.player, refCtx)[0];
          if (seat === undefined) break;
          const hand = state.players[seat]?.hand ?? [];
          const cardIdx = selectInHand(hand, op.select, { state, seat, choices })[0];
          if (cardIdx === undefined) break; // rien à suggérer → no-op
          plan.push({ op: "highlightCard", seat, cardIdx, durationMs: op.durationMs });
          // Conseil (Main du Griot) : la raison accompagne la carte, pour le lanceur seulement (expurgée à la diffusion).
          const reason = op.select.kind === "bestLegal" ? recommendationReason(state, seat, cardIdx) : null;
          resolved.highlight = { seat, cardIdx, cardId: hand[cardIdx].id, ...(reason ? { reason } : {}) };
          break;
        }
        case "exchangeCards": {
          const leftSeat = resolvePlayerRef(op.left, refCtx)[0];
          const rightSeat = resolvePlayerRef(op.right, refCtx)[0];
          if (leftSeat === undefined || rightSeat === undefined || leftSeat === rightSeat) break;
          const leftHand = state.players[leftSeat]?.hand ?? [];
          const rightHand = state.players[rightSeat]?.hand ?? [];
          const leftIndexes = selectInHand(leftHand, op.leftSelect, {
            state,
            seat: leftSeat,
            choices,
          });
          if (leftIndexes.length === 0) break;
          const rightIndexes = selectManyInHand(rightHand, op.rightSelect, leftIndexes.length, {
            state,
            seat: rightSeat,
            choices,
          });
          if (rightIndexes.length !== leftIndexes.length) break;
          plan.push({ op: "swapPlayerCards", leftSeat, rightSeat, leftIndexes, rightIndexes });
          moves.push(
            {
              key: "outgoing",
              from: { zone: "hand", player: op.left },
              to: { zone: "hand", player: op.right },
              cardIds: leftIndexes.map((index) => leftHand[index].id),
              cardSnapshots: leftIndexes.map((index) => ({ ...leftHand[index] })),
              fromCardIndexes: leftIndexes,
              toCardIndexes: rightIndexes,
              hiddenFor: "others",
            },
            {
              key: "incoming",
              from: { zone: "hand", player: op.right },
              to: { zone: "hand", player: op.left },
              cardIds: rightIndexes.map((index) => rightHand[index].id),
              cardSnapshots: rightIndexes.map((index) => ({ ...rightHand[index] })),
              fromCardIndexes: rightIndexes,
              toCardIndexes: leftIndexes,
              hiddenFor: "others",
            },
          );
          break;
        }
        case "blockNextLegalCard": {
          for (const seat of resolvePlayerRef(op.player, refCtx)) {
            const hand = state.players[seat]?.hand ?? [];
            const ledSuit = state.trickPlays[0]?.card.suit ?? null;
            const legal = legalCards(hand, ledSuit);
            const minimum = Math.max(2, op.minLegalChoices ?? 2);
            if (legal.length < minimum) continue;
            let candidates = selectInHand(hand, op.select, { state, seat, choices })
              .filter((index) => legal.includes(index));
            if (op.select.kind === "random") {
              candidates = [legal[Math.floor(Math.random() * legal.length)]];
            } else if (op.select.kind === "weakest") {
              candidates = [[...legal].sort((a, b) => hand[a].value - hand[b].value)[0]];
            } else if (op.select.kind === "strongest") {
              candidates = [[...legal].sort((a, b) => hand[b].value - hand[a].value)[0]];
            }
            const cardIdx = candidates[0];
            if (cardIdx === undefined) continue;
            const card = hand[cardIdx];
            plan.push({
              op: "restrictNextPlay",
              seat,
              mode: "lockSelector",
              select: { kind: "byId", cardId: card.id },
              minLegalChoices: minimum,
            });
            resolved.highlight = { seat, cardIdx, cardId: card.id };
          }
          break;
        }
        case "restrictNextPlay": {
          for (const seat of resolvePlayerRef(op.player, refCtx)) {
            if (!state.players[seat]) continue;
            plan.push({ op: "restrictNextPlay", seat, mode: op.mode, select: op.select });
          }
          break;
        }
        case "timerFreeze": {
          for (const seat of resolvePlayerRef(op.player, refCtx)) {
            if (!state.players[seat]) continue;
            plan.push({ op: "timerFreeze", seat, durationMs: op.durationMs });
          }
          break;
        }
        case "timerDelta": {
          for (const seat of resolvePlayerRef(op.player, refCtx)) {
            if (!state.players[seat]) continue;
            plan.push({
              op: "timerDelta",
              seat,
              seconds: op.seconds,
              deferred: seat !== state.turnIdx,
            });
          }
          break;
        }
        case "boostNextCard": {
          for (const seat of resolvePlayerRef(op.player, refCtx)) {
            plan.push({
              op: "boostNextCard",
              seat,
              valueBonus: op.valueBonus,
              suitOverride: op.suitOverride !== undefined,
            });
          }
          break;
        }
        case "potBonus":
          plan.push({ op: "potBonus", amount: op.amount, when: op.when });
          break;
        case "potMultiplier":
          plan.push({ op: "potMultiplier", factor: op.factor, when: op.when });
          break;
        case "grantShield": {
          for (const seat of resolvePlayerRef(op.player, refCtx)) {
            plan.push({ op: "grantShield", seat, blocks: op.blocks, ...(op.reflect ? { reflect: true } : {}) });
          }
          break;
        }
        case "refundOnLoss": {
          for (const seat of resolvePlayerRef(op.player, refCtx)) {
            plan.push({ op: "refundOnLoss", seat, ratio: op.ratio });
          }
          break;
        }
        case "preventDoublePenalty": {
          for (const seat of resolvePlayerRef(op.player, refCtx)) {
            plan.push({ op: "preventDoublePenalty", seat });
          }
          break;
        }
        case "counterNextPower":
          plan.push({ op: "counterNextPower", seat: activatedBy });
          break;
        case "peekDeck": {
          const count = Math.min(op.count, deck.length);
          if (count <= 0) break; // pioche vide → rien à lire
          plan.push({ op: "peekDeck", seat: activatedBy, count, durationMs: op.durationMs });
          resolved.peek = deck.slice(0, count).map((card) => ({ ...card }));
          resolved.peekCount = count;
          break;
        }
        case "drawPowerCards": {
          if (resolved.drawnPowerIds) break;
          const cards = drawPowerCards(ctx, op.tier, script.id);
          if (cards.length === 0) break;
          resolved.drawnPowerIds = cards;
          plan.push({ op: "drawPowerCards", seat: activatedBy, cards });
          break;
        }
        case "reverseTurnOrder": {
          if ((ctx.activePlayerCount ?? state.players.length) < 3) break;
          const direction = (resolved.turnDirection ?? state.turnDirection) === -1 ? 1 : -1;
          resolved.turnDirection = direction;
          plan.push({ op: "reverseTurnOrder", direction });
          break;
        }
        case "echoLastPower":
          // Résolu en amont (runPowerActivation remplace le script de l'écho par le script copié) : seul, sans effet.
          break;
      }
    }
  }

  if (moves.length > 0) resolved.moves = moves;
  resolved.impact = plan.length > 0;
  return { resolved, plan };
}
