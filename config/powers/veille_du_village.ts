import type { PowerModule } from "../../engine/power/types";

export const veilleDuVillage: PowerModule = {
  def: {
    id: "veille_du_village",
    name: "Veille du Village",
    category: "defense",
    icon: "eye",
    tone: "teal",
    rarity: "rare",
    targetMode: "self",
    art: "/assets/power-cards/v2/veille_du_village.webp",
    activationTitle: "VEILLE DU VILLAGE",
    activationText: "+3 secondes, ta main est protégée des regards",
    activationTextOthers: "{activator} protège sa main",
    description: "Gagne 3 secondes ce tour. Le prochain pouvoir qui tente de lire ta main est bloqué pendant cette manche.",
    costCauris: 37,
    costNkap: 600,
    animTags: ["timer_self", "future_block"],
    sound: { ref: "preset:magie" },
  },
  script: {
    id: "veille_du_village",
    target: { count: "none" },
    steps: [{
      ops: [
        { op: "timerDelta", player: "self", seconds: 3 },
        { op: "grantShield", player: "self", blocks: ["reveal"] },
      ],
      anim: [
        { cue: "timerFx", player: "self", kind: "gain", seconds: 3 },
        { cue: "avatarAura", player: "self", style: "shield" },
      ],
    }],
  },
};
