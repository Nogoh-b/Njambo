"use client";

import Image from "@/components/ui/GameImage";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useSfx } from "@gxe/react";
import { GameShell } from "@/components/ui/GameShell";
import { GameModal } from "@/components/ui/GameModal";
import { AvatarIllustration, NjamboIcon, type NjamboIconName, type NjamboIconTone } from "@/components/ui/Art";
import { MAX_EQUIPPED_POWERS, POWER_CARDS_BY_ID } from "@/config/powerCards";
import { useGameStable } from "@/contexts/GameContext";
import { useEconomy } from "@/contexts/EconomyContext";
import { DEFAULT_EVENTS, doualaDayKey, totalFreePlaysLeft, type EventVersion, type Reward } from "@/domain";
import { useAuth } from "@/hooks/useAuth";
import { useLiveOpsEvents } from "@/hooks/useLiveOpsContent";
import {
  GAME_MODE_CATALOG,
  isGameModeLocked,
  type GameModeCatalogEntry,
} from "@/lib/gameModeCatalog";
import { CARD_SOUND, COIN_SOUND, DEAL_SWEEP_SOUND } from "@/lib/gxeSfx";
import { triggerHaptic } from "@/lib/haptics";
import {
  HOME_MOTION_FEATURES,
  getHomeResourceChange,
  resolveHomeMotionMode,
  type HomeMotionMode,
  type HomeResourceKind,
} from "@/lib/homeArcadeMotion";
import { t } from "@/lib/i18n";
import { useMotionProfile, usePageActive } from "@/lib/motion";
import { getPlayerLevel } from "@/lib/playerLevel";
import { rankAssetSrc } from "@/lib/playerRank";
import { preloadScene } from "@/lib/scenePreload";
import { listenPlayer, listenSocialCounts } from "@/lib/socialData";
import type { PlayerStats, PublicPlayerProfile, SceneName } from "@/types/game";
import { eventArt } from "@/lib/eventArt";
import { eventCountdown } from "@/lib/eventCountdown";
import { requestShopTab } from "@/lib/shopDeepLink";
import {
  MenuHudParticles,
  launchHudCoinArc,
  type HudParticleTarget,
  type MenuHudParticlesHandle,
} from "./MenuHudParticles";
import styles from "./MenuScreen.module.css";
import { sysAsset } from "@/lib/assetPack";

type SocialCounts = { notifications: number; messages: number; requests: number };

interface MenuScreenProps {
  /** Type de la partie en cours à reprendre (null = rien à reprendre). */
  resumeRoomType?: "online" | "friends" | null;
  onResumeGame?: () => void;
  /** Accueil gardé monté mais couvert par une autre scène (voir NjamboApp) : boucles en pause. */
  dormant?: boolean;
  /** False pendant le pré-montage silencieux derrière le SplashScreen : l'entrée attend la révélation. */
  revealed?: boolean;
}

const ZERO_STATS: PlayerStats = { played: 0, won: 0, bestWin: 0 };

const RESUME_SCENE: Record<"online" | "friends", SceneName> = {
  online: "online_setup",
  friends: "friends_invite",
};

const RIGHT_LINKS: Array<{
  scene: SceneName;
  icon: NjamboIconName;
  tone: NjamboIconTone;
  enamel: string;
  sig: "sigRank" | "sigHistory" | "sigAcademy";
  label: string;
  sub: string;
}> = [
  { scene: "leaderboard", icon: "trophy", tone: "gold", enamel: "enamelGold", sig: "sigRank", label: "Rang", sub: "Top Mboa" },
  { scene: "history", icon: "history", tone: "teal", enamel: "enamelTeal", sig: "sigHistory", label: "Parties", sub: "Historique" },
  { scene: "rules", icon: "cards", tone: "cobalt", enamel: "enamelCobalt", sig: "sigAcademy", label: "Académie", sub: "Apprendre" },
];

/* Main emblématique Njambo en éventail naturel gauche → droite (toutes les 5 cartes lisibles). */
const HERO_FAN_CARDS = [
  { rank: "7", suit: "♠", red: false, rot: -20, x: -94, y: 20, featured: false, note: "7 de Pique · L’embuscade du quartier" },
  { rank: "A", suit: "♥", red: true, rot: -10, x: -47, y: 6, featured: false, note: "As de Cœur · Maître de la couleur" },
  { rank: "3", suit: "♦", red: true, rot: 0, x: 0, y: -4, featured: true, note: "3 de Carreau · La carte fétiche du Njambo !" },
  { rank: "10", suit: "♣", red: false, rot: 10, x: 47, y: 6, featured: false, note: "10 de Trèfle · Coup sec au dernier pli" },
  { rank: "K", suit: "♠", red: false, rot: 20, x: 94, y: 20, featured: false, note: "Roi de Pique · Autorité sur la table" },
] as const;

const SPARKS = [
  { left: "14%", top: "18%", delay: "0s", duration: "3.8s", size: "4px" },
  { left: "84%", top: "24%", delay: "0.9s", duration: "4.4s", size: "3.5px" },
  { left: "74%", top: "70%", delay: "1.6s", duration: "4.0s", size: "4px" },
  { left: "24%", top: "74%", delay: "2.1s", duration: "4.6s", size: "3px" },
  { left: "90%", top: "52%", delay: "0.6s", duration: "5.0s", size: "3px" },
  { left: "9%", top: "50%", delay: "1.3s", duration: "4.5s", size: "3.5px" },
  { left: "34%", top: "26%", delay: "1.9s", duration: "5.2s", size: "3px" },
  { left: "66%", top: "22%", delay: "2.5s", duration: "4.3s", size: "4px" },
  { left: "48%", top: "64%", delay: "0.4s", duration: "4.9s", size: "3px" },
  { left: "58%", top: "34%", delay: "1.1s", duration: "3.9s", size: "3.5px" },
];

/* 12 grands motifs de cartes qui défilent sur une trajectoire verticale (bas → haut)
   avec tailles, colonnes, vitesses (durées copremières) et rotations variées pour un
   rythme aléatoire et organique — 100 % compositor GPU (translate3d + rotate + opacity). */
const SUIT_WATERMARKS = [
  { suit: "♣", left: "3%", top: "16%", size: "clamp(78px, 15vw, 144px)", color: "rgba(255, 236, 174, 0.14)", rot: "-20deg", rotMid: "-6deg", rotEnd: "12deg", sway: "8px", delay: "-5s", dur: "23s" },
  { suit: "♦", left: "87%", top: "18%", size: "clamp(70px, 13.5vw, 128px)", color: "rgba(136, 255, 228, 0.13)", rot: "16deg", rotMid: "4deg", rotEnd: "-12deg", sway: "-8px", delay: "-14s", dur: "19s" },
  { suit: "♠", left: "11%", top: "74%", size: "clamp(90px, 17.5vw, 162px)", color: "rgba(255, 238, 182, 0.135)", rot: "-14deg", rotMid: "4deg", rotEnd: "20deg", sway: "-6px", delay: "-11s", dur: "29s" },
  { suit: "♥", left: "82%", top: "76%", size: "clamp(76px, 14.5vw, 138px)", color: "rgba(255, 194, 212, 0.13)", rot: "18deg", rotMid: "2deg", rotEnd: "-16deg", sway: "7px", delay: "-18s", dur: "21s" },
  { suit: "♣", left: "24%", top: "42%", size: "clamp(66px, 12.5vw, 118px)", color: "rgba(255, 234, 170, 0.125)", rot: "-24deg", rotMid: "-8deg", rotEnd: "10deg", sway: "6px", delay: "-22s", dur: "27s" },
  { suit: "♦", left: "69%", top: "46%", size: "clamp(84px, 16vw, 150px)", color: "rgba(136, 255, 228, 0.125)", rot: "12deg", rotMid: "-4deg", rotEnd: "-20deg", sway: "-7px", delay: "-8s", dur: "31s" },
  { suit: "♠", left: "41%", top: "20%", size: "clamp(72px, 13.5vw, 130px)", color: "rgba(255, 240, 186, 0.12)", rot: "10deg", rotMid: "22deg", rotEnd: "34deg", sway: "6px", delay: "-16s", dur: "25s" },
  { suit: "♥", left: "56%", top: "82%", size: "clamp(74px, 14vw, 134px)", color: "rgba(255, 192, 210, 0.12)", rot: "-16deg", rotMid: "-28deg", rotEnd: "-40deg", sway: "-6px", delay: "-3s", dur: "17s" },
  { suit: "♣", left: "92%", top: "52%", size: "clamp(86px, 16.5vw, 154px)", color: "rgba(255, 236, 174, 0.125)", rot: "20deg", rotMid: "6deg", rotEnd: "-10deg", sway: "-8px", delay: "-26s", dur: "33s" },
  { suit: "♦", left: "32%", top: "78%", size: "clamp(64px, 12vw, 112px)", color: "rgba(142, 255, 230, 0.12)", rot: "-12deg", rotMid: "6deg", rotEnd: "22deg", sway: "7px", delay: "-12s", dur: "26s" },
  { suit: "♠", left: "17%", top: "30%", size: "clamp(74px, 14vw, 132px)", color: "rgba(255, 238, 182, 0.12)", rot: "-18deg", rotMid: "-4deg", rotEnd: "12deg", sway: "-5px", delay: "-29s", dur: "35s" },
  { suit: "♥", left: "63%", top: "14%", size: "clamp(88px, 17vw, 156px)", color: "rgba(255, 196, 214, 0.125)", rot: "14deg", rotMid: "26deg", rotEnd: "38deg", sway: "6px", delay: "-21s", dur: "37s" },
] as const;

