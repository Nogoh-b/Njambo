"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { collection, onSnapshot, query, where } from "@/lib/firestoreClient";
import {
  COSMETIC_PACK_SCOPE,
  COSMETIC_RARITIES,
  COSMETIC_TYPES,
  isValidCosmeticAssetPackId,
  readCardFaceConfig,
  readPowerBorderConfig,
  type CosmeticDefinition,
} from "@/domain";
import { db } from "@/lib/firebase";

const RELEASE_GRACE_MS = 5_000;

interface CatalogSnapshot {
  cosmetics: CosmeticDefinition[];
  loaded: boolean;
}

function parseCosmeticDoc(id: string, raw: Record<string, unknown>): CosmeticDefinition {
  const type = (COSMETIC_TYPES.includes(raw.type as CosmeticDefinition["type"]) ? raw.type : "badge") as CosmeticDefinition["type"];
  const rarity = (COSMETIC_RARITIES.includes(raw.rarity as CosmeticDefinition["rarity"]) ? raw.rarity : "commun") as CosmeticDefinition["rarity"];
  const cosmetic: CosmeticDefinition = {
    id,
    type,
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name : id,
    rarity,
    published: raw.published === true,
  };
  if (typeof raw.description === "string" && raw.description) cosmetic.description = raw.description;
  if (typeof raw.imageUrl === "string" && raw.imageUrl) cosmetic.imageUrl = raw.imageUrl;
  if (type === "anim_style" && raw.style && typeof raw.style === "object") {
    cosmetic.style = raw.style as CosmeticDefinition["style"];
  }
  if (type === "emote_pack" && Array.isArray(raw.emotes)) {
    cosmetic.emotes = raw.emotes.map((e) => String(e));
  }
  if (type === "card_face" && raw.cardFace && typeof raw.cardFace === "object") {
    cosmetic.cardFace = readCardFaceConfig(raw.cardFace);
  }
  if (type === "power_border" && raw.powerBorder && typeof raw.powerBorder === "object") {
    cosmetic.powerBorder = readPowerBorderConfig(raw.powerBorder);
  }
  if (COSMETIC_PACK_SCOPE[type] && isValidCosmeticAssetPackId(raw.assetPackId)) {
    cosmetic.assetPackId = raw.assetPackId;
  }
  if (type === "bundle" && Array.isArray(raw.bundleItems)) {
    cosmetic.bundleItems = raw.bundleItems.map((entry) => String(entry).trim()).filter(Boolean);
  }
  return cosmetic;
}

const EMPTY_SNAPSHOT: CatalogSnapshot = { cosmetics: [], loaded: false };
let state: CatalogSnapshot = EMPTY_SNAPSHOT;
const listeners = new Set<() => void>();
let refCount = 0;
let unsub: (() => void) | null = null;
let releaseTimer: ReturnType<typeof setTimeout> | null = null;

function notify() {
  for (const fn of listeners) fn();
}

function retain() {
  refCount += 1;
  if (releaseTimer) {
    clearTimeout(releaseTimer);
    releaseTimer = null;
  }
  if (unsub) return;
  try {
    const q = query(collection(db, "cosmetics"), where("published", "==", true));
    unsub = onSnapshot(
      q,
      (snap) => {
        const cosmetics = snap.docs
          .map((d) => parseCosmeticDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
        state = { cosmetics, loaded: true };
        notify();
      },
      () => {
        if (!state.loaded) {
          state = { ...state, loaded: true };
          notify();
        }
      },
    );
  } catch {
    state = { ...state, loaded: true };
    notify();
  }
}

function release() {
  refCount = Math.max(0, refCount - 1);
  if (refCount > 0 || releaseTimer) return;
  releaseTimer = setTimeout(() => {
    releaseTimer = null;
    if (refCount === 0 && unsub) {
      unsub();
      unsub = null;
    }
  }, RELEASE_GRACE_MS);
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Catalogue public temps réel des cosmétiques publiés (`cosmetics` où `published == true`). */
export function usePublicCosmetics(enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    retain();
    return () => release();
  }, [enabled]);

  const snap = useSyncExternalStore(
    subscribe,
    () => state,
    () => EMPTY_SNAPSHOT,
  );

  const byId = useMemo(() => {
    const map = new Map<string, CosmeticDefinition>();
    for (const item of snap.cosmetics) map.set(item.id, item);
    return map;
  }, [snap.cosmetics]);

  const bundleItemsById = useMemo(() => {
    const map = new Map<string, readonly string[]>();
    for (const item of snap.cosmetics) {
      if (item.type === "bundle" && item.bundleItems?.length) {
        map.set(item.id, item.bundleItems);
      }
    }
    return map;
  }, [snap.cosmetics]);

  return {
    cosmetics: snap.cosmetics,
    byId,
    bundleItemsById,
    loaded: snap.loaded,
  };
}
