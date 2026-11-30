import type { PowerModule } from "../../engine/power/types";

export const boussoleCarrefour: PowerModule = {
  def: {
    id: "boussole_carrefour",
    name: "Boussole du Carrefour",
    category: "tactical",
    icon: "wind",
    tone: "cobalt",
    rarity: "rare",
    targetMode: "none",
    art: "/assets/power-cards/v2/boussole_carrefour.webp",
    activationTitle: "BOUSSOLE DU CARREFOUR",
    activationText: "Les tours s'enchaînent dans l'autre sens",
    activationTextOthers: "{activator} retourne la boussole",
    description: "Inverse l’ordre des tours jusqu’à la fin de la manche. Se joue à trois joueurs ou plus.",
    costCauris: 38,
    costNkap: 620,
    animTags: [],
    sound: { ref: "preset:souffle" },
  },
  script: {
    id: "boussole_carrefour",
    target: { count: "none" },
    conditions: [{ kind: "atLeastThreePlayers" }],
    steps: [{
      ops: [{ op: "reverseTurnOrder" }],
      anim: [{ cue: "toast", text: "Le sens du jeu change", tone: "teal", fx: { preset: "wind", tone: "cobalt" } }],
    }],
  },
};