const BURST_ANGLES = [0, 60, 120, 180, 240, 300] as const;

const DECK_GEM_COLORS = ["#ffcf40", "#1de4be", "#986bff"] as const;

type DoualaPeriod = "morning" | "day" | "night";

function resolveDoualaPeriod(): DoualaPeriod {
  try {
    const hourStr = new Intl.DateTimeFormat("fr-FR", {
      hour: "numeric",
      hour12: false,
      timeZone: "Africa/Douala",
    }).format(new Date());
    const hour = Number.parseInt(hourStr, 10);
    if (Number.isFinite(hour)) {
      if (hour >= 5 && hour < 12) return "morning";
      if (hour >= 12 && hour < 18) return "day";
      return "night";
    }
  } catch {
    /* fallback heure locale */
  }
  const h = new Date().getHours();
  return h >= 5 && h < 12 ? "morning" : h >= 12 && h < 18 ? "day" : "night";
}

const compactNumber = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 });

function formatRibbonAmount(value: number): string {
  return value >= 1_000_000 ? compactNumber.format(value) : value.toLocaleString("fr-FR");
}

function formatInteger(value: number): string {
  return Math.round(value).toLocaleString("fr-FR");
}

const CountBadge = memo(function CountBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return <span key={count} className={styles.countBadge}>{count > 99 ? "99+" : count}</span>;
});

const AnimatedResourceValue = memo(function AnimatedResourceValue({
  value,
  fallback,
  format,
  enabled,
}: {
  value?: number;
  fallback: string;
  format: (value: number) => string;
  enabled: boolean;
}) {
  const valueRef = useRef<HTMLElement>(null);
  const previousRef = useRef<number | null>(null);
  const frameRef = useRef(0);

  useLayoutEffect(() => {
    cancelAnimationFrame(frameRef.current);
    const element = valueRef.current;
    if (!element || value === undefined) {
      if (element) element.textContent = fallback;
      previousRef.current = null;
      return;
    }

    const previous = previousRef.current;
    previousRef.current = value;
    // Hydratation initiale (`previous === null`) : rendu immédiat sans 3 boucles rAF
    // qui écriraient `textContent` + `toLocaleString` à 60 fps pendant l'animation d'ouverture.
    if (!enabled || previous === null || previous === value) {
      element.textContent = format(value);
      return;
    }

    const from = previous;
    const duration = 500;
    const startedAt = performance.now();
    let lastRendered = Math.round(from);
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const rounded = Math.round(from + (value - from) * eased);
      if (rounded !== lastRendered) {
        lastRendered = rounded;
        element.textContent = format(rounded);
      }
      if (progress < 1) frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameRef.current);
  }, [enabled, fallback, format, value]);

  return <strong ref={valueRef} className={styles.resourceValue}>{value === undefined ? fallback : format(value)}</strong>;
});

function rewardLabel(reward: Reward | undefined) {
  if (!reward) return "Récompense mystère";
  switch (reward.type) {
    case "nkap": return `${reward.amount.toLocaleString("fr-FR")} Nkap`;
    case "cauris": return `${reward.amount} cauris`;
    case "booster_book": return `Livre ${reward.boosterId}`;
    case "ticket": return `Ticket ${reward.tier}`;
    case "energy_pass": return `Énergie ${reward.durationMinutes / 60} h`;
    case "card": return "Carte permanente";
  }
}

const ResourcePillButton = memo(function ResourcePillButton({
  kind,
  asset,
  label,
  value,
  numericValue,
  formatValue = formatInteger,
  fullValue,
  tone,
  onClick,
  onGain,
  progress,
  motionMode,
  dormant = false,
}: {
  kind: HomeResourceKind;
  asset: string;
  label: string;
  value: string;
  numericValue?: number;
  formatValue?: (value: number) => string;
  fullValue?: string;
  tone: "gold" | "teal" | "pink";
  onClick: () => void;
  onGain?: (target: HudParticleTarget) => void;
  progress?: number;
  motionMode: HomeMotionMode;
  dormant?: boolean;
}) {
  const motionFeatures = HOME_MOTION_FEATURES[motionMode];
  const reactionsActive = motionFeatures.reactions && !dormant;
  const previousRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onGainRef = useRef(onGain);
  useEffect(() => {
    onGainRef.current = onGain;
  }, [onGain]);
  const [feedback, setFeedback] = useState<{ direction: "gain" | "spend"; delta: number; key: number } | null>(null);

  useEffect(() => {
    if (numericValue === undefined) {
      previousRef.current = null;
      return;
    }
    const previous = previousRef.current;
    previousRef.current = numericValue;
    if (!reactionsActive) {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
      setFeedback((current) => (current ? null : current));
      return;
    }
    const change = getHomeResourceChange(kind, previous, numericValue, motionMode);
    if (!change) return;
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    setFeedback({ direction: change.direction, delta: change.delta, key: Date.now() });
    if (change.direction === "gain") {
      onGainRef.current?.(kind === "cauris" ? "koris" : kind);
    }
    feedbackTimerRef.current = setTimeout(() => {
      setFeedback(null);
      feedbackTimerRef.current = null;
    }, 850);
  }, [kind, motionMode, numericValue, reactionsActive]);

  useEffect(() => () => {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
  }, []);

  const feedbackClass = feedback?.direction === "gain"
    ? styles.resourceGain
    : feedback?.direction === "spend"
      ? styles.resourceSpend
      : "";
  const hudAnchor: HudParticleTarget = kind === "cauris" ? "koris" : kind;
  const isLowEnergy = kind === "energy" && typeof progress === "number" && progress < 20;

  return (
    <button
      data-nj-skin="none"
      data-hud-anchor={hudAnchor}
      type="button"
      className={`${styles.resourcePill} ${styles[`pill_${tone}`]}${feedbackClass ? ` ${feedbackClass}` : ""}${isLowEnergy ? ` ${styles.energyLow}` : ""}`}
      data-resource={kind}
      onClick={onClick}
      aria-label={`${label} : ${fullValue ?? value}. Ouvrir le portefeuille`}
      title={fullValue && fullValue !== value ? fullValue : undefined}
    >
      <span className={styles.pillSheen} aria-hidden="true" />
      <span className={styles.resourceIcon} aria-hidden="true">
        <Image src={asset} alt="" width={26} height={26} />
        {kind === "cauris" && <span className={styles.korisGlint} />}
      </span>
      <span className={styles.resourceBody}>
        <span className={styles.resourceValRow}>
          <AnimatedResourceValue value={numericValue} fallback={value} format={formatValue} enabled={reactionsActive} />
          {feedback && (
            <span key={feedback.key} className={styles.resourceDelta} aria-hidden="true">
              {feedback.delta > 0 ? "+" : "−"}{formatValue(Math.abs(feedback.delta))}
            </span>
          )}
        </span>
        {typeof progress === "number" ? (
          <span className={styles.energyTrack} aria-hidden="true">
            <span style={{ transform: `scaleX(${Math.max(0, Math.min(100, progress)) / 100})` }} />
          </span>
        ) : (
          <span className={styles.resourceLabel}>{label}</span>
        )}
      </span>
    </button>
  );
});

const ModeChipButton = memo(function ModeChipButton({
  mode,
  locked,
  onOpen,
  onPrefetch,
}: {
  mode: GameModeCatalogEntry;
  locked?: boolean;
  onOpen: (scene: SceneName) => void;
  onPrefetch?: (scene: SceneName) => void;
}) {
  return (
    <button
      data-nj-skin="none"
      type="button"
      className={`${styles.modeChip} ${styles[`chip_${mode.tone}`]}${locked ? ` ${styles.modeChipLocked}` : ""}`}
      onClick={() => onOpen(mode.scene)}
      onPointerDown={onPrefetch ? () => onPrefetch(mode.scene) : undefined}
      onPointerEnter={onPrefetch ? () => onPrefetch(mode.scene) : undefined}
      onFocus={onPrefetch ? () => onPrefetch(mode.scene) : undefined}
      aria-label={`${locked ? "Créer un compte pour jouer à" : "Jouer à"} ${mode.title}`}
    >
      <span className={styles.chipGleam} aria-hidden="true" />
      <span className={styles.modeChipIcon} aria-hidden="true">
        <NjamboIcon name={mode.icon} tone={mode.tone} size={20} />
      </span>
      <span className={styles.modeChipText}>{mode.shortTitle}</span>
      {locked && (
        <span className={styles.modeChipLock} aria-hidden="true">
          <NjamboIcon name="profile" tone="light" size={11} />
        </span>
      )}
    </button>
  );
});

