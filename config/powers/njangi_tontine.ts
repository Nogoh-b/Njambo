import type { PowerModule } from "../../engine/power/types";

/** Njangi, la Tontine — 80 % de ta mise remboursés si tu perds la manche (la grande sœur du Cauris Chanceux).
 *  Se joue avant le dernier pli, quand l'issue n'est pas encore connue. */
export const njangiTontine: PowerModule = {
  def: {
    id: "njangi_tontine",
    name: "Njangi, la Tontine",
    category: "economy",
    icon: "users",
    tone: "gold",
    rarity: "epic",
    targetMode: "self",
    art: "/assets/power-cards/v2/njangi_tontine.webp",
    activationTitle: "NJANGI",
    activationText: "80 % de ta mise remboursés si tu perds",
    activationTextOthers: "{activator} cotise à la tontine",
    description: "Récupère 80 % de ta mise si tu perds la manche. Se joue avant le dernier pli.",
    costCauris: 50,
    costNkap: 820,
    animTags: ["result_economy"],
  },
  script: {
    id: "njangi_tontine",
    target: { count: "none" },
    conditions: [{ kind: "notLastTrick" }],
    steps: [
      {
        ops: [{ op: "refundOnLoss", player: "self", ratio: 0.8 }],
        anim: [{ cue: "avatarAura", player: "self", style: "lucky" }],
        /* La tontine : un cauris se pose sur l'avatar (« Assuré »), puis, pour tous, « 🐚 Assuré · 80 % si défaite »
           sous son avatar jusqu'au dernier pli. */
        choreo: {
          tracks: [
            { id: "cotisation", kind: "element", startMs: 0, durationMs: 1800, target: { element: "avatar", player: "self" }, effect: "cowrie", label: "Assuré", intensity: 2 },
            { id: "lanceur", kind: "text", startMs: 1000, durationMs: 1900, text: "Si tu perds la manche : 80 % de ta mise remboursés", at: { kind: "screen", at: "tableCenter", dy: -14 }, size: "s", tone: "gold", audience: "activator" },
            { id: "temoin", kind: "text", startMs: 1000, durationMs: 1900, text: "{activator} récupère 80 % de sa mise s'il perd", at: { kind: "screen", at: "tableCenter", dy: -14 }, size: "s", tone: "gold", audience: "others" },
          ],
        },
      },
    ],
  },
};
