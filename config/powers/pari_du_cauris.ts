import type { PowerModule } from "../../engine/power/types";

export const pariDuCauris: PowerModule = {
  def: {
    id: "pari_du_cauris",
    name: "Pari des Koris",
    category: "economy",
    icon: "coin",
    tone: "gold",
    rarity: "common",
    targetMode: "self",
    art: "/assets/power-cards/v2/pari_du_cauris.webp",
    activationTitle: "PARI DES KORIS",
    activationText: "+80 Nkap si tu gagnes, 25 % remboursés si tu perds",
    activationTextOthers: "{activator} engage son pari",
    description: "Se joue avant le dernier pli. Si tu gagnes la manche, le pot gagne 80 Nkap. Si tu perds, tu récupères 25 % de ta mise.",
    costCauris: 26,
    costNkap: 430,
    animTags: ["pot_bonus", "result_economy"],
    sound: { ref: "preset:pieces" },
  },
  script: {
    id: "pari_du_cauris",
    target: { count: "none" },
    conditions: [{ kind: "notLastTrick" }],
    steps: [{
      ops: [
        { op: "potBonus", amount: 80, when: "winRound" },
        { op: "refundOnLoss", player: "self", ratio: 0.25 },
      ],
      anim: [{ cue: "avatarAura", player: "self", style: "lucky" }],
    }],
  },
};
