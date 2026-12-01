"use client";

/* ═══════════════ Hook social & ambiance de la table ═══════════════
   Gère hors du state racine de TableScreen :
   - lancers d'émojis, ricochets, collisions, parades, ripostes et rafales ×3 ;
   - chat de table (phrases rapides + bulles + likes + synchro Firestore) ;
   - réactions classiques (repli quand emoteThrow est coupé) ;
   - jauge de Hype et micro-secousse d'impact.
   Tout passe par TableSocialStore / HypeStore / TransientAnimationStore → 0 re-rendu TableScreen. */

import { useCallback, useEffect, useMemo, useRef, type MutableRefObject, type RefObject } from "react";
import type { TableFxCanvasHandle } from "@/components/table/fx/TableFxCanvas";
import type { FxImpactEvent, FxPoint, FxTarget } from "@/components/table/fx/fxEngine";
import type {
  EmoteTargetOption,
  EmoteThrowOptions,
  ParryPrompt,
  RipostePrompt,
} from "@/components/table/social/EmoteLauncher";
import type { ZoneRegistry } from "@/components/table/zones/ZoneRegistry";
import { getEmotesForPack, type ResolvedTableFeatures, type TableExperienceConfig } from "@/domain/tableExperience";
import { formatGameAnnouncement } from "@/lib/gamePresentation";
import { CARD_SOUND, DOMINANCE_SOUND, TICK_SOUND } from "@/lib/gxeSfx";
import { triggerHaptic } from "@/lib/haptics";
import { listenReactions, sendReaction } from "@/lib/reactions";
import { listenTableChat, sendTableChat } from "@/lib/tableChat";
import type { Player, RoomPlayer } from "@/types/game";
import type { TableSeatEdge } from "@/components/ui/TableLayout";
import {
  TimerBag,
  type HypeStore,
  type TableOverlayStore,
  type TableSocialStore,
  type TransientAnimationStore,
} from "./tableStores";
import { seatPanFor } from "./useTableLayout";

interface UseTableSocialArgs {
  isOnline: boolean;
  roomId?: string;
  myUid: string;
  roomPlayers?: RoomPlayer[];
  roomPlayersKey: string;
  players: Player[];
  playersRef: MutableRefObject<Player[]>;
  pausedRef: MutableRefObject<boolean>;
  tableRootRef: RefObject<HTMLDivElement | null>;
  fxCanvasRef: RefObject<TableFxCanvasHandle | null>;
  zoneRegistry: ZoneRegistry;
  tableExp: ResolvedTableFeatures;
  tableExpConfig: TableExperienceConfig;
  liteMotion: boolean;
  myName: string;
  myEmotePack?: readonly string[];
  seatEdge: (seatIdx: number) => TableSeatEdge;
  socialStore: TableSocialStore;
  hypeStore: HypeStore;
  transientStore: TransientAnimationStore;
  overlayStore: TableOverlayStore;
  gxeSfxRef: MutableRefObject<{
    play: (spec: typeof CARD_SOUND | typeof TICK_SOUND, overrides?: { pan?: number; volume?: number }) => void;
    playChime: (spec: typeof DOMINANCE_SOUND, overrides?: { pan?: number; volume?: number }) => void;
  }>;
}

