import type { PowerModule } from "../../engine/power/types";

/** Rugissement de la Panthère — pot ×1,5 (arrondi au Nkap) si tu remportes le pli EN COURS. */
export const rugissementPanthere: PowerModule = {
  def: {
    id: "rugissement_panthere",
    name: "Rugissement de la Panthère",
    category: "score",
    icon: "trophy",
    tone: "pink",
    rarity: "rare",
    targetMode: "none",
    art: "/assets/power-cards/v2/rugissement_panthere.webp",
    activationTitle: "RUGISSEMENT",
    activationText: "Pot ×1,5 si tu remportes ce pli",
    activationTextOthers: "{activator} rugit comme une panthère",
    description: "Si tu remportes le pli en cours, le pot est multiplié par 1,5 (raflé par le gagnant de la manche).",
    costCauris: 34,
    costNkap: 560,
    animTags: ["pot_bonus"],
  },
  script: {
    id: "rugissement_panthere",
    target: { count: "none" },
    steps: [
      {
        ops: [{ op: "potMultiplier", factor: 1.5, when: "winTrick" }],
        anim: [{ cue: "potFlash", amountLabel: "×1,5 ?" }],
        choreo: {
          tracks: [
            { id: "secousse", kind: "screen", startMs: 0, durationMs: 400, effect: "shake", intensity: 2 },
            { id: "pot", kind: "element", startMs: 150, durationMs: 1500, target: { element: "pot" }, effect: "grow", intensity: 3, tone: "pink" },
            { id: "facteur", kind: "element", startMs: 400, durationMs: 1300, target: { element: "pot" }, effect: "label", label: "×1,5 ?", intensity: 2 },
            { id: "lanceur", kind: "text", startMs: 900, durationMs: 1900, text: "Remporte ce pli : pot ×1,5", at: { kind: "screen", at: "tableCenter", dy: -14 }, size: "s", tone: "pink", audience: "activator" },
            { id: "temoin", kind: "text", startMs: 900, durationMs: 1900, text: "Si {activator} remporte ce pli, pot ×1,5", at: { kind: "screen", at: "tableCenter", dy: -14 }, size: "s", tone: "pink", audience: "others" },
          ],
        },
      },
    ],
  },
};
