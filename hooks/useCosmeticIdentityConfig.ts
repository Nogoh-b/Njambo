"use client";

/* Configuration admin de l'identité cosmétique joueur (`runtime_config/cosmetics_identity`).
   Un seul abonnement Firestore partagé pour toute l'application. */

import { useSyncExternalStore } from "react";
import {
  COSMETIC_IDENTITY_DOC,
  DEFAULT_COSMETIC_IDENTITY_CONFIG,
  readCosmeticIdentityConfig,
  type CosmeticIdentityConfig,
} from "@/domain";
import { db } from "@/lib/firebase";
import { doc, onSnapshot } from "@/lib/firestoreClient";

let currentConfig: CosmeticIdentityConfig = DEFAULT_COSMETIC_IDENTITY_CONFIG;
const listeners = new Set<() => void>();
let unsubscribeFirestore: (() => void) | null = null;

function sameConfig(a: CosmeticIdentityConfig, b: CosmeticIdentityConfig): boolean {
  return (
    a.enabled === b.enabled &&
    a.showIdentityCard === b.showIdentityCard &&
    a.allowPersonalTableSkinAlways === b.allowPersonalTableSkinAlways &&
    a.enabledTypes.length === b.enabledTypes.length &&
    a.enabledTypes.every((t, i) => t === b.enabledTypes[i])
  );
}

export function applyCosmeticIdentitySnapshot(next: CosmeticIdentityConfig): void {
  const normalized = readCosmeticIdentityConfig(next);
  if (sameConfig(currentConfig, normalized)) return;
  currentConfig = normalized;
  listeners.forEach((listener) => listener());
}

function ensureSubscribed() {
  if (unsubscribeFirestore || typeof window === "undefined") return;
  try {
    unsubscribeFirestore = onSnapshot(
      doc(db, "runtime_config", COSMETIC_IDENTITY_DOC),
      (snapshot) => {
        applyCosmeticIdentitySnapshot(readCosmeticIdentityConfig(snapshot.exists() ? snapshot.data() : undefined));
      },
      () => {
        /* hors ligne : conserve les valeurs par défaut */
      },
    );
  } catch {
    unsubscribeFirestore = null;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  ensureSubscribed();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && unsubscribeFirestore) {
      unsubscribeFirestore();
      unsubscribeFirestore = null;
    }
  };
}

export function useCosmeticIdentityConfig(): CosmeticIdentityConfig {
  return useSyncExternalStore(subscribe, () => currentConfig, () => DEFAULT_COSMETIC_IDENTITY_CONFIG);
}
