import type { PowerModule } from "../../engine/power/types";

/** Offrande du Ngondo — le fleuve bénit la table : +200 Nkap au pot tout de suite, quel que soit le gagnant.
 *  Un pari : tu gonfles le pot que tu comptes rafler. */
export const offrandeNgondo: PowerModule = {
  def: {
    id: "offrande_ngondo",
    name: "Offrande du Ngondo",
    category: "economy",
    icon: "coin",
    tone: "teal",
    rarity: "rare",
    targetMode: "none",
    art: "/assets/power-cards/v2/offrande_ngondo.webp",
    activationTitle: "OFFRANDE DU NGONDO",
    activationText: "+200 Nkap au pot tout de suite",
    activationTextOthers: "{activator} fait une offrande au fleuve",
    description: "Le fleuve bénit la table : +200 Nkap au pot tout de suite, quel que soit le gagnant. Un pari sur ta victoire.",
    costCauris: 30,
    costNkap: 520,
    animTags: ["pot_bonus"],
  },
  script: {
    id: "offrande_ngondo",
    target: { count: "none" },
    steps: [
      {
        ops: [{ op: "potBonus", amount: 200, when: "now" }],
        anim: [{ cue: "potFlash", amountLabel: "+200" }],
        choreo: {
          tracks: [
            { id: "pluie", kind: "element", startMs: 0, durationMs: 1600, target: { element: "pot" }, effect: "coinRain", intensity: 2, tone: "teal" },
            { id: "montant", kind: "element", startMs: 400, durationMs: 1200, target: { element: "pot" }, effect: "label", label: "+200", intensity: 3 },
            { id: "lanceur", kind: "text", startMs: 900, durationMs: 1800, text: "Le fleuve ajoute 200 Nkap au pot", at: { kind: "screen", at: "tableCenter", dy: -14 }, size: "s", tone: "teal", audience: "all" },
          ],
        },
      },
    ],
  },
};
