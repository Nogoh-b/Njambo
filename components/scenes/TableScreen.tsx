"use client";

import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { useSfx } from "@gxe/react";


import { PlayCard } from "@/components/cards/PlayCard";
import { PowerCardView } from "@/components/power/PowerCardView";
import { usePowerFxOrchestrator } from "@/components/power/PowerFxOrchestrator";
import { ChoreoLayer, type ChoreoLayerHandle } from "@/components/power/choreo/ChoreoLayer";
import type { ChoreoCards, ChoreoContext } from "@/components/power/choreo/playChoreography";
import { playMotif } from "@/components/power/choreo/playMotif";
import { playAnimV2, type AnimV2Move } from "@/components/power/choreo/playAnimV2";
import type { AnimMotif } from "@/engine/anim/motif";
import { momentDurationMs } from "@/engine/anim/moments";
import { getMomentAnimV2, getMomentMotif, getStyledMomentMotif, stylePreviewOf } from "@/engine/anim/registry";
import type { AnimV2 } from "@/engine/anim/v2/model";
import { motifSchedule } from "@/engine/anim/sample";
import type { AnimStyle } from "@/engine/anim/style";
import { useMotifCatalogRevision } from "@/hooks/useMotifCatalog";
import { useDefaultCosmetics } from "@/hooks/useDefaultCosmetics";
import { useMyCosmetics } from "@/hooks/useMyCosmetics";
import { useCosmeticIdentityConfig } from "@/hooks/useCosmeticIdentityConfig";
import { useResolvedTableFeatures } from "@/hooks/useTableExperience";
import { getEmotesForPack } from "@/domain/tableExperience";
import { PowerTargetPicker } from "@/components/power/PowerTargetPicker";
import { PowerChoiceBar, type PowerChoiceState } from "@/components/power/PowerChoiceBar";
import { Avatar, type OpponentPowerSlot } from "@/components/table/Avatar";
import { DepositZone } from "@/components/table/DepositZone";
import { TableFxCanvas, type TableFxCanvasHandle } from "@/components/table/fx/TableFxCanvas";
import type { FxImpactEvent, FxPoint, FxTarget } from "@/components/table/fx/fxEngine";
import {
  EmoteLauncher,
  type EmoteTargetOption,
  type EmoteThrowOptions,
  type ParryPrompt,
  type RipostePrompt,
} from "@/components/table/social/EmoteLauncher";
import { TableChat, type TableChatLogItem, type TableSpeechBubble } from "@/components/table/social/TableChat";
import chatStyles from "@/components/table/social/TableChat.module.css";
import { TableAmbiance, type TableMood } from "@/components/table/social/TableAmbiance";
import { Fan } from "@/components/table/Fan";
import { FlyingCard } from "@/components/table/FlyingCard";
import { PLAYER_HAND_ARC_ASPECT, PlayerHandArc } from "@/components/table/PlayerHandArc";
import { DeckMotionStore, DeckZone } from "@/components/table/zones/DeckZone";
import {
  angleFromDeckToHand,
  dealLaunchesFor,
  humanHandJitter,
  nearestRestAngle,
  planDealAim,
  shortestAngleDelta,
  wristReachOffset,
} from "@/components/table/zones/deckAim";
import { RevealOverlay } from "@/components/table/zones/RevealOverlay";
import { buildShufflePlan, splitShuffleMs } from "@/components/table/zones/shuffleChoreo";
import { ZoneRegistry, ZoneRegistryProvider } from "@/components/table/zones/ZoneRegistry";
import { zonePoseOf } from "@/components/table/zones/zonePose";
import { NjamboIcon, NjamboMark } from "@/components/ui/Art";
import { Btn } from "@/components/ui/Btn";
import { Chip } from "@/components/ui/Chip";
import {
  TableLayout,
  TableMenuButton,
  TableLiveRegion,
  TablePowerTray,
  TableStatusBar,
  TableStatusMessage,
  TableSurface,
  TableTurnStatus,
} from "@/components/ui/TableLayout";
import { DEV, devEquippedPowers } from "@/config/devConfig";
import { GAME_CONFIG } from "@/config/gameConfig";
import { MAX_EQUIPPED_POWERS, POWER_CARDS_BY_ID } from "@/config/powerCards";
import { powerRequiresTarget as requiresTarget, powerScriptOf } from "@/config/powers";
import { T } from "@/config/theme";
import styles from "./TableScreen.module.css";
import { useInventory } from "@/contexts/EconomyContext";
import { useGame } from "@/contexts/GameContext";
import { useSettings } from "@/contexts/SettingsContext";
import { BOTS, NKAP } from "@/data/mock";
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
import { useViewport } from "@/hooks/useViewport";
import { formatGameAnnouncement, getInstantWinRules, getSyncStatusPresentation } from "@/lib/gamePresentation";
import {
  CARD_SOUND,
  DEAL_SWEEP_SOUND,
  DOMINANCE_SOUND,
  ROUND_START_SOUND,
  TICK_SOUND,
  TURN_START_SOUND,
} from "@/lib/gxeSfx";
import { playGameSound } from "@/lib/audio/audioCatalogStore";
import { loadGsap, requestMotionProbe, useGsapTimeline, useMotionProfile, type MotionLevel } from "@/lib/motion";
import { markPerformance } from "@/lib/performanceMetrics";
import { REACTION_EMOJIS, listenReactions, sendReaction } from "@/lib/reactions";
import { listenTableChat, sendTableChat } from "@/lib/tableChat";
import { AcademyGameSync } from "@/sync/AcademyGameSync";
import { AuthoritativeGameSync } from "@/sync/AuthoritativeGameSync";
import { LocalGameSync } from "@/sync/LocalGameSync";
import { coachDirector, type CoachTitle, type PowerStage } from "@/lib/academy/coachDirector";
import { coachPrefs } from "@/lib/academy/coachPrefs";
import { CoachLevelPicker } from "@/components/academy/CoachLevelPicker";
import type { CoachLevel, CoachMode } from "@/engine/academy/liveCoach";
import type { AcademyScene, SceneOutcome } from "@/engine/academy/types";
import { finalLine } from "@/engine/academy/liveCoach";
import { FINAL_GAME_BOTS, finalGameConfig } from "@/lib/academy/finalGame";
import { useLiveCoach } from "@/components/academy/useLiveCoach";
import { stabilizeGameState } from "@/sync/stateIdentity";
import type {
  BotDifficulty,
  Card,
  Flight,
  GameConfig,
  GameState,
  GameSyncActions,
  Phase,
  Player,
  PowerCardId,
  PowerCategory,
  Result,
  RoomPlayer,
  Suit,
  SyncStatus,
} from "@/types/game";


/* ═══════════════ TableScreen — la table de jeu ═══════════════
   Rendu pur de la table + animations.
   La logique de jeu est déléguée au GameSync (Local ou Firestore). */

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
  /** True tant que l'écran de chargement joue l'ouverture des portes : la table
   *  est déjà pré-montée et peinte en arrière-plan (60 fps garanti), mais la
   *  donne et le minuteur attendent le feu vert. */
  waitForReveal?: boolean;
  /** Scène de l'Académie : la table joue cette situation figée (AcademyGameSync), guidée par le coach. */
  academyScene?: AcademyScene;
  /** Titre montré par le coach avant la scène (début de chapitre). */
  academyTitle?: CoachTitle;
  /** Partie de fin d'Académie : vraie donne locale gratuite, avec le coach en direct. */
  academyFinal?: boolean;
  /** Dernière scène du chapitre 4 : la fin propose « Viens l'équiper » (parcours A13). */
  academyEquipOffer?: boolean;
  /** Fin d'une scène de l'Académie (« Continuer » du coach, ou « Viens l'équiper » : `then` = "equip"). */
  onAcademyDone?: (outcome: SceneOutcome, then?: "equip") => void;
}

interface CardBurst {
  key: string;
  left: number;
  top: number;
  tone: string;
}

type ReactionTone = "gold" | "teal" | "pink";

interface TableReaction {
  key: string;
  label: string;
  detail?: string;
  tone: ReactionTone;
}

type MomentOverlayType = "roundStart" | "yourTurn" | "dominance" | "win" | "doubleWin";
type MomentOverlayAsset = "cards" | "mark" | "crown" | "trophy" | "coin";

interface MomentOverlay {
  key: string;
  type: MomentOverlayType;
  title: string;
  subtitle?: string;
  tone: ReactionTone;
  asset: MomentOverlayAsset;
  /** Durée d'affichage (ms) — la timeline GSAP s'y cale (entrée + maintien + sortie). */
  durationMs?: number;
}

interface ReactionBubble {
  key: string;
  uiIdx: number;
  emoji: string;
}

/** Chorégraphie de tour : pause courte de sortie avant de passer la main au joueur suivant
 *  (les cartes du joueur répondent immédiatement au clic sans fenêtre morte). */
const TURN_SPOTLIGHT_OUT_MS = 200;

interface TurnSpotlight {
  seatIdx: number | null;
  phase: "idle" | "entering" | "ready" | "exiting";
}

class TurnTimerStore {
  private seconds: number;
  private readonly listeners = new Set<() => void>();

  constructor(initialSeconds: number) {
    this.seconds = initialSeconds;
  }

  getSnapshot = () => this.seconds;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  set(seconds: number) {
    if (seconds === this.seconds) return;
    this.seconds = seconds;
    this.listeners.forEach((listener) => listener());
  }
}

const TEST_FILTER_CATEGORIES: Array<{ id: "all" | PowerCategory; label: string }> = [
  { id: "all", label: "Toutes" },
  { id: "offensive", label: "Attaque" },
  { id: "defense", label: "Défense" },
  { id: "tactical", label: "Tactique" },
  { id: "perturbation", label: "Bluff" },
  { id: "score", label: "Score" },
  { id: "economy", label: "Nkap" },
];

interface TimerAvatarProps {
  store: TurnTimerStore;
  player: Player;
  seatIdx: number;
  active: boolean;
  turnSeconds: number;
  size: number;
  className: string;
  style: CSSProperties;
  motionEnabled: boolean;
  compactHorizontal?: boolean;
  unlimitedTime?: boolean;
  opponentPowers?: OpponentPowerSlot[];
}

const TimerAvatar = memo(function TimerAvatar({
  store,
  player,
  seatIdx,
  active,
  turnSeconds,
  size,
  className,
  style,
  motionEnabled,
  compactHorizontal = false,
  unlimitedTime = false,
  opponentPowers,
}: TimerAvatarProps) {
  const seconds = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return (
    <div
      className={`${className}${motionEnabled && active && !unlimitedTime && seconds <= 5 ? " nj-avatar-seat-urgent" : ""}`}
      style={style}
      data-academy-anchor={`seat:${seatIdx}`}
    >
      <Avatar
        p={player}
        seatIdx={seatIdx}
        active={active}
        seconds={active ? seconds : turnSeconds}
        turnSeconds={turnSeconds}
        size={size}
        compactHorizontal={compactHorizontal}
        unlimitedTime={unlimitedTime}
        opponentPowers={opponentPowers}
      />
    </div>
  );
});

interface TransientSnapshot {
  flights: Flight[];
  cardBursts: CardBurst[];
  reactionBubbles: ReactionBubble[];
}

class TransientAnimationStore {
  private snapshot: TransientSnapshot = { flights: [], cardBursts: [], reactionBubbles: [] };
  private readonly listeners = new Set<() => void>();

  getSnapshot = () => this.snapshot;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private update(next: Partial<TransientSnapshot>) {
    this.snapshot = { ...this.snapshot, ...next };
    this.listeners.forEach((listener) => listener());
  }

  setFlights = (updater: (current: Flight[]) => Flight[]) => {
    this.update({ flights: updater(this.snapshot.flights) });
  };

  setCardBursts = (updater: (current: CardBurst[]) => CardBurst[]) => {
    this.update({ cardBursts: updater(this.snapshot.cardBursts) });
  };

  setReactionBubbles = (updater: (current: ReactionBubble[]) => ReactionBubble[]) => {
    this.update({ reactionBubbles: updater(this.snapshot.reactionBubbles) });
  };

  clear() {
    this.update({ flights: [], cardBursts: [], reactionBubbles: [] });
  }
}

const TransientAnimationLayer = memo(function TransientAnimationLayer({
  store,
  motionEnabled,
  liteMotion,
  balancedMotion,
  reactionPosition,
}: {
  store: TransientAnimationStore;
  motionEnabled: boolean;
  liteMotion: boolean;
  balancedMotion: boolean;
  reactionPosition: (uiIdx: number) => { left: string; top: string };
}) {
  const { flights, cardBursts, reactionBubbles } = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );

  return (
    <>
      {flights.map((flight) => (
        <FlyingCard key={flight.key} f={flight} effects={motionEnabled} balanced={balancedMotion || liteMotion} />
      ))}
      {motionEnabled && !liteMotion && cardBursts.map((burst) => (
        <div
          key={burst.key}
          className="nj-card-burst"
          style={{ left: burst.left, top: burst.top, "--burst-tone": burst.tone } as CSSProperties}
          aria-hidden="true"
        >
          <span /><span /><span /><span />
        </div>
      ))}
      {reactionBubbles.map((bubble) => {
        const position = reactionPosition(bubble.uiIdx);
        return (
          <div
            key={bubble.key}
            style={{
              position: "absolute",
              left: position.left,
              top: position.top,
              transform: "translate(-50%,-140%)",
              zIndex: 55,
              pointerEvents: "none",
            }}
            aria-hidden="true"
          >
            <span className="nj-reaction-bubble" style={{ animation: "reactionFloat 2.4s ease-out both" }}>
              {bubble.emoji}
            </span>
          </div>
        );
      })}
    </>
  );
});

class HypeStore {
  private value = 0;
  private decayPerSec = 0;
  private enabled = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly listeners = new Set<() => void>();

  getSnapshot = () => this.value;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  configure(enabled: boolean, decayPerSec: number) {
    this.enabled = enabled;
    this.decayPerSec = Math.max(0, decayPerSec);
    if (!this.enabled || this.decayPerSec <= 0 || this.value <= 0) {
      this.stopTimer();
    } else {
      this.ensureTimer();
    }
  }

  bump(delta: number) {
    if (!this.enabled) return;
    const next = Math.max(0, Math.min(100, this.value + delta));
    if (next === this.value) return;
    this.value = next;
    if (this.value > 0 && this.decayPerSec > 0) this.ensureTimer();
    else if (this.value <= 0) this.stopTimer();
    this.listeners.forEach((listener) => listener());
  }

  private ensureTimer() {
    if (this.timer !== null) return;
    this.timer = setInterval(() => {
      if (!this.enabled || this.decayPerSec <= 0 || this.value <= 0) {
        this.stopTimer();
        return;
      }
      const next = Math.max(0, this.value - this.decayPerSec);
      if (next === this.value) return;
      this.value = next;
      if (this.value <= 0) this.stopTimer();
      this.listeners.forEach((listener) => listener());
    }, 1000);
  }

  private stopTimer() {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  destroy() {
    this.stopTimer();
  }
}

interface TableOverlaySnapshot {
  banner: string;
  tableReaction: TableReaction | null;
  goldFlash: boolean;
  tableAnnouncement: string;
  powerTintColor: string | null;
}

/** Store externe pour les overlays transitoires (bannière, réaction de tour, flash or,
 *  teinte d'ambiance, région live) : évite 4 à 6 re-rendus complets de TableScreen à chaque pli. */
class TableOverlayStore {
  private snapshot: TableOverlaySnapshot = {
    banner: "",
    tableReaction: null,
    goldFlash: false,
    tableAnnouncement: "",
    powerTintColor: null,
  };
  private readonly listeners = new Set<() => void>();

  getSnapshot = () => this.snapshot;
  getBanner = () => this.snapshot.banner;
  getTableReaction = () => this.snapshot.tableReaction;
  getGoldFlash = () => this.snapshot.goldFlash;
  getTableAnnouncement = () => this.snapshot.tableAnnouncement;
  getPowerTintColor = () => this.snapshot.powerTintColor;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private emit(next: TableOverlaySnapshot) {
    this.snapshot = next;
    this.listeners.forEach((listener) => listener());
  }

  setBanner = (banner: string) => {
    if (this.snapshot.banner === banner) return;
    this.emit({ ...this.snapshot, banner });
  };

  setTableReaction = (tableReaction: TableReaction | null) => {
    if (this.snapshot.tableReaction === tableReaction) return;
    this.emit({ ...this.snapshot, tableReaction });
  };

  setGoldFlash = (goldFlash: boolean) => {
    if (this.snapshot.goldFlash === goldFlash) return;
    this.emit({ ...this.snapshot, goldFlash });
  };

  setTableAnnouncement = (tableAnnouncement: string) => {
    if (this.snapshot.tableAnnouncement === tableAnnouncement) return;
    this.emit({ ...this.snapshot, tableAnnouncement });
  };

  setPowerTintColor = (powerTintColor: string | null) => {
    if (this.snapshot.powerTintColor === powerTintColor) return;
    this.emit({ ...this.snapshot, powerTintColor });
  };

  clearVisuals = () => {
    if (
      !this.snapshot.banner
      && !this.snapshot.tableReaction
      && !this.snapshot.goldFlash
      && !this.snapshot.powerTintColor
    ) {
      return;
    }
    this.emit({
      ...this.snapshot,
      banner: "",
      tableReaction: null,
      goldFlash: false,
      powerTintColor: null,
    });
  };
}

const TableBanner = memo(function TableBanner({
  deckStore,
  overlayStore,
  isGameEnded,
  portrait,
  motionEnabled,
}: {
  deckStore: DeckMotionStore;
  overlayStore: TableOverlayStore;
  isGameEnded: boolean;
  portrait: boolean;
  motionEnabled: boolean;
}) {
  const deckStage = useSyncExternalStore(deckStore.subscribe, deckStore.getStage, deckStore.getStage);
  const banner = useSyncExternalStore(overlayStore.subscribe, overlayStore.getBanner, overlayStore.getBanner);
  const text = banner || (deckStage === "shuffling" ? "Mélange des cartes…" : "");
  if (isGameEnded || !text) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      style={{
        position: "absolute",
        top: portrait ? "21%" : "20%",
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 60,
        animation: motionEnabled ? "popIn .3s both" : "none",
      }}
    >
      <Chip strong style={{ fontSize: 13, padding: "8px 18px" }}>
        {text}
      </Chip>
    </div>
  );
});

