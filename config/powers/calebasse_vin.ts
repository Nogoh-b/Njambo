import type { PowerModule } from "../../engine/power/types";

/** Calebasse de Vin de Palme — +150 Nkap au pot si tu remportes le pli EN COURS. Le pot reste à celui qui gagne la
 *  manche : à jouer surtout au dernier pli, ou pour gonfler un pot que tu comptes rafler. */
export const calebasseVin: PowerModule = {
  def: {
    id: "calebasse_vin",
    name: "Calebasse de Vin de Palme",
    category: "score",
    icon: "coin",
    tone: "gold",
    rarity: "common",
    targetMode: "none",
    art: "/assets/power-cards/v2/calebasse_vin.webp",
    activationTitle: "VIN DE PALME",
    activationText: "+150 Nkap au pot si tu remportes ce pli",
    activationTextOthers: "{activator} lève la calebasse",
    description: "Si tu remportes le pli en cours, 150 Nkap s'ajoutent au pot (raflé par le gagnant de la manche).",
    costCauris: 20,
    costNkap: 330,
    animTags: ["pot_bonus"],
  },
  script: {
    id: "calebasse_vin",
    target: { count: "none" },
    steps: [
      {
        ops: [{ op: "potBonus", amount: 150, when: "winTrick" }],
        anim: [{ cue: "potFlash", amountLabel: "+150 ?" }],
        choreo: {
          tracks: [
            { id: "pot", kind: "element", startMs: 0, durationMs: 1500, target: { element: "pot" }, effect: "flash", intensity: 2, tone: "gold" },
            { id: "montant", kind: "element", startMs: 300, durationMs: 1300, target: { element: "pot" }, effect: "label", label: "+150 ?", intensity: 2 },
            { id: "lanceur", kind: "text", startMs: 900, durationMs: 1900, text: "Remporte ce pli : +150 Nkap au pot", at: { kind: "screen", at: "tableCenter", dy: -14 }, size: "s", tone: "gold", audience: "activator" },
            { id: "temoin", kind: "text", startMs: 900, durationMs: 1900, text: "Si {activator} remporte ce pli, +150 Nkap au pot", at: { kind: "screen", at: "tableCenter", dy: -14 }, size: "s", tone: "gold", audience: "others" },
          ],
        },
      },
    ],
  },
};
