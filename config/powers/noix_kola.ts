import type { PowerModule } from "../../engine/power/types";

/** Noix de Kola — ton minuteur gèle 4 secondes et la prochaine attaque contre ton temps est bloquée
 *  (Sable du Temps, Cri du Chef…). Contre un effet de groupe, seul son porteur est épargné. */
export const noixKola: PowerModule = {
  def: {
    id: "noix_kola",
    name: "Noix de Kola",
    category: "defense",
    icon: "hourglass",
    tone: "teal",
    rarity: "common",
    targetMode: "self",
    art: "/assets/power-cards/v2/noix_kola.webp",
    activationTitle: "NOIX DE KOLA",
    activationText: "Minuteur gelé 4 s, ton temps est protégé",
    activationTextOthers: "{activator} croque une noix de kola",
    description: "Gèle ton minuteur 4 secondes et bloque la prochaine attaque contre ton temps (Sable du Temps, Cri du Chef…) pendant la manche.",
    costCauris: 26,
    costNkap: 420,
    animTags: ["timer_self", "future_block"],
  },
  script: {
    id: "noix_kola",
    target: { count: "none" },
    steps: [
      {
        ops: [
          { op: "timerFreeze", player: "self", durationMs: 4000 },
          { op: "grantShield", player: "self", blocks: ["timer_attack"] },
        ],
        anim: [{ cue: "timerFx", player: "self", kind: "freeze", durationMs: 4000 }],
        /* La kola réveille :
           1. annonce (« {activator} croque une noix de kola » chez les autres) ;
           2. le minuteur du lanceur givre et s'arrête ;
           3. textes ; ensuite, pour tous : « 🌰 Temps protégé » sous son avatar jusqu'à ce qu'il serve. */
        choreo: {
          tracks: [
            { id: "gel", kind: "element", startMs: 0, durationMs: 1800, target: { element: "timer", player: "self" }, effect: "freeze", intensity: 2, tone: "teal" },
            { id: "lanceur", kind: "text", startMs: 900, durationMs: 1800, text: "Minuteur gelé 4 s, ton temps est protégé", at: { kind: "zone", zone: "hand", player: "self", dy: -24 }, size: "s", tone: "teal", audience: "activator" },
            { id: "temoin", kind: "text", startMs: 900, durationMs: 1800, text: "Le temps de {activator} est protégé", at: { kind: "screen", at: "tableCenter", dy: -10 }, size: "s", tone: "teal", audience: "others" },
          ],
        },
      },
    ],
  },
};
