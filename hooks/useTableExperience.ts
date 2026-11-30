"use client";

/* Configuration publique d'expérience de table (`runtime_config/table_experience`).
   Un seul abonnement temps réel partagé pour toute l'application (connecté ou invité)
   via `useSyncExternalStore` — aucun impact sur les performances quand masterEnabled = false. */

import { useMemo, useSyncExternalStore } from "react";
import {
  DEFAULT_TABLE_EXPERIENCE_CONFIG,
  TABLE_EXPERIENCE_DOC,
  normalizeTableExperienceConfig,
  resolveTableFeatures,
  type ResolvedTableFeatures,
  type TableExperienceConfig,
  type TableFeatureContext,
} from "@/domain/tableExperience";
import { db } from "@/lib/firebase";
import { doc, onSnapshot } from "@/lib/firestoreClient";

interface TableExperienceSnapshot {
  config: TableExperienceConfig;
  loading: boolean;
  error: boolean;
}

const INITIAL_SNAPSHOT: TableExperienceSnapshot = {
  config: DEFAULT_TABLE_EXPERIENCE_CONFIG,
  loading: true,
  error: false,
};

let currentSnapshot: TableExperienceSnapshot = INITIAL_SNAPSHOT;
const listeners = new Set<() => void>();
let unsubscribeFirestore: (() => void) | null = null;

function emit(next: TableExperienceSnapshot) {
  currentSnapshot = next;
  listeners.forEach((listener) => listener());
}

function ensureSubscribed() {
  if (unsubscribeFirestore || typeof window === "undefined") return;
  try {
    unsubscribeFirestore = onSnapshot(
      doc(db, "runtime_config", TABLE_EXPERIENCE_DOC),
      (snapshot) => {
        emit({
          config: normalizeTableExperienceConfig(snapshot.exists() ? snapshot.data() : undefined),
          loading: false,
          error: false,
        });
      },
      () => {
        emit({
          config: currentSnapshot.config,
          loading: false,
          error: true,
        });
      },
    );
  } catch {
    unsubscribeFirestore = null;
    emit({
      config: DEFAULT_TABLE_EXPERIENCE_CONFIG,
      loading: false,
      error: false,
    });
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

function getSnapshot(): TableExperienceSnapshot {
  return currentSnapshot;
}

function getServerSnapshot(): TableExperienceSnapshot {
  return INITIAL_SNAPSHOT;
}

export function applyTableExperienceSnapshot(raw: unknown): void {
  emit({
    config: normalizeTableExperienceConfig(raw),
    loading: false,
    error: false,
  });
}

export function retryTableExperienceSubscription(): void {
  if (unsubscribeFirestore) {
    unsubscribeFirestore();
    unsubscribeFirestore = null;
  }
  emit({
    config: currentSnapshot.config,
    loading: true,
    error: false,
  });
  ensureSubscribed();
}

export function useTableExperience(): TableExperienceSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Raccourci pour la table de jeu : résout directement les flags actifs pour le contexte courant. */
export function useResolvedTableFeatures(context: TableFeatureContext): {
  config: TableExperienceConfig;
  features: ResolvedTableFeatures;
  loading: boolean;
} {
  const { config, loading } = useTableExperience();
  const { mode, uid, motionLevel, playerSocialEnabled } = context;
  const features = useMemo(
    () => resolveTableFeatures(config, { mode, uid, motionLevel, playerSocialEnabled }),
    [config, mode, uid, motionLevel, playerSocialEnabled],
  );
  return { config, features, loading };
}
