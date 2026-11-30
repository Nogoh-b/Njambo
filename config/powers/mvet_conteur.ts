import type { PowerModule } from "../../engine/power/types";

/** Mvet du Conteur — ta plus faible carte est échangée contre une carte au hasard de la cible, puis tu lis sa main
 *  4 secondes (après l'échange). Contre un Masque du Bluffeur : rien n'est échangé et tu vois une fausse main. */
export const mvetConteur: PowerModule = {
  def: {
    id: "mvet_conteur",
    name: "Mvet du Conteur",
    category: "tactical",
    icon: "sound",
    tone: "cobalt",
    rarity: "legendary",
    targetMode: "opponent",
    art: "/assets/power-cards/v2/mvet_conteur.webp",
    activationTitle: "MVET DU CONTEUR",
    activationText: "Échange ta plus faible, puis lis sa main",
    activationTextOthers: "{activator} conte une histoire à {target}",
    description: "Ta plus faible carte est échangée contre une carte au hasard d'un adversaire, puis tu lis sa main pendant 4 secondes.",
    costCauris: 80,
    costNkap: 1350,
    animTags: ["hand_swap_players", "hand_target_reveal"],
  },
  script: {
    id: "mvet_conteur",
    target: { count: "one", chooser: "activator" },
    steps: [
      {
        ops: [{
          op: "exchangeCards",
          left: "self",
          leftSelect: { kind: "weakest" },
          right: "target",
          rightSelect: { kind: "random" },
        }],
        anim: [
          { cue: "flyCards", from: { zone: "hand", player: "self" }, to: { zone: "hand", player: "target" }, cards: "resolved:outgoing", mode: "move", afterMs: 150 },
          { cue: "flyCards", from: { zone: "hand", player: "target" }, to: { zone: "hand", player: "self" }, cards: "resolved:incoming", mode: "move" },
        ],
        /* Le conte commence : les deux cartes se croisent au centre (chacun voit la sienne de face), verdict chez le lanceur. */
        choreo: {
          tracks: [
            { id: "corde", kind: "screen", startMs: 0, durationMs: 700, effect: "particles", preset: "mystic", tone: "cobalt", intensity: 2, at: { kind: "screen", at: "tableCenter" } },
            { id: "donne", kind: "v2", startMs: 100, durationMs: 750, cards: "resolved:outgoing", from: { zone: "hand", player: "self" }, to: { zone: "hand", player: "target" }, present: { at: "tableCenter", dy: 8, scale: 1.1, holdMs: 700 }, reflow: false, inPlace: true },
            { id: "recoit", kind: "v2", startMs: 220, durationMs: 750, cards: "resolved:incoming", from: { zone: "hand", player: "target" }, to: { zone: "hand", player: "self" }, present: { at: "tableCenter", dy: -9, scale: 1.1, holdMs: 580 }, reflow: false, inPlace: true },
            { id: "verdict", kind: "text", startMs: 1950, durationMs: 1500, text: "{outgoing} → {incoming} {delta}", at: { kind: "zone", zone: "hand", player: "self", dy: -16 }, size: "m", audience: "activator", verdictTone: true },
            { id: "cible", kind: "text", startMs: 1950, durationMs: 1500, text: "{activator} t'a pris une carte et lit ta main", at: { kind: "zone", zone: "hand", player: "target", dy: -16 }, size: "s", tone: "cobalt", audience: "target" },
          ],
        },
      },
      {
        /* Puis le conteur lit la main de la cible (révélation sur la table, comme l'Œil du Sorcier). */
        ops: [{ op: "revealHand", player: "target", durationMs: 4000 }],
        anim: [{ cue: "revealOverlay", player: "target", durationMs: 4000 }],
      },
    ],
  },
};
