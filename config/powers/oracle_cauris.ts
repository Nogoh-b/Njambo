import type { PowerModule } from "../../engine/power/types";

/** Oracle des Cauris — tu vois les 3 cartes du dessus de la pioche pendant 4 secondes (de dos pour les autres).
 *  Utile avant un échange avec la pioche (Vent du Nord, Troc Ciblé, Marché de Nuit, Vent d'Harmattan). */
export const oracleCauris: PowerModule = {
  def: {
    id: "oracle_cauris",
    name: "Oracle des Cauris",
    category: "tactical",
    icon: "search",
    tone: "gold",
    rarity: "rare",
    targetMode: "none",
    art: "/assets/power-cards/v2/oracle_cauris.webp",
    activationTitle: "ORACLE DES CAURIS",
    activationText: "Tu vois les 3 prochaines cartes de la pioche",
    activationTextOthers: "{activator} jette les cauris",
    description: "Les cauris parlent : tu vois les 3 cartes du dessus de la pioche pendant 4 secondes.",
    costCauris: 32,
    costNkap: 540,
    animTags: [],
  },
  script: {
    id: "oracle_cauris",
    target: { count: "none" },
    conditions: [{ kind: "deckNotEmpty" }],
    steps: [
      {
        ops: [{ op: "peekDeck", count: 3, durationMs: 4000 }],
        anim: [{ cue: "deckPeek", durationMs: 4000 }],
        choreo: {
          tracks: [
            { id: "jet", kind: "element", startMs: 0, durationMs: 900, target: { element: "deck" }, effect: "shake", intensity: 2 },
            { id: "lueur", kind: "element", startMs: 300, durationMs: 1200, target: { element: "deck" }, effect: "glow", intensity: 3, tone: "gold" },
            { id: "lanceur", kind: "text", startMs: 600, durationMs: 1600, text: "Les cauris révèlent la pioche", at: { kind: "screen", at: "tableCenter", dy: -22 }, size: "s", tone: "gold", audience: "activator" },
            { id: "temoin", kind: "text", startMs: 600, durationMs: 1600, text: "{activator} lit les cartes de la pioche", at: { kind: "screen", at: "tableCenter", dy: -22 }, size: "s", tone: "gold", audience: "others" },
          ],
        },
      },
    ],
  },
};
