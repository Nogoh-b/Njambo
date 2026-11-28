/* ═══════════════ Récompenses de l'Académie (A9) ═══════════════
   Données par le serveur une seule fois par compte et par chapitre
   (commande claimAcademyReward). Montants modestes et réglables dans l'admin
   (runtime_config/academy) : un compte ne coûte rien à créer, donc rien
   d'achetable avec de l'argent réel. PUR : partagé client et serveur. */

import type { Reward } from "./catalog";
import type { CardRarity } from "./economy";

/** Chapitres récompensés : identifiants du hub (data/academy/course.ts). */
export const ACADEMY_REWARD_CHAPTERS = ["ch1", "ch2", "ch3", "final", "ch4"] as const;
export type AcademyRewardChapter = (typeof ACADEMY_REWARD_CHAPTERS)[number];

/** Une récompense de chapitre : des Nkap, des Cauris ou une carte Pouvoir. */
export type AcademyReward = Extract<Reward, { type: "nkap" | "cauris" | "card" }>;
export type AcademyRewards = Record<AcademyRewardChapter, AcademyReward[]>;

/** Bornes réglables dans l'admin (montants modestes : un compte invité ne coûte rien). */
export const ACADEMY_REWARD_LIMITS = { nkap: 5_000, cauris: 100, perChapter: 3 } as const;

/** Valeurs de départ du plan (docs/academie-suivi.md, A9). La carte du chapitre 4 est une commune (D5). */
export const DEFAULT_ACADEMY_REWARDS: AcademyRewards = {
  ch1: [{ type: "nkap", amount: 100 }],
  ch2: [{ type: "nkap", amount: 100 }],
  ch3: [{ type: "nkap", amount: 100 }],
  final: [{ type: "cauris", amount: 20 }],
  ch4: [{ type: "card", cardId: "tambour_appel", rarity: "village" }],
};

const RARITIES: CardRarity[] = ["village", "notable", "chef", "ancetre"];

export const isAcademyRewardChapter = (value: unknown): value is AcademyRewardChapter =>
  ACADEMY_REWARD_CHAPTERS.includes(value as AcademyRewardChapter);

const amountIn = (value: unknown, max: number) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max;

/** Une récompense valide, ou null. */
function readReward(raw: unknown): AcademyReward | null {
  if (!raw || typeof raw !== "object") return null;
  const reward = raw as Record<string, unknown>;
  if (reward.type === "nkap" && amountIn(reward.amount, ACADEMY_REWARD_LIMITS.nkap)) return { type: "nkap", amount: reward.amount as number };
  if (reward.type === "cauris" && amountIn(reward.amount, ACADEMY_REWARD_LIMITS.cauris)) return { type: "cauris", amount: reward.amount as number };
  if (reward.type === "card" && typeof reward.cardId === "string" && reward.cardId.length > 0 && reward.cardId.length <= 64) {
    const rarity = RARITIES.includes(reward.rarity as CardRarity) ? (reward.rarity as CardRarity) : "village";
    return { type: "card", cardId: reward.cardId, rarity };
  }
  return null;
}

/** Lecture tolérante de runtime_config/academy : chapitre absent → valeur par défaut, récompense invalide ignorée. */
export function normalizeAcademyRewards(raw: unknown): AcademyRewards {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(ACADEMY_REWARD_CHAPTERS.map((chapter) => {
    const list = source[chapter];
    if (!Array.isArray(list)) return [chapter, DEFAULT_ACADEMY_REWARDS[chapter]];
    return [chapter, list.flatMap((reward) => readReward(reward) ?? []).slice(0, ACADEMY_REWARD_LIMITS.perChapter)];
  })) as AcademyRewards;
}

/** Validation stricte de l'admin : null si tout est valide, sinon la raison. */
export function validateAcademyRewards(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "Récompenses absentes.";
  const source = raw as Record<string, unknown>;
  for (const chapter of ACADEMY_REWARD_CHAPTERS) {
    const list = source[chapter];
    if (!Array.isArray(list)) return `Chapitre ${chapter} : liste absente.`;
    if (list.length > ACADEMY_REWARD_LIMITS.perChapter) return `Chapitre ${chapter} : ${ACADEMY_REWARD_LIMITS.perChapter} récompenses au plus.`;
    if (list.some((reward) => readReward(reward) === null)) {
      return `Chapitre ${chapter} : Nkap (1 à ${ACADEMY_REWARD_LIMITS.nkap}), Cauris (1 à ${ACADEMY_REWARD_LIMITS.cauris}) ou carte Pouvoir seulement.`;
    }
  }
  return null;
}

/** Carte Pouvoir offerte par un chapitre (la première), ou null : c'est elle que le parcours A13 fait équiper. */
export function academyRewardCard(rewards: AcademyRewards, chapter: AcademyRewardChapter): string | null {
  const card = rewards[chapter].find((reward) => reward.type === "card");
  return card?.type === "card" ? card.cardId : null;
}

/** Chapitres déjà récompensés d'un compte (inventaire : `academyClaims`, chapitre → date). */
export function academyClaimsOf(inventory: Record<string, unknown> | undefined): Partial<Record<AcademyRewardChapter, number>> {
  const raw = inventory?.academyClaims;
  if (!raw || typeof raw !== "object") return {};
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).filter(([chapter, at]) => isAcademyRewardChapter(chapter) && typeof at === "number"),
  ) as Partial<Record<AcademyRewardChapter, number>>;
}
