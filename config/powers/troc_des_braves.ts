import type { PowerModule } from "../../engine/power/types";

export const trocDesBraves: PowerModule = {
  def: {
    id: "troc_des_braves",
    name: "Troc des Braves",
    category: "tactical",
    icon: "cards",
    tone: "cobalt",
    rarity: "rare",
    targetMode: "opponent",
    art: "/assets/power-cards/v2/troc_des_braves.webp",
    activationTitle: "TROC DES BRAVES",
    activationText: "Ta plus forte carte contre la sienne",
    activationTextOthers: "{activator} échange avec {target}",
    description: "Choisis un adversaire. Vous échangez chacun la carte de plus forte valeur de votre main.",
    costCauris: 37,
    costNkap: 600,
    animTags: ["hand_swap_players"],
    sound: { ref: "preset:vent" },
  },
  script: {
    id: "troc_des_braves",
    target: { count: "one", chooser: "activator" },
    steps: [{
      ops: [{
        op: "exchangeCards", left: "self", leftSelect: { kind: "strongest" },
        right: "target", rightSelect: { kind: "strongest" },
      }],
      anim: [
        { cue: "flyCards", from: { zone: "hand", player: "self" }, to: { zone: "hand", player: "target" }, cards: "resolved:outgoing", mode: "move" },
        { cue: "flyCards", from: { zone: "hand", player: "target" }, to: { zone: "hand", player: "self" }, cards: "resolved:incoming", mode: "move" },
      ],
    }],
  },
};
