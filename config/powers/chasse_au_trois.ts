import type { PowerModule } from "../../engine/power/types";

export const chasseAuTrois: PowerModule = {
  def: {
    id: "chasse_au_trois",
    name: "Chasse au 3",
    category: "tactical",
    icon: "cards",
    tone: "pink",
    rarity: "epic",
    targetMode: "self",
    art: "/assets/power-cards/v2/chasse_au_trois.webp",
    activationTitle: "CHASSE AU 3",
    activationText: "Tu échanges une carte forte contre un 3",
    activationTextOthers: "{activator} cherche un 3 dans la pioche",
    description: "Avant le dernier pli, échange un 8, 9 ou 10 de ta main contre le premier 3 de la pioche. Si la pioche n’en contient aucun, tu gardes le pouvoir.",
    costCauris: 59,
    costNkap: 980,
    animTags: ["hand_self_mutate"],
    sound: { ref: "preset:vent" },
  },
  script: {
    id: "chasse_au_trois",
    target: { count: "none" },
    conditions: [{ kind: "notLastTrick" }, { kind: "deckNotEmpty" }],
    steps: [{
      choice: { id: "give", surface: "hand-self", filter: { kind: "byValue", min: 8 }, onTimeout: "cancel" },
      ops: [{
        op: "moveCards", from: { zone: "hand", player: "self" }, select: { kind: "chosen", choiceId: "give" },
        to: { zone: "deck" }, swap: { incoming: { kind: "byValue", min: 3, max: 3 } },
      }],
      anim: [
        { cue: "flyCards", from: { zone: "hand", player: "self" }, to: { zone: "deck" }, cards: "resolved:outgoing", mode: "move" },
        { cue: "flyCards", from: { zone: "deck" }, to: { zone: "hand", player: "self" }, cards: "resolved:incoming", mode: "move" },
      ],
    }],
  },
};
