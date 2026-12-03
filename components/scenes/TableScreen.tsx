"use client";

import { startTransition, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { useSfx } from "@gxe/react";

import { usePowerFxOrchestrator } from "@/components/power/PowerFxOrchestrator";
import { ChoreoLayer, type ChoreoLayerHandle } from "@/components/power/choreo/ChoreoLayer";
import type { ChoreoCards, ChoreoContext } from "@/components/power/choreo/playChoreography";
import { playMotif } from "@/components/power/choreo/playMotif";
import { playAnimV2, type AnimV2Move } from "@/components/power/choreo/playAnimV2";
import { PowerTargetPicker } from "@/components/power/PowerTargetPicker";
import { PowerChoiceBar, type PowerChoiceState } from "@/components/power/PowerChoiceBar";
import type { OpponentPowerSlot } from "@/components/table/Avatar";
import type { CardReleasePoint } from "@/components/table/Fan";
import type { TableFxCanvasHandle } from "@/components/table/fx/TableFxCanvas";
import type { TableMood } from "@/components/table/social/TableAmbiance";
import chatStyles from "@/components/table/social/TableChat.module.css";
import { PlayerHandArc } from "@/components/table/PlayerHandArc";
import { DeckMotionStore, DeckZone } from "@/components/table/zones/DeckZone";
import { RevealOverlay } from "@/components/table/zones/RevealOverlay";
import { ZoneRegistry, ZoneRegistryProvider } from "@/components/table/zones/ZoneRegistry";
import { TableLayout, TableSurface } from "@/components/ui/TableLayout";
import { DEV, devEquippedPowers } from "@/config/devConfig";
import { GAME_CONFIG } from "@/config/gameConfig";
import { MAX_EQUIPPED_POWERS, POWER_CARDS_BY_ID } from "@/config/powerCards";
import { powerRequiresTarget as requiresTarget, powerScriptOf } from "@/config/powers";
import { T } from "@/config/theme";
import { useInventory } from "@/contexts/EconomyContext";
import { useGameStable } from "@/contexts/GameContext";
import { useSettings } from "@/contexts/SettingsContext";
import { BOTS, NKAP } from "@/data/mock";
import type { AnimMotif } from "@/engine/anim/motif";
import { momentDurationMs } from "@/engine/anim/moments";
import { getMomentAnimV2, getMomentMotif, getStyledMomentMotif, stylePreviewOf } from "@/engine/anim/registry";
import type { AnimStyle } from "@/engine/anim/style";
import type { AnimV2 } from "@/engine/anim/v2/model";
import { selectInHand } from "@/engine/power/selectors";
import { visibleConditionError } from "@/engine/power/conditions";
import type {
  ChoiceRequest,
  PowerCardChoice,
  PowerChoices,
  PowerFxPreset,
  PowerFxTone,
} from "@/engine/power/types";
import { useAuth } from "@/hooks/useAuth";
import { useCosmeticIdentityConfig } from "@/hooks/useCosmeticIdentityConfig";
import { useDefaultCosmetics } from "@/hooks/useDefaultCosmetics";
import { useMyCosmetics } from "@/hooks/useMyCosmetics";
import { useResolvedTableFeatures, useTableExperience } from "@/hooks/useTableExperience";
import { useViewport } from "@/hooks/useViewport";
import { coachDirector, type CoachTitle, type PowerStage } from "@/lib/academy/coachDirector";
import { coachPrefs } from "@/lib/academy/coachPrefs";
import { FINAL_GAME_BOTS, finalGameConfig } from "@/lib/academy/finalGame";
import { useLiveCoach } from "@/components/academy/useLiveCoach";
import type { CoachLevel, CoachMode } from "@/engine/academy/liveCoach";
import { finalLine } from "@/engine/academy/liveCoach";
import type { AcademyScene, SceneOutcome } from "@/engine/academy/types";
import { playGameSound } from "@/lib/audio/audioCatalogStore";
import { formatGameAnnouncement, getInstantWinRules, getSyncStatusPresentation } from "@/lib/gamePresentation";
import {
  CARD_SOUND,
  DEAL_SWEEP_SOUND,
  DOMINANCE_SOUND,
  ROUND_START_SOUND,
  TICK_SOUND,
  TURN_START_SOUND,
} from "@/lib/gxeSfx";
import { triggerHaptic } from "@/lib/haptics";
import { loadGsap, requestMotionProbe, useGsapTimeline, useMotionProfile, type MotionLevel } from "@/lib/motion";
import { markPerformance } from "@/lib/performanceMetrics";
import { REACTION_EMOJIS } from "@/lib/reactions";
import { AcademyGameSync } from "@/sync/AcademyGameSync";
import { AuthoritativeGameSync } from "@/sync/AuthoritativeGameSync";
import { LocalGameSync } from "@/sync/LocalGameSync";
import { stabilizeGameState } from "@/sync/stateIdentity";
import type {
  BotDifficulty,
  Card,
  GameConfig,
  GameState,
  GameSyncActions,
  Phase,
  PowerCardId,
  PowerCategory,
  Result,
  RoomPlayer,
  Suit,
  SyncStatus,
} from "@/types/game";
import styles from "./TableScreen.module.css";
import {
  DragStateStore,
  HypeStore,
  SpotlightStore,
  TableOverlayStore,
  TableSocialStore,
  TimerBag,
  TransientAnimationStore,
  TurnTimerStore,
  type MomentOverlay,
  type ReactionTone,
} from "./table/tableStores";
import {
  GameMomentOverlay,
  SeatDepositHost,
  SeatFanHost,
  SeatHandArcHost,
  TableAmbianceHost,
  TableBanner,
  TableFxCanvasHost,
  TableGoldFlashHost,
  TableLiveRegionHost,
  TableReactionHost,
  TableSocialHost,
  TimerAvatar,
  TransientAnimationLayer,
  TurnSpotlightHost,
} from "./table/TableOverlayHosts";
import {
  TableHandNoticePill,
  TablePowerDeck,
  TableProSideRail,
  TableTopHud,
  TableTurnPill,
  type LastTrickSnapshot,
} from "./table/TableHud";
import { PowerPreviewModal, QuickHelpModal, QuitConfirmModal, TestPowerDrawer } from "./table/TableModals";
import { SEAT_ANGLE, seatPanFor, useTableLayout } from "./table/useTableLayout";
import { useDealChoreography } from "./table/useDealChoreography";
import { useTableSocial } from "./table/useTableSocial";
import { useTableKeyboard } from "./table/useTableKeyboard";

/* ═══════════════ TableScreen — la table de jeu ═══════════════
   Rendu pur de la table + orchestration des animations.
   La logique de jeu est déléguée au GameSync (Local, Académie ou Serveur).
   Les fréquences rapides (minuteur, surbrillance de tour, glisser-déposer,
   vols, bannières, social, hype, pioche) sont isolées dans des stores externes
   pour éviter les re-rendus de la scène entière. */

interface TableScreenProps {
  gameMode: "bot" | "online" | "friends" | "event";
  onResult: (result: Result) => void;
  onRoundRestart: () => void;
  onMenu: () => void;
  initialBotCount?: number;
  initialMise?: number;
  initialDifficulty?: BotDifficulty;
  roomId?: string;
  roomPlayers?: RoomPlayer[];
  roomHostId?: string;
  eventRunId?: string;
  reconnectMatchId?: string;
  onMatchIdChange?: (matchId: string | null) => void;
  onReconnectFailed?: () => void;
  onNextRoundRef: { current: (() => void) | null };
  onBackRequestRef?: { current: (() => "stay" | "handled") | null };
  paused?: boolean;
  waitForReveal?: boolean;
  academyScene?: AcademyScene;
  academyTitle?: CoachTitle;
  academyFinal?: boolean;
  academyEquipOffer?: boolean;
  onAcademyDone?: (outcome: SceneOutcome, then?: "equip") => void;
}

interface MomentOverlayRequest {
  moment: Omit<MomentOverlay, "key">;
  duration: number;
}

/** Pause courte de sortie de surbrillance avant de passer la main au joueur suivant. */
const TURN_SPOTLIGHT_OUT_MS = 160;
const TABLE_READABILITY_MS = GAME_CONFIG.anim.moment;
const ACADEMY_CHOICE_MS = 60_000;
const ROUND_INTRO_MS = GAME_CONFIG.anim.roundIntro;
const MOMENT_DEFAULT_MS = GAME_CONFIG.anim.moment;
const TABLE_REACTION_MS = GAME_CONFIG.anim.moment;

function isLiteMotion(level: MotionLevel): boolean {
  return level === "lite";
}

function isBalancedMotion(level: MotionLevel): boolean {
  return level === "balanced";
}

function legalCards(hand: { suit: string }[], led: string | null): number[] {
  if (!led) return hand.map((_, i) => i);
  const inSuit = hand.map((c, i) => (c.suit === led ? i : -1)).filter((i) => i >= 0);
  return inSuit.length > 0 ? inSuit : hand.map((_, i) => i);
}

export function TableScreen({
  gameMode,
  onResult,
  onRoundRestart,
  onMenu,
  initialBotCount = 2,
  initialMise = 250,
  initialDifficulty = "normal",
  roomId,
  roomPlayers,
  roomHostId,
  eventRunId,
  reconnectMatchId,
  onMatchIdChange,
  onReconnectFailed,
  onNextRoundRef,
  onBackRequestRef,
  paused = false,
  waitForReveal = false,
  academyScene,
  academyTitle,
  academyFinal,
  academyEquipOffer,
  onAcademyDone,
}: TableScreenProps) {
  const academyTitleRef = useRef(academyTitle);
  academyTitleRef.current = academyTitle;
  const onAcademyDoneRef = useRef(onAcademyDone);
  onAcademyDoneRef.current = onAcademyDone;
  const academyEquipOfferRef = useRef(academyEquipOffer);
  academyEquipOfferRef.current = academyEquipOffer;
  const wasHeldForRevealRef = useRef(waitForReveal);
  if (waitForReveal) wasHeldForRevealRef.current = true;

  useEffect(() => {
    markPerformance("table:mount");
    return () => markPerformance("table:unmount");
  }, []);

  const { profile, cfg, musicOn, setMusicOn, sfxOn, setSfxOn } = useGameStable();
  const latestConfigRef = useRef(cfg);
  latestConfigRef.current = cfg;
  const powerLimit = cfg?.maxEquippedPowers ?? MAX_EQUIPPED_POWERS;

  const instantWinLabels = useMemo(
    () =>
      getInstantWinRules(cfg).map((rule) => {
        const label =
          rule.reason === "under21"
            ? `< ${cfg.instantWin.sumBelow}`
            : rule.reason === "exact21"
              ? `= ${cfg.instantWin.sumExactDoubles}`
              : `${cfg.cardsPerPlayer} cartes de même couleur`;
        return rule.doubles ? `${label} (×2)` : label;
      }),
    [cfg],
  );

  const gxeSfx = useSfx();
  const motion = useMotionProfile();
  const { user: authUser } = useAuth();
  const authUid = authUser?.uid ?? "";
  const isLocalSync = Boolean(
    academyScene || academyFinal || (gameMode === "bot" && (!authUser || authUser.isAnonymous)),
  );
  const coachPrefsState = useSyncExternalStore(
    coachPrefs.subscribe,
    coachPrefs.getSnapshot,
    coachPrefs.getServerSnapshot,
  );
  const coachUntimedRef = useRef(false);
  coachUntimedRef.current = coachPrefsState.level === "guided" && gameMode === "bot";
  const soloConfig = (base: GameConfig): GameConfig =>
    coachUntimedRef.current ? { ...base, unlimitedTurnsBot: true } : base;

  const serverInventory = useInventory();
  const A = cfg.anim;
  const mise = initialMise;
  const roomPlayersKey = roomPlayers?.map((p) => p.uid).join("|") ?? "";
  const roomSessionReady = Boolean(roomId && roomHostId && roomPlayers?.length);
  const sessionAuthKey = `${authUid}:${authUser?.isAnonymous ? "guest" : "account"}`;

  /* ----- État synchronisé (provenant du sync adapter) ----- */
  const [gameState, setGameState] = useState<GameState>({
    phase: "idle",
    trickNo: 1,
    trickPlays: [],
    leaderIdx: 0,
    turnIdx: 0,
    pot: 0,
    dominantIdx: null,
    banner: "",
    players: [],
  });

  const { players, phase, trickNo, trickPlays, leaderIdx, turnIdx, pot, dominantIdx } = gameState;
  const n = players.length;

  /* ----- Géométrie responsive (pilotée en temps réel par l'admin via runtime_config/table_experience) ----- */
  const vp = useViewport();
  const { config: liveTableExpConfig } = useTableExperience();
  const layout = useTableLayout(vp, cfg, n, liveTableExpConfig.layout);
  const {
    portrait,
    shortLandscape,
    youW,
    botW,
    depW,
    deckW,
    fanHb,
    cockpitBottom,
    tableInset,
    tableCenterTop,
    handArcWidth,
    handArcHeight,
    oppArcWidth,
    oppArcHeight,
    playerHandTuckY,
    sideEdgeTop,
    seatEdge,
    fanAnchor,
    depositPos,
    avatarStylesBySeat,
    seatDepositPos,
  } = layout;

  /* ----- Stores externes (zéro re-rendu racine) ----- */
  const transientStoreRef = useRef<TransientAnimationStore | null>(null);
  if (!transientStoreRef.current) transientStoreRef.current = new TransientAnimationStore();
  const transientStore = transientStoreRef.current;
  const setFlights = transientStore.setFlights;
  const setCardBursts = transientStore.setCardBursts;

  const overlayStoreRef = useRef<TableOverlayStore | null>(null);
  if (!overlayStoreRef.current) overlayStoreRef.current = new TableOverlayStore();
  const overlayStore = overlayStoreRef.current;
  const setTableReaction = overlayStore.setTableReaction;
  const setGoldFlash = overlayStore.setGoldFlash;
  const setBanner = overlayStore.setBanner;

  const timerStoreRef = useRef<TurnTimerStore | null>(null);
  if (!timerStoreRef.current) timerStoreRef.current = new TurnTimerStore(cfg.turnSeconds);
  const timerStore = timerStoreRef.current;

  const spotlightStoreRef = useRef<SpotlightStore | null>(null);
  if (!spotlightStoreRef.current) spotlightStoreRef.current = new SpotlightStore();
  const spotlightStore = spotlightStoreRef.current;

  const dragStoreRef = useRef<DragStateStore | null>(null);
  if (!dragStoreRef.current) dragStoreRef.current = new DragStateStore();
  const dragStore = dragStoreRef.current;

  const deckMotionStoreRef = useRef<DeckMotionStore | null>(null);
  if (!deckMotionStoreRef.current) deckMotionStoreRef.current = new DeckMotionStore();
  const deckMotionStore = deckMotionStoreRef.current;

  const hypeStoreRef = useRef<HypeStore | null>(null);
  if (!hypeStoreRef.current) hypeStoreRef.current = new HypeStore();
  const hypeStore = hypeStoreRef.current;

  const socialStoreRef = useRef<TableSocialStore | null>(null);
  if (!socialStoreRef.current) socialStoreRef.current = new TableSocialStore();
  const socialStore = socialStoreRef.current;

  const timersRef = useRef<TimerBag | null>(null);
  if (!timersRef.current) timersRef.current = new TimerBag();
  const timers = timersRef.current;

  const registryRef = useRef<ZoneRegistry | null>(null);
  if (!registryRef.current) registryRef.current = new ZoneRegistry();
  const zoneRegistry = registryRef.current;

  /* ----- États UI locaux ----- */
  const [roundIntro, setRoundIntro] = useState(false);
  const [momentOverlay, setMomentOverlay] = useState<MomentOverlay | null>(null);
  const [screenEffect] = useState<"win" | "lose" | null>(null);
  const [powerChoiceConfirm, setPowerChoiceConfirm] = useState<PowerChoiceState | null>(null);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [showQuickHelp, setShowQuickHelp] = useState(false);
  const [hasSeenQuickHelp, setHasSeenQuickHelp] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      return window.localStorage.getItem("njambo:onboarding-seen:v1") === "1";
    } catch {
      return true;
    }
  });
  const [autoSortHand, setAutoSortHand] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      return window.localStorage.getItem("njambo:table-auto-sort:v1") !== "0";
    } catch {
      return true;
    }
  });
  const [confirmTapToPlay, setConfirmTapToPlay] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem("njambo:table-confirm-tap:v1") === "1";
    } catch {
      return false;
    }
  });
  const [armedCardIdx, setArmedCardIdx] = useState<number | null>(null);
  const [lastTrick, setLastTrick] = useState<LastTrickSnapshot | null>(null);
  const confirmTapRef = useRef(confirmTapToPlay);
  confirmTapRef.current = confirmTapToPlay;
  const armedCardIdxRef = useRef(armedCardIdx);
  armedCardIdxRef.current = armedCardIdx;

  const toggleAutoSortHand = useCallback(() => {
    setAutoSortHand((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("njambo:table-auto-sort:v1", next ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const toggleConfirmTapToPlay = useCallback(() => {
    setConfirmTapToPlay((prev) => {
      const next = !prev;
      if (!next) setArmedCardIdx(null);
      try {
        window.localStorage.setItem("njambo:table-confirm-tap:v1", next ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const toggleTableAudio = useCallback(() => {
    const next = !(sfxOn || musicOn);
    setSfxOn(next);
    setMusicOn(next);
  }, [musicOn, setMusicOn, setSfxOn, sfxOn]);
  const [previewPowerCard, setPreviewPowerCard] = useState<PowerCardId | null>(null);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [testDrawerOpen, setTestDrawerOpen] = useState(false);
  const [testCategoryFilter, setTestCategoryFilter] = useState<"all" | PowerCategory>("all");
  const [opponentPowerUses, setOpponentPowerUses] = useState<Record<number, PowerCardId[]>>({});
  const [usedPowers, setUsedPowers] = useState<Set<PowerCardId>>(new Set());
  const [targetingCard, setTargetingCard] = useState<PowerCardId | null>(null);
  const [focusMuted, setFocusMuted] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    state: gameMode === "bot" ? "live" : "connecting",
    updatedAt: Date.now(),
  });

  const motionProbeRequestedRef = useRef(false);
  useEffect(() => {
    // Attendre que la table soit réellement dévoilée (après les portes de MatchLoadingScreen)
    // et active pour ne pas dégrader toute la session à cause de la cinématique de chargement.
    if (waitForReveal || paused || motionProbeRequestedRef.current) return;
    let dispatched = false;
    const cancel = requestMotionProbe(1_200, () => {
      dispatched = true;
      motionProbeRequestedRef.current = true;
    });
    return () => {
      if (!dispatched) cancel();
    };
  }, [paused, waitForReveal]);

  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    (globalThis as Record<string, unknown>).__njZones = zoneRegistry;
    return () => {
      if ((globalThis as Record<string, unknown>).__njZones === zoneRegistry) {
        delete (globalThis as Record<string, unknown>).__njZones;
      }
    };
  }, [zoneRegistry]);

  const openQuickHelp = useCallback(() => {
    setShowQuickHelp(true);
    setHasSeenQuickHelp(true);
    try {
      window.localStorage.setItem("njambo:onboarding-seen:v1", "1");
    } catch {
      /* ignore storage errors */
    }
  }, []);

  /* ----- Refs de synchronisation ----- */
  const tableRootRef = useRef<HTMLDivElement>(null);
  const tableStageRef = useRef<HTMLDivElement>(null);
  const tableSurfaceRef = useRef<HTMLDivElement>(null);
  const parallaxLightRef = useRef<HTMLDivElement>(null);
  const activeFlightCountRef = useRef(0);
  const fxCanvasRef = useRef<TableFxCanvasHandle | null>(null);
  const gsapRef = useRef<Awaited<ReturnType<typeof loadGsap>> | null>(null);
  const animatingRef = useRef(false);
  const animationEndsAtRef = useRef(0);
  const syncRef = useRef<GameSyncActions | null>(null);
  const playersRef = useRef<GameState["players"]>([]);
  const turnIdxRef = useRef(0);
  const gameStateRef = useRef<GameState | null>(null);
  const delayedStateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingDelayedStateRef = useRef<GameState | null>(null);
  const spotlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const powerTransitionDepthRef = useRef(0);
  const pendingPowerStateRef = useRef<GameState | null>(null);
  const animatedPlayIdsRef = useRef<Set<string>>(new Set());
  const pendingReleaseRef = useRef<{ cardIdx: number; rect: DOMRect; at: number } | null>(null);
  const animationsOnRef = useRef(motion.enabled);
  const gxeSfxRef = useRef(gxeSfx);
  const prevPhaseRef = useRef<Phase>("idle");
  const prevTurnIdxFxRef = useRef<number | null>(null);
  const roundIntroTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dealSweepTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reactionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const momentOverlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const powerTintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const momentOverlayQueueRef = useRef<MomentOverlayRequest[]>([]);
  const momentOverlayActiveRef = useRef(false);
  const roundRestartPendingRef = useRef(false);

  /* ----- Dérivés de l'état ----- */
  const isGameEnded = paused || phase === "result";
  const pausedRef = useRef(isGameEnded);
  pausedRef.current = isGameEnded;

  const liveDominantIdx = useMemo<number | null>(() => {
    if (phase === "dealing" || phase === "idle") return null;
    if (trickPlays.length > 0) {
      const led = trickPlays[0].card.suit;
      let best = trickPlays[0];
      for (const tp of trickPlays) {
        const suit = tp.card.effectiveSuit ?? tp.card.suit;
        const val = tp.card.effectiveValue ?? tp.card.value;
        const bestSuit = best.card.effectiveSuit ?? best.card.suit;
        const bestVal = best.card.effectiveValue ?? best.card.value;
        if (suit === led && (bestSuit !== led || val > bestVal)) best = tp;
      }
      return best.playerIdx;
    }
    if (dominantIdx !== null) return dominantIdx;
    if (trickNo > 1 && players[leaderIdx]?.deposit?.length) return leaderIdx;
    return null;
  }, [dominantIdx, leaderIdx, phase, players, trickNo, trickPlays]);

  useEffect(() => {
    if (phase === "dealing") markPerformance("distribution:start");
    if (phase === "turns") markPerformance("distribution:ready");
  }, [phase]);

  const expectedPlayerCount =
    n || (gameMode === "bot" || gameMode === "event" ? initialBotCount + 1 : roomPlayers?.length ?? 0);
  const displayedPot = roundIntro ? mise * Math.max(expectedPlayerCount, 1) : pot;
  const you = players[0];
  const yourHand = you?.hand;
  const fallbackEquippedPowers: PowerCardId[] = isLocalSync
    ? (profile.equippedPowers ?? []).slice(0, powerLimit)
    : devEquippedPowers((serverInventory.equippedCards ?? []) as PowerCardId[]);
  const authoritativePowers =
    you?.equippedPowers ?? ((serverInventory.equippedCards ?? []) as PowerCardId[]).slice(0, powerLimit);
  const permanentPowers = isLocalSync
    ? you?.equippedPowers ?? fallbackEquippedPowers
    : devEquippedPowers(authoritativePowers);
  const temporaryPowers = you?.temporaryPowers;
  const equippedPowers = useMemo(
    () => [...new Set([...permanentPowers, ...(temporaryPowers ?? [])])],
    [permanentPowers, temporaryPowers],
  );
  const ledSuit: string | null = trickPlays[0]?.card.suit ?? null;
  const ledInfo: Suit | undefined = ledSuit ? cfg.suits.find((s) => s.s === ledSuit) : undefined;
  const motionEnabled = motion.enabled;
  const motionLevel = motion.level;
  const liteMotion = isLiteMotion(motionLevel);
  const balancedMotion = isBalancedMotion(motionLevel);
  const premiumFxAllowed = motionLevel === "full";
  const trickComplete = n > 0 && trickPlays.length >= n;
  const isYourTurn = !isGameEnded && phase === "turns" && !trickComplete && turnIdx === 0;
  const isYourTurnRef = useRef(isYourTurn);
  isYourTurnRef.current = isYourTurn;

  // TableScreen s'abonne UNIQUEMENT au siège 0 : les transitions de surbrillance entre bots (1 → 2 → 3)
  // ne re-rendent jamais TableScreen.
  const getSelfSpotlight = useCallback(
    () => !isGameEnded && spotlightStore.isSeatActive(0),
    [isGameEnded, spotlightStore],
  );
  const isSelfSpotlight = useSyncExternalStore(
    spotlightStore.subscribe,
    getSelfSpotlight,
    getSelfSpotlight,
  );
  const isYourTurnReady = isYourTurn && (!motionEnabled || isSelfSpotlight);
  const isYourTurnReadyRef = useRef(isYourTurnReady);
  isYourTurnReadyRef.current = isYourTurnReady;

  const powerBlockedReason = useCallback(
    (cardId: PowerCardId) =>
      isYourTurn ? visibleConditionError(powerScriptOf(cardId).conditions, gameState, 0) : null,
    [gameState, isYourTurn],
  );

  /* ----- Coach en direct (A12) ----- */
  const coachLevel: CoachLevel = academyFinal ? "guided" : coachPrefsState.level;
  const coachMode: CoachMode = academyFinal ? "academy" : gameMode === "bot" ? "solo" : "versus";
  const liveCoachOn = !academyScene && (Boolean(academyFinal) || coachLevel !== "off");
  const liveCoach = useLiveCoach({
    enabled: liveCoachOn,
    mode: coachMode,
    level: coachLevel,
    state: gameState,
    cfg,
    ready: isYourTurnReady,
    registry: zoneRegistry,
    timer: timerStore,
    unlimited: gameState.unlimitedTurns === true || Boolean(isLocalSync && DEV.unlimitedTime),
  });
  const liveCoachRef = useRef(liveCoach);
  liveCoachRef.current = liveCoach;

  useEffect(() => {
    if (!liveCoachOn || academyScene || academyFinal) return;
    const noop = () => {};
    coachDirector.start({ cfg, hold: noop, retry: noop, skip: noop, finish: noop }, { live: true });
    return () => coachDirector.stop();
  }, [liveCoachOn, academyScene, academyFinal, cfg]);

  const academyPowerStage = useMemo<PowerStage | null>(() => {
    if (!academyScene) return null;
    if (powerChoiceConfirm) return { kind: "choice", selected: powerChoiceConfirm.selectedCards.map((card) => card.id) };
    if (targetingCard) return { kind: "target" };
    return previewPowerCard ? { kind: "preview" } : null;
  }, [academyScene, powerChoiceConfirm, targetingCard, previewPowerCard]);

  useEffect(() => {
    if (academyScene) coachDirector.powerStage(academyPowerStage);
  }, [academyScene, academyPowerStage]);

  const academySceneRef = useRef(academyScene);
  academySceneRef.current = academyScene;

  const yourLegal = useMemo(
    () => (yourHand && isYourTurnReady ? legalCards(yourHand, ledSuit) : null),
    [isYourTurnReady, ledSuit, yourHand],
  );

  const matchInProgress = !paused && phase !== "result";
  const handleMenuTap = useCallback(() => {
    if (matchInProgress) setConfirmQuit(true);
    else onMenu();
  }, [matchInProgress, onMenu]);

  const handleQuitConfirm = useCallback(async () => {
    setConfirmQuit(false);
    try {
      await syncRef.current?.abandon?.();
      onMenu();
    } catch {
      setBanner("Abandon impossible. Vérifiez votre connexion puis réessayez.");
    }
  }, [onMenu, setBanner]);

  const baseTableFx = roundIntro || phase === "dealing" || !!momentOverlay;
  const connectionStatus = getSyncStatusPresentation(syncStatus);
  const getYourDropRect = useCallback(() => registryRef.current?.deposit(0)?.getRect() ?? null, []);
  const getDeckRect = useCallback(() => registryRef.current?.deck()?.getRect() ?? null, []);

  /* ----- Surbrillance de tour (SpotlightStore externe) ----- */
  const clearSpotlightTimer = useCallback(() => {
    if (spotlightTimerRef.current) {
      clearTimeout(spotlightTimerRef.current);
      spotlightTimerRef.current = null;
    }
  }, []);

  const beginSpotlightExit = useCallback(() => {
    clearSpotlightTimer();
    if (!animationsOnRef.current) {
      spotlightStore.reset();
      return;
    }
    spotlightStore.set({ seatIdx: null, phase: "exiting" });
    spotlightTimerRef.current = setTimeout(() => {
      spotlightTimerRef.current = null;
      spotlightStore.update((cur) => {
        if (cur.phase !== "exiting") return cur;
        const gs = gameStateRef.current;
        const count = gs?.players.length ?? 0;
        const done = count > 0 && (gs?.trickPlays.length ?? 0) >= count;
        if (
          !pausedRef.current &&
          gs?.phase === "turns" &&
          !done &&
          !animatingRef.current &&
          gs.turnIdx >= 0 &&
          gs.turnIdx < count
        ) {
          return { seatIdx: gs.turnIdx, phase: "ready" };
        }
        return { seatIdx: null, phase: "idle" };
      });
    }, TURN_SPOTLIGHT_OUT_MS);
  }, [clearSpotlightTimer, spotlightStore]);

  const beginSpotlightEnter = useCallback(
    (seatIdx: number) => {
      clearSpotlightTimer();
      spotlightStore.update((cur) =>
        cur.seatIdx === seatIdx && cur.phase === "ready" ? cur : { seatIdx, phase: "ready" },
      );
    },
    [clearSpotlightTimer, spotlightStore],
  );

  const beginSpotlightExitRef = useRef(beginSpotlightExit);
  beginSpotlightExitRef.current = beginSpotlightExit;
  const clearSpotlightTimerRef = useRef(clearSpotlightTimer);
  clearSpotlightTimerRef.current = clearSpotlightTimer;

  useEffect(() => () => clearSpotlightTimer(), [clearSpotlightTimer]);

  useEffect(() => {
    if (!isYourTurnReady || isGameEnded) dragStore.set(false);
  }, [dragStore, isYourTurnReady, isGameEnded]);

  useEffect(() => {
    playersRef.current = players;
    turnIdxRef.current = turnIdx;
    gameStateRef.current = gameState;
  }, [gameState, players, turnIdx]);

  const turnSeconds = gameState.turnStartSeconds ?? cfg.turnSeconds;
  const turnSecondsRef = useRef(turnSeconds);
  turnSecondsRef.current = turnSeconds;

  useEffect(() => {
    animationsOnRef.current = motionEnabled;
    syncRef.current?.setMotionEnabled?.(motionEnabled);
  }, [motionEnabled]);

  useEffect(() => {
    gxeSfxRef.current = gxeSfx;
  }, [gxeSfx]);

  const handleUpdateBalance = useCallback(() => {}, []);
  const handleBanner = useCallback((text: string) => overlayStore.setBanner(text), [overlayStore]);

  useEffect(() => {
    if (!motionEnabled) return;
    let mounted = true;
    loadGsap().then((g) => {
      if (mounted) gsapRef.current = g;
    });
    return () => {
      mounted = false;
    };
  }, [motionEnabled]);

  const setFlightActive = useCallback((delta: 1 | -1) => {
    activeFlightCountRef.current = Math.max(0, activeFlightCountRef.current + delta);
    const root = tableRootRef.current;
    if (!root) return;
    if (activeFlightCountRef.current > 0) root.dataset.flightActive = "true";
    else delete root.dataset.flightActive;
  }, []);

  const clearFlightActive = useCallback(() => {
    activeFlightCountRef.current = 0;
    const root = tableRootRef.current;
    if (root) delete root.dataset.flightActive;
  }, []);

  const impactShake = useCallback((intensity = 8, repeat = 5) => {
    if (pausedRef.current || !animationsOnRef.current) return;
    const el = tableStageRef.current ?? tableRootRef.current;
    if (!el) return;
    if (typeof el.animate === "function") {
      const steps = Math.max(2, repeat);
      const keyframes: Keyframe[] = [{ transform: "translate3d(0px, 0px, 0)" }];
      for (let i = 0; i < steps; i += 1) {
        const decay = 1 - i / (steps + 1);
        const dir = i % 2 === 0 ? 1 : -1;
        const dx = ((0.55 + Math.random() * 0.45) * intensity * decay * dir).toFixed(1);
        const dy = (((Math.random() - 0.5) * 1.2) * intensity * decay).toFixed(1);
        keyframes.push({ transform: `translate3d(${dx}px, ${dy}px, 0)` });
      }
      keyframes.push({ transform: "translate3d(0px, 0px, 0)" });
      el.animate(keyframes, {
        duration: Math.max(160, steps * 55),
        easing: "ease-out",
        fill: "none",
      });
      return;
    }
    const g = gsapRef.current;
    if (!g) return;
    g.fromTo(
      el,
      { x: 0, y: 0 },
      {
        x: `random(${-intensity}, ${intensity})`,
        y: `random(${-intensity * 0.6}, ${intensity * 0.6})`,
        duration: 0.055,
        repeat,
        yoyo: true,
        ease: "power1.inOut",
        onComplete: () => {
          g.set(el, { clearProps: "transform" });
        },
      },
    );
  }, []);

  useGsapTimeline(
    motionEnabled && roundIntro && n > 0,
    tableRootRef,
    (gsap) => {
      gsap.fromTo(".nj-round-hand-reveal", { opacity: 0 }, { opacity: 1, duration: 0.48, ease: "power2.out", stagger: 0.05 });
      gsap.fromTo(".nj-round-seat-reveal", { opacity: 0 }, { opacity: 1, duration: 0.48, ease: "power2.out", stagger: 0.11 });
    },
    [roundIntro, n],
  );

  const consumeConfirmedPowerInventory = useCallback((cardIds: PowerCardId[]) => {
    void cardIds;
  }, []);

  const uiIndexFromPowerUid = useCallback(
    (uid?: string): number | null => {
      if (!uid) return null;
      if (uid === "local") return 0;
      if (uid.startsWith("bot-")) {
        const idx = Number(uid.slice(4));
        return Number.isFinite(idx) ? idx : null;
      }
      if (authUid && uid === authUid) return 0;
      if (uid.startsWith("bot_")) {
        const idx = Number(uid.slice(uid.lastIndexOf("_") + 1));
        return Number.isFinite(idx) ? idx + 1 : null;
      }
      if (!authUid || !roomPlayers?.length) return null;
      const serverIdx = roomPlayers.findIndex((player) => player.uid === uid);
      const myIdx = roomPlayers.findIndex((player) => player.uid === authUid);
      if (serverIdx < 0 || myIdx < 0) return null;
      return (serverIdx - myIdx + roomPlayers.length) % roomPlayers.length;
    },
    [authUid, roomPlayers],
  );

  const playNextMomentOverlay = useCallback(() => {
    if (pausedRef.current || !animationsOnRef.current) {
      momentOverlayQueueRef.current = [];
      momentOverlayActiveRef.current = false;
      setMomentOverlay(null);
      return;
    }

    const next = momentOverlayQueueRef.current.shift();
    if (!next) {
      momentOverlayActiveRef.current = false;
      setMomentOverlay(null);
      return;
    }

    momentOverlayActiveRef.current = true;
    setMomentOverlay({
      ...next.moment,
      key: `${next.moment.type}-${Date.now()}`,
      durationMs: next.duration,
    });

    if (next.moment.type === "dominance") {
      timers.set(() => impactShake(7, 5), 120);
    } else if (next.moment.type === "win" || next.moment.type === "doubleWin") {
      timers.set(() => impactShake(12, 6), 120);
    }

    if (momentOverlayTimerRef.current) clearTimeout(momentOverlayTimerRef.current);
    momentOverlayTimerRef.current = setTimeout(() => {
      momentOverlayTimerRef.current = null;
      playNextMomentOverlay();
    }, next.duration);
  }, [impactShake, timers]);

  const showMomentOverlay = useCallback(
    (moment: Omit<MomentOverlay, "key">, duration = MOMENT_DEFAULT_MS) => {
      if (pausedRef.current) return;
      overlayStore.setTableAnnouncement(formatGameAnnouncement(moment.title, moment.subtitle));
      if (!animationsOnRef.current) return;
      momentOverlayQueueRef.current.push({ moment, duration });
      if (!momentOverlayActiveRef.current) playNextMomentOverlay();
    },
    [overlayStore, playNextMomentOverlay],
  );

  const moodStatesEnabledRef = useRef(false);
  const showTableReaction = useCallback(
    (label: string, tone: ReactionTone = "gold", detail?: string) => {
      if (pausedRef.current) return;
      overlayStore.setTableAnnouncement(formatGameAnnouncement(label, detail));
      if (!animationsOnRef.current) return;
      if (reactionTimerRef.current) clearTimeout(reactionTimerRef.current);
      overlayStore.setTableReaction({
        key: `${label}-${Date.now()}`,
        label,
        detail,
        tone,
      });
      reactionTimerRef.current = setTimeout(() => {
        overlayStore.setTableReaction(null);
        reactionTimerRef.current = null;
      }, TABLE_REACTION_MS);
      if (moodStatesEnabledRef.current) {
        const tint =
          tone === "teal"
            ? "rgba(29, 228, 190, 0.24)"
            : tone === "pink"
              ? "rgba(255, 71, 114, 0.26)"
              : "rgba(255, 207, 64, 0.24)";
        overlayStore.setPowerTintColor(tint);
        if (powerTintTimerRef.current) clearTimeout(powerTintTimerRef.current);
        powerTintTimerRef.current = setTimeout(() => {
          overlayStore.setPowerTintColor(null);
          powerTintTimerRef.current = null;
        }, 950);
      }
    },
    [overlayStore],
  );

  /* ----- Moments du jeu (atelier d'animations) ----- */
  const momentLayerRef = useRef<ChoreoLayerHandle | null>(null);
  function momentContext(
    layer: ChoreoLayerHandle,
    opts: { actorUi: number; winnerUi?: number; cards?: ChoreoCards | null; visible?: (index: number) => boolean; tone?: PowerFxTone },
  ): ChoreoContext {
    const all = Array.from({ length: playersRef.current.length }, (_, index) => index);
    return {
      registry: zoneRegistry,
      layer,
      resolveRefUi: (ref) =>
        ref === "all" ? all : ref === "all_opponents" ? all.filter((index) => index !== opts.actorUi) : [opts.actorUi],
      winnerUi: () => opts.winnerUi ?? opts.actorUi,
      cardsOf: () => opts.cards ?? { ids: [], snapshots: [], fromIndexes: [], toIndexes: [] },
      visibleCard: (_id, index, cards) =>
        (opts.visible ? opts.visible(index) : true) ? cards.snapshots[index] ?? null : null,
      handCardRect: (ui, index) => zoneRegistry.hand(ui)?.getCardRect(index) ?? null,
      burst: () => undefined,
      impactShake: (intensity) => impactShake((intensity ?? 2) * 3),
      defaultTone: opts.tone ?? "gold",
      motionEnabled: true,
      lite: liteMotion,
      fxCanvas: fxCanvasRef.current,
    };
  }

  const runMoment = useCallback(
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
    ): Promise<void> => {
      const layer = momentLayerRef.current;
      if (!layer) return Promise.resolve();
      return playMotif(momentContext(layer, opts), {
        id: `moment_${Date.now().toString(36)}`,
        motif,
        cards: opts.cards,
        mode: opts.mode,
        release: opts.release,
        startsMs: opts.startsMs,
        epoch: opts.epoch,
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [impactShake, liteMotion, zoneRegistry],
  );
  const runMomentRef = useRef(runMoment);
  runMomentRef.current = runMoment;

  const runMomentV2 = (
    model: AnimV2,
    moves: AnimV2Move[],
    opts: { actorUi: number; reflow?: boolean; tone?: PowerFxTone; epoch?: number },
  ): Promise<void> => {
    const layer = momentLayerRef.current;
    if (!layer) return Promise.resolve();
    return playAnimV2(momentContext(layer, { actorUi: opts.actorUi, tone: opts.tone }), {
      id: `moment_v2_${Date.now().toString(36)}`,
      model,
      moves,
      release: "landing",
      reflow: opts.reflow,
      epoch: opts.epoch,
    });
  };
  const runMomentV2Ref = useRef(runMomentV2);
  runMomentV2Ref.current = runMomentV2;

  /* ----- Cosmétiques & Chorégraphie de donne ----- */
  const myCosmetics = useMyCosmetics();
  const identityConfig = useCosmeticIdentityConfig();
  const hasPersonalTableSkin = Boolean(identityConfig.allowPersonalTableSkinAlways && myCosmetics.tableSkin?.imageUrl);
  const { defaultHandArcUrl, defaultTableSkinUrl } = useDefaultCosmetics();

  const animStyleOf = (ui: number): AnimStyle | null => {
    const player = playersRef.current[ui];
    if (!player) return null;
    const received = player.cosmetics?.animStyle?.style ?? null;
    return player.isYou ? stylePreviewOf() ?? received ?? myCosmetics.animStyle?.style ?? null : received;
  };
  const animStyleOfRef = useRef(animStyleOf);
  animStyleOfRef.current = animStyleOf;

  const deal = useDealChoreography({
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
  });

  /* ----- Orchestrateur générique des animations de pouvoir ----- */
  const uiIndexFromSeat = useCallback(
    (seat: number): number => {
      if (gameMode === "bot" || !authUid || !roomPlayers?.length) return seat;
      const myIdx = roomPlayers.findIndex((player) => player.uid === authUid);
      if (myIdx < 0) return seat;
      return (seat - myIdx + roomPlayers.length) % roomPlayers.length;
    },
    [gameMode, authUid, roomPlayers],
  );

  const launchFlight = useCallback(
    (req: {
      card: Card | null;
      from: DOMRect;
      to: DOMRect;
      faceUp: boolean;
      angle?: number;
      fxPreset?: PowerFxPreset;
      fxTone?: PowerFxTone;
      onArrive?: () => void;
    }): Promise<void> => {
      const card: Card = req.card ?? { rank: "?", value: 0, suit: "?", color: "#888", id: `power-flight-${Date.now()}` };
      const key = `${card.id}-pfl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      return new Promise((resolve) => {
        let done = false;
        let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
        const finish = () => {
          if (done) return;
          done = true;
          if (fallbackTimer) {
            timers.clear(fallbackTimer);
            fallbackTimer = null;
          }
          setFlights((f) => f.filter((flight) => flight.key !== key));
          req.onArrive?.();
          resolve();
        };
        setFlights((f) => [
          ...f,
          {
            key,
            card,
            from: req.from,
            to: req.to,
            w: depW,
            angle: req.angle ?? 0,
            dropRot: Math.random() * 14 - 7,
            isYou: req.faceUp,
            faceUp: req.faceUp,
            fxPreset: req.fxPreset,
            fxTone: req.fxTone,
            durationMs: A.powerFlight,
            onFinished: finish,
          },
        ]);
        fallbackTimer = timers.set(finish, A.powerFlight + 80);
      });
    },
    [A.powerFlight, depW, setFlights, timers],
  );

  const beginStateTransition = useCallback(() => {
    if (powerTransitionDepthRef.current === 0) {
      pendingPowerStateRef.current = null;
      if (delayedStateTimerRef.current) {
        clearTimeout(delayedStateTimerRef.current);
        delayedStateTimerRef.current = null;
      }
      pendingDelayedStateRef.current = null;
    }
    powerTransitionDepthRef.current += 1;
    animatingRef.current = true;
    timerStore.set(turnSecondsRef.current);
  }, [timerStore]);

  const commitStateTransition = useCallback(() => {
    const pending = pendingPowerStateRef.current;
    if (!pending) return;
    pendingPowerStateRef.current = null;
    setGameState((prev) => stabilizeGameState(prev, pending));
  }, []);

  const endStateTransition = useCallback(() => {
    commitStateTransition();
    powerTransitionDepthRef.current = Math.max(0, powerTransitionDepthRef.current - 1);
    if (powerTransitionDepthRef.current === 0) {
      animatingRef.current = Date.now() < animationEndsAtRef.current - 20;
    }
  }, [commitStateTransition]);

  const orchestrator = usePowerFxOrchestrator({
    registry: zoneRegistry,
    motionEnabled,
    liteMotion,
    balancedMotion,
    overlayMs: cfg.anim.powerMax,
    revealDurationMs: cfg.revealDurationMs,
    flightMs: A.powerFlight,
    uiIndexFromUid: uiIndexFromPowerUid,
    uiIndexFromSeat,
    getPlayers: () => playersRef.current,
    getLedSuit: () => ledSuit,
    getPot: () => pot,
    playSfx: () => gxeSfxRef.current.playChime(DOMINANCE_SOUND),
    impactShake,
    showTableReaction,
    launchFlight,
    powerSlotRect: (cardId, ui) =>
      ui === 0
        ? (document.querySelector(`[data-power-slot="${cardId}"]`) ?? document.querySelector('[data-power-slot="deck"]'))?.getBoundingClientRect() ?? null
        : zoneRegistry.timer(ui)?.getRect() ?? null,
    beginStateTransition,
    commitStateTransition,
    endStateTransition,
    fxCanvasRef,
  });
  const orchestratorRunRef = useRef(orchestrator.run);
  orchestratorRunRef.current = orchestrator.run;
  const clearAurasRef = useRef(orchestrator.clearAuras);
  clearAurasRef.current = orchestrator.clearAuras;
  const activeTableFx = baseTableFx || orchestrator.fxActive;

  useEffect(() => {
    if (phase === "result" || phase === "dealing") {
      clearAurasRef.current();
      setLastTrick(null);
      setArmedCardIdx(null);
    }
  }, [phase]);

  useEffect(() => {
    if (!isYourTurnReady || powerChoiceConfirm || targetingCard || phase !== "turns") {
      setArmedCardIdx(null);
    }
  }, [isYourTurnReady, phase, powerChoiceConfirm, targetingCard]);

  /* ----- Nettoyage global au démontage ----- */
  useEffect(() => {
    return () => {
      deal.clearDealSequenceTimers();
      timers.clearAll();
      if (roundIntroTimerRef.current) clearTimeout(roundIntroTimerRef.current);
      if (dealSweepTimerRef.current) clearTimeout(dealSweepTimerRef.current);
      if (reactionTimerRef.current) clearTimeout(reactionTimerRef.current);
      if (momentOverlayTimerRef.current) clearTimeout(momentOverlayTimerRef.current);
      if (powerTintTimerRef.current) clearTimeout(powerTintTimerRef.current);
      momentOverlayQueueRef.current = [];
      momentOverlayActiveRef.current = false;
    };
  }, [deal.clearDealSequenceTimers, timers]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (motionEnabled) return;
    momentOverlayQueueRef.current = [];
    momentOverlayActiveRef.current = false;
    if (momentOverlayTimerRef.current) {
      clearTimeout(momentOverlayTimerRef.current);
      momentOverlayTimerRef.current = null;
    }
    setMomentOverlay(null);
  }, [motionEnabled]);

  useEffect(() => {
    const previousPhase = prevPhaseRef.current;
    if (previousPhase === phase) return;
    if (phase === "dealing") {
      prevTurnIdxFxRef.current = null;
      if (dealSweepTimerRef.current) clearTimeout(dealSweepTimerRef.current);
      dealSweepTimerRef.current = setTimeout(() => {
        gxeSfxRef.current.playChime(DEAL_SWEEP_SOUND);
        dealSweepTimerRef.current = null;
      }, deal.dealShuffleMs + 80);
    }
    prevPhaseRef.current = phase;
  }, [deal.dealShuffleMs, phase]);

  /* ----- Fin de manche : figer intégralement la table ----- */
  useEffect(() => {
    if (!isGameEnded) return;
    if (delayedStateTimerRef.current) {
      clearTimeout(delayedStateTimerRef.current);
      delayedStateTimerRef.current = null;
    }
    pendingDelayedStateRef.current = null;
    if (roundIntroTimerRef.current) {
      clearTimeout(roundIntroTimerRef.current);
      roundIntroTimerRef.current = null;
    }
    if (dealSweepTimerRef.current) {
      clearTimeout(dealSweepTimerRef.current);
      dealSweepTimerRef.current = null;
    }
    if (reactionTimerRef.current) {
      clearTimeout(reactionTimerRef.current);
      reactionTimerRef.current = null;
    }
    if (momentOverlayTimerRef.current) {
      clearTimeout(momentOverlayTimerRef.current);
      momentOverlayTimerRef.current = null;
    }
    if (powerTintTimerRef.current) {
      clearTimeout(powerTintTimerRef.current);
      powerTintTimerRef.current = null;
    }
    deal.resetDealSequence();
    timers.clearAll();
    momentOverlayQueueRef.current = [];
    momentOverlayActiveRef.current = false;
    animatingRef.current = false;
    powerTransitionDepthRef.current = 0;
    pendingPowerStateRef.current = null;
    pendingReleaseRef.current = null;
    transientStore.clear();
    clearFlightActive();
    socialStore.clearPrompts();
    clearAurasRef.current();
    setRoundIntro(false);
    setMomentOverlay(null);
    overlayStore.clearVisuals();
    setConfirmQuit(false);
    setPreviewPowerCard(null);
    setTargetingCard(null);
    setTestDrawerOpen(false);
    setShowQuickHelp(false);
    setReactionsOpen(false);
    setPowerChoiceConfirm(null);
    clearSpotlightTimer();
    spotlightStore.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearSpotlightTimer, isGameEnded, overlayStore, socialStore, spotlightStore, timers, transientStore]);

  /* ----- Chorégraphie de surbrillance de tour (SpotlightStore) ----- */
  useEffect(() => {
    const cur = spotlightStore.getSnapshot();
    if (isGameEnded || phase === "idle" || phase === "dealing" || n === 0) {
      if (cur.seatIdx !== null || cur.phase !== "idle") {
        clearSpotlightTimer();
        spotlightStore.reset();
      }
      return;
    }

    if (cur.phase === "exiting") return;

    if (phase === "trickEnd" || trickComplete) {
      if (!animatingRef.current && cur.seatIdx !== null) {
        beginSpotlightExit();
      }
      return;
    }

    if (phase === "turns") {
      if (animatingRef.current) return;
      if (cur.seatIdx === turnIdx) return;
      if (cur.seatIdx !== null) {
        beginSpotlightExit();
        return;
      }
      if (turnIdx >= 0 && turnIdx < n) {
        beginSpotlightEnter(turnIdx);
      }
    }
  }, [
    beginSpotlightEnter,
    beginSpotlightExit,
    clearSpotlightTimer,
    isGameEnded,
    motionEnabled,
    n,
    phase,
    spotlightStore,
    trickComplete,
    turnIdx,
  ]);

  /* ----- Signal clair uniquement à TON tour (plus de bannière bruyante sur chaque tour adverse) ----- */
  useEffect(() => {
    const handleSpotlightChange = () => {
      const activeSeat = pausedRef.current ? null : spotlightStore.getActiveSeat();
      if (activeSeat === null) {
        prevTurnIdxFxRef.current = null;
        return;
      }
      if (prevTurnIdxFxRef.current === activeSeat) return;
      prevTurnIdxFxRef.current = activeSeat;

      const gs = gameStateRef.current;
      if (!gs || gs.phase !== "turns") return;
      if (activeSeat === 0) {
        gxeSfxRef.current.playChime(TURN_START_SOUND);
        const currentLed = gs.trickPlays[0]?.card.suit ?? null;
        const isLastTrick = gs.trickNo >= latestConfigRef.current.cardsPerPlayer;
        triggerHaptic(isLastTrick ? "ngata" : "turnStart");
        if (isLastTrick) {
          showTableReaction(
            "NGATA 🔥",
            "gold",
            currentLed ? `Suis ${currentLed} · Pot en jeu !` : "Dernier pli décisif !",
          );
        }
      }
    };
    const unsub = spotlightStore.subscribe(handleSpotlightChange);
    handleSpotlightChange();
    return unsub;
  }, [showTableReaction, spotlightStore]);

  /* ----- Initialiser le sync adapter ----- */
  useEffect(() => {
    if (waitForReveal) return;
    let sync: GameSyncActions;

    if (academyScene || academyFinal) coachPrefs.guideNewcomer();
    if (academyScene) {
      const academySync = new AcademyGameSync({
        scene: academyScene,
        cfg,
        profile,
        onBanner: handleBanner,
        onSceneEvent: (event) => coachDirector.dispatch(event),
      });
      coachDirector.start(
        {
          cfg,
          hold: academySync.hold,
          retry: () => onNextRoundRef.current?.(),
          skip: onMenu,
          finish: (outcome) => (onAcademyDoneRef.current ?? (() => onMenu()))(outcome),
          equip: academyEquipOfferRef.current ? () => onAcademyDoneRef.current?.("success", "equip") : undefined,
        },
        { title: academyTitleRef.current },
      );
      sync = academySync;
    } else if (academyFinal) {
      const finalCfg = finalGameConfig(cfg);
      sync = new LocalGameSync({
        profile: { ...profile, equippedPowers: [] },
        bots: FINAL_GAME_BOTS,
        cfg: finalCfg,
        getConfig: () => finalGameConfig(latestConfigRef.current),
        mise: 0,
        initialBotCount: FINAL_GAME_BOTS.length,
        difficulty: "easy",
        onResult: (result) =>
          coachDirector.finale(
            finalLine({ ...result, reason: result.type === "instant" ? result.reason : undefined }),
            "final.realGame",
          ),
        onUpdateBalance: handleUpdateBalance,
        onBanner: handleBanner,
      });
      coachDirector.start(
        {
          cfg: finalCfg,
          hold: () => {},
          retry: () => onNextRoundRef.current?.(),
          skip: onMenu,
          finish: (outcome) => (onAcademyDoneRef.current ?? (() => onMenu()))(outcome),
        },
        { title: academyTitleRef.current },
      );
    } else if (isLocalSync) {
      sync = new LocalGameSync({
        profile,
        bots: BOTS,
        cfg: soloConfig(cfg),
        getConfig: () => soloConfig(latestConfigRef.current),
        mise,
        initialBotCount,
        difficulty: initialDifficulty,
        onResult,
        onUpdateBalance: handleUpdateBalance,
        onBanner: handleBanner,
      });
    } else if (authUid) {
      if ((gameMode === "online" || gameMode === "friends") && (!roomId || !roomHostId || !roomPlayers?.length)) {
        setBanner("Connexion a la salle...");
        return;
      }
      sync = new AuthoritativeGameSync({
        mode: gameMode,
        uid: authUid,
        hostId: roomHostId,
        roomId,
        roomPlayers,
        eventRunId,
        profile,
        stake: mise,
        botCount: initialBotCount,
        difficulty: initialDifficulty,
        getConfig: () => latestConfigRef.current,
        onResult,
        reconnectMatchId,
        onMatchId: onMatchIdChange,
        onReconnectFailed,
      });
    } else {
      setBanner("Un compte permanent est requis.");
      return;
    }

    syncRef.current = sync;
    sync.setMotionEnabled?.(animationsOnRef.current);
    const animatedPlayIds = animatedPlayIdsRef.current;

    const applyIncomingState = (state: GameState) => {
      setGameState((prev) => stabilizeGameState(prev, state));
      if (roundRestartPendingRef.current && (state.phase === "dealing" || state.phase === "turns")) {
        roundRestartPendingRef.current = false;
        pausedRef.current = false;
        onRoundRestart();
      }
    };

    const flushDelayedState = () => {
      if (delayedStateTimerRef.current) {
        clearTimeout(delayedStateTimerRef.current);
        delayedStateTimerRef.current = null;
      }
      const pending = pendingDelayedStateRef.current;
      if (!pending) return;
      pendingDelayedStateRef.current = null;
      applyIncomingState(pending);
    };

    const unsubState = sync.onStateUpdate((state) => {
      setBanner("");
      if (state.phase === "result") {
        if (delayedStateTimerRef.current) {
          clearTimeout(delayedStateTimerRef.current);
          delayedStateTimerRef.current = null;
        }
        pendingDelayedStateRef.current = null;
        pendingPowerStateRef.current = null;
        powerTransitionDepthRef.current = 0;
        animatingRef.current = false;
        clearFlightActive();
        applyIncomingState(state);
        return;
      }
      if (powerTransitionDepthRef.current > 0) {
        pendingPowerStateRef.current = state;
        return;
      }
      if (animatingRef.current) {
        if (delayedStateTimerRef.current) clearTimeout(delayedStateTimerRef.current);
        pendingDelayedStateRef.current = state;
        const revealBeforeLandingMs = 36;
        const delay = Math.max(0, animationEndsAtRef.current - Date.now() - revealBeforeLandingMs);
        delayedStateTimerRef.current = setTimeout(() => {
          delayedStateTimerRef.current = null;
          const queued = pendingDelayedStateRef.current;
          pendingDelayedStateRef.current = null;
          if (queued) applyIncomingState(queued);
        }, delay);
        return;
      }
      pendingDelayedStateRef.current = null;
      applyIncomingState(state);
    });

    const unsubPlay = sync.onPlayCard(({ playerIdx, cardIdx, card, playId }) => {
      if (pausedRef.current) return;
      markPerformance("card:play");
      if (playId) {
        if (animatedPlayIds.has(playId)) return;
        animatedPlayIds.add(playId);
      }

      const currentCount = playersRef.current.length || 4;
      const pan = seatPanFor(playerIdx, currentCount);
      gxeSfxRef.current.play(CARD_SOUND, { pan });

      const handZone = zoneRegistry.hand(playerIdx);
      const pendingRelease = pendingReleaseRef.current;
      const fromDragRelease =
        playerIdx === 0 &&
        pendingRelease !== null &&
        pendingRelease.cardIdx === cardIdx &&
        Date.now() - pendingRelease.at < 260;
      if (playerIdx === 0) pendingReleaseRef.current = null;

      const from = fromDragRelease
        ? pendingRelease.rect
        : handZone?.getCardRect(cardIdx) ?? handZone?.getRect() ?? null;

      // 1 seule lecture géométrique du dépôt cible via poseOf (elementCenterAndScale).
      const depositZone = zoneRegistry.deposit(playerIdx);
      const depositCount = playersRef.current[playerIdx]?.deposit.length ?? 0;
      const landing = depositZone?.poseOf?.(depositCount, undefined, card.id) ?? null;
      const to = landing
        ? new DOMRect(landing.x - depW / 2, landing.y - (depW * 1.45) / 2, depW, depW * 1.45)
        : depositZone?.getRect() ?? null;

      if (from && to) {
        clearSpotlightTimerRef.current();
        spotlightStore.update((cur) =>
          cur.seatIdx === playerIdx && cur.phase === "ready" ? cur : { seatIdx: playerIdx, phase: "ready" },
        );

        const playStyle = animStyleOfRef.current(playerIdx);
        const playV2 = animationsOnRef.current ? getMomentAnimV2("play") : null;
        const playMotifMoment = animationsOnRef.current && !playV2 ? getStyledMomentMotif("play", playStyle) : null;
        const modelMs = playV2?.motion.durationMs ?? playMotifMoment?.durationMs;
        const flightMs = modelMs !== undefined ? Math.min(900, Math.max(200, modelMs)) : A.dropFlight;
        animatingRef.current = true;
        setFlightActive(1);
        timerStore.set(turnSecondsRef.current);
        animationEndsAtRef.current = Date.now() + flightMs;
        const dropRot = landing?.rotate ?? 0;
        const flightKey = `${card.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

        if (!playV2 && handZone?.collapseCards) {
          handZone.collapseCards([cardIdx], Math.min(190, Math.round(flightMs * 0.6)));
        } else {
          handZone?.setHiddenCard(cardIdx);
        }

        let flightCompleted = false;
        let flightFallbackTimer: ReturnType<typeof setTimeout> | null = null;
        const finishFlight = () => {
          if (flightCompleted) return;
          flightCompleted = true;
          if (flightFallbackTimer) {
            timers.clear(flightFallbackTimer);
            flightFallbackTimer = null;
          }
          animatingRef.current = false;
          setFlightActive(-1);
          if (!playMotifMoment && !playV2) {
            flushDelayedState();
            setFlights((f) => f.filter((item) => item.key !== flightKey));
          }
          handZone?.setHiddenCard(null);
          if (pausedRef.current) return;
          if (playerIdx === 0) triggerHaptic("cardLand");
          beginSpotlightExitRef.current();
          if (animationsOnRef.current && premiumFxAllowed) {
            const bx = to.left + to.width / 2;
            const by = to.top + to.height / 2;
            const tone = card.color === "#c1292e" ? T.pink : T.gold;
            // Privilégie le Canvas 2D unique (0 nœud DOM créé) avec repli CSS si absent.
            if (fxCanvasRef.current) {
              fxCanvasRef.current.spawnCardBurst(bx, by, tone);
            } else {
              const burstKey = `${card.id}-burst-${Date.now()}`;
              setCardBursts((items) => [...items, { key: burstKey, left: bx, top: by, tone }]);
              timers.set(() => {
                setCardBursts((items) => items.filter((item) => item.key !== burstKey));
              }, 460);
            }
          }
        };

        if (playV2) {
          void runMomentV2Ref.current(
            { ...playV2, motion: { ...playV2.motion, durationMs: flightMs } },
            [
              {
                card,
                from: { zone: "hand", ui: playerIdx, index: cardIdx },
                to: { zone: "deposit", ui: playerIdx, index: depositCount, cardId: card.id },
              },
            ],
            { actorUi: playerIdx },
          );
          flightFallbackTimer = timers.set(finishFlight, flightMs);
        } else if (playMotifMoment) {
          void runMomentRef.current(
            { ...playMotifMoment, durationMs: flightMs },
            {
              actorUi: playerIdx,
              cards: { ids: [card.id], snapshots: [card], fromIndexes: [cardIdx], toIndexes: [] },
              mode: "move",
              release: "landing",
              tone: playStyle?.tone,
            },
          );
          flightFallbackTimer = timers.set(finishFlight, flightMs);
        } else {
          setFlights((f) => [
            ...f,
            {
              key: flightKey,
              card,
              from,
              to,
              w: depW,
              angle: fromDragRelease ? 0 : SEAT_ANGLE[seatEdge(playerIdx)],
              dropRot,
              isYou: playerIdx === 0,
              durationMs: flightMs,
              onFinished: finishFlight,
            },
          ]);
          // Sécurité si WAAPI indisponible (headless / SSR) : garde un filet sans concurrencer moveAnim.finished.
          flightFallbackTimer = timers.set(finishFlight, flightMs + 60);
        }
      } else {
        beginSpotlightExitRef.current();
      }
    });

    const playTrickMoments = (winnerIdx: number) => {
      const winStyle = animStyleOfRef.current(winnerIdx);
      const win = getStyledMomentMotif("trickWin", winStyle);
      const collect = getMomentMotif("trickCollect");
      const deposits = playersRef.current.map((player) => player.deposit);
      const winnerDeposit = deposits[winnerIdx] ?? [];
      const top = winnerDeposit[winnerDeposit.length - 1];
      if (win && top) {
        void runMomentRef.current(win, {
          actorUi: winnerIdx,
          winnerUi: winnerIdx,
          mode: "display",
          release: "end",
          cards: { ids: [top.id], snapshots: [top], fromIndexes: [winnerDeposit.length - 1], toIndexes: [] },
          tone: winStyle?.tone,
        });
      }
      if (!collect || deposits.length === 0 || deposits.some((deposit) => deposit.length === 0)) return;
      timers.set(() => {
        if (pausedRef.current) return;
        playGameSound("trick_collect");
        const tops = deposits.map((deposit) => deposit[deposit.length - 1]);
        void runMomentRef.current(collect, {
          actorUi: winnerIdx,
          winnerUi: winnerIdx,
          mode: "display",
          release: "end",
          cards: {
            ids: tops.map((card) => card.id),
            snapshots: tops,
            fromIndexes: deposits.map((deposit) => deposit.length - 1),
            toIndexes: [],
          },
        });
      }, win && top ? momentDurationMs("trickWin", win) : 0);
    };

    const unsubTrickEnd = sync.onTrickEnd((winnerIdx) => {
      if (pausedRef.current) return;
      const winnerName = playersRef.current[winnerIdx]?.name ?? "Joueur";
      const snapState = gameStateRef.current;
      const snapPlayers = playersRef.current;
      if (snapState && snapState.trickPlays.length > 0) {
        setLastTrick({
          trickNo: snapState.trickNo,
          winnerName: snapPlayers[winnerIdx]?.isYou ? "Toi" : winnerName,
          plays: snapState.trickPlays.map((tp) => {
            const p = snapPlayers[tp.playerIdx];
            const suit = tp.card.effectiveSuit ?? tp.card.suit;
            return {
              playerName: p?.isYou ? "Toi" : p?.name ?? `J${tp.playerIdx + 1}`,
              rank: String(tp.card.effectiveValue ?? tp.card.rank),
              suit,
              isRed: suit === "♥" || suit === "♦",
              won: tp.playerIdx === winnerIdx,
            };
          }),
        });
      }
      const landDelay = Math.max(0, animationEndsAtRef.current - Date.now()) + A.landSettle;

      const announce = () => {
        if (pausedRef.current || gameStateRef.current?.phase === "result") return;
        const gs = gameStateRef.current;
        const count = playersRef.current.length || 4;
        const isNgata = (gs?.trickNo ?? 1) >= latestConfigRef.current.cardsPerPlayer;
        const winCard = playersRef.current[winnerIdx]?.deposit.at(-1);
        const doublesWithThree = Boolean(
          isNgata && latestConfigRef.current.lastCardThreeDoubles && winCard?.value === 3,
        );

        const text = isNgata
          ? winnerIdx === 0
            ? doublesWithThree
              ? "NGATA ×2 AVEC UN 3 ! 🔥"
              : "NGATA ! Tu rafles le pot ! 🏆"
            : doublesWithThree
              ? `${winnerName} rafle ×2 avec un 3 !`
              : `${winnerName} remporte le Ngata`
          : winnerIdx === 0
            ? "Tu domines le tour !"
            : `${winnerName} domine le tour`;

        setBanner(text);
        gxeSfxRef.current.playChime(DOMINANCE_SOUND, { pan: seatPanFor(winnerIdx, count) });
        triggerHaptic(isNgata ? "ngata" : winnerIdx === 0 ? "dominance" : "cardLand");

        if (animationsOnRef.current) {
          setGoldFlash(true);
          playTrickMoments(winnerIdx);
          if (isNgata && fxCanvasRef.current) {
            const winRect = zoneRegistry.deposit(winnerIdx)?.getRect();
            if (winRect) {
              const cx = winRect.left + winRect.width / 2;
              const cy = winRect.top + winRect.height / 2;
              fxCanvasRef.current.spawnBurst(cx, cy, doublesWithThree ? "#ff688c" : "#ffe573", 16);
              fxCanvasRef.current.spawnShockwave(cx, cy, "#ffe573", 74);
            }
          }
        }
        timers.set(() => {
          setBanner("");
          setGoldFlash(false);
        }, Math.max(620, A.trickPause - landDelay));
      };

      if (landDelay <= 0) announce();
      else timers.set(announce, landDelay);
    });

    const unsubRoundEnd = sync.onRoundEnd((result) => {
      liveCoachRef.current.onGameEnd(result.winnerIdx === 0);
      pausedRef.current = true;
      momentLayerRef.current?.clear();
      momentOverlayQueueRef.current = [];
      momentOverlayActiveRef.current = false;
      if (momentOverlayTimerRef.current) {
        clearTimeout(momentOverlayTimerRef.current);
        momentOverlayTimerRef.current = null;
      }
      if (reactionTimerRef.current) {
        clearTimeout(reactionTimerRef.current);
        reactionTimerRef.current = null;
      }
      timers.clearAll();
      clearFlightActive();
      setMomentOverlay(null);
      setTableReaction(null);
      setBanner("");
      setGoldFlash(false);
    });

    const unsubTimer = sync.onTimerTick((s) => {
      if (pausedRef.current || gameStateRef.current?.phase !== "turns") return;
      if (animatingRef.current || powerTransitionDepthRef.current > 0) {
        timerStore.set(turnSecondsRef.current);
        return;
      }
      timerStore.set(s);
      if (s > 0 && s <= 5 && playersRef.current[turnIdxRef.current]?.isYou) {
        gxeSfxRef.current.play(TICK_SOUND);
        if (s <= 3) triggerHaptic("cardTap");
      }
    });

    const unsubSyncStatus = sync.onSyncStatus((status) => {
      startTransition(() => setSyncStatus(status));
    });

    const unsubPower = sync.onPowerActivated((activation) => {
      if (pausedRef.current) return;
      markPerformance("power:activate");
      triggerHaptic("power");
      const mine = activation.activatedByUid === "local" || activation.activatedByUid === authUid;
      const attacker = uiIndexFromPowerUid(activation.activatedByUid);
      if (!mine && !activation.blockedByCardId && uiIndexFromPowerUid(activation.targetUid) === 0 && attacker !== null) {
        liveCoachRef.current.onPower(activation.cardId, playersRef.current[attacker]?.name ?? "");
      }
      if (mine && activation.used) {
        setUsedPowers((prev) => {
          const next = new Set(prev);
          next.add(activation.cardId);
          return next;
        });
        consumeConfirmedPowerInventory(activation.consumedCardIds ?? [activation.cardId]);
        if (activation.resolved?.drawnPowerIds?.length) setTestCategoryFilter("all");
      } else if (!mine && activation.used) {
        const actorIdx = uiIndexFromPowerUid(activation.activatedByUid);
        if (actorIdx !== null && actorIdx > 0) {
          startTransition(() => {
            setOpponentPowerUses((prev) => {
              const list = prev[actorIdx] ?? [];
              if (list.includes(activation.cardId)) return prev;
              return { ...prev, [actorIdx]: [...list, activation.cardId] };
            });
          });
        }
      }
      const launcherUi =
        animationsOnRef.current && activation.used ? (mine ? 0 : uiIndexFromPowerUid(activation.activatedByUid)) : null;
      const launchStyle = launcherUi !== null ? animStyleOfRef.current(launcherUi) : null;
      const launchMotif = launcherUi !== null ? getStyledMomentMotif("powerLaunch", launchStyle) : null;
      if (launchMotif && launcherUi !== null) {
        void runMomentRef.current(launchMotif, {
          actorUi: launcherUi,
          cards: null,
          mode: "display",
          release: "end",
          tone: launchStyle?.tone,
        });
      }
      orchestratorRunRef.current(activation);
    });

    let gameStarted = false;
    const startSync = () => {
      if (gameStarted) return;
      gameStarted = true;
      setRoundIntro(false);
      sync.start();
    };

    if (animationsOnRef.current && isLocalSync && !academyScene && !academyFinal && !wasHeldForRevealRef.current) {
      setRoundIntro(true);
      gxeSfxRef.current.playChime(ROUND_START_SOUND);
      showMomentOverlay(
        {
          type: "roundStart",
          title: "À LA TABLE",
          subtitle: `${expectedPlayerCount} joueurs · Pot ${NKAP(mise * Math.max(expectedPlayerCount, 1))}`,
          tone: "gold",
          asset: "mark",
        },
        ROUND_INTRO_MS,
      );
      if (roundIntroTimerRef.current) clearTimeout(roundIntroTimerRef.current);
      roundIntroTimerRef.current = setTimeout(() => {
        roundIntroTimerRef.current = null;
        startSync();
      }, ROUND_INTRO_MS);
    } else if (wasHeldForRevealRef.current) {
      if (animationsOnRef.current) gxeSfxRef.current.playChime(ROUND_START_SOUND);
      if (roundIntroTimerRef.current) clearTimeout(roundIntroTimerRef.current);
      roundIntroTimerRef.current = setTimeout(() => {
        roundIntroTimerRef.current = null;
        startSync();
      }, 120);
    } else {
      if (animationsOnRef.current) gxeSfxRef.current.playChime(ROUND_START_SOUND);
      startSync();
    }

    return () => {
      unsubState();
      unsubPlay();
      unsubTrickEnd();
      unsubRoundEnd();
      unsubTimer();
      unsubSyncStatus();
      unsubPower();
      if (roundIntroTimerRef.current) {
        clearTimeout(roundIntroTimerRef.current);
        roundIntroTimerRef.current = null;
      }
      if (momentOverlayTimerRef.current) {
        clearTimeout(momentOverlayTimerRef.current);
        momentOverlayTimerRef.current = null;
      }
      momentOverlayQueueRef.current = [];
      momentOverlayActiveRef.current = false;
      setMomentOverlay(null);
      if (delayedStateTimerRef.current) clearTimeout(delayedStateTimerRef.current);
      pendingDelayedStateRef.current = null;
      pendingPowerStateRef.current = null;
      powerTransitionDepthRef.current = 0;
      timers.clearAll();
      animatedPlayIds.clear();
      syncRef.current = null;
      sync.destroy();
      if (academyScene || academyFinal) coachDirector.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameMode, roomId, roomSessionReady, sessionAuthKey, waitForReveal, academyScene, academyFinal]);

  /* ----- nextRound exposé au router ----- */
  useEffect(() => {
    onNextRoundRef.current = () => {
      if (delayedStateTimerRef.current) clearTimeout(delayedStateTimerRef.current);
      delayedStateTimerRef.current = null;
      pendingDelayedStateRef.current = null;
      if (roundIntroTimerRef.current) clearTimeout(roundIntroTimerRef.current);
      roundIntroTimerRef.current = null;
      if (dealSweepTimerRef.current) clearTimeout(dealSweepTimerRef.current);
      dealSweepTimerRef.current = null;
      if (reactionTimerRef.current) clearTimeout(reactionTimerRef.current);
      reactionTimerRef.current = null;
      if (momentOverlayTimerRef.current) clearTimeout(momentOverlayTimerRef.current);
      momentOverlayTimerRef.current = null;
      if (powerTintTimerRef.current) clearTimeout(powerTintTimerRef.current);
      powerTintTimerRef.current = null;
      deal.resetDealSequence();
      timers.clearAll();
      momentOverlayQueueRef.current = [];
      momentOverlayActiveRef.current = false;
      pendingPowerStateRef.current = null;
      powerTransitionDepthRef.current = 0;
      animatedPlayIdsRef.current.clear();
      pendingReleaseRef.current = null;
      transientStore.clear();
      socialStore.clearPrompts();
      setRoundIntro(false);
      setMomentOverlay(null);
      overlayStore.clearVisuals();
      setPowerChoiceConfirm(null);
      setConfirmQuit(false);
      timerStore.set(turnSecondsRef.current);
      setUsedPowers(new Set());
      setOpponentPowerUses({});
      setTargetingCard(null);
      setPreviewPowerCard(null);
      setTestDrawerOpen(false);
      setShowQuickHelp(false);
      clearSpotlightTimerRef.current();
      spotlightStore.reset();
      roundRestartPendingRef.current = true;
      syncRef.current?.nextRound();
    };
    return () => {
      onNextRoundRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ----- Jouer une carte (clic / drag / flick / clavier ; option 2-taps mobile) ----- */
  const handleCardClick = useCallback((cardIdx: number, release?: CardReleasePoint) => {
    if (pausedRef.current || !syncRef.current || animatingRef.current || !isYourTurnRef.current) return;
    if (confirmTapRef.current && !release && armedCardIdxRef.current !== cardIdx) {
      setArmedCardIdx(cardIdx);
      triggerHaptic("cardTap");
      return;
    }
    setArmedCardIdx(null);
    if (release) {
      pendingReleaseRef.current = {
        cardIdx,
        rect: new DOMRect(
          release.x - release.width / 2,
          release.y - release.height / 2,
          release.width,
          release.height,
        ),
        at: Date.now(),
      };
    } else {
      pendingReleaseRef.current = null;
    }
    triggerHaptic("cardTap");
    playGameSound("card_select");
    syncRef.current.playCard(cardIdx);
  }, []);

  /* ----- Activer une carte pouvoir ----- */
  const requestCardChoice = useCallback(
    (choice: ChoiceRequest, targetIdx?: number, cardId?: PowerCardId): Promise<PowerCardChoice | PowerCardChoice[] | null> => {
      return new Promise((resolve) => {
        const registry = registryRef.current;
        let cancelSelection: (() => void) | null = null;
        let done = false;
        const selected = new Map<number, PowerCardChoice>();
        const min = Math.max(1, choice.count?.min ?? 1);
        const max = Math.max(min, choice.count?.max ?? 1);
        const timeoutMs = academySceneRef.current
          ? ACADEMY_CHOICE_MS
          : choice.timeoutMs ?? (max > 1 ? 15_000 : Math.max(8000, TABLE_READABILITY_MS * 2));
        const deadline = Date.now() + timeoutMs;
        const depositUi = choice.player === "target" && targetIdx !== undefined ? targetIdx : 0;
        const zone: PowerChoiceState["zone"] =
          choice.surface === "deposit" ? { kind: "deposit", ui: depositUi } : { kind: "hand", ui: 0 };
        const powerDef = cardId ? POWER_CARDS_BY_ID[cardId] : undefined;
        const finish = (value: PowerCardChoice | PowerCardChoice[] | null) => {
          if (done) return;
          done = true;
          cancelSelection?.();
          setPowerChoiceConfirm(null);
          resolve(value);
        };
        const updateConfirm = () => {
          const picked = [...selected.keys()];
          const source =
            zone.kind === "hand" ? playersRef.current[0]?.hand ?? [] : playersRef.current[depositUi]?.deposit ?? [];
          setPowerChoiceConfirm({
            title: powerDef?.name,
            tone: powerDef?.tone,
            zone,
            selectedIdx: picked,
            selectedCards: picked.flatMap((index) => (source[index] ? [source[index] as Card] : [])),
            min,
            max,
            deadline,
            timeoutMs,
            onConfirm: () => {
              const values = [...selected.values()];
              if (values.length < min) return;
              finish(max === 1 ? values[0] : values);
            },
            onCancel: () => finish(null),
          });
        };
        const toggle = (card: Card, cardIdx: number) => {
          if (selected.has(cardIdx)) selected.delete(cardIdx);
          else if (selected.size < max) selected.set(cardIdx, { cardId: card.id, cardIdx });
          if (max === 1 && selected.size === 1) {
            finish([...selected.values()][0]);
            return;
          }
          updateConfirm();
        };

        if (choice.surface === "hand-self" && registry) {
          const state = gameStateRef.current;
          const hand = playersRef.current[0]?.hand ?? [];
          const allowed =
            choice.filter && state ? new Set(selectInHand(hand, choice.filter, { state, seat: 0 })) : null;
          cancelSelection =
            registry.hand(0)?.beginSelection(
              (_card, cardIdx) => (allowed ? allowed.has(cardIdx) : true),
              (cardIdx) => {
                const card = playersRef.current[0]?.hand[cardIdx];
                if (card) toggle(card, cardIdx);
              },
            ) ?? null;
        } else if (choice.surface === "deposit" && registry) {
          cancelSelection =
            registry.deposit(depositUi)?.beginSelection(
              () => true,
              (cardIdx) => {
                const card = playersRef.current[depositUi]?.deposit[cardIdx];
                if (card) toggle(card, cardIdx);
              },
            ) ?? null;
        }

        if (!cancelSelection) {
          finish(null);
          return;
        }
        updateConfirm();
        timers.set(() => finish(null), timeoutMs);
      });
    },
    [timers],
  );

  const handleUsePower = useCallback(
    async (cardId: PowerCardId, targetIdx?: number) => {
      if (!syncRef.current || animatingRef.current) return;
      if (!isYourTurnReady) return;
      if (!DEV.unlimitedPowers && usedPowers.has(cardId)) return;
      setTargetingCard(null);

      const script = powerScriptOf(cardId);
      let choices: PowerChoices | undefined;
      for (const step of script.steps) {
        if (!step.choice) continue;
        const picked = await requestCardChoice(step.choice, targetIdx, cardId);
        if (!picked) {
          if (step.choice.onTimeout === "cancel") return;
          continue;
        }
        choices = { ...(choices ?? {}), [step.choice.id]: picked };
      }
      syncRef.current?.usePowerCard(cardId, targetIdx, choices);
    },
    [isYourTurnReady, usedPowers, requestCardChoice],
  );

  const handlePowerTap = useCallback(
    (cardId: PowerCardId) => {
      if (!isYourTurnReady || animatingRef.current) return;
      if (!DEV.unlimitedPowers && usedPowers.has(cardId)) return;
      if (targetingCard === cardId) {
        setTargetingCard(null);
        return;
      }
      if (requiresTarget(cardId)) setTargetingCard(cardId);
      else void handleUsePower(cardId);
    },
    [handleUsePower, isYourTurnReady, targetingCard, usedPowers],
  );

  /* ----- Retour / Échap + raccourcis clavier desktop ----- */
  const handleBack = useCallback((): "stay" | "handled" => {
    if (confirmQuit) { setConfirmQuit(false); return "stay"; }
    if (showQuickHelp) { setShowQuickHelp(false); return "stay"; }
    if (previewPowerCard) { setPreviewPowerCard(null); return "stay"; }
    if (testDrawerOpen) { setTestDrawerOpen(false); return "stay"; }
    if (targetingCard) { setTargetingCard(null); return "stay"; }
    if (reactionsOpen) { setReactionsOpen(false); return "stay"; }
    if (matchInProgress) { setConfirmQuit(true); return "stay"; }
    onMenu();
    return "handled";
  }, [
    confirmQuit,
    matchInProgress,
    onMenu,
    previewPowerCard,
    reactionsOpen,
    showQuickHelp,
    targetingCard,
    testDrawerOpen,
  ]);

  useEffect(() => {
    if (onBackRequestRef) onBackRequestRef.current = handleBack;
    return () => {
      if (onBackRequestRef) onBackRequestRef.current = null;
    };
  }, [handleBack, onBackRequestRef]);

  const hasModalOpen =
    confirmQuit ||
    showQuickHelp ||
    Boolean(previewPowerCard) ||
    testDrawerOpen ||
    Boolean(targetingCard) ||
    Boolean(powerChoiceConfirm);

  const handlePowerShortcut = useCallback(
    (cardId: PowerCardId) => {
      if (previewPowerCard === cardId) {
        const def = POWER_CARDS_BY_ID[cardId];
        const used = Boolean(def?.disabled) || (!DEV.unlimitedPowers && usedPowers.has(cardId));
        if (isYourTurnReady && !used && !powerBlockedReason(cardId) && !animatingRef.current) {
          setPreviewPowerCard(null);
          handlePowerTap(cardId);
          return;
        }
      }
      setPreviewPowerCard(cardId);
    },
    [handlePowerTap, isYourTurnReady, powerBlockedReason, previewPowerCard, usedPowers],
  );

  const focusedCardIdx = useTableKeyboard({
    paused,
    hasModalOpen,
    isYourTurnReady,
    legalCards: yourLegal,
    equippedPowers,
    onPlayCard: handleCardClick,
    onPowerShortcut: handlePowerShortcut,
    onToggleHelp: () => (showQuickHelp ? setShowQuickHelp(false) : openQuickHelp()),
    onEscape: () => {
      handleBack();
    },
  });

  /* ----- Social, émojis, chat, hype & parallaxe ----- */
  const isOnline = gameMode !== "bot";
  const myUid = authUid;
  const { tableSocialOn } = useSettings();
  const { config: tableExpConfig, features: tableExp } = useResolvedTableFeatures({
    mode: gameMode,
    uid: myUid || null,
    motionLevel: motion.mode,
    playerSocialEnabled: tableSocialOn && !focusMuted,
  });
  moodStatesEnabledRef.current = tableExp.moodStates;

  const social = useTableSocial({
    isOnline,
    roomId,
    myUid,
    roomPlayers,
    roomPlayersKey,
    players,
    playersRef,
    pausedRef,
    tableRootRef: tableStageRef,
    fxCanvasRef,
    zoneRegistry,
    tableExp,
    tableExpConfig,
    liteMotion,
    myName: you?.name ?? profile.name ?? "Toi",
    myEmotePack: myCosmetics.emotePack?.emotes,
    seatEdge,
    socialStore,
    hypeStore,
    transientStore,
    overlayStore,
    gxeSfxRef,
  });

  useEffect(() => {
    if (trickPlays.length > 0 && tableExp.hypeMeter) {
      hypeStore.bump(8);
    }
  }, [hypeStore, trickPlays.length, tableExp.hypeMeter]);

  // Parallaxe 2.5D GPU ciblée : écrit --nj-px / --nj-py uniquement sur TableSurface et
  // .parallaxLight (évite le recalcul de style de toute l'arborescence à chaque pointermove).
  const parallaxActive = tableExp.parallax25D || layout.builtIn25D;
  useEffect(() => {
    const root = tableRootRef.current;
    if (!root || !parallaxActive || liteMotion || waitForReveal || paused) return;
    let rect = root.getBoundingClientRect();
    let pendingX = 0;
    let pendingY = 0;
    let rafId: number | null = null;
    let lastSurface: HTMLDivElement | null = tableSurfaceRef.current;
    let lastLight: HTMLDivElement | null = parallaxLightRef.current;
    const updateRect = () => {
      rect = root.getBoundingClientRect();
    };
    const flush = () => {
      rafId = null;
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = (((pendingX - rect.left) / rect.width - 0.5) * 2).toFixed(2);
      const ny = (((pendingY - rect.top) / rect.height - 0.5) * 2).toFixed(2);
      const surface = tableSurfaceRef.current;
      if (surface) {
        lastSurface = surface;
        surface.style.setProperty("--nj-px", nx);
      }
      const light = parallaxLightRef.current;
      if (light) {
        lastLight = light;
        light.style.setProperty("--nj-px", nx);
        light.style.setProperty("--nj-py", ny);
      }
    };
    const onMove = (e: PointerEvent) => {
      pendingX = e.clientX;
      pendingY = e.clientY;
      if (rafId === null) rafId = requestAnimationFrame(flush);
    };
    window.addEventListener("resize", updateRect, { passive: true });
    root.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("resize", updateRect);
      root.removeEventListener("pointermove", onMove);
      if (rafId !== null) cancelAnimationFrame(rafId);
      lastSurface?.style.removeProperty("--nj-px");
      lastLight?.style.removeProperty("--nj-px");
      lastLight?.style.removeProperty("--nj-py");
    };
  }, [parallaxActive, liteMotion, waitForReveal, paused]);

  /* ═══════════════ RENDU TABLE — SALON ROYAL ÉPURÉ ═══════════════ */
  const isFinalTrick = trickNo >= cfg.cardsPerPlayer;
  const tableMood: TableMood = isFinalTrick ? "ngata" : trickNo >= 3 ? "tension" : "calm";
  const showTableAmbiance = tableExp.parallax25D || tableExp.moodStates || tableExp.chipStack || tableExp.hypeMeter;
  const needFxCanvas =
    !isGameEnded &&
    !waitForReveal &&
    (motionEnabled || tableExp.emoteThrow || tableExp.potTarget || tableExp.signatureFx || tableExp.hypeMeter || tableExp.moodStates);
  const suitIsRed = ledInfo?.color === "#c1292e";
  const hasPowersOnTable = equippedPowers.length > 0 && players.length > 0 && !roundIntro;
  const isTestPowerMode = equippedPowers.length > 3;
  const playerHandArcUrl = myCosmetics.handArc?.imageUrl ?? you?.cosmetics?.handArc?.imageUrl ?? defaultHandArcUrl;
  const turnStatusBottom = layout.turnStatusBottomOffset(hasPowersOnTable, isTestPowerMode);
  const effectiveParallax25D = (tableExp.parallax25D || layout.builtIn25D) && !liteMotion;
  const sabotDocked = layout.sabotMode && phase !== "dealing" && phase !== "idle";

  const filteredTestPowers = useMemo(() => {
    if (testCategoryFilter === "all") return equippedPowers;
    return equippedPowers.filter((id) => POWER_CARDS_BY_ID[id]?.category === testCategoryFilter);
  }, [equippedPowers, testCategoryFilter]);

  const opponentPowersBySeat = useMemo(
    () =>
      players.map((p, i): OpponentPowerSlot[] | undefined => {
        if (p.isYou) return undefined;
        const played = opponentPowerUses[i] ?? [];
        const total =
          p.equippedPowers !== undefined
            ? Math.max(p.equippedPowers.length, played.length)
            : p.equippedPowerCount !== undefined
              ? Math.max(p.equippedPowerCount, played.length)
              : Math.max(powerLimit, played.length);
        if (total <= 0) return undefined;
        return Array.from({ length: total }, (_, idx) =>
          played[idx] ? { revealedCardId: played[idx], used: true } : { used: false },
        );
      }),
    [players, opponentPowerUses, powerLimit],
  );

  const handleToggleTestDrawer = useCallback(() => setTestDrawerOpen((open) => !open), []);
  const handleCancelTargeting = useCallback(() => setTargetingCard(null), []);
  const handleSelectTestCard = useCallback(
    (cardId: PowerCardId) => {
      setTestDrawerOpen(false);
      if (targetingCard === cardId) {
        setTargetingCard(null);
        return;
      }
      setPreviewPowerCard(cardId);
    },
    [targetingCard],
  );
  const handlePreviewActivate = useCallback(
    (cardId: PowerCardId) => {
      setPreviewPowerCard(null);
      handlePowerTap(cardId);
    },
    [handlePowerTap],
  );

  const previewDef = previewPowerCard ? POWER_CARDS_BY_ID[previewPowerCard] : undefined;
  const previewUsed = Boolean(previewDef?.disabled) || (!DEV.unlimitedPowers && Boolean(previewPowerCard && usedPowers.has(previewPowerCard)));
  const previewBlockedReason = previewPowerCard && !previewUsed ? powerBlockedReason(previewPowerCard) : null;
  const previewCanActivate = Boolean(previewPowerCard && isYourTurnReady && !previewUsed && !previewBlockedReason && !animatingRef.current);
  const seriesSummary =
    gameState.series && gameState.series.total > 1
      ? {
          label: `M ${gameState.series.round}/${gameState.series.total}`,
          detail: `Manche ${gameState.series.round}/${gameState.series.total} · ${players
            .map((player, index) => `${player.isYou ? "Toi" : player.name} : ${gameState.series!.scores[index] ?? 0}`)
            .join(" · ")}`,
        }
      : null;
  const majorOverlayActive = orchestrator.overlayActive || Boolean(momentOverlay);
  const bottomSlotBusy = Boolean(powerChoiceConfirm || targetingCard || orchestrator.fxActive || previewPowerCard);

  /* Repères tactiques visuels dans ta main (cartes gagnantes du pli + 3 qui double au Ngata) */
  const { winningCardIds, ngataDoubleCardIds } = useMemo(() => {
    const winning = new Set<string>();
    const ngata = new Set<string>();
    if (!isYourTurnReady || !yourHand || !yourLegal) {
      return { winningCardIds: winning, ngataDoubleCardIds: ngata };
    }
    let bestVal = -1;
    if (ledSuit) {
      for (const tp of trickPlays) {
        const s = tp.card.effectiveSuit ?? tp.card.suit;
        const v = tp.card.effectiveValue ?? tp.card.value;
        if (s === ledSuit && v > bestVal) bestVal = v;
      }
    }
    for (const idx of yourLegal) {
      const card = yourHand[idx];
      if (!card) continue;
      if (isFinalTrick && cfg.lastCardThreeDoubles && card.value === 3 && (!ledSuit || card.suit === ledSuit)) {
        ngata.add(card.id);
      }
      if (ledSuit && bestVal >= 0 && card.suit === ledSuit && card.value > bestVal) {
        winning.add(card.id);
      }
    }
    return { winningCardIds: winning, ngataDoubleCardIds: ngata };
  }, [cfg.lastCardThreeDoubles, isFinalTrick, isYourTurnReady, ledSuit, trickPlays, yourHand, yourLegal]);

  return (
    <ZoneRegistryProvider registry={zoneRegistry}>
      <TableLayout
        ref={tableRootRef}
        activeFx={activeTableFx}
        paused={paused}
        standby={waitForReveal}
        motionMode={motion.mode}
        screenEffect={motionEnabled ? screenEffect : null}
        finalTrick={isFinalTrick}
        fastGpu={tableExp.skinTextures}
        ngataZoom={tableExp.ngataZoom}
        layoutVariant={layout.variant}
        proRailWidthPx={layout.showProSideRail ? layout.proRailWidthPx : 0}
      >
        {/* Plateau dédié aux secousses d'impact : HUD, modales et calques fixed restent hors transform */}
        <div
          ref={tableStageRef}
          className={styles.tableStage}
          style={layout.showProSideRail ? { right: layout.proRailWidthPx } : undefined}
        >
          {/* Projecteur de tour piloté par SpotlightStore (0 re-rendu TableLayout sur tours bots) */}
          <TurnSpotlightHost spotlightStore={spotlightStore} playerCount={n} isGameEnded={isGameEnded} />

          {/* Table Ovale 3D sculptée en acajou, laiton & feutre émeraude (ou variante temps réel / WebP) */}
          <TableSurface
            ref={tableSurfaceRef}
            inset={tableInset}
            ceremony={motionEnabled && premiumFxAllowed && roundIntro}
            finalTrick={isFinalTrick}
            textured={tableExp.skinTextures || hasPersonalTableSkin}
            portrait={portrait}
            skinImageUrl={myCosmetics.tableSkin?.imageUrl ?? defaultTableSkinUrl}
            parallax25D={effectiveParallax25D}
            layoutVariant={layout.variant}
          >
            {tableExp.focusMode && ledSuit && (
              <span
                className={`${chatStyles.suitWatermark}${suitIsRed ? ` ${chatStyles.suitWatermarkRed}` : ""}`}
                aria-hidden="true"
              >
                {ledSuit}
              </span>
            )}
            <TableGoldFlashHost overlayStore={overlayStore} enabled={motionEnabled && !liteMotion} />
          </TableSurface>

          {/* Pupitre acajou ergonomique (`thumb_console`) encadrant la main et les commandes bas */}
          {layout.showThumbConsole && (
            <div
              className={styles.thumbConsoleBackdrop}
              style={{ height: `calc(${layout.consoleHeightPx}px + env(safe-area-inset-bottom))` }}
              aria-hidden="true"
            />
          )}

          {/* Pioche 3D centrée (ou glissée en sabot latéral sur `diamond_sabot`) + médaillon Pot */}
          <DeckZone
            deckW={deckW}
            pot={displayedPot}
            ledSuit={ledSuit}
            ledColor={ledInfo?.color}
            motionStore={deckMotionStore}
            shuffleDurationMs={deal.dealShuffleMs}
            shufflePacketsMs={deal.dealShuffleSplit.packetsMs}
            centerTop={tableCenterTop}
            sabotDocked={sabotDocked}
            sabotLeft={layout.sabotPos.left}
            sabotTop={layout.sabotPos.top}
            compactHeight={shortLandscape}
            motionEnabled={motionEnabled}
            premiumFxAllowed={premiumFxAllowed}
            liteMotion={liteMotion}
            portrait={portrait}
          />

          {/* Dépôts sur le feutre (dragStore abonné uniquement sur le siège 0) */}
          {players.map((p, i) => {
            const edge = seatEdge(i);
            const active = trickPlays.some((tp) => tp.playerIdx === i);
            const isLeaderDeposit = liveDominantIdx === i;
            return (
              <SeatDepositHost
                key={"dep" + p.name}
                dragStore={dragStore}
                seatIdx={i}
                isYou={p.isYou}
                isYourTurn={isYourTurn}
                deposit={p.deposit}
                w={depW}
                active={active}
                isDominant={isLeaderDeposit}
                effects={motionEnabled}
                pos={depositPos(edge, i)}
              />
            );
          })}

          {/* Arches circulaires cosmétiques présentes sur TOUS les joueurs et TOUTES les dispositions */}
          {players.length > 0 ? (
            players.map((p, i) => {
              const edge = seatEdge(i);
              const isSelf = p.isYou;
              const arcAsset = isSelf ? playerHandArcUrl : p.cosmetics?.handArc?.imageUrl ?? defaultHandArcUrl;
              return (
                <SeatHandArcHost
                  key={`arc-${edge}-${p.name}`}
                  spotlightStore={spotlightStore}
                  seatIdx={i}
                  isGameEnded={isGameEnded}
                  edge={edge}
                  customAnchor={layout.arcAnchor(edge, i)}
                  width={isSelf ? handArcWidth : oppArcWidth}
                  height={isSelf ? handArcHeight : oppArcHeight}
                  dealing={phase === "dealing"}
                  finalTrick={isFinalTrick}
                  sideTop={sideEdgeTop}
                  topPadPx={portrait ? 28 : 24}
                  assetUrl={arcAsset}
                  animated={motionEnabled && !liteMotion}
                  motionEnabled={motionEnabled}
                />
              );
            })
          ) : (
            <PlayerHandArc
              edge="bottom"
              customAnchor={layout.arcAnchor("bottom", 0)}
              width={handArcWidth}
              height={handArcHeight}
              active={false}
              dealing={phase === "dealing"}
              finalTrick={isFinalTrick}
              assetUrl={playerHandArcUrl}
              animated={motionEnabled && !liteMotion}
              motionEnabled={motionEnabled}
            />
          )}

          {/* Mains débordantes (chacune abonnée à SpotlightStore pour SON siège) */}
          {players.map((p, i) => {
            const edge = seatEdge(i);
            const isSeatTargetable =
              targetingCard != null && (!p.isYou || powerScriptOf(targetingCard).target.allowSelf === true);
            const forceExpanded = p.isYou
              ? Boolean(powerChoiceConfirm) || isSeatTargetable
              : isSeatTargetable || orchestrator.heldSeats.includes(i);
            return (
              <SeatFanHost
                key={"fan" + p.name}
                spotlightStore={spotlightStore}
                player={p}
                seatIdx={i}
                edge={edge}
                anchor={fanAnchor(edge, i)}
                isGameEnded={isGameEnded}
                phase={phase}
                roundIntro={roundIntro}
                liteMotion={liteMotion}
                motionEnabled={motionEnabled}
                forceExpanded={forceExpanded}
                playerHandTuckY={playerHandTuckY}
                fanHb={fanHb}
                cardW={p.isYou ? youW : botW}
                playerCount={n}
                dealing={motionEnabled && phase === "dealing" && !deal.dealMotif && !deal.dealV2}
                dealPerCardMs={deal.dealPerCardMs}
                dealFlightMs={deal.dealFlightMs}
                dealStepMs={deal.dealStepMs}
                dealLaunchMs={deal.dealLaunchesBySeat[i]}
                dealOffsetMs={deal.dealShuffleMs}
                legal={p.isYou ? yourLegal : null}
                focusedCardIdx={p.isYou ? focusedCardIdx : null}
                armedCardIdx={p.isYou ? armedCardIdx : null}
                autoSortHand={p.isYou && autoSortHand}
                winningCardIds={p.isYou ? winningCardIds : undefined}
                ngataDoubleCardIds={p.isYou ? ngataDoubleCardIds : undefined}
                onCardClick={handleCardClick}
                getDropRect={p.isYou ? getYourDropRect : undefined}
                getDeckRect={getDeckRect}
                onDragActive={p.isYou ? dragStore.set : undefined}
                finalTrick={isFinalTrick}
                alwaysVisibleOpp={layout.alwaysVisibleOppHands}
                playerRestScale={layout.playerRestScale}
                oppRestScale={layout.oppRestScale}
                oppExpandedScale={layout.oppExpandedScale}
                oppRestDy={layout.oppRestDy}
                oppExpandedDy={layout.oppExpandedDy}
              />
            );
          })}

          {/* Avatars + minuteurs */}
          {players.map((p, i) => {
            const portraitModern = portrait && layout.variant !== "classic";
            const useCompactCapsule = p.isYou
              ? !portraitModern || layout.showThumbConsole
              : layout.compactOpponentAvatar && !(portraitModern && n >= 4);
            const avatarSize = p.isYou
              ? portraitModern && !layout.showThumbConsole
                ? 38
                : 44
              : layout.compactOpponentAvatar
                ? portrait
                  ? n >= 4
                    ? 32
                    : 34
                  : 38
                : portrait
                  ? 44
                  : 50;
            return (
              <TimerAvatar
                key={"av" + p.name}
                store={timerStore}
                spotlightStore={spotlightStore}
                player={p}
                seatIdx={i}
                isGameEnded={isGameEnded}
                roundIntro={roundIntro}
                liteMotion={liteMotion}
                turnSeconds={turnSeconds}
                size={avatarSize}
                compactHorizontal={useCompactCapsule}
                showCardCount={!p.isYou && layout.alwaysVisibleOppHands}
                unlimitedTime={(isLocalSync && DEV.unlimitedTime) || gameState.unlimitedTurns === true}
                opponentPowers={opponentPowersBySeat[i]}
                style={avatarStylesBySeat[i]!}
                motionEnabled={motionEnabled}
              />
            );
          })}
        </div>

        {/* Top HUD épuré (remplacé par le Rail Pro sur `octo_pro` bureau/paysage large) */}
        {!layout.showProSideRail && (
          <TableTopHud
            trickNo={trickNo}
            cardsPerPlayer={cfg.cardsPerPlayer}
            isFinalTrick={isFinalTrick}
            ledSuit={ledSuit}
            suitIsRed={suitIsRed}
            hasSeenQuickHelp={hasSeenQuickHelp}
            gameMode={gameMode}
            connectionStatus={connectionStatus}
            seriesSummary={seriesSummary}
            showFocusToggle={!isGameEnded && tableExp.focusMode}
            focusMuted={focusMuted}
            onToggleFocus={() => setFocusMuted((v) => !v)}
            audioEnabled={sfxOn || musicOn}
            onToggleAudio={toggleTableAudio}
            autoSortHand={autoSortHand}
            onToggleAutoSort={toggleAutoSortHand}
            confirmTapToPlay={confirmTapToPlay}
            onToggleConfirmTap={toggleConfirmTapToPlay}
            lastTrick={lastTrick}
            onOpenQuickHelp={openQuickHelp}
            onMenuTap={handleMenuTap}
          />
        )}

        {/* Rail tactique droit permanent (`octo_pro` bureau / paysage large) */}
        {layout.showProSideRail && (
          <TableProSideRail
            widthPx={layout.proRailWidthPx}
            trickNo={trickNo}
            cardsPerPlayer={cfg.cardsPerPlayer}
            isFinalTrick={isFinalTrick}
            displayedPot={displayedPot}
            ledSuit={ledSuit}
            suitIsRed={suitIsRed}
            motionEnabled={motionEnabled}
            hasSeenQuickHelp={hasSeenQuickHelp}
            focusButtonVisible={!isGameEnded && tableExp.focusMode}
            focusMuted={focusMuted}
            isTestPowerMode={isTestPowerMode}
            testDrawerOpen={testDrawerOpen}
            equippedPowers={equippedPowers}
            temporaryPowerCount={temporaryPowers?.length ?? 0}
            usedPowers={usedPowers}
            targetingCard={targetingCard}
            previewPowerCard={previewPowerCard}
            isYourTurnReady={isYourTurnReady}
            blockedReasonOf={powerBlockedReason}
            onOpenQuickHelp={openQuickHelp}
            onToggleFocus={() => setFocusMuted((v) => !v)}
            onMenuTap={handleMenuTap}
            onToggleTestDrawer={handleToggleTestDrawer}
            onPreviewPower={setPreviewPowerCard}
            onQuickActivatePower={handlePowerTap}
            onCancelTargeting={handleCancelTargeting}
          />
        )}

        <TableLiveRegionHost overlayStore={overlayStore} />

        <TableBanner
          deckStore={deckMotionStore}
          overlayStore={overlayStore}
          isGameEnded={isGameEnded}
          suppressed={majorOverlayActive}
          portrait={portrait}
          motionEnabled={motionEnabled}
        />

        {/* Slot contextuel bas exclusif : jamais empilé avec choix/ciblage/annonce pouvoir */}
        {!bottomSlotBusy && orchestrator.activeHandNotice ? (
          <TableHandNoticePill
            bottomOffset={turnStatusBottom}
            motionEnabled={motionEnabled}
            text={orchestrator.activeHandNotice.text}
            tone={orchestrator.activeHandNotice.tone}
          />
        ) : !bottomSlotBusy && isYourTurnReady ? (
          <TableTurnPill
            bottomOffset={turnStatusBottom}
            motionEnabled={motionEnabled}
            isFinalTrick={isFinalTrick}
            ledSuit={ledSuit}
            suitIsRed={suitIsRed}
            yourHand={yourHand}
            trickPlays={trickPlays}
            liveDominantIdx={liveDominantIdx}
            turnDirection={gameState.turnDirection}
          />
        ) : null}

        {!isGameEnded && motionEnabled && momentOverlay && (
          <GameMomentOverlay key={momentOverlay.key} moment={momentOverlay} motionLevel={motionLevel} />
        )}

        {!isGameEnded && orchestrator.element}

        <TableReactionHost
          overlayStore={overlayStore}
          enabled={!isGameEnded && motionEnabled && !liteMotion && !majorOverlayActive}
        />

        {powerChoiceConfirm && <PowerChoiceBar state={powerChoiceConfirm} registry={zoneRegistry} />}

        {confirmQuit && (
          <QuitConfirmModal
            isLocalSync={isLocalSync}
            gameMode={gameMode}
            playerCount={players.length}
            onStay={() => setConfirmQuit(false)}
            onQuit={() => void handleQuitConfirm()}
          />
        )}

        <ChoreoLayer ref={momentLayerRef} zIndex={300} />

        <TransientAnimationLayer
          store={transientStore}
          motionEnabled={motionEnabled}
          liteMotion={liteMotion}
          balancedMotion={balancedMotion}
          reactionPosition={seatDepositPos}
        />

        {needFxCanvas && (
          <TableFxCanvasHost
            canvasRef={fxCanvasRef}
            hypeStore={hypeStore}
            hypeMeterEnabled={tableExp.hypeMeter}
            overdriveAt={tableExpConfig.hype.overdriveAt}
            lite={liteMotion}
            enableCollisions={tableExp.midAirCollision}
            enableDecals={tableExp.feltDecals}
            enableSignatureFx={tableExp.signatureFx}
            moodEmbers={tableExp.moodStates && isFinalTrick}
            onImpact={social.handleFxImpact}
          />
        )}

        {!isGameEnded && !waitForReveal && showTableAmbiance && (
          <TableAmbianceHost
            hypeStore={hypeStore}
            overlayStore={overlayStore}
            showParallax={tableExp.parallax25D && !liteMotion}
            parallaxLightRef={parallaxLightRef}
            showMood={tableExp.moodStates}
            mood={tableMood}
            showChipStack={tableExp.chipStack && !sabotDocked}
            pot={displayedPot}
            trickNo={trickNo}
            centerTop={tableCenterTop}
            showHype={tableExp.hypeMeter}
            overdriveAt={tableExpConfig.hype.overdriveAt}
            canRafale={tableExp.emoteThrow && social.emoteTargets.length > 0}
            rafaleBottom={layout.rafaleBottomOffset}
            onRafale={social.handleRafale}
          />
        )}

        {!isGameEnded && (tableExp.tableChat || (tableExp.emoteThrow && social.emoteTargets.length > 0)) && (
          <TableSocialHost
            socialStore={socialStore}
            showChat={tableExp.tableChat}
            chatQuickPhrases={tableExpConfig.chat.quickPhrases}
            chatAllowFreeText={tableExpConfig.chat.allowFreeText}
            chatMaxLength={tableExpConfig.chat.maxLength}
            chatCooldownMs={tableExpConfig.chat.cooldownMs}
            chatShowTicker={tableExp.chatTicker}
            chatAllowLikes={tableExp.bubbleLikes}
            showEmoteLauncher={tableExp.emoteThrow && social.emoteTargets.length > 0}
            activeEmotePack={social.activeEmotePack}
            emoteTargets={social.emoteTargets}
            allowPotTarget={tableExp.potTarget}
            allowCharged={tableExp.chargedThrow}
            allowDrag={tableExp.dragThrow}
            allowRicochet={tableExp.ricochet}
            allowRiposte={tableExp.riposte}
            allowParry={tableExp.parry}
            emoteCooldownMs={tableExpConfig.emotes.cooldownMs}
            bottomOffset={layout.socialBottomOffset}
            leftOffsetPx={layout.socialLeftOffsetPx}
            seatPosition={seatDepositPos}
            onSendChat={social.handleSendTableChat}
            onLikeBubble={social.handleLikeBubble}
            onThrowEmote={social.handleThrowEmote}
            onSelfBubble={social.handleSendReaction}
            onRiposte={social.handleRiposte}
            onParry={social.handleParry}
          />
        )}

        {!isGameEnded && !(tableExp.emoteThrow && social.emoteTargets.length > 0) && isOnline && (
          <div
            className={styles.reactionDock}
            style={{ "--nj-social-bottom": `${layout.socialBottomOffset}px` } as CSSProperties}
            aria-label="Réactions"
          >
            <button
              data-nj-skin="none"
              type="button"
              className={styles.reactionToggle}
              onClick={() => setReactionsOpen((v) => !v)}
              aria-expanded={reactionsOpen}
              aria-label={reactionsOpen ? "Fermer les réactions" : "Envoyer une réaction"}
            >
              {reactionsOpen ? "×" : "😊"}
            </button>
            {reactionsOpen && (
              <div className={styles.reactionPopover}>
                {REACTION_EMOJIS.map((em) => (
                  <button
                    data-nj-skin="none"
                    key={em}
                    type="button"
                    className={styles.reactionEmojiBtn}
                    onClick={() => {
                      social.handleSendReaction(em);
                      setReactionsOpen(false);
                    }}
                    aria-label={`Réaction ${em}`}
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {hasPowersOnTable && !layout.showProSideRail && (
          <TablePowerDeck
            portrait={portrait}
            cockpitBottom={cockpitBottom}
            bottomOffsetOverride={layout.powerTrayBottom}
            curved={layout.powerTrayCurved}
            isTestPowerMode={isTestPowerMode}
            testDrawerOpen={testDrawerOpen}
            equippedPowers={equippedPowers}
            temporaryPowerCount={temporaryPowers?.length ?? 0}
            usedPowers={usedPowers}
            targetingCard={targetingCard}
            previewPowerCard={previewPowerCard}
            isYourTurnReady={isYourTurnReady}
            blockedReasonOf={powerBlockedReason}
            onToggleTestDrawer={handleToggleTestDrawer}
            onPreviewPower={setPreviewPowerCard}
            onQuickActivatePower={handlePowerTap}
            onCancelTargeting={handleCancelTargeting}
          />
        )}

        {isTestPowerMode && testDrawerOpen && (
          <TestPowerDrawer
            equippedPowers={equippedPowers}
            filteredTestPowers={filteredTestPowers}
            temporaryPowerCount={temporaryPowers?.length ?? 0}
            testCategoryFilter={testCategoryFilter}
            usedPowers={usedPowers}
            targetingCard={targetingCard}
            previewPowerCard={previewPowerCard}
            onFilterChange={setTestCategoryFilter}
            onSelectCard={handleSelectTestCard}
            onClose={() => setTestDrawerOpen(false)}
          />
        )}

        {previewPowerCard && (
          <PowerPreviewModal
            cardId={previewPowerCard}
            used={previewUsed}
            blockedReason={previewBlockedReason}
            isYourTurn={isYourTurn}
            canActivateNow={previewCanActivate}
            onClose={() => setPreviewPowerCard(null)}
            onActivate={handlePreviewActivate}
          />
        )}

        {showQuickHelp && (
          <QuickHelpModal
            instantWinLabels={instantWinLabels}
            showCoachPicker={!academyScene && !academyFinal}
            onClose={() => setShowQuickHelp(false)}
          />
        )}

        {targetingCard && (
          <PowerTargetPicker
            cardId={targetingCard}
            players={players}
            registry={zoneRegistry}
            allowSelf={powerScriptOf(targetingCard).target.allowSelf}
            motion={motionEnabled}
            onPick={(i) => void handleUsePower(targetingCard, i)}
            onCancel={handleCancelTargeting}
          />
        )}

        <RevealOverlay />
      </TableLayout>
    </ZoneRegistryProvider>
  );
}
