"use client";

/* ═══════════════ Chorégraphie complète d'ouverture de donne ═══════════════
   Pilote la pioche (`DeckMotionStore` → 0 re-rendu TableScreen), le mélange
   aronde/paquets, la rotation naturelle du poignet vers chaque main servie,
   l'audio spatialisé stéréo par siège, et les modèles de donne V1/V2. */

import { useCallback, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import type { AnimV2Move } from "@/components/power/choreo/playAnimV2";
import type { ChoreoCards } from "@/components/power/choreo/playChoreography";
import {
  angleFromDeckToHand,
  dealLaunchesFor,
  humanHandJitter,
  nearestRestAngle,
  planDealAim,
  shortestAngleDelta,
  wristReachOffset,
} from "@/components/table/zones/deckAim";
import type { DeckMotionStore } from "@/components/table/zones/DeckZone";
import { buildShufflePlan, splitShuffleMs } from "@/components/table/zones/shuffleChoreo";
import { zonePoseOf } from "@/components/table/zones/zonePose";
import type { ZoneRegistry } from "@/components/table/zones/ZoneRegistry";
import type { AnimMotif } from "@/engine/anim/motif";
import { getMomentAnimV2, getMomentMotif } from "@/engine/anim/registry";
import { motifSchedule } from "@/engine/anim/sample";
import type { AnimV2 } from "@/engine/anim/v2/model";
import type { PowerFxTone } from "@/engine/power/types";
import { useMotifCatalogRevision } from "@/hooks/useMotifCatalog";
import { playGameSound } from "@/lib/audio/audioCatalogStore";
import type { Card, GameConfig, GameState, Phase, Player } from "@/types/game";
import type { TableSeatEdge } from "@/components/ui/TableLayout";
import { SEAT_ANGLE, seatPanFor } from "./useTableLayout";
import type { TimerBag } from "./tableStores";

interface UseDealChoreographyArgs {
  phase: Phase;
  players: Player[];
  gameState: GameState;
  cfg: GameConfig;
  isGameEnded: boolean;
  motionEnabled: boolean;
  zoneRegistry: ZoneRegistry;
  deckMotionStore: DeckMotionStore;
  timers: TimerBag;
  pausedRef: MutableRefObject<boolean>;
  seatEdge: (ui: number) => TableSeatEdge;
  runMomentRef: MutableRefObject<
    (
      motif: AnimMotif,
      opts: {
        actorUi: number;
        winnerUi?: number;
        cards: ChoreoCards | null;
        mode: "move" | "display";
        release: "landing" | "end";
        visible?: (index: number) => boolean;
        tone?: PowerFxTone;
        startsMs?: number[];
        epoch?: number;
      },
    ) => Promise<void>
  >;
  runMomentV2Ref: MutableRefObject<
    (
      model: AnimV2,
      moves: AnimV2Move[],
      opts: { actorUi: number; reflow?: boolean; tone?: PowerFxTone; epoch?: number },
    ) => Promise<void>
  >;
}

export function useDealChoreography({
  phase,
  players,
  gameState,
  cfg,
  isGameEnded,
  motionEnabled,
  zoneRegistry,
  deckMotionStore,
  timers,
  pausedRef,
  seatEdge,
  runMomentRef,
  runMomentV2Ref,
}: UseDealChoreographyArgs) {
  const A = cfg.anim;
  const dealPerCardMs = gameState.dealTiming?.perCardMs ?? A.dealPerCard;
  const dealFlightMs = gameState.dealTiming?.flightMs ?? A.dealFlight;
  const dealShuffleMs = motionEnabled ? (gameState.dealTiming?.shuffleMs ?? A.dealShuffle ?? 0) : 0;
  const dealShuffleSplit = splitShuffleMs(dealShuffleMs, A.dealShuffle ?? 0, A.dealShufflePackets ?? 0);
  const dealRotateMs = motionEnabled ? (gameState.dealTiming?.rotateMs ?? A.dealRotate ?? 0) : 0;
  const dealStepMs = dealPerCardMs + dealRotateMs;

  const deckAngleRef = useRef(0);
  const deckSequenceKeyRef = useRef<string | null>(null);
  const dealEpochRef = useRef<{ key: string; at: number } | null>(null);
  const dealSequenceTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const dealPlayedRef = useRef<string | null>(null);
  const [dealRetry, setDealRetry] = useState(0);

  const clearDealSequenceTimers = useCallback(() => {
    dealSequenceTimersRef.current.forEach((timer) => clearTimeout(timer));
    dealSequenceTimersRef.current = [];
  }, []);

  const resetDealSequence = useCallback(() => {
    clearDealSequenceTimers();
    deckSequenceKeyRef.current = null;
    deckAngleRef.current = 0;
    dealPlayedRef.current = null;
    deckMotionStore.reset();
  }, [clearDealSequenceTimers, deckMotionStore]);

  const n = players.length;
  const dealHandSize = players[0]?.hand.length ?? 0;
  const dealPlan = useMemo(
    () =>
      planDealAim(
        players.map((_, ui) => SEAT_ANGLE[seatEdge(ui)]),
        dealHandSize,
        { perCardMs: dealPerCardMs, rotateMs: dealRotateMs },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [players.length, dealHandSize, dealPerCardMs, dealRotateMs],
  );

  const dealLaunchesBySeat = useMemo(
    () => Array.from({ length: n }, (_, i) => dealLaunchesFor(dealPlan, i)),
    [dealPlan, n],
  );

  const motifRevision = useMotifCatalogRevision();
  const dealMotif = useMemo(() => {
    const motif = motionEnabled && phase === "dealing" ? getMomentMotif("deal") : null;
    return motif && { ...motif, staggerMs: dealStepMs, durationMs: dealFlightMs };
  }, [motionEnabled, phase, motifRevision, dealStepMs, dealFlightMs]); // eslint-disable-line react-hooks/exhaustive-deps

  const dealV2 = useMemo(() => {
    const model = motionEnabled && phase === "dealing" ? getMomentAnimV2("deal") : null;
    return model && { ...model, motion: { ...model.motion, durationMs: dealFlightMs } };
  }, [motionEnabled, phase, motifRevision, dealFlightMs]); // eslint-disable-line react-hooks/exhaustive-deps

  const aimAngleForSeat = useCallback(
    (ui: number): number => {
      const fallback = SEAT_ANGLE[seatEdge(ui)];
      const deckRect = zoneRegistry.deck()?.getRect();
      const handRect = zoneRegistry.hand(ui)?.getRect();
      if (!deckRect || !handRect) return fallback;
      return angleFromDeckToHand(
        { x: deckRect.left + deckRect.width / 2, y: deckRect.top + deckRect.height / 2 },
        { x: handRect.left + handRect.width / 2, y: handRect.top + handRect.height / 2 },
        fallback,
      );
    },
    [seatEdge, zoneRegistry],
  );

  useLayoutEffect(() => {
    if (phase !== "dealing" || isGameEnded) {
      if (deckSequenceKeyRef.current !== null || deckMotionStore.getSnapshot().stage !== "idle") {
        clearDealSequenceTimers();
        deckSequenceKeyRef.current = null;
        const rest = nearestRestAngle(deckAngleRef.current, 0);
        if (Math.abs(rest - deckAngleRef.current) > 0.5 && motionEnabled) {
          const settleMs = Math.max(220, Math.min(520, dealRotateMs || 320));
          deckAngleRef.current = rest;
          deckMotionStore.patch({
            stage: "idle",
            turnDir: 1,
            wristOffset: { x: 0, y: 0 },
            turnSeq: 0,
            launchSeq: 0,
            aimTransitionMs: settleMs,
            aimAngle: rest,
          });
          const snapTimer = setTimeout(() => {
            deckAngleRef.current = 0;
            deckMotionStore.patch({ aimTransitionMs: 0, aimAngle: 0 });
          }, settleMs + 30);
          dealSequenceTimersRef.current.push(snapTimer);
        } else {
          deckAngleRef.current = 0;
          deckMotionStore.reset();
        }
      }
      return;
    }

    const hands = players.map((player) => player.hand);
    const perPlayer = hands[0]?.length ?? 0;
    if (perPlayer === 0 || hands.some((hand) => hand.length !== perPlayer)) return;
    const key = hands.map((hand) => hand.map((card) => card.id).join(",")).join("|");
    if (deckSequenceKeyRef.current === key) return;
    if (hands.some((_, ui) => !zoneRegistry.hand(ui))) {
      const frame = requestAnimationFrame(() => setDealRetry((value) => value + 1));
      return () => cancelAnimationFrame(frame);
    }

    clearDealSequenceTimers();
    deckSequenceKeyRef.current = key;
    dealEpochRef.current = { key, at: performance.now() };
    deckAngleRef.current = 0;
    deckMotionStore.reset();

    if (!motionEnabled) {
      deckMotionStore.patch({ stage: "idle" });
      return;
    }

    const count = hands.length;
    const totalCards = perPlayer * count;
    const seatTargets = Array.from({ length: count }, (_, ui) => aimAngleForSeat(ui));
    const pushTimer = (fn: () => void, ms: number) => {
      const timer = setTimeout(() => {
        if (!pausedRef.current) fn();
      }, ms);
      dealSequenceTimersRef.current.push(timer);
    };

    if (dealShuffleMs > 0) {
      deckMotionStore.patch({ stage: "shuffling" });
      const shuffleSounds = {
        tick: ["card_draw", 0.46],
        swish: ["card_draw", 0.7],
        flick: ["card_select", 0.55],
        tap: ["card_select", 0.68],
      } as const;
      const { beats } = buildShufflePlan({
        cardW: 1,
        cardH: 1,
        count: 14,
        riffleMs: dealShuffleSplit.riffleMs,
        packetsMs: dealShuffleSplit.packetsMs,
        frames: 1,
      });
      beats.forEach((beat, i) => {
        const [sound, volume] = shuffleSounds[beat.kind];
        const pan = beat.kind === "tick" ? (i % 2 ? 0.22 : -0.22) : 0;
        pushTimer(() => playGameSound(sound, { pan, volume }), Math.round(dealShuffleMs * beat.at));
      });
      pushTimer(() => deckMotionStore.patch({ stage: "dealing" }), dealShuffleMs);
    } else {
      deckMotionStore.patch({ stage: "dealing" });
    }

    const turnDurationMs =
      dealRotateMs > 0 ? dealRotateMs : Math.max(120, Math.min(260, Math.round(dealPerCardMs * 0.85)));
    const drawSoundStep = Math.max(1, Math.floor(totalCards / 8));

    for (const step of dealPlan) {
      const { k, ui } = step;
      const launchAt = dealShuffleMs + step.launchMs;
      const jitterDeg = humanHandJitter(k);
      const aimTarget = seatTargets[ui] + (step.edge === "back" ? 180 : 0);

      if (k === 0 || step.turned) {
        const turnAt =
          k === 0 ? Math.max(0, dealShuffleMs - 20) : Math.max(dealShuffleMs, launchAt - turnDurationMs);
        pushTimer(() => {
          const angle = deckAngleRef.current + shortestAngleDelta(deckAngleRef.current, aimTarget) + jitterDeg;
          deckAngleRef.current = angle;
          const patch = {
            turnDir: step.dir,
            aimTransitionMs: k === 0 ? Math.min(220, turnDurationMs) : turnDurationMs,
            aimAngle: angle,
            wristOffset: wristReachOffset(step.edge === "back" ? angle + 180 : angle, 6),
          };
          if (k > 0) deckMotionStore.bumpTurn(patch);
          else deckMotionStore.patch(patch);
        }, turnAt);
      } else {
        pushTimer(() => {
          deckMotionStore.patch({
            aimTransitionMs: Math.min(160, turnDurationMs),
            wristOffset: wristReachOffset(deckAngleRef.current + (step.edge === "back" ? 180 : 0), 6),
          });
        }, Math.max(dealShuffleMs, launchAt - 90));
      }

      pushTimer(() => {
        deckMotionStore.bumpLaunch(step.edge);
        if (!dealV2 && k % drawSoundStep === 0) {
          playGameSound("card_draw", { volume: 0.74, pan: seatPanFor(ui, count) });
        }
      }, launchAt);
    }

    const settleAt =
      dealShuffleMs +
      (dealPlan.at(-1)?.launchMs ?? 0) +
      Math.max(dealPerCardMs, Math.min(260, Math.round(dealFlightMs * 0.45)));
    const settleDurMs = Math.max(240, Math.min(520, turnDurationMs));
    pushTimer(() => {
      const prevAngle = deckAngleRef.current;
      const restAngle = nearestRestAngle(prevAngle, 0);
      const dir: 1 | -1 = restAngle >= prevAngle ? 1 : -1;
      deckAngleRef.current = restAngle;
      const patch = {
        turnDir: dir,
        aimTransitionMs: settleDurMs,
        aimAngle: restAngle,
        wristOffset: { x: 0, y: 0 },
      };
      if (Math.abs(restAngle - prevAngle) > 0.5) {
        deckMotionStore.bumpTurn(patch);
      } else {
        deckMotionStore.patch(patch);
      }
    }, settleAt);

    pushTimer(() => {
      deckAngleRef.current = 0;
      deckMotionStore.patch({
        turnDir: 1,
        aimTransitionMs: 0,
        aimAngle: 0,
        wristOffset: { x: 0, y: 0 },
        turnSeq: 0,
        launchSeq: 0,
      });
    }, settleAt + settleDurMs + 30);
  }, [
    aimAngleForSeat,
    clearDealSequenceTimers,
    dealFlightMs,
    dealPerCardMs,
    dealPlan,
    dealRetry,
    dealRotateMs,
    dealShuffleMs,
    dealShuffleSplit.packetsMs,
    dealShuffleSplit.riffleMs,
    dealStepMs,
    dealV2,
    deckMotionStore,
    isGameEnded,
    motionEnabled,
    pausedRef,
    phase,
    players,
    zoneRegistry,
  ]);

  useLayoutEffect(() => {
    if (phase !== "dealing") {
      dealPlayedRef.current = null;
      return;
    }
    if (!dealMotif && !dealV2) return;
    const hands = players.map((player) => player.hand);
    const perPlayer = hands[0]?.length ?? 0;
    if (perPlayer === 0 || hands.some((hand) => hand.length !== perPlayer)) return;
    const key = hands.map((hand) => hand.map((card) => card.id).join(",")).join("|");
    if (dealPlayedRef.current === key) return;
    if (hands.some((_, ui) => !zoneRegistry.hand(ui))) {
      const frame = requestAnimationFrame(() => setDealRetry((value) => value + 1));
      return () => cancelAnimationFrame(frame);
    }
    dealPlayedRef.current = key;
    const count = hands.length;
    const epoch = dealEpochRef.current?.key === key ? dealEpochRef.current.at : performance.now();
    const startOf = (round: number, ui: number) =>
      dealShuffleMs + (dealPlan[round * count + ui]?.launchMs ?? (round * count + ui) * dealStepMs);

    if (dealV2) {
      const deckBasePose = zonePoseOf(zoneRegistry, { zone: "deck" }, 0);
      const seatAngles = Array.from({ length: count }, (_, ui) => aimAngleForSeat(ui));
      const dealMoves: AnimV2Move[] = [];
      const hideBySeat: Array<Array<{ index: number; durationMs: number }>> = Array.from({ length: count }, () => []);
      for (let round = 0; round < perPlayer; round++) {
        for (let ui = 0; ui < count; ui++) {
          const step = dealPlan[round * count + ui];
          const startMs = startOf(round, ui);
          hideBySeat[ui]!.push({ index: round, durationMs: startMs + dealV2.motion.durationMs + 30 });
          const edgeTurn = step?.edge === "back" ? 180 : 0;
          const aim = seatAngles[ui] + edgeTurn + (step ? humanHandJitter(step.k) : 0);
          const reach = wristReachOffset(aim - edgeTurn, 6);
          dealMoves.push({
            card: ui === 0 ? hands[ui][round] : null,
            from: { zone: "deck", index: 0 },
            ...(deckBasePose
              ? { fromPose: { ...deckBasePose, x: deckBasePose.x + reach.x, y: deckBasePose.y + reach.y, rotate: aim } }
              : {}),
            to: { zone: "hand", ui, index: round, count: perPlayer },
            delayMs: startMs,
          });
        }
      }
      hideBySeat.forEach((entries, ui) => {
        const hand = zoneRegistry.hand(ui);
        if (hand?.hideCardsUntil) hand.hideCardsUntil(entries);
        else entries.forEach(({ index, durationMs }) => hand?.hideCardsFor?.([index], durationMs));
      });
      if (!pausedRef.current && dealMoves.length > 0) {
        void runMomentV2Ref.current(dealV2, dealMoves, { actorUi: 0, reflow: false, epoch });
        const step = Math.max(1, Math.floor(dealMoves.length / 5));
        for (let i = 0; i < dealMoves.length; i += step) {
          const move = dealMoves[i]!;
          const delay = move.delayMs ?? 0;
          const pan = move.to.ui !== undefined ? seatPanFor(move.to.ui, count) : 0;
          timers.set(() => {
            if (!pausedRef.current) playGameSound("card_draw", { pan });
          }, delay);
        }
      }
      return;
    }

    if (!dealMotif) return;
    const ids: string[] = [];
    const snapshots: Card[] = [];
    const toIndexes: number[] = [];
    const startsMs: number[] = [];
    for (let round = 0; round < perPlayer; round++) {
      for (let ui = 0; ui < count; ui++) {
        ids.push(hands[ui][round].id);
        snapshots.push(hands[ui][round]);
        toIndexes.push(round);
        startsMs.push(startOf(round, ui));
      }
    }
    const schedule = motifSchedule(dealMotif, ids.length, startsMs);
    hands.forEach((_, ui) => {
      const entries = Array.from({ length: perPlayer }, (__, round) => ({
        index: round,
        durationMs: schedule[round * count + ui].endMs + 30,
      }));
      const hand = zoneRegistry.hand(ui);
      if (hand?.hideCardsUntil) hand.hideCardsUntil(entries);
      else entries.forEach(({ index, durationMs }) => hand?.hideCardsFor?.([index], durationMs));
    });
    if (!pausedRef.current) {
      void runMomentRef.current(dealMotif, {
        actorUi: 0,
        cards: { ids, snapshots, fromIndexes: [], toIndexes },
        mode: "display",
        release: "landing",
        visible: (index) => index % count === 0,
        startsMs,
        epoch,
      });
    }
  }, [
    aimAngleForSeat,
    dealMotif,
    dealPlan,
    dealRetry,
    dealShuffleMs,
    dealStepMs,
    dealV2,
    pausedRef,
    phase,
    players,
    runMomentRef,
    runMomentV2Ref,
    timers,
    zoneRegistry,
  ]);

  return {
    dealPerCardMs,
    dealFlightMs,
    dealShuffleMs,
    dealShuffleSplit,
    dealStepMs,
    dealMotif,
    dealV2,
    dealLaunchesBySeat,
    clearDealSequenceTimers,
    resetDealSequence,
  };
}
