import type { PowerCardDef } from "../../types/game";
import type { PowerDrawTier, PowerModule } from "../../engine/power/types";

type DrawCard = Pick<PowerCardDef, "id" | "name" | "rarity" | "tone" | "costCauris" | "costNkap">;

function drawModule(def: DrawCard, tier: PowerDrawTier, rarityText: string): PowerModule {
  return {
    def: {
      ...def,
      category: "tactical",
      icon: "cards",
      targetMode: "self",
      art: `/assets/power-cards/v2/${def.id}.webp`,
      activationTitle: def.name.toUpperCase(),
      activationText: "Trois pouvoirs te rejoignent pour cette manche",
      activationTextOthers: "{activator} tire trois pouvoirs temporaires",
      description: `Tire trois pouvoirs distincts au hasard (${rarityText}) pour cette manche. Se joue avant le dernier pli, une fois tes pouvoirs temporaires utilisés.`,
      animTags: [],
      sound: { ref: "preset:magie" },
    },
    script: {
      id: def.id,
      target: { count: "none" },
      conditions: [{ kind: "notLastTrick" }, { kind: "noTemporaryPowers" }],
      steps: [{
        ops: [{ op: "drawPowerCards", tier }],
        anim: [{ cue: "toast", text: "Trois pouvoirs tirés pour cette manche", tone: "teal" }],
      }],
    },
  };
}

export const sacCauris = drawModule({
  id: "sac_cauris", name: "Sac des Cauris", rarity: "rare", tone: "teal", costCauris: 45, costNkap: 750,
}, "common", "3 communs");

export const coffreNotable = drawModule({
  id: "coffre_notable", name: "Coffre du Notable", rarity: "epic", tone: "cobalt", costCauris: 65, costNkap: 1080,
}, "notable", "2 communs et 1 rare");

export const coffreChefferie = drawModule({
  id: "coffre_chefferie", name: "Coffre de la Chefferie", rarity: "legendary", tone: "gold", costCauris: 86, costNkap: 1420,
}, "chief", "1 commun, 1 rare et 1 épique");
