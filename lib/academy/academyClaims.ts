/* Progression de l'Académie et récompenses du compte (A9). PUR.
   Un chapitre réclamé sur le compte vaut progression : il est « Validé » même
   sur un appareil où il n'a jamais été joué. */

import { chapterDone, type AcademyChapter } from "@/data/academy/course";
import { isAcademyRewardChapter, type AcademyRewardChapter } from "@/domain/academyRewards";

type Claims = Partial<Record<string, number>>;

/** Validé : fini sur cet appareil, ou déjà récompensé sur le compte. */
export function chapterValidated(chapter: AcademyChapter, doneSteps: Record<string, number>, claims: Claims): boolean {
  return chapterDone(chapter, doneSteps) || Boolean(claims[chapter.id]);
}

/** Chapitres finis sur cet appareil et pas encore récompensés sur le compte. */
export function chaptersToClaim(chapters: AcademyChapter[], doneSteps: Record<string, number>, claims: Claims): AcademyRewardChapter[] {
  return chapters.flatMap((chapter) => (
    isAcademyRewardChapter(chapter.id) && !claims[chapter.id] && chapterDone(chapter, doneSteps) ? [chapter.id] : []
  ));
}
