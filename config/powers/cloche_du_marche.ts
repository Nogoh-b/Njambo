import type { PowerModule } from "../../engine/power/types";

export const clocheDuMarche: PowerModule = {
  def: {
    id: "cloche_du_marche",
    name: "Cloche du Marché",
    category: "perturbation",
    icon: "time",
    tone: "gold",
    rarity: "rare",
    targetMode: "opponent",
    art: "/assets/power-cards/v2/cloche_du_marche.webp",
    activationTitle: "CLOCHE DU MARCHÉ",
    activationText: "+4 secondes pour toi, −3 pour ton adversaire",
    activationTextOthers: "{activator} fait sonner la cloche pour {target}",
    description: "Gagne 4 secondes ce tour. Retire 3 secondes au début du prochain tour de l’adversaire que tu choisis.",
    costCauris: 34,
    costNkap: 555,
    animTags: ["timer_self", "timer_target"],
    sound: { ref: "preset:gong" },
  },
  script: {
    id: "cloche_du_marche",
    target: { count: "one", chooser: "activator" },
    steps: [{
      ops: [
        { op: "timerDelta", player: "self", seconds: 4 },
        { op: "timerDelta", player: "target", seconds: -3 },
      ],
      anim: [
        { cue: "timerFx", player: "self", kind: "gain", seconds: 4 },
        { cue: "timerFx", player: "target", kind: "loss", seconds: 3 },
      ],
    }],
  },
};
