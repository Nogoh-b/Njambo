import type { PowerModule } from "../../engine/power/types";

/** Danse du Bikutsi — une carte au hasard de ta main change de place avec une carte au hasard d'un adversaire tiré au sort. */
export const danseBikutsi: PowerModule = {
  def: {
    id: "danse_bikutsi",
    name: "Danse du Bikutsi",
    category: "perturbation",
    icon: "music",
    tone: "gold",
    rarity: "common",
    targetMode: "opponent",
    art: "/assets/power-cards/v2/danse_bikutsi.webp",
    activationTitle: "DANSE DU BIKUTSI",
    activationText: "Une carte au hasard change de main",
    activationTextOthers: "{activator} entraîne {target} dans la danse",
    description: "Une carte au hasard de ta main est échangée contre une carte au hasard d'un adversaire tiré au sort.",
    costCauris: 24,
    costNkap: 380,
    animTags: ["hand_swap_players"],
  },
  script: {
    id: "danse_bikutsi",
    target: { count: "random_opponent", chooser: "engine" },
    steps: [
      {
        ops: [{
          op: "exchangeCards",
          left: "self",
          leftSelect: { kind: "random" },
          right: "target",
          rightSelect: { kind: "random" },
        }],
        anim: [
          { cue: "flyCards", from: { zone: "hand", player: "self" }, to: { zone: "hand", player: "target" }, cards: "resolved:outgoing", mode: "move", afterMs: 120 },
          { cue: "flyCards", from: { zone: "hand", player: "target" }, to: { zone: "hand", player: "self" }, cards: "resolved:incoming", mode: "move" },
        ],
        /* La danse : les deux cartes tournent ensemble au centre, puis chacune file dans l'autre main ; verdict chez le lanceur. */
        choreo: {
          tracks: [
            { id: "rythme", kind: "screen", startMs: 0, durationMs: 700, effect: "particles", preset: "boost", tone: "gold", intensity: 2, at: { kind: "screen", at: "tableCenter" } },
            { id: "part", kind: "v2", startMs: 100, durationMs: 750, cards: "resolved:outgoing", from: { zone: "hand", player: "self" }, to: { zone: "hand", player: "target" }, present: { at: "tableCenter", dy: 8, scale: 1.1, holdMs: 700 }, reflow: false, inPlace: true },
            { id: "vient", kind: "v2", startMs: 220, durationMs: 750, cards: "resolved:incoming", from: { zone: "hand", player: "target" }, to: { zone: "hand", player: "self" }, present: { at: "tableCenter", dy: -9, scale: 1.1, holdMs: 580 }, reflow: false, inPlace: true },
            { id: "verdict", kind: "text", startMs: 2000, durationMs: 1800, text: "{outgoing} → {incoming} {delta}", at: { kind: "zone", zone: "hand", player: "self", dy: -16 }, size: "m", audience: "activator", verdictTone: true },
            { id: "cible", kind: "text", startMs: 2000, durationMs: 1800, text: "{activator} t'a entraîné dans la danse", at: { kind: "zone", zone: "hand", player: "target", dy: -16 }, size: "s", tone: "gold", audience: "target" },
            { id: "temoin", kind: "text", startMs: 1950, durationMs: 1800, text: "{activator} et {target} ont échangé une carte", at: { kind: "screen", at: "tableCenter", dy: -10 }, size: "s", audience: "bystanders" },
          ],
        },
      },
    ],
  },
};
