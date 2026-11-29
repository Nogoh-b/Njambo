import type { PowerModule } from "../../engine/power/types";

/** Ngam, l'Araignée devin — tu vois la main de chaque adversaire pendant 3 secondes, l'une après l'autre.
 *  Chaque adversaire oppose sa propre protection : un bouclier l'épargne, un masque montre une fausse main. */
export const ngamAraignee: PowerModule = {
  def: {
    id: "ngam_araignee",
    name: "Ngam, l'Araignée devin",
    category: "offensive",
    icon: "eye",
    tone: "pink",
    rarity: "epic",
    targetMode: "opponent",
    art: "/assets/power-cards/v2/ngam_araignee.webp",
    activationTitle: "NGAM",
    activationText: "Tu vois chaque main adverse, 3 s chacune",
    activationTextOthers: "{activator} consulte l'araignée devin",
    description: "L'araignée lit pour toi : tu vois la main de chaque adversaire pendant 3 secondes, l'une après l'autre.",
    costCauris: 62,
    costNkap: 1000,
    animTags: ["hand_target_reveal"],
  },
  script: {
    id: "ngam_araignee",
    target: { count: "all_opponents" },
    steps: [
      {
        ops: [{ op: "revealHand", player: "each_target", durationMs: 3000 }],
        anim: [{ cue: "revealOverlay", player: "each_target", durationMs: 3000 }],
      },
    ],
  },
};
