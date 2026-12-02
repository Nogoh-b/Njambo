"use client";

/* Récompenses des chapitres de l'Académie (A9) : données une seule fois par
   compte. Nkap, Cauris ou carte Pouvoir seulement, montants plafonnés : un
   compte invité ne coûte rien à créer. */

import { useState } from "react";
import {
  ACADEMY_REWARD_CHAPTERS,
  ACADEMY_REWARD_LIMITS,
  validateAcademyRewards,
  type AcademyRewardChapter,
  type AcademyRewards,
} from "@/domain/academyRewards";
import type { Reward } from "@/domain";
import { useAcademyRewards } from "@/hooks/useAcademyRewards";
import { backendCallable } from "@/lib/backendCallable";
import { generateSecureId } from "@/lib/cryptoUtils";
import { adminErrorText } from "./adminApi";
import { AdminPanel } from "./adminUi";
import { RewardPicker } from "./RewardPicker";
import styles from "./AdminConsole.module.css";

const CHAPTER_LABELS: Record<AcademyRewardChapter, string> = {
  ch1: "Chapitre 1 · Suis la tendance",
  ch2: "Chapitre 2 · Prends la main",
  ch3: "Chapitre 3 · Le dernier pli et le 3",
  final: "Partie de fin",
  ch4: "Chapitre 4 · Les cartes Pouvoir",
};

export function AcademyRewardsPanel() {
  const live = useAcademyRewards();
  const [draft, setDraft] = useState<Record<AcademyRewardChapter, Reward[]> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const value: Record<AcademyRewardChapter, Reward[]> = draft ?? live;
  const issue = validateAcademyRewards(value);

  const save = async () => {
    setBusy(true); setMessage("");
    try {
      const call = backendCallable("saveAcademyRewards");
      await call({ idempotencyKey: `academy_${generateSecureId(24)}`, rewards: value as AcademyRewards });
      setMessage("Récompenses enregistrées. Elles valent pour les prochains chapitres terminés.");
      setDraft(null);
    } catch (cause) { setMessage(adminErrorText(cause)); }
    finally { setBusy(false); }
  };

  return (
    <AdminPanel
      title="Récompenses de l’Académie"
      subtitle={`Données une seule fois par compte, à la fin de chaque chapitre. Nkap (jusqu’à ${ACADEMY_REWARD_LIMITS.nkap}), Koris (jusqu’à ${ACADEMY_REWARD_LIMITS.cauris}) ou carte Pouvoir, ${ACADEMY_REWARD_LIMITS.perChapter} au plus par chapitre. Un invité reçoit les siennes en créant son compte.`}
    >
      {ACADEMY_REWARD_CHAPTERS.map((chapter) => (
        <div key={chapter} className={styles.field}>
          <span>{CHAPTER_LABELS[chapter]}</span>
          <RewardPicker
            value={value[chapter]}
            onChange={(next) => setDraft({ ...value, [chapter]: next })}
            errorFor={() => undefined}
            path={chapter}
          />
        </div>
      ))}
      {draft && issue && <p role="alert">{issue}</p>}
      <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={busy || !draft || Boolean(issue)} onClick={() => void save()}>
        {busy ? "Enregistrement…" : "Enregistrer les récompenses"}
      </button>
      {message && <p role="status">{message}</p>}
    </AdminPanel>
  );
}
