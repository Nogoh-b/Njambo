import type { PowerModule } from "../../engine/power/types";

/** Liane du Fon — la plus forte carte jouable de la cible est entravée pour son prochain tour,
 *  s'il lui reste au moins deux choix (le Sceau d'Entrave, mais sur sa meilleure carte). */
export const lianeFon: PowerModule = {
  def: {
    id: "liane_fon",
    name: "Liane du Fon",
    category: "offensive",
    icon: "cut",
    tone: "teal",
    rarity: "epic",
    targetMode: "opponent",
    art: "/assets/power-cards/v2/liane_fon.webp",
    activationTitle: "LIANE DU FON",
    activationText: "La plus forte carte de ta cible est entravée",
    activationTextOthers: "{activator} lance la liane du Fon sur {target}",
    description: "Entrave la plus forte carte jouable d'un adversaire pour son prochain tour, s'il dispose d'au moins deux choix.",
    costCauris: 58,
    costNkap: 930,
    animTags: ["hand_target_restrict"],
  },
  script: {
    id: "liane_fon",
    target: { count: "one", chooser: "activator" },
    steps: [
      {
        ops: [{
          op: "blockNextLegalCard",
          player: "target",
          select: { kind: "strongest" },
          minLegalChoices: 2,
        }],
        anim: [
          {
            cue: "highlightHandCard",
            player: "target",
            cards: "resolved:highlight",
            style: "locked",
            durationMs: 3200,
            delayMs: 1450,
            fx: { preset: "lock", tone: "teal", intensity: "spectacular" },
          },
          { cue: "toast", text: "La meilleure carte de {target} est entravée", tone: "teal" },
        ],
        /* La liane s'enroule :
           1. annonce (« {activator} lance la liane du Fon sur toi / sur {target} ») ;
           2. le sceau part de l'avatar du lanceur et se pose sur la carte entravée de la cible (de dos chez les autres) ;
           3. textes ; ensuite, jusqu'à sa carte : la carte entravée reste éteinte chez la cible, « 🔒 1 carte scellée » chez les autres. */
        choreo: {
          tracks: [
            { id: "liane", kind: "element", startMs: 0, durationMs: 1900, target: { element: "hand", player: "target" }, effect: "stamp", intensity: 3, tone: "teal" },
            { id: "lanceur", kind: "text", startMs: 1200, durationMs: 1800, text: "La meilleure carte de {target} est entravée", at: { kind: "screen", at: "tableCenter", dy: -10 }, size: "s", tone: "teal", audience: "activator" },
            { id: "cible", kind: "text", startMs: 1200, durationMs: 2200, text: "Ta meilleure carte est entravée ce tour", at: { kind: "zone", zone: "hand", player: "target", dy: -24 }, size: "s", tone: "teal", audience: "target" },
            { id: "temoin", kind: "text", startMs: 1200, durationMs: 1800, text: "La meilleure carte de {target} est entravée", at: { kind: "screen", at: "tableCenter", dy: -10 }, size: "s", tone: "teal", audience: "bystanders" },
          ],
        },
      },
    ],
  },
};
