"use client";

/* ═══════════════ Store client des faces de cartes à jouer ═══════════════
   Synchronisé en temps réel depuis `runtime_config/asset_pack` (champ
   `cardFace`) via `useAssetPackSync`, avec persistance `localStorage` et
   synchronisation inter-onglets. */

import { useSyncExternalStore } from "react";
import {
  DEFAULT_CARD_FACE_CONFIG,
  readCardFaceConfig,
  type CardFaceConfig,
} from "@/domain/cardFaces";

const STORAGE_KEY = "njambo-card-face";

let globalConfig: CardFaceConfig = DEFAULT_CARD_FACE_CONFIG;
let playerOverride: CardFaceConfig | null = null;
let current: CardFaceConfig = DEFAULT_CARD_FACE_CONFIG;
const listeners = new Set<() => void>();
const globalListeners = new Set<() => void>();
let started = false;

function sameConfig(a: CardFaceConfig, b: CardFaceConfig): boolean {
  return a.face === b.face && a.fourColor === b.fourColor;
}

function recomputeCurrent(): void {
  const next = playerOverride ?? globalConfig;
  if (sameConfig(current, next)) return;
  current = next;
  listeners.forEach((listener) => listener());
}

function readStored(): CardFaceConfig | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return readCardFaceConfig(JSON.parse(raw));
  } catch {
    return null;
  }
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  const cached = readStored();
  if (cached) {
    globalConfig = cached;
    current = playerOverride ?? globalConfig;
  }
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    const next = readStored() ?? DEFAULT_CARD_FACE_CONFIG;
    if (sameConfig(globalConfig, next)) return;
    globalConfig = next;
    globalListeners.forEach((listener) => listener());
    recomputeCurrent();
  });
}

start();

export function getCardFaceConfig(): CardFaceConfig {
  return current;
}

export function getGlobalCardFaceConfig(): CardFaceConfig {
  return globalConfig;
}

export function setCardFaceConfig(next: Partial<CardFaceConfig>, persist = true): void {
  const merged = readCardFaceConfig({ ...globalConfig, ...next });
  if (persist && typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    } catch {
      /* stockage indisponible (navigation privée / quota) */
    }
  }
  if (!sameConfig(globalConfig, merged)) {
    globalConfig = merged;
    globalListeners.forEach((listener) => listener());
  }
  recomputeCurrent();
}

/** Surcharge personnelle équipée par le joueur (null = retour au réglage global admin). */
export function setPlayerCardFaceOverride(next: CardFaceConfig | null): void {
  const normalized = next ? readCardFaceConfig(next) : null;
  if (
    (playerOverride === null && normalized === null) ||
    (playerOverride !== null && normalized !== null && sameConfig(playerOverride, normalized))
  ) {
    return;
  }
  playerOverride = normalized;
  recomputeCurrent();
}

/** Applique le document `runtime_config/asset_pack` reçu du serveur. */
export function applyCardFaceDoc(data: unknown): void {
  setCardFaceConfig(readCardFaceConfig(data));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  start();
  return () => {
    listeners.delete(listener);
  };
}

function subscribeGlobal(listener: () => void) {
  globalListeners.add(listener);
  start();
  return () => {
    globalListeners.delete(listener);
  };
}

export function useCardFaceConfig(): CardFaceConfig {
  return useSyncExternalStore(subscribe, getCardFaceConfig, () => DEFAULT_CARD_FACE_CONFIG);
}

/** Réglage global admin (utilisé dans la console admin pour ne pas être masqué par une identité joueur). */
export function useGlobalCardFaceConfig(): CardFaceConfig {
  return useSyncExternalStore(subscribeGlobal, getGlobalCardFaceConfig, () => DEFAULT_CARD_FACE_CONFIG);
}
