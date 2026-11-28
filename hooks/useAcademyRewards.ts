"use client";

import { useEffect, useState } from "react";
import { DEFAULT_ACADEMY_REWARDS, normalizeAcademyRewards } from "@/domain/academyRewards";
import { db } from "@/lib/firebase";
import { doc, onSnapshot } from "@/lib/firestoreClient";

/** Récompenses des chapitres de l'Académie (runtime_config/academy : lisible connectés et invités). */
export function useAcademyRewards() {
  const [rewards, setRewards] = useState(DEFAULT_ACADEMY_REWARDS);

  useEffect(() => {
    try {
      return onSnapshot(
        doc(db, "runtime_config", "academy"),
        (snapshot) => setRewards(normalizeAcademyRewards(snapshot.data()?.rewards)),
        () => {},
      );
    } catch {
      return undefined;
    }
  }, []);

  return rewards;
}
