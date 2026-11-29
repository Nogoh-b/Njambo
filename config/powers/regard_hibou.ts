import type { PowerModule } from "../../engine/power/types";

/** Regard du Hibou — tu vois pendant 4 secondes la main d'un adversaire tiré au hasard (l'Œil du Sorcier sans choix). */
export const regardHibou: PowerModule = {
  def: {
    id: "regard_hibou",
    name: "Regard du Hibou",
    category: "offensive",
    icon: "eye",
    tone: "teal",
    rarity: "common",
    targetMode: "opponent",
    art: "/assets/power-cards/v2/regard_hibou.webp",
    activationTitle: "REGARD DU HIBOU",
    activationText: "Tu vois la main d'un adversaire au hasard",
    activationTextOthers: "Le hibou de {activator} fixe {target}",
    description: "Le hibou choisit pour toi : tu vois la main d'un adversaire tiré au hasard pendant 4 secondes.",
    costCauris: 22,
    costNkap: 360,
    animTags: ["hand_target_reveal"],
  },
  script: {
    id: "regard_hibou",
    target: { count: "random_opponent", chooser: "engine" },
    steps: [
      {
        ops: [{ op: "revealHand", player: "target", durationMs: 4000 }],
        anim: [{ cue: "revealOverlay", player: "target", durationMs: 4000 }],
      },
    ],
  },
};
