import type { PowerModule } from "../../engine/power/types";

/** Main Leste du Marché — ta plus faible carte est échangée contre la plus forte carte de la cible.
 *  Très forte : légendaire, et hors des livres (boutique seulement), comme le Sceau d'Entrave. */
export const mainLeste: PowerModule = {
  def: {
    id: "main_leste",
    name: "Main Leste du Marché",
    category: "tactical",
    icon: "cards",
    tone: "pink",
    rarity: "legendary",
    targetMode: "opponent",
    art: "/assets/power-cards/v2/main_leste.webp",
    activationTitle: "MAIN LESTE",
    activationText: "Ta plus faible carte contre sa plus forte",
    activationTextOthers: "{activator} fait les poches de {target}",
    description: "Ta plus faible carte est échangée contre la plus forte carte d'un adversaire.",
    costCauris: 88,
    costNkap: 1450,
    animTags: ["hand_swap_players"],
  },
  script: {
    id: "main_leste",
    target: { count: "one", chooser: "activator" },
    steps: [
      {
        ops: [{
          op: "exchangeCards",
          left: "self",
          leftSelect: { kind: "weakest" },
          right: "target",
          rightSelect: { kind: "strongest" },
        }],
        anim: [
          { cue: "flyCards", from: { zone: "hand", player: "self" }, to: { zone: "hand", player: "target" }, cards: "resolved:outgoing", mode: "move", afterMs: 180, fx: { preset: "mystic", intensity: "spectacular" } },
          { cue: "flyCards", from: { zone: "hand", player: "target" }, to: { zone: "hand", player: "self" }, cards: "resolved:incoming", mode: "move", fx: { preset: "mystic", intensity: "spectacular" } },
        ],
        /* Le marché, les mains vont vite :
           1. annonce (« {activator} fait les poches de toi / de {target} ») ;
           2. les deux cartes se lèvent au centre (chacun voit la sienne de face), se croisent et prennent la place de l'autre ;
           3. verdict « 3♠ → K♦ +10 » chez le lanceur, « {activator} t'a pris 1 carte » chez la cible. */
        choreo: {
          tracks: [
            { id: "marche", kind: "screen", startMs: 0, durationMs: 700, effect: "particles", preset: "mystic", tone: "pink", intensity: 2, at: { kind: "screen", at: "tableCenter" } },
            { id: "donne", kind: "v2", startMs: 100, durationMs: 750, cards: "resolved:outgoing", from: { zone: "hand", player: "self" }, to: { zone: "hand", player: "target" }, present: { at: "tableCenter", dy: 8, scale: 1.2, holdMs: 1100 }, reflow: false, inPlace: true },
            { id: "prend", kind: "v2", startMs: 250, durationMs: 750, cards: "resolved:incoming", from: { zone: "hand", player: "target" }, to: { zone: "hand", player: "self" }, present: { at: "tableCenter", dy: -9, scale: 1.2, holdMs: 950 }, reflow: false, inPlace: true },
            { id: "croise", kind: "screen", startMs: 1650, durationMs: 650, effect: "particles", preset: "mystic", tone: "pink", intensity: 3, at: { kind: "screen", at: "tableCenter" } },
            { id: "verdict", kind: "text", startMs: 2450, durationMs: 1900, text: "{outgoing} → {incoming} {delta}", at: { kind: "zone", zone: "hand", player: "self", dy: -16 }, size: "m", audience: "activator", verdictTone: true },
            { id: "pris", kind: "text", startMs: 2450, durationMs: 1900, text: "{activator} t'a pris ta meilleure carte", at: { kind: "zone", zone: "hand", player: "target", dy: -16 }, size: "m", tone: "pink", audience: "target" },
            { id: "temoin", kind: "text", startMs: 2400, durationMs: 1800, text: "{activator} a fait les poches de {target}", at: { kind: "screen", at: "tableCenter", dy: -10 }, size: "s", audience: "bystanders" },
          ],
        },
      },
    ],
  },
};
