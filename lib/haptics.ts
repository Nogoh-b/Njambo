"use client";

/* ═══════════════ Retours haptiques mobiles (Vibration API) ═══════════════
   Impulsions courtes et discrètes pour le tactile sur téléphone (Android / PWA).
   - Désactivable depuis les Options (stocké séparément dans localStorage).
   - Respecte `prefers-reduced-motion: reduce` et reste silencieux si le
     navigateur ne supporte pas `navigator.vibrate`. */

import { useSyncExternalStore } from "react";

const STORAGE_KEY = "njambo-haptics-v1";

export type HapticPattern =
  | "cardTap"
  | "cardLand"
  | "turnStart"
  | "dominance"
  | "ngata"
  | "power"
  | "error";

const PATTERNS: Record<HapticPattern, number | number[]> = {
  cardTap: 8,
  cardLand: 10,
  turnStart: 14,
  dominance: [12, 26, 16],
  ngata: [14, 28, 18, 28, 22],
  power: [14, 24, 20],
  error: [18, 36, 18],
};

let enabledCache: boolean | null = null;
const listeners = new Set<() => void>();

function readEnabled(): boolean {
  if (enabledCache !== null) return enabledCache;
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    enabledCache = raw !== "0";
  } catch {
    enabledCache = true;
  }
  return enabledCache;
}

export function getHapticsEnabled(): boolean {
  return readEnabled();
}

export function setHapticsEnabled(next: boolean): void {
  enabledCache = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {
      /* stockage indisponible */
    }
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useHapticsEnabled(): boolean {
  return useSyncExternalStore(subscribe, getHapticsEnabled, () => true);
}

/** Déclenche une micro-vibration mobile si autorisée et supportée. */
export function triggerHaptic(pattern: HapticPattern): void {
  if (typeof window === "undefined" || typeof navigator === "undefined") return;
  if (!readEnabled()) return;
  if (typeof navigator.vibrate !== "function") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  try {
    navigator.vibrate(PATTERNS[pattern]);
  } catch {
    /* ignore les restrictions navigateur avant geste utilisateur */
  }
}
