/* Libellé court d'une récompense de chapitre, pour le hub de l'Académie. */

import { POWER_CARDS_BY_ID } from "@/config/powerCards";
import type { AcademyReward } from "@/domain/academyRewards";

export function academyRewardLabel(reward: AcademyReward): string {
  if (reward.type === "nkap") return `${reward.amount} Nkap`;
  if (reward.type === "cauris") return `${reward.amount} Cauris`;
  return `Carte ${POWER_CARDS_BY_ID[reward.cardId]?.name ?? reward.cardId}`;
}
