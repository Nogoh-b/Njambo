"use client";

/* Hub de l'Académie (A6) : les chapitres, leur statut, Jouer ou Rejouer, et la
   récompense de chacun (A9). Un chapitre « bientôt » et le Dojo (A10) restent
   grisés tant qu'ils n'existent pas. */

import { useSyncExternalStore } from "react";
import type { AcademyChapter } from "@/data/academy/course";
import { isAcademyRewardChapter, type AcademyRewards } from "@/domain/academyRewards";
import { academyProgress } from "@/lib/academy/academyProgress";
import { chapterValidated } from "@/lib/academy/academyClaims";
import { academyRewardLabel } from "@/lib/academy/rewardLabel";
import styles from "./AcademyChapters.module.css";

interface AcademyChaptersProps {
  /** Les chapitres jouables avec la config du moment (`availableChapters`). */
  chapters: AcademyChapter[];
  rewards: AcademyRewards;
  /** Chapitres déjà récompensés sur le compte. */
  claims: Record<string, number | undefined>;
  /** Compte connecté : sinon la récompense attend la création du compte. */
  signedIn: boolean;
  onPlay?: (chapter: AcademyChapter) => void;
  /** Chapitre des pouvoirs validé : rejouer le parcours « équiper ma carte » (A13). */
  onEquipTour?: () => void;
}

export function AcademyChapters({ chapters, rewards, claims, signedIn, onPlay, onEquipTour }: AcademyChaptersProps) {
  const progress = useSyncExternalStore(academyProgress.subscribe, academyProgress.getSnapshot, academyProgress.getServerSnapshot);
  const playable = chapters.filter((chapter) => !chapter.soon);
  const done = playable.filter((chapter) => chapterValidated(chapter, progress.steps, claims)).length;

  return (
    <div className={styles.hub}>
      <div className={styles.progress} aria-label={`${done} chapitres validés sur ${playable.length}`}>
        <span>{done} / {playable.length} validés</span>
        <span className={styles.bar} aria-hidden="true">
          <span className={styles.fill} style={{ width: `${(done / playable.length) * 100}%` }} />
        </span>
      </div>

      <ol className={styles.list}>
        {chapters.map((chapter) => {
          const validated = chapterValidated(chapter, progress.steps, claims);
          const status = chapter.soon ? "Bientôt" : validated ? "Validé" : "À faire";
          const reward = isAcademyRewardChapter(chapter.id) ? rewards[chapter.id].map(academyRewardLabel).join(" + ") : "";
          const claimed = Boolean(claims[chapter.id]);
          return (
            <li key={chapter.id} className={`${styles.row}${chapter.soon ? ` ${styles.soon}` : ""}`}>
              <div className={styles.copy}>
                <span className={styles.kicker}>{chapter.kicker}</span>
                <strong>{chapter.title}</strong>
                <small>{chapter.summary}</small>
                {reward && !chapter.soon && (
                  <span className={`${styles.reward}${claimed ? ` ${styles.rewardClaimed}` : ""}`}>
                    {claimed
                      ? `Reçu : ${reward}`
                      : validated && !signedIn
                        ? `Crée ton compte pour recevoir ${reward}`
                        : `À gagner : ${reward}`}
                  </span>
                )}
                {chapter.powers && validated && onEquipTour && (
                  <button type="button" data-nj-skin="none" className={styles.tourLink} onClick={onEquipTour}>
                    Revoir : équiper ma carte ›
                  </button>
                )}
              </div>
              <div className={styles.side}>
                <span className={`${styles.status} ${validated ? styles.statusDone : chapter.soon ? styles.statusSoon : styles.statusTodo}`}>{status}</span>
                {!chapter.soon && (
                  <button
                    type="button"
                    data-nj-skin="none"
                    className={`${styles.play}${validated ? ` ${styles.replay}` : ""}`}
                    onClick={() => onPlay?.(chapter)}
                    disabled={!onPlay}
                  >
                    {validated ? "Rejouer" : "Jouer"}
                  </button>
                )}
              </div>
            </li>
          );
        })}
        <li className={`${styles.row} ${styles.soon}`}>
          <div className={styles.copy}>
            <span className={styles.kicker}>Dojo des Pouvoirs</span>
            <strong>Essaie chaque carte sur la table</strong>
            <small>Une situation prête pour chaque pouvoir</small>
          </div>
          <div className={styles.side}>
            <span className={`${styles.status} ${styles.statusSoon}`}>Bientôt</span>
          </div>
        </li>
      </ol>
    </div>
  );
}
