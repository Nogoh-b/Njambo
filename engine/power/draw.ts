import type { Player, PowerCardId, PowerRarity } from "../../types/game";
import type { PowerDrawCandidate, PowerDrawTier, PowerModule, PowerRunContext } from "./types";

const RARITIES: Record<PowerDrawTier, readonly PowerRarity[]> = {
  common: ["common", "common", "common"],
  notable: ["common", "common", "rare"],
  chief: ["common", "rare", "epic"],
};

function usedPowers(player: Player | undefined): Set<PowerCardId> {
  return new Set(player?.powerActivations?.filter((activation) => activation.used).map(({ cardId }) => cardId));
}

export function unusedTemporaryPowers(player: Player | undefined): PowerCardId[] {
  const used = usedPowers(player);
  return (player?.temporaryPowers ?? []).filter((cardId) => !used.has(cardId));
}

/** Le catalogue publié est la source du tirage. Les pouvoirs qui créent un tirage sont exclus. */
export function powerDrawPool(catalog: readonly PowerModule[]): PowerDrawCandidate[] {
  return catalog
    .filter(({ def, dev, script }) => !def.archived && !def.disabled && !dev
      && !script.steps.some((step) => step.ops?.some((op) => op.op === "drawPowerCards")))
    .map(({ def }) => ({ id: def.id, rarity: def.rarity }));
}

export function drawPowerCards(ctx: PowerRunContext, tier: PowerDrawTier, activatorCardId: PowerCardId): PowerCardId[] {
  const player = ctx.state.players[ctx.activatedBy];
  if (!player || unusedTemporaryPowers(player).length > 0) return [];
  const excluded = usedPowers(player);
  excluded.add(activatorCardId);
  for (const cardId of player.equippedPowers ?? []) excluded.add(cardId);

  const drawn: PowerCardId[] = [];
  for (const rarity of RARITIES[tier]) {
    const pool = (ctx.drawPool ?? []).filter((card) => card.rarity === rarity && !excluded.has(card.id));
    if (pool.length === 0) return [];
    const index = ctx.randomIndex?.(pool.length) ?? Math.floor(Math.random() * pool.length);
    const card = pool[index];
    if (!card) return [];
    drawn.push(card.id);
    excluded.add(card.id);
  }
  return drawn;
}

