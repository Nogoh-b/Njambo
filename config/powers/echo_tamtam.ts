import type { PowerModule } from "../../engine/power/types";

/** Écho du Tam-tam — rejoue à ton profit le dernier pouvoir joué par un adversaire pendant la manche.
 *  S'il visait quelqu'un, il vise son lanceur d'origine ; s'il visait tous les adversaires, il vise les tiens.
 *  Ne se répètent pas : les cartes à clic (Troc Ciblé, Pacte des Mains), les activations secrètes et un autre écho.
 *  Rien à rejouer : la carte n'est pas consommée. La mise en scène est celle de la carte rejouée. */
export const echoTamtam: PowerModule = {
  def: {
    id: "echo_tamtam",
    name: "Écho du Tam-tam",
    category: "tactical",
    icon: "sound",
    tone: "gold",
    rarity: "epic",
    targetMode: "none",
    art: "/assets/power-cards/v2/echo_tamtam.webp",
    activationTitle: "ÉCHO DU TAM-TAM",
    activationText: "Tu rejoues le dernier pouvoir d'un adversaire",
    activationTextOthers: "{activator} fait résonner le tam-tam",
    description: "Rejoue à ton profit le dernier pouvoir joué par un adversaire cette manche ; s'il visait quelqu'un, il vise son lanceur.",
    costCauris: 56,
    costNkap: 920,
    animTags: [],
  },
  script: {
    id: "echo_tamtam",
    target: { count: "none" },
    steps: [{ ops: [{ op: "echoLastPower" }] }],
  },
};