export function useTableSocial({
  isOnline,
  roomId,
  myUid,
  roomPlayers,
  roomPlayersKey,
  players,
  playersRef,
  pausedRef,
  tableRootRef,
  fxCanvasRef,
  zoneRegistry,
  tableExp,
  tableExpConfig,
  liteMotion,
  myName,
  myEmotePack,
  seatEdge,
  socialStore,
  hypeStore,
  transientStore,
  overlayStore,
  gxeSfxRef,
}: UseTableSocialArgs) {
  const timersRef = useRef<TimerBag | null>(null);
  if (!timersRef.current) timersRef.current = new TimerBag();
  const timers = timersRef.current;

  const reactionShownRef = useRef<Set<string>>(new Set());
  const chatShownRef = useRef<Set<string>>(new Set());
  const parryPromptIdRef = useRef<string | null>(null);
  const riposteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const comboTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    hypeStore.configure(tableExp.hypeMeter, tableExpConfig.hype.decayPerSec);
  }, [hypeStore, tableExp.hypeMeter, tableExpConfig.hype.decayPerSec]);

  useEffect(() => {
    return () => {
      hypeStore.destroy();
      timers.clearAll();
      if (riposteTimerRef.current) clearTimeout(riposteTimerRef.current);
      if (comboTimerRef.current) clearTimeout(comboTimerRef.current);
    };
  }, [hypeStore, timers]);

  const bumpHype = useCallback((delta: number) => {
    hypeStore.bump(delta);
  }, [hypeStore]);

  const seatCenterPoint = useCallback((target: FxTarget): FxPoint | null => {
    const rect =
      target === "pot"
        ? zoneRegistry.pot()?.getRect() ?? zoneRegistry.deck()?.getRect() ?? null
        : zoneRegistry.timer(target)?.getRect() ?? zoneRegistry.deposit(target)?.getRect() ?? null;
    if (!rect) return null;
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, [zoneRegistry]);

  const targetUidFor = useCallback((target: FxTarget): string | undefined => {
    if (target === "pot") return "pot";
    if (!roomPlayers?.length || !myUid) return undefined;
    const uids = roomPlayers.map((p) => p.uid);
    const myIdx = uids.indexOf(myUid);
    if (myIdx < 0) return undefined;
    return uids[(myIdx + target) % uids.length];
  }, [roomPlayers, myUid]);

  const bumpEmoteCombo = useCallback(() => {
    if (!tableExp.riposte) return;
    socialStore.setEmoteCombo((c) => c + 1);
    if (comboTimerRef.current) clearTimeout(comboTimerRef.current);
    comboTimerRef.current = setTimeout(() => socialStore.setEmoteCombo(0), 4200);
  }, [socialStore, tableExp.riposte]);

  const triggerTableMicroShake = useCallback(() => {
    const root = tableRootRef.current;
    if (!root || liteMotion || typeof root.animate !== "function") return;
    root.animate(
      [
        { transform: "translate3d(0,0,0)" },
        { transform: "translate3d(-4px,2px,0)" },
        { transform: "translate3d(4px,-2px,0)" },
        { transform: "translate3d(-2px,1px,0)" },
        { transform: "translate3d(0,0,0)" },
      ],
      { duration: 240, easing: "cubic-bezier(0.36, 0.07, 0.19, 0.97)" },
    );
  }, [liteMotion, tableRootRef]);

  const launchTableEmote = useCallback((
    fromSeat: number,
    toTarget: FxTarget,
    emoji: string,
    opts?: EmoteThrowOptions & { fast?: boolean },
  ) => {
    const from = seatCenterPoint(fromSeat);
    const to = seatCenterPoint(toTarget);
    if (!from || !to || !fxCanvasRef.current) return false;
    const ricochetPoint = opts?.ricochet && typeof window !== "undefined"
      ? { x: to.x > window.innerWidth / 2 ? window.innerWidth * 0.08 : window.innerWidth * 0.92, y: (from.y + to.y) * 0.45 }
      : null;
    const incomingToSelf = fromSeat !== 0 && toTarget === 0;
    const proj = fxCanvasRef.current.launch({
      fromSeat,
      toTarget,
      from,
      to,
      emoji,
      charged: opts?.charged,
      fast: opts?.fast,
      curveBias: opts?.curveBias,
      ricochetPoint,
      durationMs: incomingToSelf && tableExp.parry && !liteMotion ? 920 : undefined,
    });
    if (proj && incomingToSelf && tableExp.parry) {
      parryPromptIdRef.current = proj.id;
      socialStore.setParryPrompt({ projectileId: proj.id, fromSeat, emoji });
    }
    const count = playersRef.current.length || 4;
    gxeSfxRef.current.play(CARD_SOUND, { pan: seatPanFor(fromSeat, count) });
    return true;
  }, [fxCanvasRef, gxeSfxRef, liteMotion, playersRef, seatCenterPoint, socialStore, tableExp.parry]);

  const handleFxImpact = useCallback((event: FxImpactEvent) => {
    if (parryPromptIdRef.current && event.projectile.id === parryPromptIdRef.current) {
      parryPromptIdRef.current = null;
      socialStore.setParryPrompt(null);
    }

    const count = playersRef.current.length || 4;
    const targetPan = typeof event.projectile.toTarget === "number"
      ? seatPanFor(event.projectile.toTarget, count)
      : 0;

    if (event.kind === "bounce") {
      gxeSfxRef.current.play(TICK_SOUND, { pan: targetPan * 0.7 });
      return;
    }

    if (event.kind === "collision") {
      gxeSfxRef.current.playChime(DOMINANCE_SOUND);
      triggerHaptic("dominance");
      triggerTableMicroShake();
      overlayStore.setTableAnnouncement("Collision d’émojis en plein vol !");
      return;
    }

    if (event.kind === "impact") {
      if (event.projectile.charged) {
        triggerTableMicroShake();
        triggerHaptic("cardLand");
      }
      if (event.projectile.toTarget === "pot") {
        zoneRegistry.pot()?.flash(event.projectile.charged ? `${event.projectile.emoji} ×2` : event.projectile.emoji);
      } else {
        const targetEl = zoneRegistry.timer(event.projectile.toTarget)?.getElement?.();
        if (targetEl && !liteMotion && typeof targetEl.animate === "function") {
          const amp = event.projectile.charged ? 8 : 5;
          targetEl.animate(
            [
              { transform: "translate3d(0,0,0) scale(1)" },
              { transform: `translate3d(${-amp}px,2px,0) scale(${event.projectile.charged ? 1.16 : 1.1})` },
              { transform: `translate3d(${amp}px,-2px,0) scale(0.95)` },
              { transform: "translate3d(0,0,0) scale(1)" },
            ],
            { duration: event.projectile.charged ? 340 : 280, easing: "cubic-bezier(0.36, 0.07, 0.19, 0.97)" },
          );
        }
        if (event.projectile.toTarget === 0 && event.projectile.fromSeat !== 0 && tableExp.riposte) {
          const attackerName = playersRef.current[event.projectile.fromSeat]?.name ?? "Adversaire";
          socialStore.setRipostePrompt({
            fromSeat: event.projectile.fromSeat,
            fromName: attackerName,
            emoji: event.projectile.emoji,
          });
          if (riposteTimerRef.current) clearTimeout(riposteTimerRef.current);
          riposteTimerRef.current = setTimeout(() => socialStore.setRipostePrompt(null), 2600);
        }
      }
      gxeSfxRef.current.play(TICK_SOUND, { pan: targetPan });
    }
  }, [gxeSfxRef, liteMotion, overlayStore, playersRef, socialStore, tableExp.riposte, triggerTableMicroShake, zoneRegistry]);

  const pushReactionBubble = useCallback((uiIdx: number, emoji: string) => {
    const key = `${uiIdx}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    transientStore.setReactionBubbles((b) => [...b, { key, uiIdx, emoji }]);
    timers.set(() => {
      transientStore.setReactionBubbles((b) => b.filter((x) => x.key !== key));
    }, 2400);
  }, [timers, transientStore]);

  const handleSendReaction = useCallback((emoji: string) => {
    if (isOnline && roomId && myUid) {
      void sendReaction(roomId, myUid, emoji, { kind: "bubble" });
    }
    pushReactionBubble(0, emoji);
  }, [isOnline, roomId, myUid, pushReactionBubble]);

  const handleThrowEmote = useCallback((emoji: string, target: FxTarget, options?: EmoteThrowOptions) => {
    const launched = launchTableEmote(0, target, emoji, options);
    if (!launched) {
      pushReactionBubble(0, emoji);
    } else {
      triggerHaptic("cardTap");
      bumpEmoteCombo();
      bumpHype(options?.charged ? 20 : 12);
    }
    if (isOnline && roomId && myUid) {
      void sendReaction(roomId, myUid, emoji, {
        kind: "throw",
        targetUid: targetUidFor(target),
        charged: options?.charged,
        ricochet: options?.ricochet,
      });
    } else if (!isOnline && typeof target === "number" && target > 0 && tableExp.emoteThrow) {
      const replies = ["🌶️", "😂", "🔥", "🥁", "👏", "🍅"];
      const replyEmoji = replies[Math.floor(Math.random() * replies.length)] ?? "🔥";
      timers.set(() => {
        if (pausedRef.current) return;
        launchTableEmote(target, 0, replyEmoji, { ricochet: tableExp.ricochet && Math.random() < 0.25 });
      }, 850);
    }
  }, [
    bumpEmoteCombo,
    bumpHype,
    isOnline,
    launchTableEmote,
    myUid,
    pausedRef,
    pushReactionBubble,
    roomId,
    tableExp.emoteThrow,
    tableExp.ricochet,
    targetUidFor,
    timers,
  ]);

  const activeEmotePack = useMemo(
    () =>
      myEmotePack && myEmotePack.length >= 3
        ? myEmotePack
        : getEmotesForPack(tableExpConfig.emotes.defaultPackId),
    [myEmotePack, tableExpConfig.emotes.defaultPackId],
  );

  const handleRafale = useCallback(() => {
    const targets = playersRef.current
      .map((p, seatIdx) => ({ seatIdx, isYou: p.isYou }))
      .filter((entry) => !entry.isYou)
      .map((entry) => entry.seatIdx);
    if (targets.length === 0) return;
    const emoji = activeEmotePack[0] ?? "🔥";
    const shots = [targets[0], targets[1 % targets.length], targets[2 % targets.length]];
    shots.forEach((seatIdx, idx) => {
      timers.set(() => {
        launchTableEmote(0, seatIdx, emoji, { fast: true });
      }, idx * 95);
    });
    hypeStore.bump(-45);
    gxeSfxRef.current.playChime(DOMINANCE_SOUND);
    triggerHaptic("power");
    if (isOnline && roomId && myUid) {
      void sendReaction(roomId, myUid, emoji, { kind: "rafale" });
    }
  }, [activeEmotePack, gxeSfxRef, hypeStore, isOnline, launchTableEmote, myUid, playersRef, roomId, timers]);

  const handleRiposte = useCallback((prompt: RipostePrompt) => {
    socialStore.setRipostePrompt(null);
    if (riposteTimerRef.current) clearTimeout(riposteTimerRef.current);
    launchTableEmote(0, prompt.fromSeat, "⚡", { fast: true });
    triggerHaptic("cardTap");
    bumpEmoteCombo();
    if (isOnline && roomId && myUid) {
      void sendReaction(roomId, myUid, "⚡", { kind: "riposte", targetUid: targetUidFor(prompt.fromSeat) });
    }
  }, [bumpEmoteCombo, isOnline, launchTableEmote, myUid, roomId, socialStore, targetUidFor]);

  const handleParry = useCallback((prompt: ParryPrompt) => {
    parryPromptIdRef.current = null;
    socialStore.setParryPrompt(null);
    const attackerPt = seatCenterPoint(prompt.fromSeat);
    const parried = attackerPt ? fxCanvasRef.current?.parry(prompt.projectileId, attackerPt) : null;
    if (!parried) {
      launchTableEmote(0, prompt.fromSeat, prompt.emoji, { charged: true, fast: true });
    }
    gxeSfxRef.current.playChime(DOMINANCE_SOUND);
    triggerHaptic("dominance");
    bumpEmoteCombo();
    overlayStore.setTableAnnouncement("Parade réussie ! Projectile renvoyé.");
    if (isOnline && roomId && myUid) {
      void sendReaction(roomId, myUid, prompt.emoji, {
        kind: "parry",
        targetUid: targetUidFor(prompt.fromSeat),
        charged: true,
      });
    }
  }, [bumpEmoteCombo, fxCanvasRef, gxeSfxRef, isOnline, launchTableEmote, myUid, overlayStore, roomId, seatCenterPoint, socialStore, targetUidFor]);

  useEffect(() => {
    if (!isOnline || !roomId || !myUid || !roomPlayers?.length) return;
    const uids = roomPlayers.map((p) => p.uid);
    const myIdx = uids.indexOf(myUid);
    const count = uids.length;
    const since = Date.now();
    const shown = reactionShownRef.current;
    const unsub = listenReactions(roomId, since, (items) => {
      items.forEach((r) => {
        if (shown.has(r.id)) return;
        shown.add(r.id);
        if (r.fromUid === myUid) return;
        const serverIdx = uids.indexOf(r.fromUid);
        if (serverIdx < 0 || myIdx < 0) return;
        overlayStore.setTableAnnouncement(
          formatGameAnnouncement(`${roomPlayers[serverIdx]?.name ?? "Un joueur"} réagit`, r.emoji),
        );
        const uiIdx = (serverIdx - myIdx + count) % count;
        if (tableExp.emoteThrow && r.kind === "rafale") {
          const targets = Array.from({ length: count }, (_, idx) => idx).filter((idx) => idx !== uiIdx);
          [0, 1, 2].forEach((step) => {
            const toSeat = targets[step % Math.max(1, targets.length)] ?? 0;
            timers.set(() => {
              launchTableEmote(uiIdx, toSeat, r.emoji, { fast: true });
            }, step * 95);
          });
          return;
        }
        const isTargetedKind = r.kind === "throw" || r.kind === "riposte" || r.kind === "parry";
        if (tableExp.emoteThrow && isTargetedKind && r.targetUid) {
          const toTarget: FxTarget =
            r.targetUid === "pot"
              ? "pot"
              : (() => {
                  const targetServerIdx = uids.indexOf(r.targetUid);
                  return targetServerIdx >= 0 ? (targetServerIdx - myIdx + count) % count : 0;
                })();
          if (
            launchTableEmote(uiIdx, toTarget, r.emoji, {
              charged: r.charged,
              ricochet: r.ricochet,
              fast: r.kind === "riposte" || r.kind === "parry",
            })
          ) {
            return;
          }
        }
        pushReactionBubble(uiIdx, r.emoji);
      });
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, roomId, myUid, roomPlayersKey, pushReactionBubble, launchTableEmote, tableExp.emoteThrow]);

  const emoteTargets = useMemo<EmoteTargetOption[]>(
    () =>
      players
        .map((player, seatIdx) => ({ seatIdx, name: player.name, isYou: player.isYou, edge: seatEdge(seatIdx) }))
        .filter((entry) => !entry.isYou)
        .map(({ seatIdx, name, edge }) => ({ seatIdx, name, edge })),
    [players, seatEdge],
  );

  const pushChatMessage = useCallback((seatIdx: number, fromName: string, text: string, mine: boolean) => {
    const key = `chat-${seatIdx}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    socialStore.setChatMessages((prev) => [...prev.slice(-19), { key, seatIdx, fromName, text, mine }]);
    socialStore.setChatBubbles((prev) => [...prev.slice(-2), { key, seatIdx, fromName, text, likes: 0 }]);
    timers.set(() => {
      socialStore.setChatBubbles((prev) => prev.filter((b) => b.key !== key));
    }, 3200);
  }, [socialStore, timers]);

  const handleSendTableChat = useCallback((text: string, quick: boolean) => {
    pushChatMessage(0, myName, text, true);
    bumpHype(10);
    gxeSfxRef.current.play(TICK_SOUND);
    if (isOnline && roomId && myUid) {
      void sendTableChat(roomId, text, quick);
    }
  }, [bumpHype, gxeSfxRef, isOnline, myName, myUid, pushChatMessage, roomId]);

  const handleLikeBubble = useCallback((key: string) => {
    socialStore.setChatBubbles((prev) => prev.map((b) => (b.key === key ? { ...b, likes: b.likes + 1 } : b)));
    bumpHype(15);
    gxeSfxRef.current.play(TICK_SOUND);
  }, [bumpHype, gxeSfxRef, socialStore]);

  useEffect(() => {
    if (!isOnline || !roomId || !myUid || !roomPlayers?.length || !tableExp.tableChat) return;
    const uids = roomPlayers.map((p) => p.uid);
    const myIdx = uids.indexOf(myUid);
    const count = uids.length;
    const since = Date.now();
    const shown = chatShownRef.current;
    const unsub = listenTableChat(roomId, since, (items) => {
      items.forEach((msg) => {
        if (shown.has(msg.id)) return;
        shown.add(msg.id);
        if (msg.fromUid === myUid) return;
        const serverIdx = uids.indexOf(msg.fromUid);
        if (serverIdx < 0 || myIdx < 0) return;
        const uiIdx = (serverIdx - myIdx + count) % count;
        const speakerName = msg.fromName || roomPlayers[serverIdx]?.name || "Joueur";
        pushChatMessage(uiIdx, speakerName, msg.text, false);
        overlayStore.setTableAnnouncement(formatGameAnnouncement(`${speakerName} dit`, msg.text));
      });
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, roomId, myUid, roomPlayersKey, tableExp.tableChat, pushChatMessage]);

  return {
    activeEmotePack,
    emoteTargets,
    handleFxImpact,
    handleSendReaction,
    handleThrowEmote,
    handleRafale,
    handleRiposte,
    handleParry,
    handleSendTableChat,
    handleLikeBubble,
  };
}
