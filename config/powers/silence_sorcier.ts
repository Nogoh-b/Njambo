import type { PowerModule } from "../../engine/power/types";

/** Silence du Sorcier — le prochain pouvoir joué par un adversaire pendant la manche est annulé : consommé sans effet.
 *  Une activation secrète (Masque du Bluffeur) lui échappe : personne ne la voit. */
export const silenceSorcier: PowerModule = {
  def: {
    id: "silence_sorcier",
    name: "Silence du Sorcier",
    category: "defense",
    icon: "sparkle",
    tone: "pink",
    rarity: "epic",
    targetMode: "none",
    art: "/assets/power-cards/v2/silence_sorcier.webp",
    activationTitle: "SILENCE DU SORCIER",
    activationText: "Le prochain pouvoir adverse sera annulé",
    activationTextOthers: "{activator} impose le silence",
    description: "Le prochain pouvoir joué par un adversaire pendant cette manche est annulé : il est consommé sans effet.",
    costCauris: 60,
    costNkap: 980,
    animTags: ["future_block"],
  },
  script: {
    id: "silence_sorcier",
    target: { count: "none" },
    steps: [
      {
        ops: [{ op: "counterNextPower" }],
        /* Le silence tombe : la table s'assombrit, une brume rose part de l'avatar du lanceur ; ensuite, pour tous,
           « 🤫 Silence » sous son avatar jusqu'à ce qu'il annule un pouvoir (« ANNULÉ »). */
        choreo: {
          tracks: [
            { id: "ombre", kind: "screen", startMs: 0, durationMs: 1200, effect: "darken", intensity: 2 },
            { id: "brume", kind: "screen", startMs: 150, durationMs: 1000, effect: "particles", preset: "revealMist", tone: "pink", intensity: 2, at: { kind: "zone", zone: "timer", player: "self" } },
            { id: "halo", kind: "element", startMs: 200, durationMs: 1400, target: { element: "avatar", player: "self" }, effect: "halo", intensity: 2, tone: "pink" },
            { id: "lanceur", kind: "text", startMs: 900, durationMs: 1900, text: "Le prochain pouvoir adverse sera annulé", at: { kind: "screen", at: "tableCenter", dy: -14 }, size: "s", tone: "pink", audience: "activator" },
            { id: "temoin", kind: "text", startMs: 900, durationMs: 1900, text: "Silence : le prochain pouvoir sera annulé", at: { kind: "screen", at: "tableCenter", dy: -14 }, size: "s", tone: "pink", audience: "others" },
          ],
        },
      },
    ],
  },
};
