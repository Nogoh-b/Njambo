import type { PowerModule } from "../../engine/power/types";

/** Miroir du Marabout — la prochaine attaque ciblée contre toi est RENVOYÉE à son lanceur quand elle s'y prête
 *  (temps retiré, carte imposée ou scellée : Sable du Temps, Coupe-Circuit, Filet, Sceau, Liane…) ; les autres
 *  attaques ciblées (lecture de main, échanges) sont simplement bloquées. */
export const miroirMarabout: PowerModule = {
  def: {
    id: "miroir_marabout",
    name: "Miroir du Marabout",
    category: "defense",
    icon: "sparkle",
    tone: "cobalt",
    rarity: "legendary",
    targetMode: "self",
    art: "/assets/power-cards/v2/miroir_marabout.webp",
    activationTitle: "MIROIR DU MARABOUT",
    activationText: "La prochaine attaque contre toi est renvoyée",
    activationTextOthers: "{activator} dresse le miroir du marabout",
    description: "La prochaine attaque ciblée contre toi est renvoyée à son lanceur (temps retiré, carte imposée ou scellée) ; sinon elle est bloquée.",
    costCauris: 75,
    costNkap: 1250,
    animTags: ["future_block"],
  },
  script: {
    id: "miroir_marabout",
    target: { count: "none" },
    steps: [
      {
        ops: [{ op: "grantShield", player: "self", blocks: ["targeted"], reflect: true }],
        anim: [{ cue: "avatarAura", player: "self", style: "shield", fx: { preset: "shield", tone: "cobalt" } }],
        /* Le miroir se dresse :
           1. annonce (« {activator} dresse le miroir du marabout » chez les autres) ;
           2. un halo argenté entoure l'avatar du lanceur, éclats de lumière ;
           3. textes ; ensuite, pour tous : « 🪞 Miroir » sous son avatar jusqu'au renvoi ;
           au renvoi (PowerFxOrchestrator) : l'attaque s'écrase sur le dôme puis repart vers son lanceur, « RENVOYÉ ». */
        choreo: {
          tracks: [
            { id: "miroir", kind: "element", startMs: 0, durationMs: 1700, target: { element: "avatar", player: "self" }, effect: "halo", intensity: 3, tone: "cobalt" },
            { id: "eclats", kind: "screen", startMs: 250, durationMs: 900, effect: "particles", preset: "shield", tone: "cobalt", intensity: 2, at: { kind: "zone", zone: "timer", player: "self" } },
            { id: "lanceur", kind: "text", startMs: 1000, durationMs: 1900, text: "La prochaine attaque contre toi sera renvoyée", at: { kind: "screen", at: "tableCenter", dy: -14 }, size: "s", tone: "cobalt", audience: "activator" },
            { id: "temoin", kind: "text", startMs: 1000, durationMs: 1900, text: "Attaquer {activator} pourrait se retourner contre vous", at: { kind: "screen", at: "tableCenter", dy: -14 }, size: "s", tone: "cobalt", audience: "others" },
          ],
        },
      },
    ],
  },
};
