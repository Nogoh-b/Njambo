import type { PowerModule } from "../../engine/power/types";

/** Gris-gris — bloque la prochaine carte qui veut t'imposer, t'interdire ou te sceller une carte
 *  (Coupe-Circuit, Filet du Pêcheur, Sceau d'Entrave, Liane du Fon…), jusqu'à la fin de la manche. */
export const grisGris: PowerModule = {
  def: {
    id: "gris_gris",
    name: "Gris-gris",
    category: "defense",
    icon: "sparkle",
    tone: "cobalt",
    rarity: "rare",
    targetMode: "self",
    art: "/assets/power-cards/v2/gris_gris.webp",
    activationTitle: "GRIS-GRIS",
    activationText: "La prochaine entrave contre toi est bloquée",
    activationTextOthers: "{activator} noue un gris-gris",
    description: "Bloque la prochaine carte qui veut t'imposer, t'interdire ou te sceller une carte (Coupe-Circuit, Filet, Sceau…) pendant la manche.",
    costCauris: 34,
    costNkap: 560,
    animTags: ["future_block"],
  },
  script: {
    id: "gris_gris",
    target: { count: "none" },
    steps: [
      {
        ops: [{ op: "grantShield", player: "self", blocks: ["restrict"] }],
        anim: [{ cue: "avatarAura", player: "self", style: "lucky", fx: { preset: "mystic", tone: "cobalt" } }],
        /* L'amulette se noue :
           1. annonce (« {activator} noue un gris-gris » chez les autres) ;
           2. un halo cobalt entoure l'avatar du lanceur ;
           3. textes ; ensuite, pour tous : « 🧿 Protégé des entraves » sous son avatar jusqu'à ce qu'il serve. */
        choreo: {
          tracks: [
            { id: "halo", kind: "element", startMs: 0, durationMs: 1600, target: { element: "avatar", player: "self" }, effect: "halo", intensity: 2, tone: "cobalt" },
            { id: "eclats", kind: "screen", startMs: 200, durationMs: 900, effect: "particles", preset: "mystic", tone: "cobalt", intensity: 2, at: { kind: "zone", zone: "timer", player: "self" } },
            { id: "lanceur", kind: "text", startMs: 900, durationMs: 1800, text: "La prochaine entrave contre toi sera bloquée", at: { kind: "screen", at: "tableCenter", dy: -14 }, size: "s", tone: "cobalt", audience: "activator" },
            { id: "temoin", kind: "text", startMs: 900, durationMs: 1800, text: "{activator} ne peut plus être entravé", at: { kind: "screen", at: "tableCenter", dy: -14 }, size: "s", tone: "cobalt", audience: "others" },
          ],
        },
      },
    ],
  },
};
