"use client";

/* ═══════════════ FILE: lib/playerDocStore.ts ═══════════════
   Multiplexeur léger pour `players/{uid}` : une SEULE souscription temps réel
   partagée entre EconomyContext (couronnes/rang), useMyCosmetics (cosmétiques
   équipés) et MenuScreen/listenPlayer (pseudo/stats) — divise par 3 les
   écoutes et désérialisations au boot. */

import { doc, onSnapshot, type DocumentSnapshot, type Unsubscribe } from "@/lib/firestoreClient";
import { db } from "@/lib/firebase";

type Listener = (snapshot: DocumentSnapshot) => void;
type ErrorListener = (error: Error) => void;

interface PlayerDocEntry {
  listeners: Set<Listener>;
  errorListeners: Set<ErrorListener>;
  lastSnapshot: DocumentSnapshot | null;
  stop: Unsubscribe | null;
}

const entries = new Map<string, PlayerDocEntry>();

function getOrCreate(uid: string): PlayerDocEntry {
  let entry = entries.get(uid);
  if (!entry) {
    entry = {
      listeners: new Set(),
      errorListeners: new Set(),
      lastSnapshot: null,
      stop: null,
    };
    entries.set(uid, entry);
  }
  return entry;
}

export function subscribePlayerDoc(
  uid: string,
  onNext: Listener,
  onError?: ErrorListener,
): Unsubscribe {
  const entry = getOrCreate(uid);
  entry.listeners.add(onNext);
  if (onError) entry.errorListeners.add(onError);

  if (entry.lastSnapshot) {
    onNext(entry.lastSnapshot);
  }

  if (!entry.stop) {
    entry.stop = onSnapshot(
      doc(db, "players", uid),
      (snapshot) => {
        entry.lastSnapshot = snapshot;
        entry.listeners.forEach((listener) => listener(snapshot));
      },
      (error) => {
        entry.errorListeners.forEach((handler) => handler(error));
      },
    );
  }

  return () => {
    entry.listeners.delete(onNext);
    if (onError) entry.errorListeners.delete(onError);
    if (entry.listeners.size === 0) {
      entry.stop?.();
      entry.stop = null;
      entry.lastSnapshot = null;
      entries.delete(uid);
    }
  };
}
