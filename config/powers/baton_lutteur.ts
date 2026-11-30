import type { PowerModule } from "../../engine/power/types";

/** Bâton du Lutteur — ta prochaine carte gagne +1 valeur virtuelle (max 10), la version légère de l'Éclair du Mfoundi.
 *  Un 3 renforcé gagne le pli avec sa valeur effective mais ne double plus au dernier tour. */
export const batonLutteur: PowerModule = {
  def: {
    id: "baton_lutteur",
    name: "Bâton du Lutteur",
    category: "offensive",
    icon: "spark",
    tone: "gold",
    rarity: "common",
    targetMode: "self",
    art: "/assets/power-cards/v2/baton_lutteur.webp",
    activationTitle: "BÂTON DU LUTTEUR",
    activationText: "Ta prochaine carte frappe +1",
    activationTextOthers: "{activator} brandit le bâton du lutteur",
    description: "Ta prochaine carte gagne +1 valeur virtuelle, max 10. Un 3 renforcé ne double pas au dernier tour.",
    costCauris: 22,
    costNkap: 350,
    animTags: ["hand_self_boost"],
  },
  script: {
    id: "baton_lutteur",
    target: { count: "none" },
    steps: [
      {
        ops: [{ op: "boostNextCard", player: "self", valueBonus: 1 }],
        /* Le lutteur frappe le sol : la main du lanceur tremble et s'illumine ; ensuite, jusqu'à la carte jouée,
           « ⚡ +1 » (PowerChargeLayer) ; à la pose, la carte frappe. */
        choreo: {
          tracks: [
            { id: "frappe", kind: "screen", startMs: 0, durationMs: 350, effect: "shake", intensity: 2 },
            { id: "main", kind: "element", startMs: 100, durationMs: 1100, target: { element: "hand", player: "self" }, effect: "glow", intensity: 2, tone: "gold" },
            { id: "lanceur", kind: "text", startMs: 700, durationMs: 1600, text: "+1 sur ta prochaine carte", at: { kind: "zone", zone: "hand", player: "self", dy: -24 }, size: "s", tone: "gold", audience: "activator" },
            { id: "temoin", kind: "text", startMs: 700, durationMs: 1600, text: "{activator} brandit le bâton du lutteur", at: { kind: "screen", at: "tableCenter", dy: -10 }, size: "s", tone: "gold", audience: "others" },
          ],
        },
      },
    ],
  },
};
