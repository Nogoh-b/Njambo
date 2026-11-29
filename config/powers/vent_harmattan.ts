import type { PowerModule } from "../../engine/power/types";

/** Vent d'Harmattan — la plus forte carte de la cible part au fond de la pioche ; elle reçoit la carte du dessus.
 *  Ni la carte emportée ni celle reçue ne sont montrées au lanceur (seule la cible les voit, dans sa main). */
export const ventHarmattan: PowerModule = {
  def: {
    id: "vent_harmattan",
    name: "Vent d'Harmattan",
    category: "perturbation",
    icon: "wind",
    tone: "gold",
    rarity: "epic",
    targetMode: "opponent",
    art: "/assets/power-cards/v2/vent_harmattan.webp",
    activationTitle: "VENT D'HARMATTAN",
    activationText: "Sa plus forte carte s'envole vers la pioche",
    activationTextOthers: "{activator} souffle l'harmattan sur {target}",
    description: "La plus forte carte d'un adversaire part au fond de la pioche ; il reçoit la carte du dessus à la place.",
    costCauris: 55,
    costNkap: 900,
    animTags: ["hand_target_restrict"],
  },
  script: {
    id: "vent_harmattan",
    target: { count: "one", chooser: "activator" },
    conditions: [{ kind: "deckNotEmpty" }],
    steps: [
      {
        ops: [
          {
            op: "moveCards",
            from: { zone: "hand", player: "target" },
            select: { kind: "strongest" },
            to: { zone: "deck" },
            swap: { incoming: { kind: "topOfDeck" } },
          },
        ],
        anim: [
          { cue: "flyCards", from: { zone: "hand", player: "target" }, to: { zone: "deck" }, cards: "resolved:outgoing", mode: "move", hidden: true },
          { cue: "flyCards", from: { zone: "deck" }, to: { zone: "hand", player: "target" }, cards: "resolved:incoming", mode: "move", hidden: true },
        ],
        /* Le vent sec du nord :
           1. annonce (« {activator} souffle l'harmattan sur toi / sur {target} ») ;
           2. une rafale de sable balaie la main de la cible, sa carte la plus forte s'envole vers la pioche (de dos, sauf chez la cible) ;
           3. la pioche l'avale puis crache la carte du dessus, qui rejoint la main de la cible à la place laissée vide ;
           4. textes pour le lanceur, la cible et les autres. */
        choreo: {
          tracks: [
            { id: "rafale", kind: "screen", startMs: 0, durationMs: 800, effect: "particles", preset: "wind", tone: "gold", intensity: 3, at: { kind: "zone", zone: "hand", player: "target" } },
            { id: "envol", kind: "v2", startMs: 150, durationMs: 750, cards: "resolved:outgoing", from: { zone: "hand", player: "target" }, to: { zone: "deck" }, reflow: false },
            { id: "avale", kind: "element", startMs: 900, durationMs: 600, target: { element: "deck" }, effect: "pulse", intensity: 3 },
            { id: "retour", kind: "v2", startMs: 1200, durationMs: 750, cards: "resolved:incoming", from: { zone: "deck" }, to: { zone: "hand", player: "target" }, reflow: false },
            { id: "lanceur", kind: "text", startMs: 2050, durationMs: 1800, text: "La meilleure carte de {target} s'est envolée", at: { kind: "screen", at: "tableCenter", dy: -10 }, size: "s", tone: "gold", audience: "activator" },
            { id: "cible", kind: "text", startMs: 2050, durationMs: 2000, text: "L'harmattan emporte ta meilleure carte", at: { kind: "zone", zone: "hand", player: "target", dy: -24 }, size: "s", tone: "gold", audience: "target" },
            { id: "temoin", kind: "text", startMs: 2050, durationMs: 1800, text: "L'harmattan emporte une carte de {target}", at: { kind: "screen", at: "tableCenter", dy: -10 }, size: "s", tone: "gold", audience: "bystanders" },
          ],
        },
      },
    ],
  },
};
