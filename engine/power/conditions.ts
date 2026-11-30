/* Évaluation des conditions d'activation déclaratives des scripts.
   Remplace les branches par-carte de canActivatePowerCard. */

import type { GameState } from "../../types/game";
import type { PowerCondition, PowerRunContext } from "./types";
import { unusedTemporaryPowers } from "./draw";

/** Retourne le message d'erreur (français) de la première condition violée, sinon null. */
export function checkConditions(
  conditions: PowerCondition[] | undefined,
  ctx: PowerRunContext,
): string | null {
  for (const condition of conditions ?? []) {
    const error = checkCondition(condition, ctx);
    if (error) return error;
  }
  return null;
}

/** Raison visible pour laquelle une carte ne peut pas se jouer maintenant (carte grisée à la table).
 *  La pioche est cachée au joueur : « pioche vide » reste vérifié par le moteur à l'activation. */
export function visibleConditionError(
  conditions: PowerCondition[] | undefined,
  state: GameState,
  seat: number,
): string | null {
  const visible = (conditions ?? []).filter((condition) => condition.kind !== "deckNotEmpty");
  return checkConditions(visible, { state, activatedBy: seat, targets: [], deck: [], maxValue: 0 });
}

function checkCondition(condition: PowerCondition, ctx: PowerRunContext): string | null {
  const { state, activatedBy, deck } = ctx;
  switch (condition.kind) {
    case "deckNotEmpty":
      return deck.length > 0 ? null : "Pioche vide - impossible d'échanger.";
    case "isTrickLeader":
      return state.leaderIdx === activatedBy && state.trickPlays.length === 0
        ? null
        : "Cette carte se joue en ouvrant le pli.";
    case "ledSuitKnown":
      return state.trickPlays[0]?.card.suit
        ? null
        : "Cette carte se joue quand une tendance existe.";
    case "activatorLacksLedSuit": {
      const ledSuit = state.trickPlays[0]?.card.suit ?? null;
      if (!ledSuit) return null; // couvert par ledSuitKnown
      const hand = state.players[activatedBy]?.hand ?? [];
      return hand.some((card) => card.suit === ledSuit)
        ? "Tu as déjà la tendance en main."
        : null;
    }
    case "atLeastThreePlayers":
      return (ctx.activePlayerCount ?? state.players.length) >= 3 ? null : "Ce pouvoir demande au moins trois joueurs.";
    case "noTemporaryPowers":
      return unusedTemporaryPowers(state.players[activatedBy]).length === 0 ? null : "Utilise d’abord tes pouvoirs temporaires.";
    case "notLastTrick":
      // Activation à son tour, avant de jouer : une seule carte en main = dernier pli.
      return (state.players[activatedBy]?.hand.length ?? 0) >= 2
        ? null
        : "Trop tard : cette carte se joue avant le dernier pli.";
  }
}