/* ═══ Pouls du quartier isolé : se re-rend seul toutes les 4,8 s (0 re-rendu de MenuScreen/Table) ═══ */
const NeighborhoodPulse = memo(function NeighborhoodPulse({
  overrideNote,
  items,
  active,
}: {
  overrideNote: string | null;
  items: readonly string[];
  active: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [swapping, setSwapping] = useState(false);

  useEffect(() => {
    if (!active || overrideNote !== null || items.length <= 1) return;
    let swapTimer: ReturnType<typeof setTimeout> | null = null;
    const interval = setInterval(() => {
      setSwapping(true);
      swapTimer = setTimeout(() => {
        setIndex((prev) => (prev + 1) % items.length);
        setSwapping(false);
      }, 200);
    }, 4800);
    return () => {
      clearInterval(interval);
      if (swapTimer) clearTimeout(swapTimer);
    };
  }, [active, items.length, overrideNote]);

  const text = overrideNote ?? items[index % items.length] ?? "Cartes, bluff & mboko";
  return (
    <p className={`${styles.tableTagline}${swapping && !overrideNote ? ` ${styles.taglineSwapping}` : ""}`}>
      {text}
    </p>
  );
});

/* ═══ Pièce maîtresse isolée : ne se re-rend jamais lors des mises à jour économie/social/LiveOps ═══ */
const HeroTableCenterpiece = memo(function HeroTableCenterpiece({
  canResume,
  motionEnabled,
  motionMode,
  pageActive,
  loopsReady,
  equippedPowerCount,
  powerLimit,
  pulseItems,
  onPropTap,
}: {
  canResume: boolean;
  motionEnabled: boolean;
  motionMode: HomeMotionMode;
  pageActive: boolean;
  loopsReady: boolean;
  equippedPowerCount: number;
  powerLimit: number;
  pulseItems: readonly string[];
  onPropTap?: (kind: "nkap" | "koris", originEl: HTMLElement | null) => void;
}) {
  const sfx = useSfx();
  const [activeCardIdx, setActiveCardIdx] = useState<number | null>(null);
  const [hoveredCardIdx, setHoveredCardIdx] = useState<number | null>(null);
  const [cardBurstState, setCardBurstState] = useState<{ idx: number; key: number } | null>(null);
  const [gathering, setGathering] = useState(false);
  const [dealCycle, setDealCycle] = useState(0);
  const centerpieceRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const propLeftRef = useRef<HTMLButtonElement | null>(null);
  const propRightRef = useRef<HTMLButtonElement | null>(null);
  const cardBurstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shuffleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swipePointerRef = useRef<number | null>(null);
  const lastSwipedIdxRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (cardBurstTimerRef.current) clearTimeout(cardBurstTimerRef.current);
    if (shuffleTimerRef.current) clearTimeout(shuffleTimerRef.current);
  }, []);

  /* Parallaxe 2.5D GPU à la demande (pointeur fin + profil full uniquement, 0 re-rendu React). */
  useEffect(() => {
    const node = centerpieceRef.current;
    if (!node) return;
    const reset = () => {
      node.style.setProperty("--hx", "0");
      node.style.setProperty("--hy", "0");
    };
    if (motionMode !== "full" || !pageActive || !loopsReady) {
      reset();
      return;
    }
    const finePointer = typeof window !== "undefined" && window.matchMedia?.("(pointer: fine)").matches;
    if (!finePointer) {
      reset();
      return;
    }
    let rafId: number | null = null;
    let rect = node.getBoundingClientRect();
    let pendingX = 0;
    let pendingY = 0;
    const updateRect = () => {
      rect = node.getBoundingClientRect();
    };
    const flush = () => {
      rafId = null;
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = Math.max(-1, Math.min(1, ((pendingX - rect.left) / rect.width - 0.5) * 2));
      const ny = Math.max(-1, Math.min(1, ((pendingY - rect.top) / rect.height - 0.5) * 2));
      node.style.setProperty("--hx", nx.toFixed(3));
      node.style.setProperty("--hy", ny.toFixed(3));
    };
    const onMove = (e: PointerEvent) => {
      pendingX = e.clientX;
      pendingY = e.clientY;
      if (rafId === null) rafId = requestAnimationFrame(flush);
    };
    window.addEventListener("resize", updateRect, { passive: true });
    node.addEventListener("pointermove", onMove, { passive: true });
    node.addEventListener("pointerleave", reset, { passive: true });
    return () => {
      window.removeEventListener("resize", updateRect);
      node.removeEventListener("pointermove", onMove);
      node.removeEventListener("pointerleave", reset);
      if (rafId !== null) cancelAnimationFrame(rafId);
      reset();
    };
  }, [loopsReady, motionMode, pageActive]);

  /* Clin d'œil périodique sur une carte au repos (full uniquement, 0 re-rendu React via classList). */
  useEffect(() => {
    if (motionMode !== "full" || !pageActive || !loopsReady || activeCardIdx !== null || hoveredCardIdx !== null || gathering) {
      return;
    }
    const cards = cardRefs.current;
    let cursor = 0;
    let clearTimer: ReturnType<typeof setTimeout> | null = null;
    const interval = setInterval(() => {
      const btn = cards[cursor % HERO_FAN_CARDS.length];
      cursor += 1;
      if (!btn) return;
      btn.classList.remove(styles.cardWink);
      void btn.offsetWidth;
      btn.classList.add(styles.cardWink);
      if (clearTimer) clearTimeout(clearTimer);
      clearTimer = setTimeout(() => btn.classList.remove(styles.cardWink), 700);
    }, 5400);
    return () => {
      clearInterval(interval);
      if (clearTimer) clearTimeout(clearTimer);
      cards.forEach((btn) => btn?.classList.remove(styles.cardWink));
    };
  }, [activeCardIdx, gathering, hoveredCardIdx, loopsReady, motionMode, pageActive]);

  const handleCardTap = (index: number) => {
    sfx.play(CARD_SOUND);
    triggerHaptic("cardTap");
    const next = activeCardIdx === index ? null : index;
    setActiveCardIdx(next);
    if (next !== null && motionEnabled) {
      if (cardBurstTimerRef.current) clearTimeout(cardBurstTimerRef.current);
      setCardBurstState({ idx: index, key: Date.now() });
      cardBurstTimerRef.current = setTimeout(() => {
        setCardBurstState(null);
        cardBurstTimerRef.current = null;
      }, 680);
    }
  };

  /* Feuilletage tactile au glisser du doigt sur l'éventail (0 coût au repos). */
  const handleFanPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch") return;
    swipePointerRef.current = e.pointerId;
    lastSwipedIdxRef.current = null;
  };
  const handleFanPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (swipePointerRef.current !== e.pointerId) return;
    const target = document.elementFromPoint(e.clientX, e.clientY);
    const cardBtn = target?.closest<HTMLElement>("[data-fan-idx]");
    if (!cardBtn) return;
    const idx = Number(cardBtn.dataset.fanIdx);
    if (!Number.isInteger(idx) || idx === lastSwipedIdxRef.current) return;
    lastSwipedIdxRef.current = idx;
    setHoveredCardIdx(idx);
    sfx.play(CARD_SOUND, { volume: 0.45 });
    triggerHaptic("cardTap");
  };
  const handleFanPointerEnd = () => {
    if (swipePointerRef.current === null) return;
    swipePointerRef.current = null;
    lastSwipedIdxRef.current = null;
    setHoveredCardIdx(null);
  };

  const handleShuffleFan = () => {
    if (shuffleTimerRef.current) clearTimeout(shuffleTimerRef.current);
    setActiveCardIdx(null);
    setHoveredCardIdx(null);
    setCardBurstState(null);
    sfx.playChime(DEAL_SWEEP_SOUND);
    triggerHaptic("cardTap");
    if (!motionEnabled) {
      setDealCycle((c) => c + 1);
      return;
    }
    setGathering(true);
    shuffleTimerRef.current = setTimeout(() => {
      setGathering(false);
      setDealCycle((c) => c + 1);
      shuffleTimerRef.current = null;
    }, 185);
  };

  const handlePropFlip = (kind: "nkap" | "koris", btn: HTMLButtonElement | null) => {
    if (btn && motionEnabled) {
      btn.classList.remove(styles.propFlipping);
      void btn.offsetWidth;
      btn.classList.add(styles.propFlipping);
    }
    sfx.playChime(COIN_SOUND);
    triggerHaptic("cardTap");
    onPropTap?.(kind, btn);
  };

  const focusIdx = hoveredCardIdx ?? activeCardIdx;
  const activeCardNote = activeCardIdx !== null ? HERO_FAN_CARDS[activeCardIdx]?.note : null;
  const visibleGems = Math.min(DECK_GEM_COLORS.length, Math.max(0, Math.min(equippedPowerCount, powerLimit)));

  return (
    <div ref={centerpieceRef} className={styles.tableCenterpiece}>
      {/* Halo solaire rotatif derrière la table royale */}
      <span className={styles.tableSunburst} aria-hidden="true" />

      <div className={styles.tableOval}>
        <span className={styles.tableRailShine} aria-hidden="true" />
        <span className={`${styles.tableRivet} ${styles.rivetTL}`} aria-hidden="true" />
        <span className={`${styles.tableRivet} ${styles.rivetTR}`} aria-hidden="true" />
        <span className={`${styles.tableRivet} ${styles.rivetBL}`} aria-hidden="true" />
        <span className={`${styles.tableRivet} ${styles.rivetBR}`} aria-hidden="true" />

        {visibleGems > 0 && (
          <span className={styles.deckGems} aria-hidden="true">
            {DECK_GEM_COLORS.slice(0, visibleGems).map((color, idx) => (
              <span
                key={color}
                className={styles.deckGem}
                style={{ "--gem-color": color, "--gem-delay": `${idx * 0.45}s` } as CSSProperties}
              />
            ))}
          </span>
        )}

        <span className={styles.tableFeltBed} aria-hidden="true">
          <span className={styles.tableOvalInner} />
          <span className={styles.feltLightSweep} />
        </span>

        {/* Jetons & cauris 2,5D cliquables sur le rebord de table (easter egg flip 3D) */}
        <button
          ref={propLeftRef}
          data-nj-skin="none"
          data-sound="off"
          type="button"
          className={styles.tablePropLeft}
          onClick={() => handlePropFlip("nkap", propLeftRef.current)}
          aria-label="Faire tourner le jeton Nkap"
        >
          <Image src={sysAsset("/assets/njambo/economy/nkap-64.webp")} alt="" width={28} height={28} />
        </button>
        <button
          ref={propRightRef}
          data-nj-skin="none"
          data-sound="off"
          type="button"
          className={styles.tablePropRight}
          onClick={() => handlePropFlip("koris", propRightRef.current)}
          aria-label="Faire tourner le cauri"
        >
          <Image src={sysAsset("/assets/njambo/economy/cauri-64.webp")} alt="" width={26} height={26} />
        </button>
      </div>

      <div className={styles.brandBanner}>
        <span className={styles.statusPill}>
          <span className={styles.statusDot} aria-hidden="true" />
          {canResume ? "Partie en cours" : t("home.playKicker")}
        </span>
        <div className={styles.wordmarkRow}>
          <span className={styles.brandCrown} aria-hidden="true">
            <NjamboIcon name="crown" tone="gold" size={18} />
          </span>
          <h1 className={styles.brandWordmark}>NJAMBO</h1>
        </div>
      </div>

      <div
        key={dealCycle}
        className={styles.cardFan}
        role="group"
        aria-label="Main de cartes Njambo"
        onPointerDown={handleFanPointerDown}
        onPointerMove={handleFanPointerMove}
        onPointerUp={handleFanPointerEnd}
        onPointerCancel={handleFanPointerEnd}
        onPointerLeave={() => setHoveredCardIdx(null)}
      >
        <span className={`${styles.deckBack} ${styles.deckBackLeft}`} aria-hidden="true" />
        <span className={`${styles.deckBack} ${styles.deckBackRight}`} aria-hidden="true" />

        {HERO_FAN_CARDS.map((card, index) => {
          const selected = activeCardIdx === index;
          const isBursting = cardBurstState?.idx === index;
          let spreadX = 0;
          let spreadRot = 0;
          if (motionEnabled && focusIdx !== null && focusIdx !== index) {
            const dir = index < focusIdx ? -1 : 1;
            const dist = Math.abs(index - focusIdx);
            spreadX = dir * (dist === 1 ? 12 : 6);
            spreadRot = dir * (dist === 1 ? 3 : 1.5);
          }
          return (
            <button
              key={`${card.rank}${card.suit}`}
              ref={(node) => { cardRefs.current[index] = node; }}
              data-nj-skin="none"
              data-sound="off"
              data-fan-idx={index}
              type="button"
              className={`${styles.playCard}${card.red ? ` ${styles.cardRed}` : ""}${card.featured ? ` ${styles.cardFeatured}` : ""}${selected ? ` ${styles.cardSelected}` : ""}${gathering ? ` ${styles.cardGathered}` : ""}`}
              style={{
                "--card-rot": `${card.rot}deg`,
                "--card-x": `${card.x}%`,
                "--card-y": `${card.y}px`,
                "--card-spread": `${spreadX}px`,
                "--card-spread-rot": `${spreadRot}deg`,
                "--card-z": selected ? 10 : hoveredCardIdx === index ? 9 : index + 1,
                "--deal-delay": `${0.06 + index * 0.065}s`,
              } as CSSProperties}
              onPointerEnter={() => setHoveredCardIdx(index)}
              onClick={() => handleCardTap(index)}
              aria-label={`Carte ${card.rank} ${card.suit}`}
              aria-pressed={selected}
            >
              {(card.featured || selected) && <span className={styles.cardHolo} aria-hidden="true" />}
              {card.featured && motionMode === "full" && loopsReady && pageActive && (
                <span className={styles.cardOrbitSpark} aria-hidden="true" />
              )}
              {isBursting && cardBurstState && (
                <span key={cardBurstState.key} className={styles.cardBurst} aria-hidden="true">
                  <span className={styles.cardBurstRing} />
                  {BURST_ANGLES.map((deg) => (
                    <span
                      key={deg}
                      className={styles.cardBurstSpark}
                      style={{ "--spark-deg": `${deg}deg` } as CSSProperties}
                    />
                  ))}
                </span>
              )}
              <span className={styles.cardCornerTop}>
                <span>{card.rank}</span>
                <span>{card.suit}</span>
              </span>
              <span className={styles.cardCenterSuit} aria-hidden="true">{card.suit}</span>
              <span className={styles.cardCornerBottom} aria-hidden="true">
                <span>{card.rank}</span>
                <span>{card.suit}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className={styles.tableFooterNote}>
        <span className={styles.chipDotGold} aria-hidden="true" />
        <NeighborhoodPulse overrideNote={activeCardNote} items={pulseItems} active={pageActive && motionEnabled} />
        <button
          data-nj-skin="none"
          data-sound="off"
          type="button"
          className={styles.shuffleBtn}
          onClick={handleShuffleFan}
          title="Rebattre la main"
          aria-label="Rebattre les cartes de présentation"
        >
          ↻
        </button>
      </div>
    </div>
  );
});

/* ═══ Bannière événement isolée : fait défiler les événements + le bandeau infos en 100 % GPU ═══ */
const EventBannerCard = memo(function EventBannerCard({
  events,
  bronzeTickets,
  now,
  active,
  animateTicker,
  onOpenEvents,
}: {
  events: readonly EventVersion[];
  bronzeTickets: number;
  now: number;
  active: boolean;
  animateTicker: boolean;
  onOpenEvents: () => void;
}) {
  const [slideIdx, setSlideIdx] = useState(0);
  const count = events.length;

  useEffect(() => {
    if (!active || count <= 1) return;
    const interval = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % count);
    }, 5600);
    return () => clearInterval(interval);
  }, [active, count]);

  const currentIndex = count > 0 ? slideIdx % count : 0;
  const featuredEvent = events[currentIndex] ?? DEFAULT_EVENTS[0]!;

  const featuredReward = useMemo(
    () => featuredEvent.finalReward.map(rewardLabel).join(" + "),
    [featuredEvent.finalReward],
  );
  const featuredEventArt = useMemo(() => eventArt(featuredEvent, "thumb"), [featuredEvent]);
  const featuredCountdown = useMemo(() => eventCountdown(featuredEvent, now), [featuredEvent, now]);
  const prefetchEvents = useCallback(() => preloadScene("events"), []);

  const tickerSegments = useMemo(() => {
    const segs: Array<{ key: string; kind: "reward" | "countdown" | "meta"; text: string; soon?: boolean }> = [];
    if (featuredReward) {
      segs.push({ key: "reward", kind: "reward", text: featuredReward });
    }
    if (featuredCountdown && featuredCountdown.phase !== "ended") {
      segs.push({
        key: "countdown",
        kind: "countdown",
        text: `${featuredCountdown.endingSoon ? "⏳ " : ""}${featuredCountdown.label}`,
        soon: featuredCountdown.endingSoon,
      });
    }
    const stageCount = featuredEvent.stages?.length ?? 0;
    if (stageCount > 0) {
      segs.push({
        key: "stages",
        kind: "meta",
        text: `${stageCount} table${stageCount > 1 ? "s" : ""} · ${featuredEvent.mode === "pvp" ? "PvP" : "Solo"}`,
      });
    }
    if (featuredEvent.description) {
      segs.push({ key: "desc", kind: "meta", text: featuredEvent.description });
    }
    return segs;
  }, [featuredCountdown, featuredEvent.description, featuredEvent.mode, featuredEvent.stages?.length, featuredReward]);

  const renderTickerGroup = (duplicate: boolean) => (
    <span className={styles.eventTickerGroup} aria-hidden={duplicate || undefined}>
      {tickerSegments.map((seg) => (
        <span key={`${duplicate ? "b" : "a"}-${seg.key}`} className={styles.eventTickerItem}>
          {seg.kind === "reward" ? (
            <span className={styles.eventBannerReward}>
              <NjamboIcon name="sparkle" tone="gold" size={12} />
              {seg.text}
            </span>
          ) : seg.kind === "countdown" ? (
            <span className={`${styles.eventBannerCountdown}${seg.soon ? ` ${styles.eventBannerCountdownSoon}` : ""}`}>
              {seg.text}
            </span>
          ) : (
            <span className={styles.eventTickerMeta}>{seg.text}</span>
          )}
          <span className={styles.eventTickerSep} aria-hidden="true">•</span>
        </span>
      ))}
    </span>
  );

  return (
    <button
      data-nj-skin="none"
      type="button"
      className={styles.eventBanner}
      onClick={onOpenEvents}
      onPointerEnter={prefetchEvents}
      onPointerDown={prefetchEvents}
      onFocus={prefetchEvents}
      aria-label={`Événement en cours : ${featuredEvent.title}, récompense ${featuredReward}`}
    >
      <span className={styles.bannerSheen} aria-hidden="true" />
      <span key={`thumb-${featuredEvent.eventId}`} className={`${styles.eventBannerThumb}${count > 1 ? ` ${styles.eventSlideSwap}` : ""}`} aria-hidden="true">
        <Image src={featuredEventArt.src} unoptimized={featuredEventArt.remote} alt="" fill sizes="120px" />
        <span className={styles.livePulse} />
      </span>
      <span className={styles.eventBannerCopy}>
        <span className={styles.eventBannerTop}>
          <small>Événement du Ter</small>
          <span className={styles.ticketChip}>Bronze · {bronzeTickets}</span>
          {count > 1 && (
            <span className={styles.eventPager} aria-hidden="true">
              {events.map((ev, idx) => (
                <span
                  key={ev.eventId}
                  className={`${styles.eventPagerDot}${idx === currentIndex ? ` ${styles.eventPagerDotActive}` : ""}`}
                />
              ))}
            </span>
          )}
        </span>
        <strong key={`title-${featuredEvent.eventId}`} className={count > 1 ? styles.eventSlideSwap : undefined}>
          {featuredEvent.title}
        </strong>
        {animateTicker && tickerSegments.length > 0 ? (
          <span className={styles.eventTicker}>
            <span key={`ticker-${featuredEvent.eventId}`} className={styles.eventTickerTrack}>
              {renderTickerGroup(false)}
              {renderTickerGroup(true)}
            </span>
          </span>
        ) : (
          <span className={styles.eventTickerStatic}>
            <span className={styles.eventBannerReward}>
              <NjamboIcon name="sparkle" tone="gold" size={12} />
              {featuredReward}
            </span>
            {featuredCountdown && featuredCountdown.phase !== "ended" && (
              <span className={`${styles.eventBannerCountdown}${featuredCountdown.endingSoon ? ` ${styles.eventBannerCountdownSoon}` : ""}`}>
                {featuredCountdown.endingSoon ? "⏳ " : ""}{featuredCountdown.label}
              </span>
            )}
          </span>
        )}
      </span>
      <span className={styles.eventBannerChevron} aria-hidden="true">›</span>
    </button>
  );
});

