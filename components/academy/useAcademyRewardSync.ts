"use client";

/* Récompenses de l'Académie (A9), côté client.
   Un chapitre fini en local est réclamé auprès du serveur dès qu'un compte est
   connecté, y compris ceux finis en invité avant de créer le compte (un invité
   n'a pas de portefeuille). Le serveur refuse un second crédit ; les chapitres
   réclamés, gardés sur le compte, valent aussi progression sur un autre appareil. */

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { availableChapters } from "@/data/academy/course";
import { academyClaimsOf } from "@/domain/academyRewards";
import { useOptionalEconomy } from "@/contexts/EconomyContext";
import { useAuth } from "@/hooks/useAuth";
import { chaptersToClaim } from "@/lib/academy/academyClaims";
import { academyProgress } from "@/lib/academy/academyProgress";
import type { GameConfig } from "@/types/game";

/** Chapitres réclamés par le compte connecté (vide pour un invité). */
export function useAcademyClaims() {
  const economy = useOptionalEconomy();
  const inventory = economy?.inventory;
  return useMemo(() => academyClaimsOf(inventory), [inventory]);
}

/** Monté une fois au niveau de l'application : réclame chaque chapitre fini pas encore récompensé. */
export function useAcademyRewardSync(cfg: GameConfig) {
  const { user } = useAuth();
  const economy = useOptionalEconomy();
  const progress = useSyncExternalStore(academyProgress.subscribe, academyProgress.getSnapshot, academyProgress.getServerSnapshot);
  const claims = useAcademyClaims();
  /** Réclamations envoyées (compte:chapitre) : une seule requête à la fois par chapitre. */
  const sent = useRef(new Set<string>());
  const signedIn = Boolean(user && !user.isAnonymous);
  // Portefeuille chargé : le profil existe côté serveur.
  const ready = signedIn && Boolean(economy?.economy);
  const command = economy?.command;
  const uid = user?.uid;

  useEffect(() => {
    if (!ready || !command || !uid) return;
    for (const chapterId of chaptersToClaim(availableChapters(cfg), progress.steps, claims)) {
      const key = `${uid}:${chapterId}`;
      if (sent.current.has(key)) continue;
      sent.current.add(key);
      command("claimAcademyReward", { chapterId }).catch((error: unknown) => {
        // Déjà réclamé ailleurs : l'inventaire le dira. Autre erreur : on réessaiera au prochain changement.
        if (!String((error as Error)?.message ?? error).includes("ACADEMY_ALREADY_CLAIMED")) sent.current.delete(key);
      });
    }
  }, [ready, command, uid, cfg, claims, progress]);
}
