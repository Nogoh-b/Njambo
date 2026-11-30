import type { PowerModule } from "../../engine/power/types";

export const sceauDesPetitsCoups: PowerModule = {
  def: {
    id: "sceau_des_petits_coups",
    name: "Sceau des Petits Coups",
    category: "offensive",
    icon: "cut",
    tone: "pink",
    rarity: "common",
    targetMode: "opponent",
    art: "/assets/power-cards/v2/sceau_des_petits_coups.webp",
    activationTitle: "SCEAU DES PETITS COUPS",
    activationText: "La plus faible carte jouable de ta cible est scellée",
    activationTextOthers: "{activator} scelle une petite carte de {target}",
    description: "Au prochain tour de ta cible, bloque sa plus faible carte jouable si elle dispose d’au moins trois choix.",
    costCauris: 27,
    costNkap: 450,
    animTags: ["hand_target_restrict"],
    sound: { ref: "preset:sceau" },
  },
  script: {
    id: "sceau_des_petits_coups",
    target: { count: "one", chooser: "activator" },
    steps: [{
      ops: [{ op: "blockNextLegalCard", player: "target", select: { kind: "weakest" }, minLegalChoices: 3 }],
      anim: [{ cue: "highlightHandCard", player: "target", cards: "resolved:highlight", style: "locked", durationMs: 2000 }],
    }],
  },
};