function sameOnlineProfile(a: PublicPlayerProfile | null, b: PublicPlayerProfile | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.uid === b.uid &&
    a.name === b.name &&
    a.emoji === b.emoji &&
    a.stats.played === b.stats.played &&
    a.stats.won === b.stats.won &&
    a.stats.bestWin === b.stats.bestWin
  );
}

export const MenuScreen = memo(function MenuScreen({
  resumeRoomType = null,
  onResumeGame,
  dormant = false,
  revealed = true,
}: MenuScreenProps) {
  const { profile, navigateTo, cfg, setCollectionTab } = useGameStable();
  const powerLimit = cfg?.maxEquippedPowers ?? MAX_EQUIPPED_POWERS;
  const motionProfile = useMotionProfile();
  const pageActive = usePageActive() && !dormant && revealed;
  const motionMode = resolveHomeMotionMode(motionProfile.enabled, motionProfile.level);
  const motionFeatures = HOME_MOTION_FEATURES[motionMode];
  const { user } = useAuth();
  const { economy, inventory, rank, loading, error: economyError, refresh, command } = useEconomy();
  const events = useLiveOpsEvents();
  const [socialCounts, setSocialCounts] = useState<SocialCounts>({ notifications: 0, messages: 0, requests: 0 });
  const [onlineProfile, setOnlineProfile] = useState<PublicPlayerProfile | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [bonusBurst, setBonusBurst] = useState(false);
  const [dailyModalOpen, setDailyModalOpen] = useState(false);
  const sfx = useSfx();
  const topHudRef = useRef<HTMLElement | null>(null);
  const hudFxRef = useRef<MenuHudParticlesHandle | null>(null);
  const giftTileRef = useRef<HTMLButtonElement | null>(null);
  const watermarksRef = useRef<HTMLDivElement | null>(null);
  const doualaPeriod = useMemo(() => resolveDoualaPeriod(), []);

  // Décalage de phase aléatoire par session sur le conteneur des motifs (0 mismatch SSR, 0 re-rendu).
  useEffect(() => {
    const el = watermarksRef.current;
    if (!el) return;
    el.style.setProperty("--wm-phase", `${-(Math.random() * 31).toFixed(2)}s`);
  }, []);
  // La modale est rendue en portail : elle ne doit pas rester ouverte au-dessus d'une autre scène.
  useEffect(() => {
    if (dormant) setDailyModalOpen(false);
  }, [dormant]);
  const bonusBurstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!user?.uid) {
      setSocialCounts((prev) =>
        prev.notifications === 0 && prev.messages === 0 && prev.requests === 0
          ? prev
          : { notifications: 0, messages: 0, requests: 0 },
      );
      return;
    }
    // Menu gardé monté sous une autre scène : on coupe les snapshots temps réel
    // tout en conservant les derniers compteurs en mémoire (zéro flash au retour).
    if (dormant) return;
    return listenSocialCounts(user.uid, (next) => {
      setSocialCounts((prev) =>
        prev.notifications === next.notifications &&
        prev.messages === next.messages &&
        prev.requests === next.requests
          ? prev
          : next,
      );
    });
  }, [dormant, user?.uid]);

  useEffect(() => {
    if (!user?.uid) {
      setOnlineProfile((prev) => (prev === null ? prev : null));
      return;
    }
    if (dormant) return;
    return listenPlayer(user.uid, (next) => {
      setOnlineProfile((prev) => (sameOnlineProfile(prev, next) ? prev : next));
    });
  }, [dormant, user?.uid]);

  const displayProfile = useMemo(() => ({
    name: onlineProfile?.name ?? user?.name ?? profile.name,
    emoji: onlineProfile?.emoji ?? user?.emoji ?? profile.emoji,
    balance: economy?.nkap ?? profile.balance,
    cauris: economy?.cauris ?? profile.cauris ?? 0,
    stats: onlineProfile?.stats ?? ZERO_STATS,
  }), [economy?.cauris, economy?.nkap, onlineProfile?.emoji, onlineProfile?.name, onlineProfile?.stats, profile.balance, profile.cauris, profile.emoji, profile.name, user?.emoji, user?.name]);

  const equippedPowerCount = useMemo(() => {
    const owned = new Set(
      Object.entries(inventory.powerCards ?? {})
        .filter(([, qty]) => Number(qty) > 0)
        .map(([id]) => id),
    );
    const raw = profile.equippedPowers ?? [];
    return raw
      .filter((id) => Boolean(POWER_CARDS_BY_ID[id]) && owned.has(id))
      .slice(0, powerLimit).length;
  }, [inventory.powerCards, profile.equippedPowers, powerLimit]);

  const level = getPlayerLevel(displayProfile.stats, displayProfile.balance);
  const bonusReady = !!economy && economy.daily.lastClaimDay !== doualaDayKey();
  // Parties de mini-jeux offertes aujourd'hui (badge de la tuile « Jeux »).
  const freeMiniGames = economy ? totalFreePlaysLeft(economy.minigames, doualaDayKey()) : 0;
  const resumeScene = resumeRoomType ? RESUME_SCENE[resumeRoomType] : null;
  const canResume = Boolean(resumeScene && onResumeGame);
  const now = useMemo(() => Date.now(), []);
  const bannerEvents = useMemo(() => {
    const live = events.filter((event) => event.published && !event.archived && event.startsAt <= now && event.endsAt > now);
    if (live.length > 0) return live;
    const published = events.filter((event) => event.published && !event.archived);
    return published.length > 0 ? published : DEFAULT_EVENTS;
  }, [events, now]);
  const featuredEvent = bannerEvents[0] ?? DEFAULT_EVENTS[0];
  const bronzeTickets = Number(inventory.tickets?.bronze ?? 0);
  const loyaltyPoints = Math.min(7, Math.max(0, economy?.daily.loyaltyPoints ?? 0));
  const energyValue = economy?.energy.unlimited ? "∞" : String(economy?.energy.available ?? 100);
  const energyProgress = economy?.energy.unlimited ? 100 : economy?.energy.available ?? 100;
  const economyPending = Boolean(user && !user.isAnonymous && loading && !economy);
  const isGuest = !user || user.isAnonymous === true;
  const rankSrc = rankAssetSrc(rank.badge);
  const entrancesOn = motionProfile.enabled && motionFeatures.entrances;
  const awaitingReveal = entrancesOn && !revealed;
  const entrancesActive = entrancesOn && revealed;

  // Démarre les ~20 boucles CSS décoratives (halo, lucioles, balayages, respiration)
  // APRÈS la fin de la chorégraphie d'entrée (~540 ms) : 100 % du GPU dédié à l'ouverture.
  const [loopsReady, setLoopsReady] = useState(() => !entrancesOn && revealed && motionFeatures.decorativeLoops);
  useEffect(() => {
    if (!revealed || !pageActive || !motionFeatures.decorativeLoops) {
      setLoopsReady(false);
      return;
    }
    if (!entrancesOn) {
      setLoopsReady(true);
      return;
    }
    const timer = window.setTimeout(() => setLoopsReady(true), 540);
    return () => window.clearTimeout(timer);
  }, [entrancesOn, motionFeatures.decorativeLoops, pageActive, revealed]);

  // Respecte HOME_MOTION_FEATURES[mode].ambientSparkCount (6 en full, 3 en balanced)
  // et n'ajoute les lucioles au DOM qu'une fois l'entrée terminée.
  const sparkCount = motionProfile.allowParticles && loopsReady
    ? Math.min(SPARKS.length, motionFeatures.ambientSparkCount)
    : 0;

  const openLink = useCallback((scene: SceneName) => {
    preloadScene(scene);
    navigateTo(scene);
  }, [navigateTo]);
  const openWallet = useCallback(() => openLink("wallet"), [openLink]);
  const openEvents = useCallback(() => openLink("events"), [openLink]);
  const prefetchSceneStable = useCallback((scene: SceneName) => preloadScene(scene), []);
  const handleResourceGain = useCallback((target: HudParticleTarget) => {
    hudFxRef.current?.burst(target, 12);
  }, []);
  const handleTablePropTap = useCallback((kind: "nkap" | "koris", originEl: HTMLElement | null) => {
    const targetPill = topHudRef.current?.querySelector(`[data-hud-anchor="${kind}"]`);
    if (motionProfile.enabled && originEl && targetPill) {
      launchHudCoinArc(originEl, targetPill, {
        tone: kind === "nkap" ? "gold" : "pink",
        count: motionMode === "lite" ? 2 : 4,
        onArrive: () => hudFxRef.current?.burst(kind, 10),
      });
    } else {
      hudFxRef.current?.burst(kind, 10);
    }
  }, [motionMode, motionProfile.enabled]);

  /* Signaux réels du « Pouls du quartier » construits sans aucun appel réseau ni listener supplémentaire. */
  const socialAlertCount = socialCounts.notifications + socialCounts.requests;
  const featuredEventTitle = featuredEvent?.title ?? "";
  const pulseItems = useMemo<string[]>(() => {
    const list: string[] = [];
    if (canResume) list.push("La table t’attend — reprends ta main");
    if (bonusReady) list.push("🎁 Cadeau du quartier (+100 Nkap) prêt");
    if (freeMiniGames > 0) list.push(`🎡 ${freeMiniGames} partie${freeMiniGames > 1 ? "s" : ""} gratuite${freeMiniGames > 1 ? "s" : ""} aux mini-jeux`);
    if (equippedPowerCount > 0) list.push(`✨ Deck prêt · ${equippedPowerCount}/${powerLimit} pouvoir${equippedPowerCount > 1 ? "s" : ""}`);
    if (socialAlertCount > 0) list.push(`🔔 ${socialAlertCount} nouveauté${socialAlertCount > 1 ? "s" : ""} dans ton club`);
    if (featuredEventTitle) list.push(`🔥 ${featuredEventTitle} en cours`);
    list.push("Cartes, bluff & mboko");
    return list;
  }, [bonusReady, canResume, equippedPowerCount, featuredEventTitle, freeMiniGames, powerLimit, socialAlertCount]);

  const handlePrimaryPlay = useCallback(() => {
    if (canResume) {
      onResumeGame?.();
      return;
    }
    openLink("play");
  }, [canResume, onResumeGame, openLink]);

  const handleClaimBonus = async () => {
    if (!user?.uid || user.isAnonymous || claiming || !bonusReady) return;
    setClaiming(true);
    try {
      await command("claimDailyReward");
      if (motionProfile.enabled) {
        sfx.playChime(COIN_SOUND);
        triggerHaptic("cardLand");
        if (bonusBurstTimerRef.current) clearTimeout(bonusBurstTimerRef.current);
        setBonusBurst(true);
        const nkapAnchor = topHudRef.current?.querySelector('[data-hud-anchor="nkap"]');
        launchHudCoinArc(giftTileRef.current, nkapAnchor, {
          tone: "gold",
          count: motionMode === "lite" ? 4 : 7,
          onArrive: () => hudFxRef.current?.burst("nkap", 14),
        });
        bonusBurstTimerRef.current = setTimeout(() => {
          setBonusBurst(false);
          bonusBurstTimerRef.current = null;
        }, 1200);
      }
    } finally {
      setClaiming(false);
    }
  };

  const handleBonusAction = () => {
    if (!user || user.isAnonymous) {
      setDailyModalOpen(false);
      openLink("profile");
      return;
    }
    void handleClaimBonus();
  };

  useEffect(() => () => {
    if (bonusBurstTimerRef.current) clearTimeout(bonusBurstTimerRef.current);
  }, []);

  const motionClass = {
    full: styles.motionFull,
    balanced: styles.motionBalanced,
    lite: styles.motionLite,
    off: styles.motionOff,
  }[motionMode];

  const periodClass = {
    morning: styles.periodMorning,
    day: styles.periodDay,
    night: styles.periodNight,
  }[doualaPeriod];

  return (
    <GameShell
      active="menu"
      dock={false}
      scroll={false}
      className={[
        styles.lobbyScene,
        motionClass,
        periodClass,
        motionProfile.enabled ? styles.motionOn : "",
        awaitingReveal ? styles.awaitingReveal : "",
        entrancesActive ? styles.entrancesActive : "",
        loopsReady ? styles.loopsReady : "",
        pageActive ? "" : styles.pagePaused,
      ].filter(Boolean).join(" ")}
      contentClassName={styles.lobbyFrame}
    >
      {/* Tapisserie de cartes (♣ ♦ ♠ ♥) discrète mais visible sur le fond vert + faisceau lustre + lucioles */}
      <div className={styles.suitTapestry} aria-hidden="true" />
      <div className={styles.salonSpotlight} aria-hidden="true" />

      <div ref={watermarksRef} className={styles.feltWatermarks} aria-hidden="true">
        {SUIT_WATERMARKS.slice(0, motionMode === "full" ? SUIT_WATERMARKS.length : motionMode === "balanced" ? 8 : 6).map((mark, index) => (
          <span
            key={index}
            style={{
              left: mark.left,
              "--wm-top": mark.top,
              "--wm-size": mark.size,
              "--wm-color": mark.color,
              "--wm-rot": mark.rot,
              "--wm-rot-mid": mark.rotMid,
              "--wm-rot-end": mark.rotEnd,
              "--wm-sway": mark.sway,
              "--wm-delay": mark.delay,
              "--wm-dur": mark.dur,
            } as CSSProperties}
          >
            {mark.suit}
          </span>
        ))}
      </div>

      {sparkCount > 0 && (
        <div className={styles.ambient} aria-hidden="true">
          {SPARKS.slice(0, sparkCount).map((spark, index) => (
            <span
              key={index}
              style={{
                left: spark.left,
                top: spark.top,
                width: spark.size,
                height: spark.size,
                animationDelay: spark.delay,
                animationDuration: spark.duration,
              } as CSSProperties}
            />
          ))}
        </div>
      )}

      {/* ═══ ZONE 1 : HUD SUPÉRIEUR COMPACT (fixe) + CANVAS PARTICULES DÉDIÉ ═══ */}
      <header ref={topHudRef} className={styles.topHud}>
        <MenuHudParticles
          ref={hudFxRef}
          hudRef={topHudRef}
          motionMode={motionMode}
          active={pageActive && loopsReady}
          notifActive={socialAlertCount > 0}
          className={styles.hudParticles}
        />
        <div className={styles.hudRow}>
          <button
            data-nj-skin="none"
            data-hud-anchor="crest"
            type="button"
            className={styles.playerCrest}
            onClick={() => openLink("profile")}
            aria-label={`${displayProfile.name}, ${rank.badge.label}, ${rank.crowns.toLocaleString("fr-FR")} couronnes. Ouvrir le profil`}
          >
            <span className={styles.crestSheen} aria-hidden="true" />
            <span className={styles.avatarFrame}>
              <span className={styles.avatarAura} aria-hidden="true" />
              <AvatarIllustration seed={displayProfile.emoji} size={42} online={!!user} />
              <span className={styles.levelBadge}>{level.level}</span>
            </span>
            <span className={styles.identityMeta}>
              <span className={styles.playerName}>{displayProfile.name}</span>
              <span className={styles.rankRow}>
                <Image src={rankSrc} alt="" width={16} height={16} className={styles.rankImg} />
                <span className={styles.rankName}>{rank.badge.label}</span>
                <strong className={styles.crownCount}>
                  <NjamboIcon name="crown" tone="gold" size={12} />
                  {rank.crowns.toLocaleString("fr-FR")}
                </strong>
              </span>
            </span>
          </button>

          <div className={styles.hudActions}>
            <button
              data-nj-skin="none"
              data-hud-anchor="notif"
              type="button"
              className={`${styles.hudIconBtn} ${styles.hudBtnPink}${socialAlertCount > 0 ? ` ${styles.hudBtnUnread}` : ""}`}
              onClick={() => openLink("notifications")}
              aria-label={`Notifications : ${socialAlertCount} non lues`}
            >
              <span className={styles.notifBellIcon} aria-hidden="true">
                <NjamboIcon name="notification" tone="pink" size={24} />
              </span>
              <CountBadge count={socialAlertCount} />
            </button>
            <button
              data-nj-skin="none"
              type="button"
              className={`${styles.hudIconBtn} ${styles.hudBtnTeal}`}
              onClick={() => openLink("options")}
              aria-label="Réglages"
            >
              <span className={styles.settingsGearIcon} aria-hidden="true">
                <NjamboIcon name="settings" tone="teal" size={24} />
              </span>
            </button>
          </div>
        </div>

        <section className={styles.resourceBar} aria-label="Ressources">
          <ResourcePillButton
            kind="energy"
            asset={sysAsset("/assets/njambo/economy/energy-flask-64.webp")}
            label={t("economy.energy")}
            value={economyPending || isGuest ? "—" : energyValue}
            numericValue={economyPending || isGuest || economy?.energy.unlimited ? undefined : economy?.energy.available}
            tone="teal"
            progress={economyPending || isGuest ? undefined : energyProgress}
            motionMode={motionMode}
            dormant={dormant || !revealed}
            onGain={handleResourceGain}
            onClick={openWallet}
          />
          <ResourcePillButton
            kind="nkap"
            asset={sysAsset("/assets/njambo/economy/nkap-64.webp")}
            label={t("economy.nkap")}
            value={economyPending || isGuest ? "—" : formatRibbonAmount(displayProfile.balance)}
            numericValue={economyPending || isGuest ? undefined : displayProfile.balance}
            formatValue={formatRibbonAmount}
            fullValue={economyPending || isGuest ? undefined : displayProfile.balance.toLocaleString("fr-FR")}
            tone="gold"
            motionMode={motionMode}
            dormant={dormant || !revealed}
            onGain={handleResourceGain}
            onClick={openWallet}
          />
          <ResourcePillButton
            kind="cauris"
            asset={sysAsset("/assets/njambo/economy/cauri-64.webp")}
            label={t("economy.cauris")}
            value={economyPending || isGuest ? "—" : formatRibbonAmount(displayProfile.cauris)}
            numericValue={economyPending || isGuest ? undefined : displayProfile.cauris}
            formatValue={formatRibbonAmount}
            fullValue={economyPending || isGuest ? undefined : displayProfile.cauris.toLocaleString("fr-FR")}
            tone="pink"
            motionMode={motionMode}
            dormant={dormant || !revealed}
            onGain={handleResourceGain}
            onClick={openWallet}
          />
        </section>

        {!isGuest && economyError && !economy && (
          <div className={styles.errorToast} role="alert">
            <span>Connexion économie interrompue</span>
            <button data-nj-skin="none" type="button" onClick={() => void refresh()}>Réessayer</button>
          </div>
        )}
      </header>

      {/* ═══ ZONE 2 : ARÈNE DE TABLE (Tapis 3D acajou/émeraude + Badges émaillés) ═══ */}
      <section className={styles.arenaStage} aria-label="Salon de jeu Njambo">
        {/* Rail gauche : Boutique · Pouvoirs · Cadeau · Jeux */}
        <nav className={styles.sideRailLeft} aria-label="Boutique et récompenses">
          <button
            data-nj-skin="none"
            type="button"
            className={`${styles.jewelTile} ${styles.enamelGold} ${styles.tilePulseGleam}`}
            style={{ "--tile-enter-delay": "0ms" } as CSSProperties}
            onClick={() => openLink("shop")}
            onPointerEnter={() => preloadScene("shop")}
            aria-label="Ouvrir la boutique"
          >
            <span className={styles.tileGleam} aria-hidden="true" />
            <span className={`${styles.tileIconWrap} ${styles.sigShop}`} aria-hidden="true">
              <NjamboIcon name="coin" tone="gold" size={25} />
            </span>
            <span className={styles.tileMeta}>
              <strong>Boutique</strong>
              <small>Livres & packs</small>
            </span>
          </button>

          <button
            data-nj-skin="none"
            type="button"
            className={`${styles.jewelTile} ${styles.enamelPurple}`}
            style={{ "--tile-enter-delay": "45ms" } as CSSProperties}
            onClick={() => {
              setCollectionTab("powers");
              openLink("power_collection");
            }}
            onPointerEnter={() => preloadScene("power_collection")}
            aria-label="Ouvrir mes cartes Pouvoir"
          >
            <span className={styles.tileGleam} aria-hidden="true" />
            <span className={`${styles.tileIconWrap} ${styles.sigPowers}`} aria-hidden="true">
              <NjamboIcon name="sparkle" tone="cobalt" size={25} />
            </span>
            <span className={styles.tileMeta}>
              <strong>Pouvoirs</strong>
              <small>{equippedPowerCount > 0 ? `${equippedPowerCount}/${powerLimit} prêts` : "Mon deck"}</small>
            </span>
            {equippedPowerCount > 0 && (
              <span className={styles.deckMiniTag} aria-hidden="true">
                {equippedPowerCount}/{powerLimit}
              </span>
            )}
          </button>

          <button
            ref={giftTileRef}
            data-nj-skin="none"
            type="button"
            className={`${styles.jewelTile} ${styles.enamelOrange}${bonusReady ? ` ${styles.tileReady}` : ""}`}
            style={{ "--tile-enter-delay": "90ms" } as CSSProperties}
            onClick={() => setDailyModalOpen(true)}
            aria-label={bonusReady ? "Cadeau du quartier prêt à récupérer" : "Ouvrir le cadeau du quartier"}
          >
            <span className={styles.tileGleam} aria-hidden="true" />
            <span className={`${styles.tileIconWrap} ${styles.wheelIconWrap} ${styles.sigGift}`} aria-hidden="true">
              <Image src={sysAsset("/assets/njambo/economy/loyalty-wheel-128.webp")} alt="" width={30} height={30} />
            </span>
            <span className={styles.tileMeta}>
              <strong>Cadeau</strong>
              <small>{bonusReady ? "+100 prêt" : `Jour ${loyaltyPoints}/7`}</small>
            </span>
            {bonusReady && <span className={styles.alertDot} aria-hidden="true">!</span>}
          </button>

          <button
            data-nj-skin="none"
            type="button"
            className={`${styles.jewelTile} ${styles.enamelRose}${freeMiniGames > 0 ? ` ${styles.tileReady}` : ""}`}
            style={{ "--tile-enter-delay": "135ms" } as CSSProperties}
            onClick={() => openLink("minigames")}
            onPointerEnter={() => preloadScene("minigames")}
            aria-label={freeMiniGames > 0 ? `Mini-jeux, ${freeMiniGames} parties gratuites` : "Ouvrir les mini-jeux"}
          >
            <span className={styles.tileGleam} aria-hidden="true" />
            <span className={`${styles.tileIconWrap} ${styles.sigGames}`} aria-hidden="true">
              <Image src={sysAsset("/assets/njambo/economy/cauri-64.webp")} alt="" width={28} height={28} />
            </span>
            <span className={styles.tileMeta}>
              <strong>Jeux</strong>
              <small>{freeMiniGames > 0 ? `${freeMiniGames} gratuits` : "Mini-jeux"}</small>
            </span>
            <CountBadge count={freeMiniGames} />
          </button>
        </nav>

        {/* Centre : Table ovale 3D en acajou & or + éventail vivant des 5 cartes (mémoïsé) */}
        <HeroTableCenterpiece
          canResume={canResume}
          motionEnabled={motionProfile.enabled}
          motionMode={motionMode}
          pageActive={pageActive}
          loopsReady={loopsReady}
          equippedPowerCount={equippedPowerCount}
          powerLimit={powerLimit}
          pulseItems={pulseItems}
          onPropTap={handleTablePropTap}
        />

        {/* Rail droit : Social · Rang · Parties · Académie */}
        <nav className={styles.sideRailRight} aria-label="Social et classements">
          <button
            data-nj-skin="none"
            type="button"
            className={`${styles.jewelTile} ${styles.enamelPalm}${socialCounts.requests > 0 ? ` ${styles.tileReady}` : ""}`}
            style={{ "--tile-enter-delay": "55ms" } as CSSProperties}
            onClick={() => openLink("friends")}
            onPointerEnter={() => preloadScene("friends")}
            aria-label={`Social et amis${socialCounts.requests > 0 ? `, ${socialCounts.requests} demandes` : ""}`}
          >
            <span className={styles.tileGleam} aria-hidden="true" />
            <span className={`${styles.tileIconWrap} ${styles.sigSocial}`} aria-hidden="true">
              <NjamboIcon name="users" tone="palm" size={25} />
            </span>
            <span className={styles.tileMeta}>
              <strong>Social</strong>
              <small>Amis & club</small>
            </span>
            <CountBadge count={socialCounts.requests} />
          </button>

          {RIGHT_LINKS.map((link, idx) => (
            <button
              key={link.scene}
              data-nj-skin="none"
              type="button"
              className={`${styles.jewelTile} ${styles[link.enamel]}`}
              style={{ "--tile-enter-delay": `${100 + idx * 45}ms` } as CSSProperties}
              onClick={() => openLink(link.scene)}
              onPointerEnter={() => preloadScene(link.scene)}
              onFocus={() => preloadScene(link.scene)}
              aria-label={link.label}
            >
              <span className={styles.tileGleam} aria-hidden="true" />
              <span className={`${styles.tileIconWrap} ${styles[link.sig]}`} aria-hidden="true">
                <NjamboIcon name={link.icon} tone={link.tone} size={24} />
              </span>
              <span className={styles.tileMeta}>
                <strong>{link.label}</strong>
                <small>{link.sub}</small>
              </span>
            </button>
          ))}
        </nav>
      </section>

      {/* ═══ ZONE 3 : CONSOLE D'ACTION BASSE (sans barre de menu lourde !) ═══ */}
      <footer className={styles.bottomConsole}>
        {/* Carte Événement du Ter en direct avec défilement fluide (mémoïsée) */}
        <EventBannerCard
          events={bannerEvents}
          bronzeTickets={bronzeTickets}
          now={now}
          active={pageActive && loopsReady}
          animateTicker={motionMode === "full" || motionMode === "balanced"}
          onOpenEvents={openEvents}
        />

        {/* Bloc central : Gros bouton 3D JOUER + 3 modes rapides */}
        <div className={styles.playCluster}>
          <button
            data-nj-skin="none"
            type="button"
            className={`${styles.heroPlayBtn}${canResume ? ` ${styles.heroPlayResume}` : ""}`}
            onClick={handlePrimaryPlay}
            onPointerDown={() => preloadScene("play")}
            onPointerEnter={() => preloadScene("play")}
            onFocus={() => preloadScene("play")}
            aria-label={canResume ? "Reprendre la partie en cours" : "Jouer, choisir une table"}
          >
            <span className={styles.heroPlaySheen} aria-hidden="true" />
            <span className={styles.heroPlayEmblem} aria-hidden="true">
              <NjamboIcon name={canResume ? "history" : "play"} tone={canResume ? "teal" : "gold"} size={30} priority />
            </span>
            <span className={styles.heroPlayCopy}>
              <strong>{canResume ? "REPRENDRE" : "JOUER"}</strong>
              <small>{canResume ? "Retourner à la table" : "Choisir ta table du Mboa"}</small>
            </span>
            <span className={styles.heroPlayArrow} aria-hidden="true">→</span>
          </button>

          <nav className={styles.quickModesStrip} aria-label="Accès rapides aux modes">
            {GAME_MODE_CATALOG.map((mode) => (
              <ModeChipButton
                key={mode.scene}
                mode={mode}
                locked={isGameModeLocked(mode, isGuest)}
                onOpen={openLink}
                onPrefetch={prefetchSceneStable}
              />
            ))}
          </nav>
        </div>
      </footer>

      {/* ═══ POPUP MODALE : CADEAU DU QUARTIER ═══ */}
      <GameModal
        open={dailyModalOpen}
        onClose={() => setDailyModalOpen(false)}
        kicker="Rituel quotidien"
        title="Le cadeau du quartier"
        tone="gold"
        footer={
          <button
            data-nj-skin="none"
            type="button"
            className={`${styles.modalClaimBtn}${bonusReady ? ` ${styles.modalClaimReady}` : ""}`}
            onClick={handleBonusAction}
            disabled={!!user && !user.isAnonymous && (!bonusReady || claiming)}
          >
            {!user || user.isAnonymous
              ? "Créer un compte pour réclamer"
              : economyPending
                ? "Chargement…"
                : claiming
                  ? "Versement…"
                  : bonusReady
                    ? "Récupérer +100 Nkap"
                    : "Déjà récupéré aujourd’hui"}
          </button>
        }
      >
        <div className={`${styles.dailyModalBody}${bonusBurst ? ` ${styles.bonusBurst}` : ""}`}>
          <span className={styles.rewardToast} aria-hidden="true">+100 Nkap !</span>
          <div className={styles.dailyHeroRow}>
            <span className={styles.wheelMedallion} aria-hidden="true">
              <span className={styles.wheelMedallionRays} />
              <Image src={sysAsset("/assets/njambo/economy/loyalty-wheel-128.webp")} alt="" width={68} height={68} />
            </span>
            <div className={styles.dailyHeroCopy}>
              <strong className={styles.dailyRewardAmount}>+100 Nkap</strong>
              <p>
                {economy?.daily.availableSpins
                  ? "Ta roue des retrouvailles est prête : tente ta chance !"
                  : "Reviens jouer chaque jour : tes 7 étapes s’additionnent sans jamais repartir à zéro."}
              </p>
              {!!economy?.daily.availableSpins && (
                <button
                  data-nj-skin="none"
                  type="button"
                  className={styles.spinWheelLink}
                  onClick={() => {
                    setDailyModalOpen(false);
                    requestShopTab("wheel");
                    navigateTo("shop");
                  }}
                >
                  Tourner la roue →
                </button>
              )}
            </div>
          </div>

          <div
            className={styles.loyaltyTrack}
            role="progressbar"
            aria-label="Progression vers la roulette"
            aria-valuemin={0}
            aria-valuemax={7}
            aria-valuenow={loyaltyPoints}
          >
            {Array.from({ length: 7 }, (_, index) => {
              const done = index < loyaltyPoints;
              const next = bonusReady && index === loyaltyPoints;
              return (
                <div
                  key={index}
                  className={`${styles.loyaltyStep}${done ? ` ${styles.stepDone}` : ""}${next ? ` ${styles.stepNext}` : ""}`}
                >
                  <span className={styles.stepNum}>{done ? "✓" : index + 1}</span>
                  <small>{index === 6 ? "Roue" : `J${index + 1}`}</small>
                </div>
              );
            })}
          </div>
        </div>
      </GameModal>
    </GameShell>
  );
});