const TableGoldFlashHost = memo(function TableGoldFlashHost({
  overlayStore,
  enabled,
}: {
  overlayStore: TableOverlayStore;
  enabled: boolean;
}) {
  const goldFlash = useSyncExternalStore(overlayStore.subscribe, overlayStore.getGoldFlash, overlayStore.getGoldFlash);
  if (!enabled || !goldFlash) return null;
  return (
    <div
      className="gold-flash-overlay"
      style={{
        position: "absolute",
        inset: 0,
        borderRadius: "inherit",
      }}
    />
  );
});

const TableLiveRegionHost = memo(function TableLiveRegionHost({
  overlayStore,
}: {
  overlayStore: TableOverlayStore;
}) {
  const message = useSyncExternalStore(
    overlayStore.subscribe,
    overlayStore.getTableAnnouncement,
    overlayStore.getTableAnnouncement,
  );
  return <TableLiveRegion message={message} />;
});

const TableReactionHost = memo(function TableReactionHost({
  overlayStore,
  enabled,
}: {
  overlayStore: TableOverlayStore;
  enabled: boolean;
}) {
  const tableReaction = useSyncExternalStore(
    overlayStore.subscribe,
    overlayStore.getTableReaction,
    overlayStore.getTableReaction,
  );
  if (!enabled || !tableReaction) return null;
  return (
    <div
      key={tableReaction.key}
      className={`nj-table-reaction nj-table-reaction-${tableReaction.tone}`}
      aria-hidden="true"
    >
      <span>{tableReaction.label}</span>
      {tableReaction.detail && <small>{tableReaction.detail}</small>}
    </div>
  );
});

const TableFxCanvasHost = memo(function TableFxCanvasHost({
  canvasRef,
  hypeStore,
  hypeMeterEnabled,
  overdriveAt,
  lite,
  enableCollisions,
  enableDecals,
  enableSignatureFx,
  moodEmbers,
  onImpact,
}: {
  canvasRef: React.RefObject<TableFxCanvasHandle | null>;
  hypeStore: HypeStore;
  hypeMeterEnabled: boolean;
  overdriveAt: number;
  lite: boolean;
  enableCollisions: boolean;
  enableDecals: boolean;
  enableSignatureFx: boolean;
  moodEmbers: boolean;
  onImpact: (event: FxImpactEvent) => void;
}) {
  const hype = useSyncExternalStore(hypeStore.subscribe, hypeStore.getSnapshot, hypeStore.getSnapshot);
  const isOverdrive = hypeMeterEnabled && hype >= overdriveAt;
  return (
    <TableFxCanvas
      ref={canvasRef}
      lite={lite}
      enableCollisions={enableCollisions}
      enableDecals={enableDecals}
      enableSignatureFx={enableSignatureFx}
      enableEmbers={!lite && (moodEmbers || isOverdrive)}
      onImpact={onImpact}
    />
  );
});

const TableAmbianceHost = memo(function TableAmbianceHost({
  hypeStore,
  overlayStore,
  showParallax,
  showMood,
  mood,
  showChipStack,
  pot,
  trickNo,
  centerTop,
  showHype,
  overdriveAt,
  canRafale,
  rafaleBottom,
  onRafale,
}: {
  hypeStore: HypeStore;
  overlayStore: TableOverlayStore;
  showParallax: boolean;
  showMood: boolean;
  mood: TableMood;
  showChipStack: boolean;
  pot: number;
  trickNo: number;
  centerTop: string;
  showHype: boolean;
  overdriveAt: number;
  canRafale: boolean;
  rafaleBottom: number;
  onRafale: () => void;
}) {
  const hype = useSyncExternalStore(hypeStore.subscribe, hypeStore.getSnapshot, hypeStore.getSnapshot);
  const powerTintColor = useSyncExternalStore(
    overlayStore.subscribe,
    overlayStore.getPowerTintColor,
    overlayStore.getPowerTintColor,
  );
  return (
    <TableAmbiance
      showParallax={showParallax}
      showMood={showMood}
      mood={mood}
      powerTintColor={powerTintColor}
      showChipStack={showChipStack}
      pot={pot}
      trickNo={trickNo}
      centerTop={centerTop}
      showHype={showHype}
      hype={hype}
      overdriveAt={overdriveAt}
      canRafale={canRafale}
      rafaleBottom={rafaleBottom}
      onRafale={onRafale}
    />
  );
});

interface MomentOverlayRequest {
  moment: Omit<MomentOverlay, "key">;
  duration: number;
}

const TABLE_READABILITY_MS = GAME_CONFIG.anim.moment;
/** Choix de cartes d'un pouvoir dans une scène de l'Académie : sans presser le débutant. */
const ACADEMY_CHOICE_MS = 60_000;
const ROUND_INTRO_MS = GAME_CONFIG.anim.roundIntro;
const MOMENT_DEFAULT_MS = GAME_CONFIG.anim.moment;
const TABLE_REACTION_MS = GAME_CONFIG.anim.moment;
const POWER_OVERLAY_MS = GAME_CONFIG.anim.powerMax;

function isLiteMotion(level: MotionLevel): boolean {
  return level === "lite";
}

function isBalancedMotion(level: MotionLevel): boolean {
  return level === "balanced";
}

