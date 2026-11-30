"use client";

import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type Unsubscribe,
} from "@/lib/firestoreClient";
import { db } from "@/lib/firebase";
import { callBackend } from "@/lib/backend";

/* ═══════════════ lib/tableChat.ts ═══════════════
   Chat de table éphémère en partie (`rooms/{roomId}/chat`).
   Totalement découplé du moteur de jeu (FirestoreGameSync). */

export interface TableChatMessage {
  id: string;
  fromUid: string;
  fromName: string;
  text: string;
  quick: boolean;
  createdAt: number;
}

export async function sendTableChat(roomId: string, text: string, quick = false): Promise<void> {
  if (!roomId || !text.trim()) return;
  await callBackend("sendTableChat", { roomId, text: text.trim(), quick });
}

/** Écoute les messages créés APRÈS `sinceMs` (évite de rejouer l'ancien historique). */
export function listenTableChat(
  roomId: string,
  sinceMs: number,
  cb: (messages: TableChatMessage[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, "rooms", roomId, "chat"),
    where("createdAt", ">", sinceMs),
    orderBy("createdAt", "desc"),
    limit(20),
  );
  return onSnapshot(q, (snap) => {
    cb(
      snap.docs.map((d) => {
        const raw = d.data();
        return {
          id: d.id,
          fromUid: typeof raw.fromUid === "string" ? raw.fromUid : "",
          fromName: typeof raw.fromName === "string" ? raw.fromName : "Joueur",
          text: typeof raw.text === "string" ? raw.text : "",
          quick: raw.quick === true,
          createdAt: typeof raw.createdAt === "number" ? raw.createdAt : 0,
        };
      }),
    );
  });
}
