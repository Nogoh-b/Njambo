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
import type { ReactionKind } from "@/domain/tableExperience";

/* ═══════════════ lib/reactions.ts ═══════════════
   Réactions émoji & lancers ciblés en partie en ligne. Sous-collection dédiée
   rooms/{roomId}/reactions — totalement découplée du moteur de jeu
   (FirestoreGameSync) : le document de round n'est jamais touché. */

export interface PlayerReaction {
  id: string;
  fromUid: string;
  emoji: string;
  kind?: ReactionKind;
  targetUid?: string;
  charged?: boolean;
  ricochet?: boolean;
  createdAt: number;
}

export interface SendReactionOptions {
  kind?: ReactionKind;
  targetUid?: string;
  charged?: boolean;
  ricochet?: boolean;
}

export const REACTION_EMOJIS = ["👍", "😂", "🔥", "😮", "🙏"];

export async function sendReaction(
  roomId: string,
  fromUid: string,
  emoji: string,
  options?: SendReactionOptions,
): Promise<void> {
  if (!roomId || !fromUid || !emoji) return;
  await callBackend("sendReaction", {
    roomId,
    emoji,
    ...(options?.kind ? { kind: options.kind } : {}),
    ...(options?.targetUid ? { targetUid: options.targetUid } : {}),
    ...(options?.charged ? { charged: true } : {}),
    ...(options?.ricochet ? { ricochet: true } : {}),
  });
}

/** Écoute les réactions créées APRÈS `sinceMs` (évite de rejouer l'historique). */
export function listenReactions(
  roomId: string,
  sinceMs: number,
  cb: (reactions: PlayerReaction[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, "rooms", roomId, "reactions"),
    where("createdAt", ">", sinceMs),
    orderBy("createdAt", "desc"),
    limit(16),
  );
  return onSnapshot(q, (snap) => {
    cb(
      snap.docs.map((d) => {
        const raw = d.data();
        return {
          id: d.id,
          fromUid: typeof raw.fromUid === "string" ? raw.fromUid : "",
          emoji: typeof raw.emoji === "string" ? raw.emoji : "",
          kind:
            raw.kind === "throw" ||
            raw.kind === "riposte" ||
            raw.kind === "parry" ||
            raw.kind === "rafale" ||
            raw.kind === "bubble"
              ? raw.kind
              : undefined,
          targetUid: typeof raw.targetUid === "string" ? raw.targetUid : undefined,
          charged: raw.charged === true ? true : undefined,
          ricochet: raw.ricochet === true ? true : undefined,
          createdAt: typeof raw.createdAt === "number" ? raw.createdAt : 0,
        };
      }),
    );
  });
}