function GameMomentOverlay({ moment, motionLevel }: { moment: MomentOverlay; motionLevel: MotionLevel }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const lite = isLiteMotion(motionLevel);
  const balanced = isBalancedMotion(motionLevel);

  /* Séquence scriptée GSAP : fond, halo, cartes qui balayent, sceau, titre,
     sous-titre — entrée, MAINTIEN (étiré selon la durée d'affichage), sortie.
     Le reflet du titre (::after) et l'éclat de particules restent en CSS. */
  useGsapTimeline(!lite, rootRef, (gsap) => {
    const durationSec = Math.max(0.72, (moment.durationMs ?? 1550) / 1000 * (lite ? 0.62 : balanced ? 0.8 : 1));
    // La sortie démarre ~0,34s avant l'unmount ; le maintien remplit le reste.
    const exitLead = lite ? 0.22 : balanced ? 0.28 : 0.34;
    const exitAt = Math.max(lite ? 0.48 : 0.72, durationSec - exitLead);
    const cross = exitAt + 0.34; // les cartes dérivent sur toute la fenêtre

    const tl = gsap.timeline({ defaults: { ease: "power3.out" } });

    tl.fromTo(rootRef.current, { opacity: 0 }, { opacity: 1, duration: 0.16 }, 0)
      .to(rootRef.current, { opacity: 0, duration: 0.32, ease: "power1.in" }, exitAt + 0.02);

    tl.fromTo(".nj-moment-halo",
      { opacity: 0, scale: 0.72, rotate: -18 },
      { opacity: 0.95, scale: 1, rotate: 6, duration: 0.5, ease: "power2.out" }, 0)
      .to(".nj-moment-halo", { opacity: 0, scale: 1.18, rotate: 36, duration: 0.6, ease: "power1.in" }, exitAt - 0.15);

    // Les cartes sweep ne sont pas rendues en mode lite (cf. JSX plus bas) :
    // ne pas créer leurs tweens sinon GSAP warn « target not found ».
    if (!lite) {
      tl.fromTo(".nj-moment-card-sweep-left",
        { opacity: 0, x: "-18vw", y: 24, rotate: -28, scale: 0.82 },
        { x: "54vw", y: -12, rotate: 18, scale: 1.05, duration: cross, ease: "power1.inOut" }, 0)
        .to(".nj-moment-card-sweep-left", { opacity: 1, duration: 0.22, ease: "power2.out" }, 0)
        .to(".nj-moment-card-sweep-left", { opacity: 0, duration: 0.36, ease: "power1.in" }, exitAt - 0.05);

      tl.fromTo(".nj-moment-card-sweep-right",
        { opacity: 0, x: "18vw", y: -18, rotate: 26, scale: 0.78 },
        { x: "-54vw", y: 16, rotate: -18, scale: 1.02, duration: cross, ease: "power1.inOut" }, 0.08)
        .to(".nj-moment-card-sweep-right", { opacity: 0.92, duration: 0.22, ease: "power2.out" }, 0.08)
        .to(".nj-moment-card-sweep-right", { opacity: 0, duration: 0.36, ease: "power1.in" }, exitAt);
    }

    tl.fromTo(".nj-moment-asset",
      { opacity: 0, xPercent: -50, y: 18, scale: 0.66, rotate: -8 },
      { opacity: 1, xPercent: -50, y: 0, scale: 1, rotate: 0, duration: 0.55, ease: "back.out(2)" }, 0.08)
      .to(".nj-moment-asset", { opacity: 0, xPercent: -50, y: -18, scale: 0.9, rotate: 5, duration: 0.32, ease: "power1.in" }, exitAt + 0.02);

    tl.fromTo(".nj-moment-copy strong",
      { opacity: 0, y: 24, scale: 0.72 },
      { opacity: 1, y: 0, scale: 1, duration: 0.5, ease: "back.out(1.6)" }, 0.12)
      .to(".nj-moment-copy strong", { opacity: 0, y: -16, scale: 0.92, duration: 0.32, ease: "power1.in" }, exitAt);

    tl.fromTo(".nj-moment-copy span",
      { opacity: 0, y: 12, scale: 0.88 },
      { opacity: 1, y: 0, scale: 1, duration: 0.4, ease: "power3.out" }, 0.2)
      .to(".nj-moment-copy span", { opacity: 0, y: -8, scale: 0.96, duration: 0.3, ease: "power1.in" }, exitAt + 0.02);
  });

  return (
    <div ref={rootRef} className={`nj-moment-overlay nj-moment-${moment.tone} nj-moment-${moment.type} nj-moment-motion-${motionLevel}`} aria-hidden="true">
      <div className="nj-moment-halo" />
      {!lite && (
        <>
          <div className="nj-moment-card-sweep nj-moment-card-sweep-left">
            <PlayCard hidden w={52} />
          </div>
          <div className="nj-moment-card-sweep nj-moment-card-sweep-right">
            <PlayCard hidden w={46} />
          </div>
        </>
      )}
      <div className="nj-moment-asset">
        {moment.asset === "mark" && <NjamboMark size={94} compact />}
        {moment.asset === "cards" && <NjamboIcon name="cards" tone="gold" size={78} />}
        {moment.asset === "crown" && <NjamboIcon name="crown" tone="gold" size={82} />}
        {moment.asset === "trophy" && <NjamboIcon name="trophy" tone="gold" size={82} />}
        {moment.asset === "coin" && <NjamboIcon name="coin" tone="gold" size={82} />}
      </div>
      <div className="nj-moment-copy">
        <strong>{moment.title}</strong>
        {moment.subtitle && <span>{moment.subtitle}</span>}
      </div>
      <div className="nj-moment-particles">
        {Array.from({ length: lite ? 4 : balanced ? 6 : 8 }, (_, index) => (
          <i
            key={index}
            style={{
              "--particle-angle": `${index * 45}deg`,
              "--particle-delay": `${index * 28}ms`,
            } as CSSProperties}
          />
        ))}
      </div>
    </div>
  );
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
  // Lus au moment voulu : la scène suivante arrive sans recréer la table.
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
  const { profile, cfg } = useGame();
  const latestConfigRef = useRef(cfg);
  latestConfigRef.current = cfg;
  const powerLimit = cfg?.maxEquippedPowers ?? MAX_EQUIPPED_POWERS;
  /* Mémo de la table : victoires à la donne lues dans les règles du jeu (pas de « ×2 » en dur). */
  const instantWinLabels = getInstantWinRules(cfg).map((rule) => {
    const label = rule.reason === "under21" ? `< ${cfg.instantWin.sumBelow}`
      : rule.reason === "exact21" ? `= ${cfg.instantWin.sumExactDoubles}`
        : `${cfg.cardsPerPlayer} cartes de même couleur`;
    return rule.doubles ? `${label} (×2)` : label;
  });
  /* Tous les sons de cet écran sont migrés vers GXE (lib/gxeSfx.ts). D'autres
     écrans (ResultScreen, SettlementArena) utilisent encore `sfx` de
     `useGame()` (lib/sound.ts) tant que leur propre migration n'est pas
     faite — jamais les deux systèmes sur le même événement. */
  const gxeSfx = useSfx();
  const motion = useMotionProfile();
  const { user: authUser } = useAuth();
  const authUid = authUser?.uid ?? "";
  /* Prédicat UNIQUE de sélection du sync : partagé entre l'instanciation du
     sync et le sourcing des pouvoirs équipés — s'ils divergent, on afficherait
     des pouvoirs locaux sur un match serveur (→ POWER_NOT_EQUIPPED). */
  const isLocalSync = Boolean(academyScene) || Boolean(academyFinal) || (gameMode === "bot" && (!authUser || authUser.isAnonymous));
  const coachPrefsState = useSyncExternalStore(coachPrefs.subscribe, coachPrefs.getSnapshot, coachPrefs.getServerSnapshot);
  /* Solo IA local au niveau « Accompagné » : pas de chrono (comme unlimitedTurnsBot). Les tables du serveur
     gardent leurs règles, figées au lancement. */
  const coachUntimedRef = useRef(false);
  coachUntimedRef.current = coachPrefsState.level === "guided" && gameMode === "bot";
  const soloConfig = (base: GameConfig): GameConfig => (coachUntimedRef.current ? { ...base, unlimitedTurnsBot: true } : base);
  const serverInventory = useInventory();
  const A = cfg.anim;
  const mise = initialMise;
  const roomPlayersKey = roomPlayers?.map((p) => p.uid).join("|") ?? "";
  const roomSessionReady = Boolean(roomId && roomHostId && roomPlayers?.length);
  // Clé d'identité de session : en mode bot, l'auth n'a aucun rôle → on ne
  // veut PAS relancer (re-distribuer) la partie quand l'auth Firebase se
  // résout après le montage. Seuls online/friends dépendent de l'uid.
  const sessionAuthKey = `${authUid}:${authUser?.isAnonymous ? "guest" : "account"}`;

  /* ----- responsive ----- */
  const vp = useViewport();
  const portrait = vp.portrait;
  const vmin = Math.min(vp.w, vp.h);
  const baseYouW = Math.max(50, Math.min(78, vmin * 0.168));
  const playerScale = (cfg.playerCardScale ?? 100) / 100;
  const oppScale = (cfg.opponentCardScale ?? 92) / 100;
  const youW = Math.round(Math.max(44, Math.min(110, baseYouW * playerScale)));
  const oppViewportFactor = portrait ? 0.9 : vp.h <= 520 ? 0.86 : 1;
  const botW = Math.round(Math.max(36, Math.min(104, youW * oppScale * oppViewportFactor)));
  const depW = Math.round(Math.max(38, youW * 0.76));
  const deckW = Math.round(youW * 0.66);
  const fanHy = youW * 1.45;
  const fanHb = botW * 1.45;
  const cockpitBottom = Math.round(fanHy * 1.06) + 8;
  const shortLandscape = !portrait && vp.h <= 620;
  const tableInset = portrait
    ? "7.5% 4% 13.5% 4%"
    : shortLandscape
      ? "11% 8% 13% 8%"
      : "9% 5.5% 13% 5.5%";
  // Centre géométrique du plateau ovale (TableSurface) pour ancrer la pioche pile au milieu.
  const tableCenterTop = portrait ? "47%" : shortLandscape ? "47.5%" : "48%";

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

  /* ----- État d'animation (local au TableScreen) ----- */
  const transientStoreRef = useRef<TransientAnimationStore | null>(null);
  if (!transientStoreRef.current) transientStoreRef.current = new TransientAnimationStore();
  const transientStore = transientStoreRef.current;
  const setFlights = transientStore.setFlights;
  const setCardBursts = transientStore.setCardBursts;
  const setReactionBubbles = transientStore.setReactionBubbles;
  const [roundIntro, setRoundIntro] = useState(false);
  const [momentOverlay, setMomentOverlay] = useState<MomentOverlay | null>(null);
  const overlayStoreRef = useRef<TableOverlayStore | null>(null);
  if (!overlayStoreRef.current) overlayStoreRef.current = new TableOverlayStore();
  const overlayStore = overlayStoreRef.current;
  const setTableReaction = overlayStore.setTableReaction;
  const setTableAnnouncement = overlayStore.setTableAnnouncement;
  const setGoldFlash = overlayStore.setGoldFlash;
  const setBanner = overlayStore.setBanner;
  const [screenEffect] = useState<"win" | "lose" | null>(null);
  const [powerChoiceConfirm, setPowerChoiceConfirm] = useState<PowerChoiceState | null>(null);
  /* Confirmation avant de quitter une partie EN COURS (abandon + retour menu). */
  const [confirmQuit, setConfirmQuit] = useState(false);
  /* Mesure de fluidité à l'ouverture de la table (mode « Auto » uniquement) :
     si l'appareil décroche pendant la donne, le niveau d'animation baisse d'un cran. */
  useEffect(() => {
    requestMotionProbe();
  }, []);

  /* Aide rapide en cours de manche & aperçu tactile des cartes pouvoir */
  const [showQuickHelp, setShowQuickHelp] = useState(false);
  const [hasSeenQuickHelp, setHasSeenQuickHelp] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      return window.localStorage.getItem("njambo:onboarding-seen:v1") === "1";
    } catch {
      return true;
    }
  });
  const [previewPowerCard, setPreviewPowerCard] = useState<PowerCardId | null>(null);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [testDrawerOpen, setTestDrawerOpen] = useState(false);
  const [testCategoryFilter, setTestCategoryFilter] = useState<"all" | PowerCategory>("all");
  const [opponentPowerUses, setOpponentPowerUses] = useState<Record<number, PowerCardId[]>>({});
  const [isDraggingCard, setIsDraggingCard] = useState(false);
  const [spotlight, setSpotlight] = useState<TurnSpotlight>({ seatIdx: null, phase: "idle" });
  const spotlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openQuickHelp = useCallback(() => {
    setShowQuickHelp(true);
    setHasSeenQuickHelp(true);
    try {
      window.localStorage.setItem("njambo:onboarding-seen:v1", "1");
    } catch {
      /* ignore storage errors */
    }
  }, []);
  const timerStoreRef = useRef<TurnTimerStore | null>(null);
  if (!timerStoreRef.current) timerStoreRef.current = new TurnTimerStore(cfg.turnSeconds);
  const timerStore = timerStoreRef.current;
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    state: gameMode === "bot" ? "live" : "connecting",
    updatedAt: Date.now(),
  });

  /* ----- Cartes pouvoir (UI d'activation) -----
     Sync serveur → source de vérité = inventaire serveur (equippedCards,
     validé par usePowerCardHandler), enveloppée par les triches dev
     (NEXT_PUBLIC_DEV_ALL_POWERS/POWER_COUNT — le serveur accepte via
     POWERS_DEV_BYPASS) ; sync local (invité) → profil local. */
  const fallbackEquippedPowers: PowerCardId[] = isLocalSync
    ? (profile.equippedPowers ?? []).slice(0, powerLimit)
    : devEquippedPowers((serverInventory.equippedCards ?? []) as PowerCardId[]);
  const [usedPowers, setUsedPowers] = useState<Set<PowerCardId>>(new Set());
  const [targetingCard, setTargetingCard] = useState<PowerCardId | null>(null);

  /* ----- Registre des zones (mains, dépôts, timers, pioche, révélation) -----
     Les zones s'y auto-enregistrent avec leurs handles d'animation ; les vols
     de cartes et l'orchestrateur des pouvoirs les pilotent par là. */
  const registryRef = useRef<ZoneRegistry | null>(null);
  if (!registryRef.current) registryRef.current = new ZoneRegistry();
  const zoneRegistry = registryRef.current;
  // Pont de diagnostic (développement uniquement) : `window.__njZones` pour mesurer les zones et leurs poses (animation V2).
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    (globalThis as Record<string, unknown>).__njZones = zoneRegistry;
    return () => { if ((globalThis as Record<string, unknown>).__njZones === zoneRegistry) delete (globalThis as Record<string, unknown>).__njZones; };
  }, [zoneRegistry]);

  const tableRootRef = useRef<HTMLDivElement>(null);
  const gsapRef = useRef<Awaited<ReturnType<typeof loadGsap>> | null>(null);

  const animatingRef = useRef(false);
  const animationEndsAtRef = useRef(0);
  const syncRef = useRef<GameSyncActions | null>(null);
  const playersRef = useRef<GameState["players"]>([]);
  const turnIdxRef = useRef(0);
  const delayedStateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const powerTransitionDepthRef = useRef(0);
  const pendingPowerStateRef = useRef<GameState | null>(null);
  const animatedPlayIdsRef = useRef<Set<string>>(new Set());
  const animationsOnRef = useRef(motion.enabled);
  /* `gxeSfx.play`/`playChime` sont stables (identité fixe tant que le runtime
     vit), mais indirectés quand même via une ref pour ne jamais ajouter
     `gxeSfx` aux deps du gros effet de synchronisation plus bas — même motif
     que les autres refs de ce fichier (animationsOnRef, etc.). */
  const gxeSfxRef = useRef(gxeSfx);
  const burstTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const prevPhaseRef = useRef<Phase>("idle");
  const prevTurnIdxFxRef = useRef<number | null>(null);
  const roundIntroTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dealSweepTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reactionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const momentOverlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const momentOverlayQueueRef = useRef<MomentOverlayRequest[]>([]);
  const momentOverlayActiveRef = useRef(false);
  const roundRestartPendingRef = useRef(false);

  /* ----- Dérivés de l'état ----- */
  const { players, phase, trickNo, trickPlays, leaderIdx, turnIdx, pot, dominantIdx } = gameState;
  const isGameEnded = paused || phase === "result";
  const pausedRef = useRef(isGameEnded);
  pausedRef.current = isGameEnded;

  /** Leader courant du pli en direct (tous modes : Solo IA local, serveur, en ligne, amis, événement). */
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
    // Entre deux plis (dès le 2e tour), le vainqueur du pli précédent conserve la couronne sur son dépôt.
    if (trickNo > 1 && players[leaderIdx]?.deposit?.length) return leaderIdx;
    return null;
  }, [dominantIdx, leaderIdx, phase, players, trickNo, trickPlays]);

  useEffect(() => {
    if (phase === "dealing") markPerformance("distribution:start");
    if (phase === "turns") markPerformance("distribution:ready");
  }, [phase]);
  const n = players.length;
  const expectedPlayerCount = n || (gameMode === "bot" || gameMode === "event" ? initialBotCount + 1 : roomPlayers?.length ?? 0);
  const displayedPot = roundIntro ? mise * Math.max(expectedPlayerCount, 1) : pot;
  const you = players[0];
  const yourHand = you?.hand;
  const authoritativePowers = you?.equippedPowers
    ?? ((serverInventory.equippedCards ?? []) as PowerCardId[]).slice(0, powerLimit);
  const permanentPowers = isLocalSync
    ? you?.equippedPowers ?? fallbackEquippedPowers
    : devEquippedPowers(authoritativePowers);
  const temporaryPowers = you?.temporaryPowers;
  const equippedPowers = useMemo(() => [...new Set([...permanentPowers, ...(temporaryPowers ?? [])])], [permanentPowers, temporaryPowers]);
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
  const spotlightSeatIdx =
    !isGameEnded && (spotlight.phase === "entering" || spotlight.phase === "ready")
      ? spotlight.seatIdx
      : null;
  const isYourTurnReady =
    isYourTurn && (!motionEnabled || spotlightSeatIdx === 0);
  const isYourTurnReadyRef = useRef(isYourTurnReady);
  isYourTurnReadyRef.current = isYourTurnReady;
  /** À ton tour, une carte Pouvoir dont la condition n'est pas remplie est grisée, avec sa raison (ex. Cri du Chef hors lancement). */
  const powerBlockedReason = (cardId: PowerCardId) => (isYourTurn ? visibleConditionError(powerScriptOf(cardId).conditions, gameState, 0) : null);
  /* ----- Coach en direct (A12) : niveau du joueur, règles seulement contre d'autres joueurs (D10) ----- */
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
  // Vraie partie hors Académie : le calque n'affiche que les conseils (ni « Passer », ni voile).
  useEffect(() => {
    if (!liveCoachOn || academyScene || academyFinal) return;
    const noop = () => {};
    coachDirector.start({ cfg, hold: noop, retry: noop, skip: noop, finish: noop }, { live: true });
    return () => coachDirector.stop();
  }, [liveCoachOn, academyScene, academyFinal, cfg]);
  // Scène de l'Académie : le coach suit les écrans du geste de pouvoir (fenêtre de la carte, cible, cartes choisies).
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
    () => yourHand && isYourTurnReady ? legalCards(yourHand, ledSuit) : null,
    [isYourTurnReady, ledSuit, yourHand],
  );

  /* Quitter : confirmation dès qu'on est dans une partie active (hors écran résultat).
     En ligne, la confirmation serveur précède toujours le retour au menu. */
  const matchInProgress = !paused && phase !== "result";
  const handleMenuTap = () => {
    if (matchInProgress) setConfirmQuit(true);
    else onMenu();
  };
  const handleQuitConfirm = async () => {
    setConfirmQuit(false);
    try {
      await syncRef.current?.abandon?.();
      onMenu();
    } catch {
      setBanner("Abandon impossible. Vérifiez votre connexion puis réessayez.");
    }
  };
  const baseTableFx = roundIntro || phase === "dealing" || !!momentOverlay;
  const connectionStatus = getSyncStatusPresentation(syncStatus);
  const getYourDropRect = useCallback(() => registryRef.current?.deposit(0)?.getRect() ?? null, []);
  const getDeckRect = useCallback(() => registryRef.current?.deck()?.getRect() ?? null, []);

  const clearSpotlightTimer = useCallback(() => {
    if (spotlightTimerRef.current) {
      clearTimeout(spotlightTimerRef.current);
      spotlightTimerRef.current = null;
    }
  }, []);

  const beginSpotlightExit = useCallback(() => {
    clearSpotlightTimer();
    if (!animationsOnRef.current) {
      setSpotlight({ seatIdx: null, phase: "idle" });
      return;
    }
    setSpotlight({ seatIdx: null, phase: "exiting" });
    spotlightTimerRef.current = setTimeout(() => {
      spotlightTimerRef.current = null;
      setSpotlight((cur) => {
        if (cur.phase !== "exiting") return cur;
        const gs = gameStateRef.current;
        const count = gs?.players.length ?? 0;
        const done = count > 0 && (gs?.trickPlays.length ?? 0) >= count;
        if (!pausedRef.current && gs?.phase === "turns" && !done && !animatingRef.current && gs.turnIdx >= 0 && gs.turnIdx < count) {
          return { seatIdx: gs.turnIdx, phase: "ready" };
        }
        return { seatIdx: null, phase: "idle" };
      });
    }, TURN_SPOTLIGHT_OUT_MS);
  }, [clearSpotlightTimer]);

  const beginSpotlightEnter = useCallback((seatIdx: number) => {
    clearSpotlightTimer();
    setSpotlight((cur) => (cur.seatIdx === seatIdx && cur.phase === "ready" ? cur : { seatIdx, phase: "ready" }));
  }, [clearSpotlightTimer]);

  const beginSpotlightExitRef = useRef(beginSpotlightExit);
  beginSpotlightExitRef.current = beginSpotlightExit;
  const clearSpotlightTimerRef = useRef(clearSpotlightTimer);
  clearSpotlightTimerRef.current = clearSpotlightTimer;

  useEffect(() => () => clearSpotlightTimer(), [clearSpotlightTimer]);

  useEffect(() => {
    if (!isYourTurnReady || isGameEnded) setIsDraggingCard(false);
  }, [isYourTurnReady, isGameEnded]);

  useEffect(() => {
    playersRef.current = players;
    turnIdxRef.current = turnIdx;
  }, [players, turnIdx]);

  const gameStateRef = useRef<GameState | null>(null);
  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);

  /* Secondes par tour : celles du match (minuteur de table d'événement) si le
     serveur les fournit, sinon la configuration globale. */
  const turnSeconds = gameState.turnStartSeconds ?? cfg.turnSeconds;
  /** Rythme de la donne de cette partie (règles copiées au départ, réglables dans l'admin). */
  const dealPerCardMs = gameState.dealTiming?.perCardMs ?? A.dealPerCard;
  const dealFlightMs = gameState.dealTiming?.flightMs ?? A.dealFlight;
  const dealShuffleMs = motionEnabled ? (gameState.dealTiming?.shuffleMs ?? A.dealShuffle ?? 0) : 0;
  // Même proportion aronde / paquets que le réglage admin, appliquée à la durée de mélange de la partie.
  const dealShuffleSplit = splitShuffleMs(dealShuffleMs, A.dealShuffle ?? 0, A.dealShufflePackets ?? 0);
  const dealRotateMs = motionEnabled ? (gameState.dealTiming?.rotateMs ?? A.dealRotate ?? 0) : 0;
  const dealStepMs = dealPerCardMs + dealRotateMs;
  const deckMotionStoreRef = useRef<DeckMotionStore | null>(null);
  if (!deckMotionStoreRef.current) deckMotionStoreRef.current = new DeckMotionStore();
  const deckMotionStore = deckMotionStoreRef.current;
  const deckAngleRef = useRef(0);
  const deckSequenceKeyRef = useRef<string | null>(null);
  /** Origine des temps de la donne en cours (`performance.now()`) : la pioche et les cartes qui volent la partagent. */
  const dealEpochRef = useRef<{ key: string; at: number } | null>(null);
  const dealSequenceTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const clearDealSequenceTimers = useCallback(() => {
    dealSequenceTimersRef.current.forEach((timer) => clearTimeout(timer));
    dealSequenceTimersRef.current = [];
  }, []);
  const turnSecondsRef = useRef(turnSeconds);
  turnSecondsRef.current = turnSeconds;

  useEffect(() => {
    animationsOnRef.current = motionEnabled;
    syncRef.current?.setMotionEnabled?.(motionEnabled);
  }, [motionEnabled]);

  useEffect(() => {
    gxeSfxRef.current = gxeSfx;
  }, [gxeSfx]);

  /* ----- Fonction legalCards locale (réexport pour le dérivé) ----- */
  function legalCards(hand: { suit: string }[], led: string | null): number[] {
    if (!led) return hand.map((_, i) => i);
    const inSuit = hand.map((c, i) => (c.suit === led ? i : -1)).filter((i) => i >= 0);
    return inSuit.length > 0 ? inSuit : hand.map((_, i) => i);
  }

  /* ----- sièges ----- */
  const EDGES: Record<number, ("left" | "top" | "right")[]> = {
    1: ["top"],
    2: ["left", "right"],
    3: ["left", "top", "right"],
  };
  const seatEdge = (i: number): "bottom" | "left" | "top" | "right" =>
    i === 0 ? "bottom" : EDGES[players.length - 1]?.[i - 1] ?? "top";
  const seatAngle: Record<"bottom" | "left" | "top" | "right", number> = {
    bottom: 0,
    left: 90,
    top: 180,
    right: 270,
  };
  // Calendrier de la donne à deux bords (pas de rotation vers la main d'en face),
  // partagé par la pioche, les éventails et la donne V2.
  const dealHandSize = players[0]?.hand.length ?? 0;
  const dealPlan = useMemo(
    () => planDealAim(players.map((_, ui) => seatAngle[seatEdge(ui)]), dealHandSize, { perCardMs: dealPerCardMs, rotateMs: dealRotateMs }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [players.length, dealHandSize, dealPerCardMs, dealRotateMs],
  );

  const fanAnchor = (edge: "bottom" | "left" | "top" | "right") => {
    const bleedY = fanHy * 0.56;
    const bleedB = fanHb * 0.24;
    switch (edge) {
      case "bottom":
        return {
          left: "50%",
          top: `calc(100% - ${Math.round(bleedY)}px - env(safe-area-inset-bottom))`,
          angle: 0,
        };
      case "top":
        return {
          left: "50%",
          top: `calc(${portrait ? 54 : 50}px + env(safe-area-inset-top))`,
          angle: 180,
        };
      case "left":
        return { left: `${Math.round(bleedB)}px`, top: portrait ? "50%" : "46%", angle: 90 };
      case "right":
        return { left: `calc(100% - ${Math.round(bleedB)}px)`, top: portrait ? "50%" : "46%", angle: 270 };
      default:
        return { left: "50%", top: "50%", angle: 0 };
    }
  };
  const depositPos = (edge: "bottom" | "left" | "top" | "right") => {
    switch (edge) {
      case "bottom":
        return { left: "50%", top: portrait ? "58.5%" : "62%" };
      case "top":
        return { left: "50%", top: portrait ? "32%" : "27%" };
      case "left":
        return { left: portrait ? "29%" : "33%", top: portrait ? "47%" : shortLandscape ? "46%" : "48%" };
      case "right":
        return { left: portrait ? "71%" : "67%", top: portrait ? "47%" : shortLandscape ? "46%" : "48%" };
      default:
        return { left: "50%", top: "50%" };
    }
  };
  const avatarPos = (edge: "bottom" | "left" | "top" | "right"): React.CSSProperties => {
    switch (edge) {
      case "bottom":
        return portrait
          ? {
              left: "max(10px, env(safe-area-inset-left))",
              bottom: `calc(${cockpitBottom}px + env(safe-area-inset-bottom))`,
            }
          : {
              left: "max(18px, env(safe-area-inset-left))",
              bottom: "max(16px, env(safe-area-inset-bottom))",
            };
      case "top":
        return {
          left: "50%",
          top: `calc(${portrait ? 60 : 54}px + env(safe-area-inset-top))`,
          transform: "translateX(-50%)",
        };
      case "left":
        return {
          left: "max(6px, env(safe-area-inset-left))",
          top: portrait ? "33%" : "19%",
        };
      case "right":
        return {
          right: "max(6px, env(safe-area-inset-right))",
          top: portrait ? "33%" : "19%",
        };
      default:
        return {};
    }
  };

  /* ----- Callbacks pour le sync ----- */
  // Le solde affiché vient désormais du snapshot economy. L'adapter local invité
  // peut calculer un pot pour l'animation, mais il ne modifie aucune ressource.
  const handleUpdateBalance = useCallback(() => {}, []);

  const handleBanner = useCallback((text: string) => {
    overlayStore.setBanner(text);
  }, [overlayStore]);

  /* Précharge GSAP dès que les animations sont actives (client-only). */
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

  /* Secousse d'impact GSAP sur toute la table (fin de pli, victoire).
     PERF: repeat reduit a 5/6 pour limiter la concurrence avec la
     timeline GSAP de l'overlay (duree ~330/385ms au lieu de 770ms). */
  const impactShake = useCallback((intensity = 8, repeat = 5) => {
    if (pausedRef.current) return;
    const g = gsapRef.current;
    const el = tableRootRef.current;
    if (!g || !el || !animationsOnRef.current) return;
    // Promotion temporaire sur une couche GPU : le shake tourne 100% sur le
    // compositeur sans rasterisation par frame. Retire will-change apres (~385ms max).
    el.style.willChange = "transform";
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
          g.set(el, { x: 0, y: 0 });
          el.style.willChange = "";
        },
      },
    );
  }, []);

  /* Révélation d'ouverture de manche (GSAP) : les mains puis les sièges
     apparaissent en cascade (stagger). On n'anime QUE opacity + filter —
     jamais transform, qui porte le positionnement de chaque siège/main. */
  useGsapTimeline(motionEnabled && roundIntro && n > 0, tableRootRef, (gsap) => {
    gsap.fromTo(".nj-round-hand-reveal",
      { opacity: 0 },
      { opacity: 1, duration: 0.48, ease: "power2.out", stagger: 0.05 });
    gsap.fromTo(".nj-round-seat-reveal",
      { opacity: 0 },
      { opacity: 1, duration: 0.48, ease: "power2.out", stagger: 0.11 });
  }, [roundIntro, n]);

  const consumeConfirmedPowerInventory = useCallback((cardIds: PowerCardId[]) => {
    // Les cartes acquises sont permanentes : leur activation ne retire plus
    // la possession ni l'équipement du joueur.
    void cardIds;
  }, []);

  const uiIndexFromPowerUid = useCallback((uid?: string): number | null => {
    if (!uid) return null;
    if (uid === "local") return 0;
    if (uid.startsWith("bot-")) {
      const idx = Number(uid.slice(4));
      return Number.isFinite(idx) ? idx : null;
    }
    // Sync serveur : moi = seat 0 en mode bot/event PvE ; les bots serveur
    // (`bot_<matchId>_<n>`) occupent les seats suivants dans l'ordre.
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
  }, [authUid, roomPlayers]);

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

    /* Secousse d'impact sur les moments forts (pli dominé, ngata gagné).
       Differee de 120ms pour eviter la concurrence GSAP avec l'overlay. */
    if (next.moment.type === "dominance") {
      setTimeout(() => impactShake(7, 5), 120);
    } else if (next.moment.type === "win" || next.moment.type === "doubleWin") {
      setTimeout(() => impactShake(12, 6), 120);
    }

    if (momentOverlayTimerRef.current) clearTimeout(momentOverlayTimerRef.current);
    momentOverlayTimerRef.current = setTimeout(() => {
      momentOverlayTimerRef.current = null;
      playNextMomentOverlay();
    }, next.duration);
  }, [impactShake]);

  const showMomentOverlay = useCallback((
    moment: Omit<MomentOverlay, "key">,
    duration = MOMENT_DEFAULT_MS,
  ) => {
    if (pausedRef.current) return;
    overlayStore.setTableAnnouncement(formatGameAnnouncement(moment.title, moment.subtitle));
    if (!animationsOnRef.current) return;
    momentOverlayQueueRef.current.push({ moment, duration });
    if (!momentOverlayActiveRef.current) playNextMomentOverlay();
  }, [overlayStore, playNextMomentOverlay]);

  const moodStatesEnabledRef = useRef(false);
  const showTableReaction = useCallback((label: string, tone: ReactionTone = "gold", detail?: string) => {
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
          ? "rgba(29, 228, 190, 0.3)"
          : tone === "pink"
            ? "rgba(255, 71, 114, 0.3)"
            : "rgba(255, 207, 64, 0.28)";
      overlayStore.setPowerTintColor(tint);
      if (powerTintTimerRef.current) clearTimeout(powerTintTimerRef.current);
      powerTintTimerRef.current = setTimeout(() => {
        overlayStore.setPowerTintColor(null);
        powerTintTimerRef.current = null;
      }, 1100);
    }
  }, [overlayStore]);

  /* ----- Moments du jeu pilotés par l'atelier d'animations (phase G4) -----
     Un moment sans modèle attribué garde l'animation actuelle du jeu. */
  const momentLayerRef = useRef<ChoreoLayerHandle | null>(null);
  const runMoment = useCallback((motif: AnimMotif, opts: {
    actorUi: number;
    winnerUi?: number;
    cards: ChoreoCards | null;
    mode: "move" | "display";
    release: "landing" | "end";
    /** Carte montrée face visible (sinon : dos) ; par défaut toutes. */
    visible?: (index: number) => boolean;
    /** Teinte du style du joueur concerné (traînée, lueur, réactions). */
    tone?: PowerFxTone;
    /** Départs imposés et origine des temps (donne calée sur la pioche). */
    startsMs?: number[];
    epoch?: number;
  }): Promise<void> => {
    const layer = momentLayerRef.current;
    if (!layer) return Promise.resolve();
    return playMotif(momentContext(layer, opts), { id: `moment_${Date.now().toString(36)}`, motif, cards: opts.cards, mode: opts.mode, release: opts.release, startsMs: opts.startsMs, epoch: opts.epoch });
  }, [impactShake, liteMotion, zoneRegistry]); // eslint-disable-line react-hooks/exhaustive-deps
  const runMomentRef = useRef(runMoment);
  runMomentRef.current = runMoment;
  /** Contexte de lecture d'un moment (V1 ou V2) sur le calque des moments. */
  function momentContext(layer: ChoreoLayerHandle, opts: { actorUi: number; winnerUi?: number; cards?: ChoreoCards | null; visible?: (index: number) => boolean; tone?: PowerFxTone }): ChoreoContext {
    const all = Array.from({ length: playersRef.current.length }, (_, index) => index);
    return {
      registry: zoneRegistry,
      layer,
      resolveRefUi: (ref) => (ref === "all" ? all : ref === "all_opponents" ? all.filter((index) => index !== opts.actorUi) : [opts.actorUi]),
      winnerUi: () => opts.winnerUi ?? opts.actorUi,
      cardsOf: () => opts.cards ?? { ids: [], snapshots: [], fromIndexes: [], toIndexes: [] },
      visibleCard: (_id, index, cards) => ((opts.visible ? opts.visible(index) : true) ? cards.snapshots[index] ?? null : null),
      handCardRect: (ui, index) => zoneRegistry.hand(ui)?.getCardRect(index) ?? null,
      burst: () => undefined,
      impactShake: (intensity) => impactShake((intensity ?? 2) * 3),
      defaultTone: opts.tone ?? "gold",
      motionEnabled: true,
      lite: liteMotion,
    };
  }
  /** Moment animé par un modèle V2 (phase V2-3) : les zones donnent les poses, le modèle le mouvement. */
  const runMomentV2 = (model: AnimV2, moves: AnimV2Move[], opts: { actorUi: number; reflow?: boolean; tone?: PowerFxTone; epoch?: number }): Promise<void> => {
    const layer = momentLayerRef.current;
    if (!layer) return Promise.resolve();
    return playAnimV2(momentContext(layer, { actorUi: opts.actorUi, tone: opts.tone }), { id: `moment_v2_${Date.now().toString(36)}`, model, moves, release: "landing", reflow: opts.reflow, epoch: opts.epoch });
  };
  const runMomentV2Ref = useRef(runMomentV2);
  runMomentV2Ref.current = runMomentV2;

  /* Style d'animation de chaque joueur (phase G5) : le mien (essayé, reçu avec la partie, ou équipé),
     celui des autres reçu avec la partie. Il colore ses propres mouvements, sans en changer le rythme. */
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

  /* Moment « Distribution » : les sprites partent de la pioche au rythme du jeu ; les vraies cartes
     restent cachées jusqu'à l'arrivée de leur sprite (l'animation intégrée de la main est coupée). */
  const motifRevision = useMotifCatalogRevision();
  // Modèles de la donne au rythme de CETTE partie (le serveur attend la même durée).
  const dealMotif = useMemo(() => {
    const motif = motionEnabled && phase === "dealing" ? getMomentMotif("deal") : null;
    return motif && { ...motif, staggerMs: dealStepMs, durationMs: dealFlightMs };
  }, [motionEnabled, phase, motifRevision, dealStepMs, dealFlightMs]); // eslint-disable-line react-hooks/exhaustive-deps
  const dealV2 = useMemo(() => {
    const model = motionEnabled && phase === "dealing" ? getMomentAnimV2("deal") : null;
    return model && { ...model, motion: { ...model.motion, durationMs: dealFlightMs } };
  }, [motionEnabled, phase, motifRevision, dealFlightMs]); // eslint-disable-line react-hooks/exhaustive-deps
  const dealPlayedRef = useRef<string | null>(null);
  const [dealRetry, setDealRetry] = useState(0);

  /** Angle exact (degrés horaires, 0° = bas) de la pioche centrale vers la main du siège `ui`. */
  const aimAngleForSeat = useCallback((ui: number): number => {
    const fallback = seatAngle[seatEdge(ui)];
    const deckRect = zoneRegistry.deck()?.getRect();
    const handRect = zoneRegistry.hand(ui)?.getRect();
    if (!deckRect || !handRect) return fallback;
    return angleFromDeckToHand(
      { x: deckRect.left + deckRect.width / 2, y: deckRect.top + deckRect.height / 2 },
      { x: handRect.left + handRect.width / 2, y: handRect.top + handRect.height / 2 },
      fallback,
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [players.length, zoneRegistry]);

  /* Chorégraphie complète d'ouverture de donne (tous modes de rendu : CSS, V1 et V2) :
     1. Mélange du paquet au centre du plateau (`dealShuffleMs`).
     2. Distribution : la pioche pivote vers la main de chaque joueur servi puis
        se recale doucement face au joueur local une fois la dernière carte lancée.
     Pilotée par `deckMotionStore` → 0 re-rendu de TableScreen pendant toute la donne. */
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
      // Effets sonores calés sur la chorégraphie du mélange (aronde : coupe, entrelacement, pont ; puis paquets).
      const shuffleSounds = { tick: ["card_draw", 0.46], swish: ["card_draw", 0.7], flick: ["card_select", 0.55], tap: ["card_select", 0.68] } as const;
      const { beats } = buildShufflePlan({ cardW: 1, cardH: 1, count: 14, riffleMs: dealShuffleSplit.riffleMs, packetsMs: dealShuffleSplit.packetsMs, frames: 1 });
      beats.forEach((beat, i) => {
        const [sound, volume] = shuffleSounds[beat.kind];
        const pan = beat.kind === "tick" ? (i % 2 ? 0.22 : -0.22) : 0;
        pushTimer(() => playGameSound(sound, { pan, volume }), Math.round(dealShuffleMs * beat.at));
      });
      pushTimer(() => deckMotionStore.patch({ stage: "dealing" }), dealShuffleMs);
    } else {
      deckMotionStore.patch({ stage: "dealing" });
    }

    const turnDurationMs = dealRotateMs > 0 ? dealRotateMs : Math.max(120, Math.min(260, Math.round(dealPerCardMs * 0.85)));
    const drawSoundStep = Math.max(1, Math.floor(totalCards / 8));

    for (const step of dealPlan) {
      const { k, ui } = step;
      const launchAt = dealShuffleMs + step.launchMs;
      const jitterDeg = humanHandJitter(k);
      // Visée mesurée vers la main, ou son opposé quand la carte sort par le bord arrière.
      const aimTarget = seatTargets[ui] + (step.edge === "back" ? 180 : 0);

      if (k === 0 || step.turned) {
        // Rotation naturelle du poignet : commence `dealRotateMs` avant le départ de la carte,
        // avec légère avancée vers le joueur et roulis souple, puis poussée du pouce dès l'alignement.
        const turnAt = k === 0 ? Math.max(0, dealShuffleMs - 20) : Math.max(dealShuffleMs, launchAt - turnDurationMs);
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
        // Main d'en face : la pioche ne tourne pas, le poignet avance seulement vers l'autre bord.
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
          playGameSound("card_draw", { volume: 0.74 });
        }
      }, launchAt);
    }

    const settleAt = dealShuffleMs + (dealPlan.at(-1)?.launchMs ?? 0) + Math.max(dealPerCardMs, Math.min(260, Math.round(dealFlightMs * 0.45)));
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
  }, [aimAngleForSeat, clearDealSequenceTimers, dealFlightMs, dealPerCardMs, dealPlan, dealRetry, dealRotateMs, dealShuffleMs, dealShuffleSplit.packetsMs, dealShuffleSplit.riffleMs, dealStepMs, dealV2, deckMotionStore, isGameEnded, motionEnabled, phase, players, zoneRegistry]);

  useLayoutEffect(() => {
    if (phase !== "dealing") { dealPlayedRef.current = null; return; }
    if (!dealMotif && !dealV2) return;
    const hands = players.map((player) => player.hand);
    const perPlayer = hands[0]?.length ?? 0;
    if (perPlayer === 0 || hands.some((hand) => hand.length !== perPlayer)) return;
    const key = hands.map((hand) => hand.map((card) => card.id).join(",")).join("|");
    if (dealPlayedRef.current === key) return;
    // Mains pas encore enregistrées (premier rendu de la donne) : on réessaie à l'image suivante.
    if (hands.some((_, ui) => !zoneRegistry.hand(ui))) {
      const frame = requestAnimationFrame(() => setDealRetry((value) => value + 1));
      return () => cancelAnimationFrame(frame);
    }
    dealPlayedRef.current = key;
    const count = hands.length;
    // Même origine des temps que la pioche : chaque carte quitte le paquet à l'instant où la pioche la pousse.
    const epoch = dealEpochRef.current?.key === key ? dealEpochRef.current.at : performance.now();
    // Départ de chaque carte (ordre de la donne : une carte par joueur, tour après tour).
    const startOf = (round: number, ui: number) => dealShuffleMs + (dealPlan[round * count + ui]?.launchMs ?? (round * count + ui) * dealStepMs);
    if (dealV2) {
      // V2 : distribution regroupée dans UNE seule boucle RAF + un seul spawn batché
      // (zéro layout thrashing et zéro cascade de 20 re-rendus React), après le mélange.
      const deckBasePose = zonePoseOf(zoneRegistry, { zone: "deck" }, 0);
      const seatAngles = Array.from({ length: count }, (_, ui) => aimAngleForSeat(ui));
      const dealMoves: AnimV2Move[] = [];
      const hideBySeat: Array<Array<{ index: number; durationMs: number }>> = Array.from({ length: count }, () => []);
      for (let round = 0; round < perPlayer; round++) {
        for (let ui = 0; ui < count; ui++) {
          const step = dealPlan[round * count + ui];
          const startMs = startOf(round, ui);
          hideBySeat[ui]!.push({ index: round, durationMs: startMs + dealV2.motion.durationMs + 30 });
          // Pose exacte de la pioche au départ : visée (micro-variation du poignet comprise) et avancée vers la main.
          const edgeTurn = step?.edge === "back" ? 180 : 0;
          const aim = seatAngles[ui] + edgeTurn + (step ? humanHandJitter(step.k) : 0);
          const reach = wristReachOffset(aim - edgeTurn, 6);
          dealMoves.push({
            card: ui === 0 ? hands[ui][round] : null,
            from: { zone: "deck", index: 0 },
            ...(deckBasePose ? { fromPose: { ...deckBasePose, x: deckBasePose.x + reach.x, y: deckBasePose.y + reach.y, rotate: aim } } : {}),
            to: { zone: "hand", ui, index: round, count: perPlayer },
            delayMs: startMs,
          });
        }
      }
      // 1 seul appel par main au lieu de 20 setTempHidden en boucle.
      hideBySeat.forEach((entries, ui) => {
        const hand = zoneRegistry.hand(ui);
        if (hand?.hideCardsUntil) hand.hideCardsUntil(entries);
        else entries.forEach(({ index, durationMs }) => hand?.hideCardsFor?.([index], durationMs));
      });
      if (!pausedRef.current && dealMoves.length > 0) {
        void runMomentV2Ref.current(dealV2, dealMoves, { actorUi: 0, reflow: false, epoch });
        // Sortie des cartes du deck : quelques déclenchements rythmés (limités par minGapMs).
        const step = Math.max(1, Math.floor(dealMoves.length / 5));
        for (let i = 0; i < dealMoves.length; i += step) {
          const delay = dealMoves[i]!.delayMs ?? 0;
          const timer = setTimeout(() => {
            if (!pausedRef.current) playGameSound("card_draw");
          }, delay);
          burstTimersRef.current.push(timer);
        }
      }
      return;
    }
    if (!dealMotif) return;
    const ids: string[] = [], snapshots: Card[] = [], toIndexes: number[] = [], startsMs: number[] = [];
    // Ordre de la donne : une carte à chaque joueur, tour après tour (« chacun » = sièges 0..n-1).
    for (let round = 0; round < perPlayer; round++) {
      for (let ui = 0; ui < count; ui++) { ids.push(hands[ui][round].id); snapshots.push(hands[ui][round]); toIndexes.push(round); startsMs.push(startOf(round, ui)); }
    }
    // Calendrier de la pioche (bord arrière sans rotation = carte suivante plus tôt), pas le décalage régulier du modèle.
    const schedule = motifSchedule(dealMotif, ids.length, startsMs);
    hands.forEach((_, ui) => {
      const entries = Array.from({ length: perPlayer }, (__, round) => ({ index: round, durationMs: schedule[round * count + ui].endMs + 30 }));
      const hand = zoneRegistry.hand(ui);
      if (hand?.hideCardsUntil) hand.hideCardsUntil(entries);
      else entries.forEach(({ index, durationMs }) => hand?.hideCardsFor?.([index], durationMs));
    });
    // Lancé tout de suite (les sprites restent cachés pendant le mélange) : aucun retard de création au premier départ.
    if (!pausedRef.current) {
      void runMomentRef.current(dealMotif, {
        actorUi: 0, cards: { ids, snapshots, fromIndexes: [], toIndexes }, mode: "display", release: "landing",
        visible: (index) => index % count === 0,
        startsMs, epoch,
      });
    }
  }, [aimAngleForSeat, dealMotif, dealPlan, dealShuffleMs, dealV2, dealRetry, phase, players, zoneRegistry]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ----- Orchestrateur générique des animations de pouvoir ----- */

  /** seat moteur (activation.resolved.targetSeats) → index UI (0 = moi). */
  const uiIndexFromSeat = useCallback((seat: number): number => {
    if (gameMode === "bot" || !authUid || !roomPlayers?.length) return seat;
    const myIdx = roomPlayers.findIndex((player) => player.uid === authUid);
    if (myIdx < 0) return seat;
    return (seat - myIdx + roomPlayers.length) % roomPlayers.length;
  }, [gameMode, authUid, roomPlayers]);

  /** Vol de carte générique (pouvoirs) — carte null = vol face cachée. */
  const launchFlight = useCallback((req: {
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
      },
    ]);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        setFlights((f) => f.filter((flight) => flight.key !== key));
        req.onArrive?.();
        resolve();
      }, A.powerFlight);
      burstTimersRef.current.push(timer);
    });
  }, [A.powerFlight, depW, setFlights]);

  const beginStateTransition = useCallback(() => {
    if (powerTransitionDepthRef.current === 0) {
      pendingPowerStateRef.current = null;
      if (delayedStateTimerRef.current) {
        clearTimeout(delayedStateTimerRef.current);
        delayedStateTimerRef.current = null;
      }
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
    overlayMs: POWER_OVERLAY_MS,
    flightMs: A.powerFlight,
    uiIndexFromUid: uiIndexFromPowerUid,
    uiIndexFromSeat,
    getPlayers: () => playersRef.current,
    getLedSuit: () => ledSuit,
    getPot: () => pot,
    playSfx: () => gxeSfxRef.current.playChime(DOMINANCE_SOUND), // migré vers GXE
    impactShake,
    showTableReaction,
    launchFlight,
    // Ma carte part de sa place dans l'éventail (ou du bouton « Mon deck » replié) ; celle d'un autre, de son avatar.
    powerSlotRect: (cardId, ui) => ui === 0
      ? (document.querySelector(`[data-power-slot="${cardId}"]`) ?? document.querySelector('[data-power-slot="deck"]'))?.getBoundingClientRect() ?? null
      : zoneRegistry.timer(ui)?.getRect() ?? null,
    beginStateTransition,
    commitStateTransition,
    endStateTransition,
  });
  const orchestratorRunRef = useRef(orchestrator.run);
  orchestratorRunRef.current = orchestrator.run;
  const clearAurasRef = useRef(orchestrator.clearAuras);
  clearAurasRef.current = orchestrator.clearAuras;
  const activeTableFx = baseTableFx || orchestrator.fxActive;

  /* Les auras de protection tombent à la fin de manche / nouvelle donne. */
  useEffect(() => {
    if (phase === "result" || phase === "dealing") clearAurasRef.current();
  }, [phase]);

  useEffect(() => {
    return () => {
      clearDealSequenceTimers();
      if (roundIntroTimerRef.current) clearTimeout(roundIntroTimerRef.current);
      if (dealSweepTimerRef.current) clearTimeout(dealSweepTimerRef.current);
      if (reactionTimerRef.current) clearTimeout(reactionTimerRef.current);
      if (momentOverlayTimerRef.current) clearTimeout(momentOverlayTimerRef.current);
      momentOverlayQueueRef.current = [];
      momentOverlayActiveRef.current = false;
    };
  }, [clearDealSequenceTimers]);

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
        gxeSfxRef.current.playChime(DEAL_SWEEP_SOUND); // migré vers GXE
        dealSweepTimerRef.current = null;
      }, dealShuffleMs + 80);
    }

    prevPhaseRef.current = phase;
  }, [dealShuffleMs, motionEnabled, phase]);

  /* Fin de manche / écran de résultat ouvert : figer et stopper intégralement
     la table (timers, overlays, vols, réactions, sons différés et modales). */
  useEffect(() => {
    if (!isGameEnded) return;
    if (delayedStateTimerRef.current) {
      clearTimeout(delayedStateTimerRef.current);
      delayedStateTimerRef.current = null;
    }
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
    clearDealSequenceTimers();
    deckSequenceKeyRef.current = null;
    deckAngleRef.current = 0;
    deckMotionStore.reset();
    burstTimersRef.current.forEach((timer) => clearTimeout(timer));
    burstTimersRef.current = [];
    momentOverlayQueueRef.current = [];
    momentOverlayActiveRef.current = false;
    animatingRef.current = false;
    powerTransitionDepthRef.current = 0;
    pendingPowerStateRef.current = null;
    transientStore.clear();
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
    setSpotlight({ seatIdx: null, phase: "idle" });
  }, [clearDealSequenceTimers, clearSpotlightTimer, deckMotionStore, isGameEnded, overlayStore, transientStore]);

  /* Chorégraphie stricte de surbrillance de tour :
     1. Entrée en surbrillance (agrandissement de l'arche + sortie des cartes) AVANT de jouer.
     2. Sortie complète de surbrillance (après atterrissage) AVANT le tour du joueur suivant. */
  useEffect(() => {
    if (isGameEnded || phase === "idle" || phase === "dealing" || n === 0) {
      if (spotlight.seatIdx !== null || spotlight.phase !== "idle") {
        clearSpotlightTimer();
        setSpotlight({ seatIdx: null, phase: "idle" });
      }
      return;
    }

    if (spotlight.phase === "exiting") return;

    if (phase === "trickEnd" || trickComplete) {
      if (!animatingRef.current && spotlight.seatIdx !== null) {
        beginSpotlightExit();
      }
      return;
    }

    if (phase === "turns") {
      if (animatingRef.current) return;
      if (spotlight.seatIdx === turnIdx) return;
      if (spotlight.seatIdx !== null) {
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
    spotlight.phase,
    spotlight.seatIdx,
    trickComplete,
    turnIdx,
  ]);

  useEffect(() => {
    if (isGameEnded || spotlightSeatIdx === null) {
      prevTurnIdxFxRef.current = null;
      return;
    }
    if (prevTurnIdxFxRef.current === spotlightSeatIdx) return;
    prevTurnIdxFxRef.current = spotlightSeatIdx;

    const activePlayer = players[spotlightSeatIdx];
    if (pausedRef.current || gameStateRef.current?.phase !== "turns") return;
    if (spotlightSeatIdx === 0) {
      gxeSfxRef.current.playChime(TURN_START_SOUND); // migré vers GXE
      const isLastTrick = trickNo >= cfg.cardsPerPlayer;
      if (isLastTrick) {
        showTableReaction(
          "DERNIER TOUR 🔥",
          "gold",
          ledSuit ? `Suis ${ledSuit} — Le gagnant rafle le pot !` : "Pose ta carte maîtresse pour le pot !",
        );
      } else {
        showTableReaction(
          "À TOI DE JOUER",
          "teal",
          ledSuit ? `Suis la tendance ${ledSuit}` : "Donne la tendance",
        );
      }
    } else if (motionEnabled && activePlayer) {
      showTableReaction("Tour en cours", "gold", activePlayer.name);
    }
  }, [cfg.cardsPerPlayer, isGameEnded, ledSuit, motionEnabled, players, showTableReaction, spotlightSeatIdx, trickNo]);

  /* ----- Initialiser le sync adapter ----- */
  useEffect(() => {
    if (waitForReveal) return;
    let sync: GameSyncActions;

    // Passer par l'Académie : nouveau joueur, coach « Accompagné » (sauf s'il a déjà choisi son niveau).
    if (academyScene || academyFinal) coachPrefs.guideNewcomer();
    if (academyScene) {
      // Académie : mains servies, pas de mise ; le coach met la scène en pause quand il parle.
      const academySync = new AcademyGameSync({
        scene: academyScene,
        cfg,
        profile,
        onBanner: handleBanner,
        onSceneEvent: (event) => coachDirector.dispatch(event),
      });
      coachDirector.start({
        cfg,
        hold: academySync.hold,
        retry: () => onNextRoundRef.current?.(),
        skip: onMenu,
        finish: (outcome) => (onAcademyDoneRef.current ?? (() => onMenu()))(outcome),
        equip: academyEquipOfferRef.current ? () => onAcademyDoneRef.current?.("success", "equip") : undefined,
      }, { title: academyTitleRef.current });
      sync = academySync;
    } else if (academyFinal) {
      // Partie de fin d'Académie : vraie donne locale, gratuite, une manche sans chrono, Mado et Ya en bots faciles.
      const finalCfg = finalGameConfig(cfg);
      sync = new LocalGameSync({
        profile: { ...profile, equippedPowers: [] },
        bots: FINAL_GAME_BOTS,
        cfg: finalCfg,
        getConfig: () => finalGameConfig(latestConfigRef.current),
        mise: 0,
        initialBotCount: FINAL_GAME_BOTS.length,
        difficulty: "easy",
        onResult: (result) => coachDirector.finale(
          finalLine({ ...result, reason: result.type === "instant" ? result.reason : undefined }),
          "final.realGame",
        ),
        onUpdateBalance: handleUpdateBalance,
        onBanner: handleBanner,
      });
      coachDirector.start({
        cfg: finalCfg,
        hold: () => {},
        retry: () => onNextRoundRef.current?.(),
        skip: onMenu,
        finish: (outcome) => (onAcademyDoneRef.current ?? (() => onMenu()))(outcome),
      }, { title: academyTitleRef.current });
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

    // Écouter les événements du sync. (La détection de swap par diff a disparu :
    // l'orchestrateur anime depuis activation.resolved, source de vérité moteur.)
    const applyIncomingState = (state: GameState) => {
      setGameState((prev) => stabilizeGameState(prev, state));
      if (roundRestartPendingRef.current && (state.phase === "dealing" || state.phase === "turns")) {
        roundRestartPendingRef.current = false;
        pausedRef.current = false;
        onRoundRestart();
      }
    };

    const unsubState = sync.onStateUpdate((state) => {
      setBanner("");
      if (state.phase === "result") {
        if (delayedStateTimerRef.current) {
          clearTimeout(delayedStateTimerRef.current);
          delayedStateTimerRef.current = null;
        }
        pendingPowerStateRef.current = null;
        powerTransitionDepthRef.current = 0;
        animatingRef.current = false;
        applyIncomingState(state);
        return;
      }
      if (powerTransitionDepthRef.current > 0) {
        pendingPowerStateRef.current = state;
        return;
      }
      if (animatingRef.current) {
        if (delayedStateTimerRef.current) clearTimeout(delayedStateTimerRef.current);
        // Révéler le dépôt réel juste avant l'atterrissage : assez tôt pour
        // qu'aucun trou n'apparaisse, assez tard pour éviter la carte en double.
        const revealBeforeLandingMs = 40;
        const delay = Math.max(0, animationEndsAtRef.current - Date.now() - revealBeforeLandingMs);
        delayedStateTimerRef.current = setTimeout(() => {
          applyIncomingState(state);
          delayedStateTimerRef.current = null;
        }, delay);
        return;
      }
      applyIncomingState(state);
    });

    const unsubPlay = sync.onPlayCard(({ playerIdx, cardIdx, card, playId }) => {
      if (pausedRef.current) return;
      markPerformance("card:play");
      if (playId) {
        if (animatedPlayIds.has(playId)) return;
        animatedPlayIds.add(playId);
      }

      gxeSfxRef.current.play(CARD_SOUND); // migré vers GXE (lib/gxeSfx.ts)
      const handZone = zoneRegistry.hand(playerIdx);
      const from = handZone?.getCardRect(cardIdx) ?? handZone?.getRect() ?? null;
      // Place exacte de la carte sur le dépôt : son jeté est calculé depuis la carte (engine/depositToss),
      // le vol s'y pose sans à-coup quand la vraie carte apparaît.
      const depositZone = zoneRegistry.deposit(playerIdx);
      const depositCount = playersRef.current[playerIdx]?.deposit.length ?? 0;
      const landing = depositZone?.poseOf?.(depositCount, undefined, card.id) ?? null;
      const depositRect = depositZone?.getRect() ?? null;
      const to = landing && depositRect
        ? new DOMRect(landing.x - depositRect.width / 2, landing.y - depositRect.height / 2, depositRect.width, depositRect.height)
        : depositRect;

      if (from && to) {
        // Maintenir la surbrillance du lanceur pendant le vol, puis la couper proprement à l'atterrissage.
        clearSpotlightTimerRef.current();
        setSpotlight((cur) => (cur.seatIdx === playerIdx && cur.phase === "ready" ? cur : { seatIdx: playerIdx, phase: "ready" }));
        // Moment « Carte jouée » : modèle de l'atelier si l'admin en a attribué un (vol borné à 0,9 s),
        // aux couleurs du style du joueur (sans modèle attribué, un joueur stylé prend le « vol actuel »).
        // Un modèle V2 passe avant : il ne prend pas le style du joueur (les styles colorent les modèles V1).
        const playStyle = animStyleOfRef.current(playerIdx);
        const playV2 = animationsOnRef.current ? getMomentAnimV2("play") : null;
        const playMotifMoment = animationsOnRef.current && !playV2 ? getStyledMomentMotif("play", playStyle) : null;
        const modelMs = playV2?.motion.durationMs ?? playMotifMoment?.durationMs;
        const flightMs = modelMs !== undefined ? Math.min(900, Math.max(200, modelMs)) : A.dropFlight;
        animatingRef.current = true;
        timerStore.set(turnSecondsRef.current);
        animationEndsAtRef.current = Date.now() + flightMs;
        const dropRot = landing?.rotate ?? 0;
        const flightKey = `${card.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        // Resserre et masque en 1 seul rendu quand la main supporte `collapseCards` (sinon repli `setHiddenCard`).
        if (!playV2 && handZone?.collapseCards) {
          handZone.collapseCards([cardIdx], Math.min(200, Math.round(flightMs * 0.6)));
        } else {
          handZone?.setHiddenCard(cardIdx);
        }
        if (playV2) {
          void runMomentV2Ref.current({ ...playV2, motion: { ...playV2.motion, durationMs: flightMs } }, [
            { card, from: { zone: "hand", ui: playerIdx, index: cardIdx }, to: { zone: "deposit", ui: playerIdx, index: depositCount, cardId: card.id } },
          ], { actorUi: playerIdx });
        } else if (playMotifMoment) {
          void runMomentRef.current({ ...playMotifMoment, durationMs: flightMs }, {
            actorUi: playerIdx,
            cards: { ids: [card.id], snapshots: [card], fromIndexes: [cardIdx], toIndexes: [] },
            mode: "move",
            release: "landing",
            tone: playStyle?.tone,
          });
        } else {
          setFlights((f) => [
            ...f,
            {
              key: flightKey,
              card,
              from,
              to,
              w: depW,
              angle: seatAngle[seatEdge(playerIdx)],
              dropRot,
              isYou: playerIdx === 0,
            },
          ]);
        }
        const landingTimer = setTimeout(() => {
          animatingRef.current = false;
          if (!playMotifMoment && !playV2) setFlights((f) => f.filter((item) => item.key !== flightKey));
          handZone?.setHiddenCard(null);
          if (pausedRef.current) return;
          beginSpotlightExitRef.current();
          if (animationsOnRef.current && premiumFxAllowed) {
            const burstKey = `${card.id}-burst-${Date.now()}`;
            setCardBursts((items) => [
              ...items,
              {
                key: burstKey,
                left: to.left + to.width / 2,
                top: to.top + to.height / 2,
                tone: card.color === "#c1292e" ? T.pink : T.gold,
              },
            ]);
            const cleanupTimer = setTimeout(() => {
              setCardBursts((items) => items.filter((item) => item.key !== burstKey));
            }, 460);
            burstTimersRef.current.push(cleanupTimer);
          }
        }, flightMs);
        burstTimersRef.current.push(landingTimer);
      } else {
        beginSpotlightExitRef.current();
      }
    });

    /* Moments « Pli gagné » (au style du gagnant) puis « Fin de pli » (modèles de l'atelier, s'ils sont
       attribués), sur place : chaque dépôt garde ses cartes jusqu'à la donne suivante. */
    const playTrickMoments = (winnerIdx: number) => {
      const winStyle = animStyleOfRef.current(winnerIdx);
      const win = getStyledMomentMotif("trickWin", winStyle);
      const collect = getMomentMotif("trickCollect");
      const deposits = playersRef.current.map((player) => player.deposit);
      const winnerDeposit = deposits[winnerIdx] ?? [];
      const top = winnerDeposit[winnerDeposit.length - 1];
      if (win && top) {
        void runMomentRef.current(win, {
          actorUi: winnerIdx, winnerUi: winnerIdx, mode: "display", release: "end",
          cards: { ids: [top.id], snapshots: [top], fromIndexes: [winnerDeposit.length - 1], toIndexes: [] },
          tone: winStyle?.tone,
        });
      }
      // Une carte par joueur (ordre des sièges) : sinon on n'anime pas la fin de pli.
      if (!collect || deposits.length === 0 || deposits.some((deposit) => deposit.length === 0)) return;
      const collectTimer = setTimeout(() => {
        if (pausedRef.current) return;
        playGameSound("trick_collect");
        const tops = deposits.map((deposit) => deposit[deposit.length - 1]);
        void runMomentRef.current(collect, {
          actorUi: winnerIdx, winnerUi: winnerIdx, mode: "display", release: "end",
          cards: { ids: tops.map((card) => card.id), snapshots: tops, fromIndexes: deposits.map((deposit) => deposit.length - 1), toIndexes: [] },
        });
      }, win && top ? momentDurationMs("trickWin", win) : 0);
      burstTimersRef.current.push(collectTimer);
    };

    const unsubTrickEnd = sync.onTrickEnd((winnerIdx) => {
      if (pausedRef.current) return;
      const winnerName = playersRef.current[winnerIdx]?.name ?? "Joueur";
      const landDelay = Math.max(0, animationEndsAtRef.current - Date.now()) + A.landSettle;

      const announce = () => {
        if (pausedRef.current || gameStateRef.current?.phase === "result") return;
        // Annonce légère non-bloquante : garde la table fluide (0 lag) et laisse
        // la couronne dorée sur la carte dominante 100% visible !
        setBanner(winnerIdx === 0 ? "Tu domines le tour !" : `${winnerName} domine le tour`);
        gxeSfxRef.current.playChime(DOMINANCE_SOUND);
        if (animationsOnRef.current) {
          setGoldFlash(true);
          playTrickMoments(winnerIdx);
        }
        const bannerTimer = setTimeout(() => {
          setBanner("");
          setGoldFlash(false);
        }, Math.max(620, A.trickPause - landDelay));
        burstTimersRef.current.push(bannerTimer);
      };

      if (landDelay <= 0) announce();
      else {
        const announceTimer = setTimeout(announce, landDelay);
        burstTimersRef.current.push(announceTimer);
      }
    });

    const unsubRoundEnd = sync.onRoundEnd((result) => {
      liveCoachRef.current.onGameEnd(result.winnerIdx === 0);
      // L'écran de fin de match (ResultScreen) prend immédiatement le relais :
      // on fige la table et on coupe tout overlay/son résiduel de la table.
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
      burstTimersRef.current.forEach((timer) => clearTimeout(timer));
      burstTimersRef.current = [];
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
      if (s > 0 && s <= 5 && playersRef.current[turnIdxRef.current]?.isYou) gxeSfxRef.current.play(TICK_SOUND); // migré vers GXE
    });

    const unsubSyncStatus = sync.onSyncStatus(setSyncStatus);

    const unsubPower = sync.onPowerActivated((activation) => {
      if (pausedRef.current) return;
      markPerformance("power:activate");
      const mine = activation.activatedByUid === "local" || activation.activatedByUid === authUid;
      // Pouvoir d'un adversaire contre le joueur (non bloqué) : le coach dit ce qu'il fait.
      const attacker = uiIndexFromPowerUid(activation.activatedByUid);
      if (!mine && !activation.blockedByCardId && uiIndexFromPowerUid(activation.targetUid) === 0 && attacker !== null) {
        liveCoachRef.current.onPower(activation.cardId, playersRef.current[attacker]?.name ?? "");
      }
      // `activation.used` peut être FAUX si la carte n'a eu aucun effet (ex :
      // Marché de Nuit sans carte plus forte dans la pioche) — dans ce cas
      // elle N'A PAS été consommée, donc on ne doit PAS la griser dans l'UI.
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
          setOpponentPowerUses((prev) => {
            const list = prev[actorIdx] ?? [];
            if (list.includes(activation.cardId)) return prev;
            return { ...prev, [actorIdx]: [...list, activation.cardId] };
          });
        }
      }
      // Moment « Pouvoir lancé » : carte décorative depuis l'avatar du lanceur (modèle attribué par l'admin).
      const launcherUi = animationsOnRef.current && activation.used ? (mine ? 0 : uiIndexFromPowerUid(activation.activatedByUid)) : null;
      const launchStyle = launcherUi !== null ? animStyleOfRef.current(launcherUi) : null;
      const launchMotif = launcherUi !== null ? getStyledMomentMotif("powerLaunch", launchStyle) : null;
      if (launchMotif && launcherUi !== null) void runMomentRef.current(launchMotif, { actorUi: launcherUi, cards: null, mode: "display", release: "end", tone: launchStyle?.tone });
      // Toute l'animation est GÉNÉRIQUE : l'orchestrateur rejoue le script de
      // la carte (config/powers) depuis activation.resolved — zéro branche
      // par carte ou par tag ici. Ajouter une carte = écrire son script.
      orchestratorRunRef.current(activation);
    });

    // Démarrer la partie : en multijoueur / serveur, la connexion part immédiatement
    // en parallèle de la courte intro pour éliminer toute attente inutile.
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
      showMomentOverlay({
        type: "roundStart",
        title: "À LA TABLE",
        subtitle: `${expectedPlayerCount} joueurs · Pot ${NKAP(mise * Math.max(expectedPlayerCount, 1))}`,
        tone: "gold",
        asset: "mark",
      }, ROUND_INTRO_MS);
      if (roundIntroTimerRef.current) clearTimeout(roundIntroTimerRef.current);
      roundIntroTimerRef.current = setTimeout(() => {
        roundIntroTimerRef.current = null;
        startSync();
      }, ROUND_INTRO_MS);
    } else if (wasHeldForRevealRef.current) {
      // L'ouverture de scène vient juste de se terminer : courte respiration (120 ms)
      // sur la table totalement dégagée avant de lancer la donne complète visible.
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
      pendingPowerStateRef.current = null;
      powerTransitionDepthRef.current = 0;
      burstTimersRef.current.forEach((timer) => clearTimeout(timer));
      burstTimersRef.current = [];
      animatedPlayIds.clear();
      syncRef.current = null;
      sync.destroy();
      if (academyScene || academyFinal) coachDirector.stop();
    };
    // Le sync doit vivre pour toute la session. On le relance seulement quand
    // l'identite de session arrive/change (ou au feu vert après l'ouverture de scène).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameMode, roomId, roomSessionReady, sessionAuthKey, waitForReveal, academyScene, academyFinal]);

  /* ----- Bouton Retour (navigateur / matériel Android / Échap) exposé au router ----- */
  useEffect(() => {
    const handleBack = (): "stay" | "handled" => {
      if (confirmQuit) { setConfirmQuit(false); return "stay"; }
      if (showQuickHelp) { setShowQuickHelp(false); return "stay"; }
      if (previewPowerCard) { setPreviewPowerCard(null); return "stay"; }
      if (testDrawerOpen) { setTestDrawerOpen(false); return "stay"; }
      if (targetingCard) { setTargetingCard(null); return "stay"; }
      if (reactionsOpen) { setReactionsOpen(false); return "stay"; }
      if (matchInProgress) { setConfirmQuit(true); return "stay"; }
      onMenu();
      return "handled";
    };
    if (onBackRequestRef) onBackRequestRef.current = handleBack;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || paused) return;
      event.preventDefault();
      handleBack();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (onBackRequestRef) onBackRequestRef.current = null;
    };
  }, [
    confirmQuit,
    matchInProgress,
    onBackRequestRef,
    onMenu,
    paused,
    previewPowerCard,
    reactionsOpen,
    showQuickHelp,
    targetingCard,
    testDrawerOpen,
  ]);

  /* ----- nextRound exposé au router ----- */
  useEffect(() => {
    onNextRoundRef.current = () => {
      if (delayedStateTimerRef.current) clearTimeout(delayedStateTimerRef.current);
      delayedStateTimerRef.current = null;
      if (roundIntroTimerRef.current) clearTimeout(roundIntroTimerRef.current);
      roundIntroTimerRef.current = null;
      if (dealSweepTimerRef.current) clearTimeout(dealSweepTimerRef.current);
      dealSweepTimerRef.current = null;
      if (reactionTimerRef.current) clearTimeout(reactionTimerRef.current);
      reactionTimerRef.current = null;
      if (momentOverlayTimerRef.current) clearTimeout(momentOverlayTimerRef.current);
      momentOverlayTimerRef.current = null;
      clearDealSequenceTimers();
      deckSequenceKeyRef.current = null;
      deckAngleRef.current = 0;
      deckMotionStore.reset();
      burstTimersRef.current.forEach((timer) => clearTimeout(timer));
      burstTimersRef.current = [];
      momentOverlayQueueRef.current = [];
      momentOverlayActiveRef.current = false;
      pendingPowerStateRef.current = null;
      powerTransitionDepthRef.current = 0;
      animatedPlayIdsRef.current.clear();
      transientStore.clear();
      setRoundIntro(false);
      setMomentOverlay(null);
      setTableReaction(null);
      setGoldFlash(false);
      setBanner("");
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
      setSpotlight({ seatIdx: null, phase: "idle" });
      roundRestartPendingRef.current = true;
      syncRef.current?.nextRound();
    };
    return () => { onNextRoundRef.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ----- Jouer une carte (clic humain) ----- */
  const handleCardClick = useCallback((cardIdx: number) => {
    if (pausedRef.current || !syncRef.current || animatingRef.current || !isYourTurnRef.current) return;
    playGameSound("card_select");
    syncRef.current.playCard(cardIdx);
  }, []);

  /* ----- Activer une carte pouvoir ----- */

  /**
   * Étape interactive d'un script : la table passe en « mode sélection » via
   * le handle de la zone (main, dépôt) — le clic désigne la carte au lieu de
   * la jouer. Mécanisme GÉNÉRIQUE : tout futur boost avec une étape `choice`
   * l'utilise sans modification ici.
   */
  const requestCardChoice = useCallback((
    choice: ChoiceRequest,
    targetIdx?: number,
    cardId?: PowerCardId,
  ): Promise<PowerCardChoice | PowerCardChoice[] | null> => {
    return new Promise((resolve) => {
      const registry = registryRef.current;
      let cancelSelection: (() => void) | null = null;
      let done = false;
      const selected = new Map<number, PowerCardChoice>();
      const min = Math.max(1, choice.count?.min ?? 1);
      const max = Math.max(min, choice.count?.max ?? 1);
      // Défaut confortable : le joueur doit lire la barre PUIS choisir (plus long pour plusieurs cartes).
      // À l'Académie, le coach parle en même temps : le débutant a tout son temps.
      const timeoutMs = academySceneRef.current
        ? ACADEMY_CHOICE_MS
        : choice.timeoutMs ?? (max > 1 ? 15_000 : Math.max(8000, TABLE_READABILITY_MS * 2));
      const deadline = Date.now() + timeoutMs;
      const depositUi = choice.player === "target" && targetIdx !== undefined ? targetIdx : 0;
      const zone: PowerChoiceState["zone"] = choice.surface === "deposit" ? { kind: "deposit", ui: depositUi } : { kind: "hand", ui: 0 };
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
        const source = zone.kind === "hand" ? playersRef.current[0]?.hand ?? [] : playersRef.current[depositUi]?.deposit ?? [];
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
        // Cartes choisies : pastilles et contours de PowerChoiceBar (sans agrandir la carte, qui cacherait ses voisines).
        updateConfirm();
      };

      if (choice.surface === "hand-self" && registry) {
        const state = gameStateRef.current;
        const hand = playersRef.current[0]?.hand ?? [];
        const allowed = choice.filter && state
          ? new Set(selectInHand(hand, choice.filter, { state, seat: 0 }))
          : null;
        cancelSelection = registry.hand(0)?.beginSelection(
          (_card, cardIdx) => (allowed ? allowed.has(cardIdx) : true),
          (cardIdx) => {
            const card = playersRef.current[0]?.hand[cardIdx];
            if (card) toggle(card, cardIdx);
          },
        ) ?? null;
      } else if (choice.surface === "deposit" && registry) {
        cancelSelection = registry.deposit(depositUi)?.beginSelection(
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
      const timer = setTimeout(() => finish(null), timeoutMs);
      burstTimersRef.current.push(timer);
    });
  }, []);

  const handleUsePower = useCallback(async (cardId: PowerCardId, targetIdx?: number) => {
    if (!syncRef.current || animatingRef.current) return;
    if (!isYourTurnReady) return;
    if (!DEV.unlimitedPowers && usedPowers.has(cardId)) return;
    setTargetingCard(null);

    // Étapes interactives du script (clic générique) AVANT l'envoi au sync.
    const script = powerScriptOf(cardId);
    let choices: PowerChoices | undefined;
    for (const step of script.steps) {
      if (!step.choice) continue;
      const picked = await requestCardChoice(step.choice, targetIdx, cardId);
      if (!picked) {
        if (step.choice.onTimeout === "cancel") return; // annulé, carte non consommée
        continue; // "auto" : le moteur retombe sur son sélecteur
      }
      choices = { ...(choices ?? {}), [step.choice.id]: picked };
    }
    syncRef.current?.usePowerCard(cardId, targetIdx, choices);
  }, [isYourTurnReady, usedPowers, requestCardChoice]);

  const handlePowerTap = (cardId: PowerCardId) => {
    if (!isYourTurnReady || animatingRef.current) return;
    if (!DEV.unlimitedPowers && usedPowers.has(cardId)) return;
    if (targetingCard === cardId) {
      setTargetingCard(null);
      return;
    }
    if (requiresTarget(cardId)) setTargetingCard(cardId);
    else handleUsePower(cardId);
  };

  /* ----- Réactions émoji, chat & expérience de table (Phases 2–3, piloté par admin) ----- */
  const isOnline = gameMode !== "bot";
  const myUid = authUid;
  const { tableSocialOn } = useSettings();
  const [focusMuted, setFocusMuted] = useState(false);
  const { config: tableExpConfig, features: tableExp } = useResolvedTableFeatures({
    mode: gameMode,
    uid: myUid || null,
    motionLevel: motion.mode,
    playerSocialEnabled: tableSocialOn && !focusMuted,
  });
  const fxCanvasRef = useRef<TableFxCanvasHandle | null>(null);
  const reactionShownRef = useRef<Set<string>>(new Set());
  const reactionCleanupRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const chatShownRef = useRef<Set<string>>(new Set());
  const chatBubbleTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [chatMessages, setChatMessages] = useState<TableChatLogItem[]>([]);
  const [chatBubbles, setChatBubbles] = useState<TableSpeechBubble[]>([]);
  const [emoteCombo, setEmoteCombo] = useState(0);
  const [ripostePrompt, setRipostePrompt] = useState<RipostePrompt | null>(null);
  const [parryPrompt, setParryPrompt] = useState<ParryPrompt | null>(null);
  const hypeStoreRef = useRef<HypeStore | null>(null);
  if (!hypeStoreRef.current) hypeStoreRef.current = new HypeStore();
  const hypeStore = hypeStoreRef.current;
  moodStatesEnabledRef.current = tableExp.moodStates;
  const parryPromptIdRef = useRef<string | null>(null);
  const riposteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const comboTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const powerTintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafaleTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const bumpHype = useCallback((delta: number) => {
    hypeStore.bump(delta);
  }, [hypeStore]);

  // Refroidissement progressif du Thermomètre de Hype géré par HypeStore (0 re-rendu TableScreen).
  useEffect(() => {
    hypeStore.configure(tableExp.hypeMeter, tableExpConfig.hype.decayPerSec);
  }, [hypeStore, tableExp.hypeMeter, tableExpConfig.hype.decayPerSec]);

  useEffect(() => () => {
    hypeStore.destroy();
    if (powerTintTimerRef.current) {
      clearTimeout(powerTintTimerRef.current);
      powerTintTimerRef.current = null;
    }
  }, [hypeStore]);

  // Montée de Hype à chaque pli / carte jouée (moodStates powerTint piloté sans re-rendu dans showTableReaction).
  useEffect(() => {
    if (trickPlays.length > 0 && tableExp.hypeMeter) {
      hypeStore.bump(8);
    }
  }, [hypeStore, trickPlays.length, tableExp.hypeMeter]);

  // Parallaxe 2.5D GPU via variables CSS sur tableRootRef (rect mis en cache + throttle rAF, 0 reflow)
  useEffect(() => {
    const root = tableRootRef.current;
    if (!root || !tableExp.parallax25D || liteMotion) return;
    let rect = root.getBoundingClientRect();
    let pendingX = 0;
    let pendingY = 0;
    let rafId: number | null = null;
    const updateRect = () => {
      rect = root.getBoundingClientRect();
    };
    const flush = () => {
      rafId = null;
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((pendingX - rect.left) / rect.width - 0.5) * 2;
      const ny = ((pendingY - rect.top) / rect.height - 0.5) * 2;
      root.style.setProperty("--nj-px", nx.toFixed(2));
      root.style.setProperty("--nj-py", ny.toFixed(2));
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
      root.style.removeProperty("--nj-px");
      root.style.removeProperty("--nj-py");
    };
  }, [tableExp.parallax25D, liteMotion]);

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
    setEmoteCombo((c) => c + 1);
    if (comboTimerRef.current) clearTimeout(comboTimerRef.current);
    comboTimerRef.current = setTimeout(() => setEmoteCombo(0), 4200);
  }, [tableExp.riposte]);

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
  }, [liteMotion]);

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
      setParryPrompt({ projectileId: proj.id, fromSeat, emoji });
    }
    gxeSfxRef.current.play(CARD_SOUND);
    return true;
  }, [seatCenterPoint, tableExp.parry, liteMotion]);

  const handleFxImpact = useCallback((event: FxImpactEvent) => {
    if (parryPromptIdRef.current && event.projectile.id === parryPromptIdRef.current) {
      parryPromptIdRef.current = null;
      setParryPrompt(null);
    }

    if (event.kind === "bounce") {
      gxeSfxRef.current.play(TICK_SOUND);
      return;
    }

    if (event.kind === "collision") {
      gxeSfxRef.current.playChime(DOMINANCE_SOUND);
      triggerTableMicroShake();
      setTableAnnouncement("Collision d’émojis en plein vol !");
      return;
    }

    if (event.kind === "impact") {
      if (event.projectile.charged) triggerTableMicroShake();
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
          setRipostePrompt({ fromSeat: event.projectile.fromSeat, fromName: attackerName, emoji: event.projectile.emoji });
          if (riposteTimerRef.current) clearTimeout(riposteTimerRef.current);
          riposteTimerRef.current = setTimeout(() => setRipostePrompt(null), 2600);
        }
      }
      gxeSfxRef.current.play(TICK_SOUND);
    }
  }, [zoneRegistry, liteMotion, setTableAnnouncement, tableExp.riposte, triggerTableMicroShake]);

  const pushReactionBubble = useCallback((uiIdx: number, emoji: string) => {
    const key = `${uiIdx}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setReactionBubbles((b) => [...b, { key, uiIdx, emoji }]);
    const timer = setTimeout(() => {
      setReactionBubbles((b) => b.filter((x) => x.key !== key));
    }, 2400);
    reactionCleanupRef.current.push(timer);
  }, [setReactionBubbles]);

  const handleSendReaction = useCallback((emoji: string) => {
    if (isOnline && roomId && myUid) {
      void sendReaction(roomId, myUid, emoji, { kind: "bubble" });
    }
    pushReactionBubble(0, emoji); // ma propre bulle, sur mon siège (idx 0)
  }, [isOnline, roomId, myUid, pushReactionBubble]);

  const handleThrowEmote = useCallback((emoji: string, target: FxTarget, options?: EmoteThrowOptions) => {
    const launched = launchTableEmote(0, target, emoji, options);
    if (!launched) pushReactionBubble(0, emoji);
    else {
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
      // En partie solo contre l'IA, le bot visé réplique pour permettre de tester Riposte, Parade et Collisions.
      const replies = ["🌶️", "😂", "🔥", "🥁", "👏", "🍅"];
      const replyEmoji = replies[Math.floor(Math.random() * replies.length)] ?? "🔥";
      const timer = setTimeout(() => {
        if (pausedRef.current) return;
        launchTableEmote(target, 0, replyEmoji, { ricochet: tableExp.ricochet && Math.random() < 0.25 });
      }, 850);
      rafaleTimersRef.current.push(timer);
    }
  }, [isOnline, roomId, myUid, targetUidFor, launchTableEmote, pushReactionBubble, bumpEmoteCombo, bumpHype, tableExp.emoteThrow, tableExp.ricochet]);

  const activeEmotePack = useMemo(
    () =>
      myCosmetics.emotePack?.emotes && myCosmetics.emotePack.emotes.length >= 3
        ? myCosmetics.emotePack.emotes
        : getEmotesForPack(tableExpConfig.emotes.defaultPackId),
    [myCosmetics.emotePack?.emotes, tableExpConfig.emotes.defaultPackId],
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
      const t = setTimeout(() => {
        launchTableEmote(0, seatIdx, emoji, { fast: true });
      }, idx * 95);
      rafaleTimersRef.current.push(t);
    });
    hypeStore.bump(-45);
    gxeSfxRef.current.playChime(DOMINANCE_SOUND);
    if (isOnline && roomId && myUid) {
      void sendReaction(roomId, myUid, emoji, { kind: "rafale" });
    }
  }, [activeEmotePack, hypeStore, launchTableEmote, isOnline, roomId, myUid]);

  const handleRiposte = useCallback((prompt: RipostePrompt) => {
    setRipostePrompt(null);
    if (riposteTimerRef.current) clearTimeout(riposteTimerRef.current);
    launchTableEmote(0, prompt.fromSeat, "⚡", { fast: true });
    bumpEmoteCombo();
    if (isOnline && roomId && myUid) {
      void sendReaction(roomId, myUid, "⚡", { kind: "riposte", targetUid: targetUidFor(prompt.fromSeat) });
    }
  }, [isOnline, roomId, myUid, targetUidFor, launchTableEmote, bumpEmoteCombo]);

  const handleParry = useCallback((prompt: ParryPrompt) => {
    parryPromptIdRef.current = null;
    setParryPrompt(null);
    const attackerPt = seatCenterPoint(prompt.fromSeat);
    const parried = attackerPt ? fxCanvasRef.current?.parry(prompt.projectileId, attackerPt) : null;
    if (!parried) {
      launchTableEmote(0, prompt.fromSeat, prompt.emoji, { charged: true, fast: true });
    }
    gxeSfxRef.current.playChime(DOMINANCE_SOUND);
    bumpEmoteCombo();
    setTableAnnouncement("Parade réussie ! Projectile renvoyé.");
    if (isOnline && roomId && myUid) {
      void sendReaction(roomId, myUid, prompt.emoji, {
        kind: "parry",
        targetUid: targetUidFor(prompt.fromSeat),
        charged: true,
      });
    }
  }, [isOnline, roomId, myUid, seatCenterPoint, setTableAnnouncement, targetUidFor, launchTableEmote, bumpEmoteCombo]);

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
        if (r.fromUid === myUid) return; // ma réaction est déjà jouée localement
        const serverIdx = uids.indexOf(r.fromUid);
        if (serverIdx < 0 || myIdx < 0) return;
        setTableAnnouncement(formatGameAnnouncement(`${roomPlayers[serverIdx]?.name ?? "Un joueur"} réagit`, r.emoji));
        // même rotation que FirestoreGameSync.toUiIdx : mon siège = 0
        const uiIdx = (serverIdx - myIdx + count) % count;
        if (tableExp.emoteThrow && r.kind === "rafale") {
          const targets = Array.from({ length: count }, (_, idx) => idx).filter((idx) => idx !== uiIdx);
          [0, 1, 2].forEach((step) => {
            const toSeat = targets[step % Math.max(1, targets.length)] ?? 0;
            const t = setTimeout(() => {
              launchTableEmote(uiIdx, toSeat, r.emoji, { fast: true });
            }, step * 95);
            rafaleTimersRef.current.push(t);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [players, n],
  );

  useEffect(() => {
    const timers = reactionCleanupRef.current;
    const chatTimers = chatBubbleTimersRef.current;
    const rafaleTimers = rafaleTimersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      chatTimers.forEach((t) => clearTimeout(t));
      rafaleTimers.forEach((t) => clearTimeout(t));
      if (riposteTimerRef.current) clearTimeout(riposteTimerRef.current);
      if (comboTimerRef.current) clearTimeout(comboTimerRef.current);
      if (powerTintTimerRef.current) clearTimeout(powerTintTimerRef.current);
    };
  }, []);

  const pushChatMessage = useCallback((seatIdx: number, fromName: string, text: string, mine: boolean) => {
    const key = `chat-${seatIdx}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setChatMessages((prev) => [...prev.slice(-19), { key, seatIdx, fromName, text, mine }]);
    setChatBubbles((prev) => [...prev.slice(-2), { key, seatIdx, fromName, text, likes: 0 }]);
    const timer = setTimeout(() => {
      setChatBubbles((prev) => prev.filter((b) => b.key !== key));
    }, 3200);
    chatBubbleTimersRef.current.push(timer);
  }, []);

  const handleSendTableChat = useCallback((text: string, quick: boolean) => {
    const myName = you?.name ?? profile.name ?? "Toi";
    pushChatMessage(0, myName, text, true);
    bumpHype(10);
    gxeSfxRef.current.play(TICK_SOUND);
    if (isOnline && roomId && myUid) {
      void sendTableChat(roomId, text, quick);
    }
  }, [isOnline, roomId, myUid, you?.name, profile.name, pushChatMessage, bumpHype]);

  const handleLikeBubble = useCallback((key: string) => {
    setChatBubbles((prev) => prev.map((b) => (b.key === key ? { ...b, likes: b.likes + 1 } : b)));
    bumpHype(15);
    gxeSfxRef.current.play(TICK_SOUND);
  }, [bumpHype]);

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
        setTableAnnouncement(formatGameAnnouncement(`${speakerName} dit`, msg.text));
      });
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, roomId, myUid, roomPlayersKey, tableExp.tableChat, pushChatMessage]);

  /* ═══════════════ RENDU TABLE — SALON ROYAL ÉPURÉ ═══════════════ */
  const isFinalTrick = trickNo >= cfg.cardsPerPlayer;
  const tableMood: TableMood = isFinalTrick ? "ngata" : trickNo >= 3 ? "tension" : "calm";
  const showTableAmbiance = tableExp.parallax25D || tableExp.moodStates || tableExp.chipStack || tableExp.hypeMeter;
  const needFxCanvas =
    !isGameEnded &&
    (tableExp.emoteThrow || tableExp.potTarget || tableExp.signatureFx || tableExp.hypeMeter || tableExp.moodStates);
  const activeTurnEdge = spotlightSeatIdx !== null && players[spotlightSeatIdx] ? seatEdge(spotlightSeatIdx) : null;
  const suitIsRed = ledInfo?.color === "#c1292e";
  const hasPowersOnTable = equippedPowers.length > 0 && players.length > 0 && !roundIntro;
  const isTestPowerMode = equippedPowers.length > 3;
  const targetArcHeight = Math.round(fanHy * (portrait ? 1.32 : vp.h <= 520 ? 1.16 : 1.32));
  const handArcWidth = Math.min(Math.round(vp.w * 0.92), Math.round(targetArcHeight * PLAYER_HAND_ARC_ASPECT));
  const handArcHeight = Math.round(handArcWidth / PLAYER_HAND_ARC_ASPECT);
  const targetOppArcHeight = Math.round(fanHb * (portrait ? 1.18 : vp.h <= 520 ? 1.1 : 1.2));
  const oppArcSpanCap = Math.round(Math.min(vp.w, vp.h) * 0.66);
  const oppArcWidth = Math.min(oppArcSpanCap, Math.round(targetOppArcHeight * PLAYER_HAND_ARC_ASPECT));
  const oppArcHeight = Math.round(oppArcWidth / PLAYER_HAND_ARC_ASPECT);
  const playerHandTuckY = Math.round(fanHy * 0.56);
  const playerHandArcUrl = myCosmetics.handArc?.imageUrl ?? you?.cosmetics?.handArc?.imageUrl ?? defaultHandArcUrl;
  const sideEdgeTop = portrait ? "50%" : "46%";
  const turnStatusBottom = portrait
    ? cockpitBottom + (hasPowersOnTable && !isTestPowerMode ? 64 : 54)
    : Math.round(fanHy * (vp.h <= 520 ? 1.24 : 1.44));
  const filteredTestPowers = useMemo(() => {
    if (testCategoryFilter === "all") return equippedPowers;
    return equippedPowers.filter((id) => POWER_CARDS_BY_ID[id]?.category === testCategoryFilter);
  }, [equippedPowers, testCategoryFilter]);
  // Props stabilisées par siège afin que React.memo sur <Fan>, <TimerAvatar>, <TransientAnimationLayer> et <TableChat> reste effectif.
  const dealLaunchesBySeat = useMemo(
    () => Array.from({ length: n }, (_, i) => dealLaunchesFor(dealPlan, i)),
    [dealPlan, n],
  );
  const avatarStylesBySeat = useMemo(
    () =>
      Array.from({ length: n }, (_, i) => ({
        position: "absolute" as const,
        zIndex: 40,
        "--seat-delay": `${i * 110}ms`,
        ...avatarPos(seatEdge(i)),
      } as CSSProperties)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [n, portrait, cockpitBottom],
  );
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
  const seatDepositPos = useCallback(
    (uiIdx: number) => depositPos(seatEdge(uiIdx)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [n, portrait, shortLandscape],
  );

  return (
    <ZoneRegistryProvider registry={zoneRegistry}>
    <TableLayout
      ref={tableRootRef}
      activeFx={activeTableFx}
      paused={paused}
      motionMode={motion.mode}
      screenEffect={motionEnabled ? screenEffect : null}
      turnEdge={activeTurnEdge}
      finalTrick={isFinalTrick}
      fastGpu={tableExp.skinTextures}
      ngataZoom={tableExp.ngataZoom}
    >
      {/* Table Ovale 3D sculptée en acajou, laiton & feutre émeraude (ou plateau cosmétique/WebP si skinTextures actif) */}
      <TableSurface
        inset={tableInset}
        ceremony={motionEnabled && premiumFxAllowed && roundIntro}
        finalTrick={isFinalTrick}
        textured={tableExp.skinTextures || hasPersonalTableSkin}
        portrait={portrait}
        skinImageUrl={myCosmetics.tableSkin?.imageUrl ?? defaultTableSkinUrl}
        parallax25D={tableExp.parallax25D && !liteMotion}
      >
        {/* Filigrane géant de la tendance au centre (Mode Focus / Arène Esport) */}
        {tableExp.focusMode && ledSuit && (
          <span
            className={`${chatStyles.suitWatermark}${suitIsRed ? ` ${chatStyles.suitWatermarkRed}` : ""}`}
            aria-hidden="true"
          >
            {ledSuit}
          </span>
        )}
        {/* Gold Flash sur le feutre quand un joueur domine (0 re-rendu TableScreen) */}
        <TableGoldFlashHost overlayStore={overlayStore} enabled={motionEnabled && !liteMotion} />
      </TableSurface>

      {/* ═══ TOP HUD ULTRA-ÉPURÉ : ? · CAPSULE UNIFIÉE (5 TOURS · POT · TENDANCE) · MENU ═══ */}
      <TableStatusBar>
        <button
          data-nj-skin="none"
          type="button"
          onClick={openQuickHelp}
          aria-label="Aide et mémo des règles"
          className={`${styles.helpBtn}${hasSeenQuickHelp ? "" : ` ${styles.helpBtnNew}`}`}
        >
          ?
        </button>

        <div
          className={`${styles.royalCapsule}${isFinalTrick ? ` ${styles.royalCapsuleFinal}` : ""}`}
          aria-label={`Tour ${Math.min(trickNo, cfg.cardsPerPlayer)} sur ${cfg.cardsPerPlayer}, pot ${NKAP(displayedPot)}, tendance ${ledSuit ?? "libre"}`}
        >
          {/* Progression visuelle des 5 plis (la 5e = couronne Ngata) */}
          <span className={styles.trickDots} title={`Tour ${Math.min(trickNo, cfg.cardsPerPlayer)}/${cfg.cardsPerPlayer}${isFinalTrick ? " · Décisif (Ngata)" : ""}`}>
            {Array.from({ length: cfg.cardsPerPlayer }, (_, idx) => {
              const step = idx + 1;
              const isLast = step === cfg.cardsPerPlayer;
              const done = step < trickNo;
              const now = step === Math.min(trickNo, cfg.cardsPerPlayer);
              if (isLast) {
                return (
                  <span
                    key={step}
                    className={`${styles.trickCrown}${now ? ` ${styles.trickCrownLive}` : ""}`}
                    aria-hidden="true"
                  >
                    <NjamboIcon name="crown" tone="gold" size={14} />
                  </span>
                );
              }
              return (
                <span
                  key={step}
                  className={`${styles.trickDot}${done ? ` ${styles.trickDotDone}` : now ? ` ${styles.trickDotNow}` : ""}`}
                  aria-hidden="true"
                />
              );
            })}
          </span>

          <span className={styles.capsuleSep} aria-hidden="true" />

          {/* Pot en direct */}
          <span className={styles.capsulePot}>
            <NjamboIcon name="coin" tone="gold" size={15} />
            <span>{NKAP(displayedPot)}</span>
          </span>

          <span className={styles.capsuleSep} aria-hidden="true" />

          {/* Tendance ultra-lisible */}
          <span
            className={`${styles.capsuleSuit}${!ledSuit ? ` ${styles.capsuleSuitEmpty}` : suitIsRed ? ` ${styles.capsuleSuitRed}` : ""}`}
            title={ledSuit ? `Tendance : ${ledSuit}` : "Tendance libre"}
          >
            {ledSuit ?? "—"}
          </span>
        </div>

        <TableMenuButton onClick={handleMenuTap} label="Retour au menu">
          <NjamboIcon name="home" tone="light" size={20} />
        </TableMenuButton>

        {gameMode !== "bot" && connectionStatus && (
          <TableStatusMessage urgent={connectionStatus.urgent}>
            <Chip
              strong
              tone={connectionStatus.urgent ? "pink" : "gold"}
              style={{ fontSize: 10.5, padding: "4px 9px" }}
            >
              {connectionStatus.label}
            </Chip>
          </TableStatusMessage>
        )}
      </TableStatusBar>
      <TableLiveRegionHost overlayStore={overlayStore} />
      {gameState.series && gameState.series.total > 1 && <div className={styles.seriesScore} role="status" aria-live="polite">
        <strong>Manche {gameState.series.round} / {gameState.series.total}</strong>
        <span>{players.map((player, index) => `${player.isYou ? "Toi" : player.name} : ${gameState.series!.scores[index] ?? 0}`).join(" · ")}</span>
        {phase === "trickEnd" && gameState.series.lastWinnerName && <span>{gameState.series.lastWinnerName} remporte la manche</span>}
      </div>}

      {/* Centre exact du plateau : pioche 3D (mélange + visée par main) + médaillon Pot */}
      <DeckZone
        deckW={deckW}
        pot={displayedPot}
        ledSuit={ledSuit}
        ledColor={ledInfo?.color}
        motionStore={deckMotionStore}
        shuffleDurationMs={dealShuffleMs}
        shufflePacketsMs={dealShuffleSplit.packetsMs}
        centerTop={tableCenterTop}
        compactHeight={shortLandscape}
        motionEnabled={motionEnabled}
        premiumFxAllowed={premiumFxAllowed}
        liteMotion={liteMotion}
        portrait={portrait}
      />

      {/* Bannière discrète (abonnée à deckMotionStore + overlayStore sans re-rendre TableScreen) */}
      <TableBanner
        deckStore={deckMotionStore}
        overlayStore={overlayStore}
        isGameEnded={isGameEnded}
        portrait={portrait}
        motionEnabled={motionEnabled}
      />

      {/* Dépôts sur le feutre */}
      {players.map((p, i) => {
        const edge = seatEdge(i);
        const dp = depositPos(edge);
        const active = trickPlays.some((tp) => tp.playerIdx === i);
        const isLeaderDeposit = liveDominantIdx === i;
        const depositClass = motionEnabled
          ? isLeaderDeposit
            ? "nj-deposit-seat nj-deposit-seat-dominant"
            : active
              ? "nj-deposit-seat nj-deposit-seat-active"
              : "nj-deposit-seat"
          : undefined;
        return (
          <div
            key={"dep" + p.name}
            className={depositClass}
            data-academy-anchor={`deposit:${i}`}
            style={{
              position: "absolute",
              left: dp.left,
              top: dp.top,
              transform: "translate(-50%,-50%)",
              zIndex: isLeaderDeposit ? 18 : 10,
            }}
          >
            <DepositZone
              seatIdx={i}
              deposit={p.deposit}
              w={depW}
              active={active}
              isDominant={isLeaderDeposit}
              dropReady={p.isYou && isYourTurn && isDraggingCard}
              effects={motionEnabled}
            />
          </div>
        );
      })}

      {/* Arches circulaires cosmétiques pour TOUS les joueurs (échelle réduite sur les adversaires) */}
      {players.length > 0 ? (
        players.map((p, i) => {
          const edge = seatEdge(i);
          const isSelf = p.isYou;
          const arcAsset = isSelf ? playerHandArcUrl : p.cosmetics?.handArc?.imageUrl ?? defaultHandArcUrl;
          return (
            <PlayerHandArc
              key={`arc-${edge}-${p.name}`}
              edge={edge}
              width={isSelf ? handArcWidth : oppArcWidth}
              height={isSelf ? handArcHeight : oppArcHeight}
              active={spotlightSeatIdx === i}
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

      {/* Mains débordantes : à moitié hors écran hors tour, révélées en entier à la surbrillance */}
      {players.map((p, i) => {
        const edge = seatEdge(i);
        const a = fanAnchor(edge);
        const isSeatSpotlight = spotlightSeatIdx === i;
        // Ciblage d'une carte pouvoir : les mains visables s'avancent dans la lumière.
        const isSeatTargetable = targetingCard != null && (!p.isYou || powerScriptOf(targetingCard).target.allowSelf === true);
        const isSeatExpanded = p.isYou
          ? isSeatSpotlight || phase === "dealing" || Boolean(powerChoiceConfirm) || isSeatTargetable
          : isSeatSpotlight || isSeatTargetable || orchestrator.heldSeats.includes(i);
        const dy = p.isYou
          ? isSeatExpanded ? 0 : playerHandTuckY
          : edge === "top"
            ? isSeatExpanded ? -Math.round(fanHb * 0.14) : Math.round(fanHb * 0.52)
            : isSeatExpanded ? -Math.round(fanHb * 0.3) : Math.round(fanHb * 0.24);
        const seatScale = p.isYou
          ? isSeatExpanded ? 1 : 0.74
          : isSeatExpanded ? 1.04 : 0.72;
        const handTransform = `translate(-50%,-50%) rotate(${a.angle}deg) translateY(${dy}px) scale(${seatScale})`;
        const handTransition = motionEnabled
          ? isSeatExpanded
            ? "transform 400ms cubic-bezier(0.22, 1.12, 0.36, 1)"
            : "transform 400ms cubic-bezier(0.25, 0.9, 0.35, 1)"
          : undefined;
        return (
          <div
            key={"fan" + p.name}
            className={`nj-hand-seat${motionEnabled && !liteMotion && roundIntro ? " nj-round-hand-reveal" : ""}`}
            data-seat-edge={edge}
            data-player-hand={p.isYou || undefined}
            data-hand-expanded={isSeatExpanded ? "true" : "false"}
            style={{
              position: "absolute",
              left: a.left,
              top: a.top,
              transform: handTransform,
              transition: handTransition,
              willChange: motionEnabled ? "transform" : undefined,
              zIndex: p.isYou ? 30 : isSeatSpotlight ? 17 : 15,
              "--seat-delay": `${i * 90}ms`,
            } as CSSProperties}
          >
            <Fan
              cards={p.hand}
              w={p.isYou ? youW : botW}
              faceUp={p.isYou}
              seatIdx={i}
              seatAngle={a.angle}
              playerCount={n}
              dealing={motionEnabled && phase === "dealing" && !dealMotif && !dealV2}
              dealPerCardMs={dealPerCardMs}
              dealFlightMs={dealFlightMs}
              dealStepMs={dealStepMs}
              dealLaunchMs={dealLaunchesBySeat[i]}
              dealOffsetMs={dealShuffleMs}
              legal={p.isYou ? yourLegal : null}
              onCardClick={handleCardClick}
              motionOn={motionEnabled}
              getDropRect={p.isYou ? getYourDropRect : undefined}
              getDeckRect={getDeckRect}
              onDragActive={p.isYou ? setIsDraggingCard : undefined}
              activeTurn={!p.isYou && isSeatSpotlight}
              finalTrick={isFinalTrick}
            />
          </div>
        );
      })}

      {/* Avatars */}
      {players.map((p, i) => {
        const active = spotlightSeatIdx === i;
        const avatarClassName = [
          "nj-avatar-seat",
          motionEnabled && active ? "nj-avatar-seat-active" : "",
          motionEnabled && !liteMotion && roundIntro ? "nj-round-seat-reveal" : "",
        ].filter(Boolean).join(" ");

        return (
          <TimerAvatar
            key={"av" + p.name}
            store={timerStore}
            player={p}
            seatIdx={i}
            active={active}
            turnSeconds={turnSeconds}
            size={p.isYou ? 44 : portrait ? 44 : 50}
            compactHorizontal={p.isYou}
            unlimitedTime={(isLocalSync && DEV.unlimitedTime) || gameState.unlimitedTurns === true}
            opponentPowers={opponentPowersBySeat[i]}
            className={avatarClassName}
            style={avatarStylesBySeat[i]!}
            motionEnabled={motionEnabled}
          />
        );
      })}

      {/* Ligne tactique ultra-fine 1 ligne (Salon Royal Épuré) */}
      {isYourTurnReady && (() => {
        const dominantPlay =
          liveDominantIdx !== null
            ? trickPlays.find((tp) => tp.playerIdx === liveDominantIdx) ?? trickPlays[0]
            : trickPlays[0];
        const hasLedSuit = Boolean(ledSuit && yourHand?.some((c) => c.suit === ledSuit));
        const canBeatDominant = Boolean(
          ledSuit &&
            hasLedSuit &&
            dominantPlay &&
            yourHand?.some((c) => c.suit === ledSuit && c.value > (dominantPlay.card.effectiveValue ?? dominantPlay.card.value)),
        );
        const suitClass = suitIsRed ? styles.suitRed : styles.suitLight;

        return (
          <TableTurnStatus bottomOffset={turnStatusBottom} motionEnabled={motionEnabled}>
            <div className={`${styles.turnPill}${isFinalTrick ? ` ${styles.turnPillFinal}` : ""}`}>
              <span className={styles.turnDot} aria-hidden="true" />
              {!ledSuit ? (
                isFinalTrick ? (
                  <span>🔥 Ngata (5e tour) · Donne la tendance !</span>
                ) : (
                  <span>À toi · Donne la tendance</span>
                )
              ) : hasLedSuit ? (
                <span>
                  À toi · Suis <b className={suitClass}>{ledSuit}</b>
                  {dominantPlay ? (
                    canBeatDominant ? (
                      <>
                        {" "}· Bats{" "}
                        <b className={styles.beatTag}>
                          {dominantPlay.card.rank}
                          <span className={suitClass}>{dominantPlay.card.suit}</span>
                        </b>
                      </>
                    ) : (
                      <> · Joue petit</>
                    )
                  ) : null}
                </span>
              ) : (
                <span>
                  Hors <b className={suitClass}>{ledSuit}</b> · Défausse libre
                </span>
              )}
              {gameState.turnDirection === -1 && <span>· Sens inversé</span>}
            </div>
          </TableTurnStatus>
        );
      })()}

      {!isGameEnded && motionEnabled && momentOverlay && <GameMomentOverlay key={momentOverlay.key} moment={momentOverlay} motionLevel={motionLevel} />}

      {/* Effets d'activation des cartes pouvoir (flash, particules, overlay
          d'activation) — rendus et séquencés par l'orchestrateur générique. */}
      {!isGameEnded && orchestrator.element}

      <TableReactionHost overlayStore={overlayStore} enabled={!isGameEnded && motionEnabled && !liteMotion} />

      {powerChoiceConfirm && <PowerChoiceBar state={powerChoiceConfirm} registry={zoneRegistry} />}

      {/* Confirmation de sortie — Salon Royal */}
      {confirmQuit && (
        <div className={styles.modalBackdrop} onClick={() => setConfirmQuit(false)}>
          <div className={styles.modalCard} style={{ maxWidth: 320 }} onClick={(e) => e.stopPropagation()}>
            <NjamboMark size={44} />
            <h2 className={styles.modalTitle}>Quitter la partie ?</h2>
            <p className={styles.modalSub}>
              {isLocalSync
                ? "La manche en cours sera perdue."
                : gameMode === "event"
                  ? "Abandonner compte comme une défaite de l'événement."
                  : players.length <= 2
                    ? "Abandonner compte comme une défaite et donne la victoire à l'adversaire."
                    : "Vous serez éliminé de cette partie. Les autres joueurs continueront."}
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", width: "100%", marginTop: 4 }}>
              <Btn tone="teal" fill="soft" size="md" onClick={() => setConfirmQuit(false)} style={{ flex: 1 }}>
                Rester
              </Btn>
              <Btn tone="red" fill="solid" size="md" onClick={handleQuitConfirm} style={{ flex: 1 }}>
                Quitter
              </Btn>
            </div>
          </div>
        </div>
      )}

      {/* Moments du jeu pilotés par l'atelier d'animations (au niveau des cartes en vol). */}
      <ChoreoLayer ref={momentLayerRef} zIndex={300} />

      {/* Cartes en vol */}
      <TransientAnimationLayer
        store={transientStore}
        motionEnabled={motionEnabled}
        liteMotion={liteMotion}
        balancedMotion={balancedMotion}
        reactionPosition={seatDepositPos}
      />

      {/* Calque Canvas FX unique 60 fps (monté uniquement si une fonction FX/ambiance est active) */}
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
          onImpact={handleFxImpact}
        />
      )}

      {/* Ambiance Phase 6 : parallaxe, humeurs de table, pile de jetons Nkap, Hype + Rafale ×3 */}
      {!isGameEnded && showTableAmbiance && (
        <TableAmbianceHost
          hypeStore={hypeStore}
          overlayStore={overlayStore}
          showParallax={tableExp.parallax25D && !liteMotion}
          showMood={tableExp.moodStates}
          mood={tableMood}
          showChipStack={tableExp.chipStack}
          pot={displayedPot}
          trickNo={trickNo}
          centerTop={tableCenterTop}
          showHype={tableExp.hypeMeter}
          overdriveAt={tableExpConfig.hype.overdriveAt}
          canRafale={tableExp.emoteThrow && emoteTargets.length > 0}
          rafaleBottom={portrait ? cockpitBottom + 96 : 74}
          onRafale={handleRafale}
        />
      )}

      {/* Bouton Mode Focus / Sourdine 1 clic (Itération 4 — coupe chat & émojis pour la manche) */}
      {!isGameEnded && tableExp.focusMode && (
        <button
          data-nj-skin="none"
          type="button"
          className={`${chatStyles.focusBtn}${focusMuted ? ` ${chatStyles.focusBtnMuted}` : ""}`}
          aria-pressed={focusMuted}
          aria-label={focusMuted ? "Réactiver le chat et les émojis" : "Mode Focus : couper le chat et les émojis"}
          title={focusMuted ? "Réactiver le chat et les émojis" : "Mode Focus (couper le social)"}
          onClick={() => setFocusMuted((v) => !v)}
        >
          {focusMuted ? "🔇" : "🔊"}
        </button>
      )}

      {/* Chat de table sécurisé (Phase 3 — phrases rapides + texte libre si activé en admin) */}
      {!isGameEnded && tableExp.tableChat && (
        <TableChat
          messages={chatMessages}
          bubbles={chatBubbles}
          quickPhrases={tableExpConfig.chat.quickPhrases}
          allowFreeText={tableExpConfig.chat.allowFreeText}
          maxLength={tableExpConfig.chat.maxLength}
          cooldownMs={tableExpConfig.chat.cooldownMs}
          showTicker={tableExp.chatTicker}
          allowLikes={tableExp.bubbleLikes}
          bottomOffset={portrait ? cockpitBottom + 44 : 18}
          leftOffsetPx={tableExp.emoteThrow && emoteTargets.length > 0 ? 46 : 0}
          seatPosition={seatDepositPos}
          onSend={handleSendTableChat}
          onLikeBubble={handleLikeBubble}
        />
      )}

      {/* Lanceur d'émojis ciblé (Phases 2 & 5) ou bulle rétractable classique en repli */}
      {!isGameEnded && tableExp.emoteThrow && emoteTargets.length > 0 ? (
        <EmoteLauncher
          emotes={activeEmotePack}
          targets={emoteTargets}
          allowPotTarget={tableExp.potTarget}
          allowCharged={tableExp.chargedThrow}
          allowDrag={tableExp.dragThrow}
          allowRicochet={tableExp.ricochet}
          comboCount={tableExp.riposte ? emoteCombo : 0}
          ripostePrompt={tableExp.riposte ? ripostePrompt : null}
          parryPrompt={tableExp.parry ? parryPrompt : null}
          cooldownMs={tableExpConfig.emotes.cooldownMs}
          bottomOffset={portrait ? cockpitBottom + 44 : 18}
          onThrow={handleThrowEmote}
          onSelfBubble={handleSendReaction}
          onRiposte={handleRiposte}
          onParry={handleParry}
        />
      ) : isOnline && (
        <div className={styles.reactionDock} aria-label="Réactions">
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
                    handleSendReaction(em);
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

      {/* ═══ Cartes Pouvoir : discret à droite en prod (≤3), tiroir complet en mode test (>3) ═══ */}
      {hasPowersOnTable && (
        <TablePowerTray bottomOffset={portrait ? cockpitBottom : undefined}>
          {isTestPowerMode ? (
            <button
              data-nj-skin="none"
              type="button"
              data-power-slot="deck"
              className={styles.testTriggerBtn}
              onClick={() => setTestDrawerOpen((open) => !open)}
              aria-expanded={testDrawerOpen}
              aria-label={`Ouvrir les ${equippedPowers.length} cartes pouvoir`}
            >
              <span className={styles.testTriggerFan} aria-hidden="true">
                <span className={styles.testTriggerMini} />
                <span className={styles.testTriggerMini} />
                <span className={styles.testTriggerMini} />
              </span>
              <span className={styles.testTriggerCopy}>
                <small>{temporaryPowers?.length ? `${temporaryPowers.length} temporaire(s)` : "Mon deck"}</small>
                <strong>{equippedPowers.length} pouvoirs</strong>
              </span>
            </button>
          ) : (
            equippedPowers.map((cardId, idx) => {
              const def = POWER_CARDS_BY_ID[cardId];
              if (!def) return null;
              const used = Boolean(def.disabled) || (!DEV.unlimitedPowers && usedPowers.has(cardId));
              const blocked = !used && powerBlockedReason(cardId) !== null;
              const active = targetingCard === cardId || previewPowerCard === cardId;
              const mid = (equippedPowers.length - 1) / 2;
              const rot = (idx - mid) * 7;
              const yShift = Math.abs(idx - mid) * 3;
              return (
                <button
                  data-nj-skin="none"
                  data-power-slot={cardId}
                  key={cardId}
                  type="button"
                  className={`${styles.prodPowerBtn}${active ? ` ${styles.prodPowerBtnActive}` : ""}`}
                  onClick={() => {
                    if (targetingCard === cardId) {
                      setTargetingCard(null);
                      return;
                    }
                    setPreviewPowerCard(cardId);
                  }}
                  aria-label={`${def.name} — voir l'effet`}
                  aria-pressed={active}
                  title={`${def.name} — ${def.description}`}
                  style={
                    {
                      "--fan-rot": `${rot}deg`,
                      "--fan-y": `${yShift}px`,
                      "--fan-ml": idx === 0 ? "0px" : "-7px",
                      opacity: used ? 0.44 : blocked ? 0.56 : isYourTurnReady ? 1 : 0.84,
                    } as CSSProperties
                  }
                >
                  <PowerCardView card={def} compact showMeta={false} selected={active} disabled={used} />
                  {used && (
                    <span className={styles.powerUsedOverlay}>
                      <NjamboIcon name="check" tone="light" size={16} />
                    </span>
                  )}
                </button>
              );
            })
          )}
        </TablePowerTray>
      )}

      {/* Tiroir flottant de test (quand > 3 cartes en mode test/dev) */}
      {isTestPowerMode && testDrawerOpen && (
        <div className={styles.testDrawerBackdrop} onClick={() => setTestDrawerOpen(false)}>
          <div
            className={styles.testPowerDrawer}
            role="dialog"
            aria-label="Cartes pouvoir de la partie"
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.testDrawerHead}>
              <div className={styles.testDrawerTitle}>
                <span className={styles.testBadge}>{temporaryPowers?.length ? `${temporaryPowers.length} pour cette manche` : "Mon deck"}</span>
                <span>{filteredTestPowers.length} / {equippedPowers.length} cartes</span>
              </div>
              <button
                data-nj-skin="none"
                type="button"
                className={styles.testDrawerClose}
                onClick={() => setTestDrawerOpen(false)}
                aria-label="Fermer le tiroir des pouvoirs"
              >
                ×
              </button>
            </div>

            <div className={styles.testFilterRow} role="tablist" aria-label="Filtrer par catégorie">
              {TEST_FILTER_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  data-nj-skin="none"
                  type="button"
                  role="tab"
                  aria-selected={testCategoryFilter === cat.id}
                  className={`${styles.testFilterPill}${testCategoryFilter === cat.id ? ` ${styles.testFilterActive}` : ""}`}
                  onClick={() => setTestCategoryFilter(cat.id)}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className={styles.testCardGrid}>
              {filteredTestPowers.map((cardId) => {
                const def = POWER_CARDS_BY_ID[cardId];
                if (!def) return null;
                const used = Boolean(def.disabled) || (!DEV.unlimitedPowers && usedPowers.has(cardId));
                const active = targetingCard === cardId || previewPowerCard === cardId;
                return (
                  <button
                    key={cardId}
                    data-nj-skin="none"
                    type="button"
                    className={styles.testCardCell}
                    onClick={() => {
                      setTestDrawerOpen(false);
                      if (targetingCard === cardId) {
                        setTargetingCard(null);
                        return;
                      }
                      setPreviewPowerCard(cardId);
                    }}
                    aria-label={`${def.name} — voir et activer`}
                    style={{ opacity: used ? 0.48 : 1 }}
                  >
                    <PowerCardView card={def} compact showMeta={false} selected={active} disabled={used} />
                    {used && (
                      <span className={styles.powerUsedOverlay}>
                        <NjamboIcon name="check" tone="light" size={18} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Aperçu tactile d'une carte pouvoir (explication claire + activation) */}
      {previewPowerCard && (() => {
        const def = POWER_CARDS_BY_ID[previewPowerCard];
        if (!def) return null;
        const used = Boolean(def.disabled) || (!DEV.unlimitedPowers && usedPowers.has(previewPowerCard));
        const blockedReason = used ? null : powerBlockedReason(previewPowerCard);
        const canActivateNow = isYourTurnReady && !used && !blockedReason && !animatingRef.current;
        return (
          <div className={styles.modalBackdrop} onClick={() => setPreviewPowerCard(null)}>
            <div className={styles.modalCard} style={{ maxWidth: 340 }} onClick={(e) => e.stopPropagation()}>
              <PowerCardView card={def} showMeta />
              <p className={styles.modalSub} data-academy-anchor="power-effect">{def.description}</p>
              <Chip
                strong
                tone={canActivateNow ? "teal" : used || blockedReason ? "pink" : "gold"}
                style={{ fontSize: 11.5, padding: "5px 12px" }}
              >
                {used
                  ? "Déjà utilisée durant cette manche"
                  : blockedReason
                    ? blockedReason
                    : isYourTurn
                      ? "Prête — activable gratuitement pendant ton tour"
                      : "Activable uniquement quand c'est ton tour"}
              </Chip>
              <div style={{ display: "flex", gap: 10, justifyContent: "center", width: "100%", marginTop: 4 }}>
                <Btn
                  tone="teal"
                  fill="soft"
                  size="md"
                  onClick={() => setPreviewPowerCard(null)}
                  style={{ flex: 1 }}
                >
                  Fermer
                </Btn>
                {canActivateNow && (
                  <span style={{ flex: 1, display: "flex" }} data-academy-anchor="power-activate">
                    <Btn
                      tone="gold"
                      fill="solid"
                      size="md"
                      onClick={() => {
                        const id = previewPowerCard;
                        setPreviewPowerCard(null);
                        handlePowerTap(id);
                      }}
                      style={{ flex: 1 }}
                    >
                      Activer
                    </Btn>
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Mémo rapide des règles en pleine partie (sans quitter la table) */}
      {showQuickHelp && (
        <div className={styles.modalBackdrop} onClick={() => setShowQuickHelp(false)}>
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, width: "100%" }}>
              <h2 className={styles.modalTitle}>Comment gagner au Njambo ?</h2>
              <Chip strong tone="gold" style={{ fontSize: 10.5 }}>
                Mémo
              </Chip>
            </div>

            <div className={styles.ruleCard}>
              <strong className={styles.ruleHeadingGold}>1. Suivre la tendance (couleur)</strong>
              <div style={{ marginTop: 3, opacity: 0.85 }}>
                Le 1er joueur pose une couleur (♠ ♥ ♦ ♣). Si tu en as, tu <b>dois</b> la jouer. La plus forte carte dans la tendance gagne le pli et lance le tour suivant.
              </div>
            </div>

            <div className={styles.ruleCard}>
              <strong className={styles.ruleHeadingTeal}>2. Défausser intelligemment</strong>
              <div style={{ marginTop: 3, opacity: 0.85 }}>
                Si tu n&apos;as pas la couleur demandée, tu peux poser n&apos;importe quelle carte, mais <b>elle ne peut jamais gagner le pli</b>. Garde tes grosses cartes pour plus tard !
              </div>
            </div>

            <div className={`${styles.ruleCard} ${styles.ruleCardGold}`}>
              <strong className={styles.ruleHeadingGold}>3. Seul le 5e tour (Ngata) donne le pot !</strong>
              <div style={{ marginTop: 3, opacity: 0.88 }}>
                Les 4 premiers plis servent à prendre ou garder la main. Le joueur qui remporte le <b>5e et dernier pli</b> rafle tout le pot ! Gagner ce 5e pli avec un <b>3 double les gains (×2)</b>.
              </div>
            </div>

            <div className={styles.ruleCard}>
              <strong className={styles.ruleHeadingPink}>4. Victoires instantanées & Pouvoirs</strong>
              <div style={{ marginTop: 3, opacity: 0.85 }}>
                {instantWinLabels.length > 0 && (
                  <>
                    Dès la donne, une main dont la somme est{" "}
                    {instantWinLabels.map((label, index) => (
                      <Fragment key={label}>
                        {index > 0 && (index === instantWinLabels.length - 1 ? " ou " : ", ")}
                        <b>{label}</b>
                      </Fragment>
                    ))}{" "}
                    gagne immédiatement.{" "}
                  </>
                )}
                Touche tes cartes pouvoir en bas à droite pour voir leur effet.
              </div>
            </div>

            {!academyScene && !academyFinal && (
              <div className={styles.ruleCard}>
                <strong className={styles.ruleHeadingGold}>Coach de Tonton René</strong>
                <div style={{ marginTop: 6 }}>
                  <CoachLevelPicker compact />
                </div>
              </div>
            )}

            <Btn
              tone="gold"
              fill="solid"
              size="md"
              onClick={() => setShowQuickHelp(false)}
              style={{ width: "100%", marginTop: 4 }}
            >
              J&apos;ai compris, reprendre la manche
            </Btn>
          </div>
        </div>
      )}

      {/* Sélection de cible pour une carte pouvoir (pilotée par TargetSpec) : directement sur la table */}
      {targetingCard && (
        <PowerTargetPicker
          cardId={targetingCard}
          players={players}
          registry={zoneRegistry}
          allowSelf={powerScriptOf(targetingCard).target.allowSelf}
          motion={motionEnabled}
          onPick={(i) => void handleUsePower(targetingCard, i)}
          onCancel={() => setTargetingCard(null)}
        />
      )}

      {/* Zone de révélation de cartes (Œil du Sorcier & co) — pilotée par le
          handle "reveal" du registre de zones. */}
      <RevealOverlay />
    </TableLayout>
    </ZoneRegistryProvider>
  );
}
