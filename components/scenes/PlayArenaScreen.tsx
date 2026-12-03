"use client";

import Image from "@/components/ui/GameImage";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useSfx } from "@gxe/react";
import { useGame } from "@/contexts/GameContext";
import { useEconomy } from "@/contexts/EconomyContext";
import { useLobby } from "@/contexts/LobbyContext";
import { useAuth } from "@/hooks/useAuth";
import { useOnlinePlayers } from "@/hooks/useOnlinePlayers";
import { BOTS, NKAP } from "@/data/mock";
import { MAX_EQUIPPED_POWERS, POWER_CARDS_BY_ID } from "@/config/powerCards";
import { matchCountFor } from "@/domain/gameplayConfig";
import { CATEGORY_MOTIF_PALETTE } from "@/components/power/PowerCardMotif";
import { PowerCardFrame } from "@/components/power/PowerCardFrame";
import { PlayCard } from "@/components/cards/PlayCard";
import { AvatarIllustration, NjamboIcon, type NjamboIconName } from "@/components/ui/Art";
import { AuthGate } from "@/components/ui/AuthGate";
import { GameModal } from "@/components/ui/GameModal";
import { GameShell } from "@/components/ui/GameShell";
import { CARD_SOUND, COIN_SOUND, DEAL_SWEEP_SOUND } from "@/lib/gxeSfx";
import { triggerHaptic } from "@/lib/haptics";
import { resolveHomeMotionMode } from "@/lib/homeArcadeMotion";
import { useMotionProfile, usePageActive } from "@/lib/motion";
import type { BotDifficulty, Card, PowerCardId, PublicPlayerProfile } from "@/types/game";
import styles from "./PlayArenaScreen.module.css";
import { sysAsset } from "@/lib/assetPack";

export type PlayArenaMode = "bot" | "online" | "friends";

export interface PlayArenaScreenProps {
  initialMode?: PlayArenaMode;
  onBotStart: (botCount: number, mise: number, difficulty: BotDifficulty) => void;
}

const MODE_TABS: Array<{
  id: PlayArenaMode;
  label: string;
  shortLabel: string;
  subtitle: string;
  icon: NjamboIconName;
  tone: "gold" | "teal" | "pink";
  chip: string;
}> = [
  {
    id: "bot",
    label: "Contre l’IA",
    shortLabel: "Solo IA",
    subtitle: "Solo rapide",
    icon: "bot",
    tone: "gold",
    chip: "Solo",
  },
  {
    id: "online",
    label: "Classé en ligne",
    shortLabel: "En ligne",
    subtitle: "Table classée",
    icon: "online",
    tone: "teal",
    chip: "Classé",
  },
  {
    id: "friends",
    label: "Entre amis",
    shortLabel: "Amis",
    subtitle: "Table privée",
    icon: "friends",
    tone: "pink",
    chip: "Privé",
  },
];

const DIFFICULTIES: Array<{
  key: BotDifficulty;
  label: string;
  stars: string;
  starCount: number;
  sub: string;
  flavor: string;
  toneClass: string;
  crestClass: string;
}> = [
  { key: "easy", label: "Facile", stars: "★", starCount: 1, sub: "Détente", flavor: "IA prudente · idéal pour chauffer ta main", toneClass: "diffEasy", crestClass: "crestPalm" },
  { key: "normal", label: "Normal", stars: "★★", starCount: 2, sub: "Équilibré", flavor: "Bluff maîtrisé · rythme du quartier", toneClass: "diffNormal", crestClass: "crestGold" },
  { key: "hard", label: "Difficile", stars: "★★★", starCount: 3, sub: "Redoutable", flavor: "Ngata agressif · haute tension sur le tapis", toneClass: "diffHard", crestClass: "crestPink" },
];

/**
 * Vol ponctuel de jetons de mise en arc WAAPI (`transform` + `opacity` 100 % GPU)
 * vers le médaillon central du Pot (0 re-rendu React, 0 boucle permanente).
 */
export function launchStakeChipToss(
  fromEl: Element | null | undefined,
  toEl: Element | null | undefined,
  options: { tier?: 0 | 1 | 2; count?: number; onArrive?: () => void } = {},
): void {
  if (typeof window === "undefined" || typeof document === "undefined" || !fromEl || !toEl) {
    options.onArrive?.();
    return;
  }
  const fromRect = fromEl.getBoundingClientRect();
  const toRect = toEl.getBoundingClientRect();
  if (fromRect.width === 0 || toRect.width === 0) {
    options.onArrive?.();
    return;
  }

  const tier = options.tier ?? 1;
  const count = Math.max(1, Math.min(5, options.count ?? (tier === 2 ? 4 : tier === 1 ? 3 : 2)));
  const sx = fromRect.left + fromRect.width / 2;
  const sy = fromRect.top + fromRect.height / 2;
  const ex = toRect.left + toRect.width / 2;
  const ey = toRect.top + toRect.height / 2;

  const bg = tier === 0
    ? "radial-gradient(circle at 30% 25%, #d6fff6, #1de4be 65%, #066351)"
    : tier === 2
      ? "radial-gradient(circle at 30% 25%, #ffdbe5, #ff4772 65%, #8f0f30)"
      : "radial-gradient(circle at 30% 25%, #fff6be, #ffbe26 65%, #b36204)";

  let arrived = false;
  const notifyOnce = () => {
    if (arrived) return;
    arrived = true;
    options.onArrive?.();
  };

  for (let i = 0; i < count; i += 1) {
    const chip = document.createElement("span");
    chip.setAttribute("aria-hidden", "true");
    chip.textContent = "N";
    chip.style.position = "fixed";
    chip.style.left = `${sx - 10}px`;
    chip.style.top = `${sy - 10}px`;
    chip.style.width = "20px";
    chip.style.height = "20px";
    chip.style.borderRadius = "999px";
    chip.style.display = "grid";
    chip.style.placeItems = "center";
    chip.style.fontSize = "10px";
    chip.style.fontWeight = "900";
    chip.style.pointerEvents = "none";
    chip.style.zIndex = "360";
    chip.style.color = tier === 2 ? "#ffffff" : "#241203";
    chip.style.border = "1.5px solid #fff7cf";
    chip.style.background = bg;
    chip.style.boxShadow = "0 4px 12px rgba(0, 0, 0, 0.48)";
    document.body.appendChild(chip);

    const spreadX = (Math.random() - 0.5) * 48;
    const midX = (sx + ex) / 2 + spreadX;
    const midY = Math.min(sy, ey) - 34 - Math.random() * 24;
    const duration = 420 + i * 36;
    const delay = i * 48;

    if (typeof chip.animate === "function") {
      const anim = chip.animate(
        [
          { transform: "translate3d(0, 0, 0) scale(0.72)", opacity: 0.35 },
          { transform: `translate3d(${midX - sx}px, ${midY - sy}px, 0) scale(1.16) rotate(180deg)`, opacity: 1, offset: 0.48 },
          { transform: `translate3d(${ex - sx}px, ${ey - sy}px, 0) scale(0.56) rotate(360deg)`, opacity: 0.85 },
        ],
        { duration, delay, easing: "cubic-bezier(0.22, 0.85, 0.35, 1)", fill: "forwards" },
      );
      anim.onfinish = () => {
        chip.remove();
        if (i === count - 1) notifyOnce();
      };
      anim.oncancel = () => {
        chip.remove();
        if (i === count - 1) notifyOnce();
      };
    } else {
      chip.remove();
      if (i === count - 1) notifyOnce();
    }
  }
}

/* Compteur roulant isolé via ref DOM pour le Pot central (0 re-rendu React pendant l'animation) */
const AnimatedPotValue = memo(function AnimatedPotValue({
  value,
  enabled,
}: {
  value: number;
  enabled: boolean;
}) {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const currentRef = useRef<number | null>(null);

  useEffect(() => {
    const node = spanRef.current;
    if (!node) return;
    const previous = currentRef.current;
    if (!enabled || previous === null || previous === value) {
      currentRef.current = value;
      node.textContent = `${value.toLocaleString("fr-FR")} Nkap`;
      return;
    }
    let rafId: number | null = null;
    const t0 = performance.now();
    const duration = 360;
    const tick = (now: number) => {
      const u = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - u, 3);
      const next = Math.round(previous + (value - previous) * eased);
      currentRef.current = next;
      node.textContent = `${next.toLocaleString("fr-FR")} Nkap`;
      if (u < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [enabled, value]);

  return <span ref={spanRef}>{value.toLocaleString("fr-FR")} Nkap</span>;
});

const TABLE_SIZES = [
  { seats: 2, label: "2J", tag: "Duel" },
  { seats: 3, label: "3J", tag: "Trio" },
  { seats: 4, label: "4J", tag: "Carré" },
] as const;

const STAKE_ART = [
  { get src() { return sysAsset("/assets/njambo/economy/nkap-64.webp"); }, count: 1 },
  { get src() { return sysAsset("/assets/njambo/economy/nkap-stack-64.webp"); }, count: 1 },
  { get src() { return sysAsset("/assets/njambo/economy/nkap-stack-64.webp"); }, count: 2 },
] as const;

const ONLINE_SEAT_SEEDS = ["avatar-douala", "avatar-bamoun", "avatar-beti"] as const;

/* Cartes réelles disposées en pli vivant sur le tapis selon le mode choisi */
const TABLE_TRICK_CARDS: Record<PlayArenaMode, [Card, Card, Card, Card]> = {
  bot: [
    { id: "pa-bot-1", rank: "6", value: 6, suit: "♥", color: "#b81d2d" },
    { id: "pa-bot-2", rank: "9", value: 9, suit: "♥", color: "#b81d2d" },
    { id: "pa-bot-3", rank: "10", value: 10, suit: "♣", color: "#1c1f24" },
    { id: "pa-bot-4", rank: "3", value: 3, suit: "♠", color: "#1c1f24" },
  ],
  online: [
    { id: "pa-on-1", rank: "10", value: 10, suit: "♠", color: "#1c1f24" },
    { id: "pa-on-2", rank: "A", value: 14, suit: "♠", color: "#1c1f24" },
    { id: "pa-on-3", rank: "K", value: 13, suit: "♦", color: "#b81d2d" },
    { id: "pa-on-4", rank: "3", value: 3, suit: "♦", color: "#b81d2d" },
  ],
  friends: [
    { id: "pa-fr-1", rank: "7", value: 7, suit: "♣", color: "#1c1f24" },
    { id: "pa-fr-2", rank: "A", value: 14, suit: "♥", color: "#b81d2d" },
    { id: "pa-fr-3", rank: "Q", value: 12, suit: "♠", color: "#1c1f24" },
    { id: "pa-fr-4", rank: "3", value: 3, suit: "♥", color: "#b81d2d" },
  ],
};

const PLAYER_HAND_PREVIEW: [Card, Card, Card, Card, Card] = [
  { id: "pa-hand-1", rank: "5", value: 5, suit: "♣", color: "#1c1f24" },
  { id: "pa-hand-2", rank: "7", value: 7, suit: "♠", color: "#1c1f24" },
  { id: "pa-hand-3", rank: "A", value: 14, suit: "♥", color: "#b81d2d" },
  { id: "pa-hand-4", rank: "10", value: 10, suit: "♦", color: "#b81d2d" },
  { id: "pa-hand-5", rank: "3", value: 3, suit: "♠", color: "#1c1f24" },
];

type SeatSlotPos = "north" | "nw" | "ne" | "west" | "east";

function seatPositionsForCount(opponents: number): SeatSlotPos[] {
  if (opponents <= 1) return ["north"];
  if (opponents === 2) return ["nw", "ne"];
  return ["west", "north", "east"];
}

export function PlayArenaScreen({ initialMode = "bot", onBotStart }: PlayArenaScreenProps) {
  const { navigateTo, goBack, backLabelFor, cfg, profile } = useGame();
  const powerLimit = cfg?.maxEquippedPowers ?? MAX_EQUIPPED_POWERS;
  const { user } = useAuth();
  const { economy, inventory: serverInventory } = useEconomy();
  const {
    createRoom,
    joinRoomById,
    joinRoomByCode,
    findAvailableRoom,
    publicRooms,
    searchRooms,
    roomError,
    clearError,
  } = useLobby();
  const motionProfile = useMotionProfile();
  const pageActive = usePageActive();
  const motionMode = resolveHomeMotionMode(motionProfile.enabled, motionProfile.level);
  const sfx = useSfx();

  const [mode, setMode] = useState<PlayArenaMode>(initialMode);
  const [seats, setSeats] = useState<number>(3);
  const [mise, setMise] = useState<number>(cfg.stakes[1]);
  const [difficulty, setDifficulty] = useState<BotDifficulty>("normal");
  const [joinCode, setJoinCode] = useState("");
  const [selectedFriends, setSelectedFriends] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [roomsSearched, setRoomsSearched] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [loopsReady, setLoopsReady] = useState(false);
  const [dealCycle, setDealCycle] = useState(0);
  // Sur téléphone (≤ 540 px), `.yourMiniHand` est masquée en CSS : ne pas monter 5 PlayCard SVG inutiles.
  const [showMiniHand, setShowMiniHand] = useState(() => (typeof window === "undefined" ? true : window.innerWidth > 540));

  const tableStageRef = useRef<HTMLElement | null>(null);
  const potPlaqueRef = useRef<HTMLDivElement | null>(null);
  const refreshBtnRef = useRef<HTMLButtonElement | null>(null);
  const potImpactTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshSpinTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (potImpactTimerRef.current) clearTimeout(potImpactTimerRef.current);
    if (refreshSpinTimerRef.current) clearTimeout(refreshSpinTimerRef.current);
  }, []);

  const stageActive = pageActive && !authModalOpen && !inviteModalOpen;

  /* Parallaxe 2.5D GPU sur la table ovale (desktop pointeur fin + profil full uniquement, 0 re-rendu React). */
  useEffect(() => {
    const node = tableStageRef.current;
    if (!node) return;
    const reset = () => {
      node.style.setProperty("--px", "0");
      node.style.setProperty("--py", "0");
    };
    if (motionMode !== "full" || !stageActive || !loopsReady) {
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
      node.style.setProperty("--px", nx.toFixed(3));
      node.style.setProperty("--py", ny.toFixed(3));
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
  }, [loopsReady, motionMode, stageActive]);

  const isGuest = !user || user.isAnonymous === true;
  // N'écoute les 100 joueurs en ligne qu'au moment d'inviter des amis (zéro snapshot au montage de « Jouer »).
  const { players: onlinePlayers, loading: loadingPlayers } = useOnlinePlayers(
    !isGuest && (inviteModalOpen || selectedFriends.size > 0),
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(min-width: 541px)");
    setShowMiniHand(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setShowMiniHand(event.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  // Démarre les boucles décoratives (radar, reflet CTA) après le fondu d'entrée (~240 ms) :
  // 100 % du GPU reste dédié au premier rendu de la scène, puis les animations tournent normalement.
  useEffect(() => {
    if (!pageActive || !motionProfile.enabled) {
      setLoopsReady(false);
      return;
    }
    const timer = window.setTimeout(() => setLoopsReady(true), 240);
    return () => window.clearTimeout(timer);
  }, [motionProfile.enabled, pageActive]);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (mode !== "online" || isGuest) return;
    setRoomsSearched(false);
    const stopSearch = searchRooms();
    const timer = setTimeout(() => setRoomsSearched(true), 850);
    return () => {
      clearTimeout(timer);
      stopSearch();
    };
  }, [isGuest, mode, searchRooms]);

  /* Fermer automatiquement la modale d'auth dès que l'utilisateur se connecte */
  useEffect(() => {
    if (!isGuest && authModalOpen) {
      setAuthModalOpen(false);
    }
  }, [isGuest, authModalOpen]);

  const opponentCount = seats - 1;
  const pot = mise * seats;
  const stakeIndex = Math.max(0, cfg.stakes.indexOf(mise));
  const stakeArt = STAKE_ART[Math.min(stakeIndex, STAKE_ART.length - 1)];

  const nkap = economy?.nkap ?? profile.balance;
  const energyAvail = economy?.energy.available ?? 0;
  const energyUnlimited = Boolean(economy?.energy.unlimited);

  const botTraining = mode === "bot" && isGuest;
  const requiredEnergy = mode === "bot" ? (botTraining ? 0 : 5) : 10;
  const enoughEnergy = requiredEnergy === 0 || energyUnlimited || energyAvail >= requiredEnergy;
  const enoughNkap = botTraining || nkap >= mise;

  const canLaunchBot = enoughEnergy && enoughNkap;
  const canLaunchOnline = !isGuest && enoughEnergy && enoughNkap && !busy;
  const canLaunchFriends = !isGuest && enoughNkap && !busy;

  const activeModeMeta = MODE_TABS.find((t) => t.id === mode) ?? MODE_TABS[0];
  const activeDiff = DIFFICULTIES.find((d) => d.key === difficulty) ?? DIFFICULTIES[1];
  const trickCards = TABLE_TRICK_CARDS[mode];

  const playerName = user?.name ?? profile.name;
  const playerEmoji = user?.emoji ?? profile.emoji;
  const energyText = isGuest ? "Libre" : energyUnlimited ? "∞" : String(energyAvail);
  const nkapText = isGuest ? "Invité" : nkap.toLocaleString("fr-FR");

  /* Cartes pouvoir réellement possédées et équipées */
  const equippedPowers = useMemo(() => {
    const owned = !isGuest
      ? new Set(Object.keys(serverInventory.cards ?? {}))
      : new Set(Object.keys(profile.powerInventory ?? {}));
    const raw = !isGuest
      ? ((serverInventory.equippedCards ?? []) as PowerCardId[])
      : (profile.equippedPowers ?? []);
    return raw.filter((id) => owned.has(id) && Boolean(POWER_CARDS_BY_ID[id])).slice(0, powerLimit);
  }, [isGuest, serverInventory.cards, serverInventory.equippedCards, profile.powerInventory, profile.equippedPowers, powerLimit]);

  /* Liste d'amis invités pour prévisualisation dans les sièges de la table */
  const invitedProfiles = useMemo<PublicPlayerProfile[]>(() => {
    if (selectedFriends.size === 0) return [];
    const byId = new Map(onlinePlayers.map((p) => [p.uid, p]));
    return Array.from(selectedFriends)
      .map((uid) => byId.get(uid))
      .filter((p): p is PublicPlayerProfile => Boolean(p))
      .slice(0, opponentCount);
  }, [selectedFriends, onlinePlayers, opponentCount]);

  const triggerPotImpact = useCallback(() => {
    const node = potPlaqueRef.current;
    if (!node || !motionProfile.enabled) return;
    node.classList.remove(styles.potImpact);
    void node.offsetWidth;
    node.classList.add(styles.potImpact);
    if (potImpactTimerRef.current) clearTimeout(potImpactTimerRef.current);
    potImpactTimerRef.current = setTimeout(() => {
      node.classList.remove(styles.potImpact);
      potImpactTimerRef.current = null;
    }, 520);
  }, [motionProfile.enabled]);

  const handleSeatsChange = (nextSeats: number) => {
    if (nextSeats !== seats) {
      sfx.play(CARD_SOUND, { volume: 0.55 });
      triggerHaptic("cardTap");
      triggerPotImpact();
    }
    setSeats(nextSeats);
    setSelectedFriends((prev) =>
      prev.size <= nextSeats - 1 ? prev : new Set(Array.from(prev).slice(0, nextSeats - 1)),
    );
  };

  const handleStakeSelect = (stake: number, tierIdx: number, originEl: HTMLElement | null) => {
    const changed = stake !== mise;
    setMise(stake);
    sfx.playChime(COIN_SOUND);
    triggerHaptic("cardTap");
    if (motionProfile.enabled && originEl && potPlaqueRef.current) {
      const clampedTier = Math.max(0, Math.min(2, tierIdx)) as 0 | 1 | 2;
      launchStakeChipToss(originEl, potPlaqueRef.current, {
        tier: clampedTier,
        count: motionMode === "lite" ? 2 : clampedTier === 2 ? 4 : clampedTier === 1 ? 3 : 2,
        onArrive: triggerPotImpact,
      });
    } else if (changed) {
      triggerPotImpact();
    }
  };

  const handleDifficultySelect = (nextDiff: BotDifficulty) => {
    if (nextDiff !== difficulty) {
      sfx.play(CARD_SOUND, { volume: 0.55 });
      triggerHaptic("cardTap");
    }
    setDifficulty(nextDiff);
  };

  const handleRedealPreview = () => {
    sfx.playChime(DEAL_SWEEP_SOUND);
    triggerHaptic("cardTap");
    setDealCycle((c) => c + 1);
  };

  const handleRefreshRooms = () => {
    searchRooms();
    const btn = refreshBtnRef.current;
    if (btn && motionProfile.enabled) {
      btn.classList.remove(styles.refreshSpinning);
      void btn.offsetWidth;
      btn.classList.add(styles.refreshSpinning);
      if (refreshSpinTimerRef.current) clearTimeout(refreshSpinTimerRef.current);
      refreshSpinTimerRef.current = setTimeout(() => {
        btn.classList.remove(styles.refreshSpinning);
        refreshSpinTimerRef.current = null;
      }, 540);
    }
  };

  const toggleFriend = (uid: string, online: boolean) => {
    if (!online) return;
    setSelectedFriends((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else if (next.size < seats - 1) next.add(uid);
      return next;
    });
  };

  /* Actions par mode */
  const handleModeSwitch = (next: PlayArenaMode) => {
    clearError();
    if (next !== mode) {
      sfx.playChime(DEAL_SWEEP_SOUND);
      triggerHaptic("cardTap");
      setDealCycle((c) => c + 1);
    }
    setMode(next);
  };

  const handleBotLaunch = () => {
    if (!canLaunchBot) return;
    onBotStart(opponentCount, botTraining ? 0 : mise, difficulty);
  };

  const handleOnlineCreate = async () => {
    if (isGuest) {
      setAuthModalOpen(true);
      return;
    }
    if (!canLaunchOnline) return;
    try {
      setBusy(true);
      clearError();
      await createRoom(mise, seats);
      navigateTo("lobby");
    } catch {
      // géré par useLobby
    } finally {
      setBusy(false);
    }
  };

  const handleOnlineAutoMatch = async () => {
    if (isGuest) {
      setAuthModalOpen(true);
      return;
    }
    if (!canLaunchOnline) return;
    try {
      setBusy(true);
      clearError();
      const available = await findAvailableRoom({ stake: mise });
      if (available) {
        const joined = await joinRoomById(available.id);
        if (joined) navigateTo("lobby");
      }
    } catch {
      // géré par useLobby
    } finally {
      setBusy(false);
    }
  };

  const handleOnlineJoinRoom = async (roomId: string) => {
    if (isGuest) {
      setAuthModalOpen(true);
      return;
    }
    try {
      setBusy(true);
      clearError();
      const joined = await joinRoomById(roomId);
      if (joined) navigateTo("lobby");
    } catch {
      // géré par useLobby
    } finally {
      setBusy(false);
    }
  };

  const handleFriendsCreate = async () => {
    if (isGuest) {
      setAuthModalOpen(true);
      return;
    }
    if (!canLaunchFriends) return;
    try {
      setBusy(true);
      clearError();
      await createRoom(mise, seats, "friends");
      navigateTo("lobby");
    } catch {
      // géré par useLobby
    } finally {
      setBusy(false);
    }
  };

  const handleFriendsJoinCode = async () => {
    if (isGuest) {
      setAuthModalOpen(true);
      return;
    }
    if (joinCode.trim().length < 4 || busy) return;
    try {
      setBusy(true);
      clearError();
      const foundId = await joinRoomByCode(joinCode.trim());
      if (foundId) navigateTo("lobby");
    } catch {
      // géré par useLobby
    } finally {
      setBusy(false);
    }
  };

  const matchCount = matchCountFor(cfg, mode, seats);
  const seatSlots = seatPositionsForCount(opponentCount);
  const stageAuraClass =
    mode === "bot"
      ? styles[activeDiff.toneClass]
      : mode === "online"
      ? styles.auraOnline
      : styles.auraFriends;

  const motionClass = {
    full: styles.motionFull,
    balanced: styles.motionBalanced,
    lite: styles.motionLite,
    off: styles.motionOff,
  }[motionMode];

  return (
    <GameShell
      active="play"
      dock={false}
      scroll={false}
      className={[
        styles.scene,
        motionClass,
        styles[`tone_${activeModeMeta.tone}`],
        loopsReady ? styles.loopsReady : "",
        stageActive ? "" : styles.pagePaused,
      ].filter(Boolean).join(" ")}
      contentClassName={styles.frame}
    >
      {/* Tapisserie verticale de motifs de cartes (♣ ♦ ♠ ♥) cohérente avec l'Accueil */}
      <div className={styles.suitTapestry} aria-hidden="true" />

      {/* ═══ 1. HUD HAUT COMPACT ═══ */}
      <header className={styles.hudBar}>
        <div className={styles.hudLeft}>
          <button
            data-nj-skin="none"
            type="button"
            className={styles.backBtn}
            onClick={() => goBack("menu")}
            aria-label={`Retour à ${backLabelFor("menu")}`}
          >
            <span aria-hidden="true">←</span>
            <span className={styles.backLabel}>{backLabelFor("menu")}</span>
          </button>

          <div className={styles.hudCopy}>
            <span className={styles.hudKicker}>{activeModeMeta.subtitle}</span>
            <h1>{activeModeMeta.label}</h1>
          </div>
        </div>

        <div className={styles.hudWallet}>
          <button
            data-nj-skin="none"
            type="button"
            className={`${styles.miniPill} ${styles.pillTeal}${!enoughEnergy ? ` ${styles.pillWarn}` : ""}`}
            onClick={() => navigateTo("wallet")}
            aria-label={`Énergie : ${energyText}`}
          >
            <span className={styles.pillSheen} aria-hidden="true" />
            <span className={styles.pillIconEnergy} aria-hidden="true">
              <Image src={sysAsset("/assets/njambo/economy/energy-flask-64.webp")} alt="" width={18} height={18} />
            </span>
            <strong>{energyText}</strong>
          </button>
          <button
            data-nj-skin="none"
            type="button"
            className={`${styles.miniPill} ${styles.pillGold}${!enoughNkap ? ` ${styles.pillWarn}` : ""}`}
            onClick={() => navigateTo("wallet")}
            aria-label={`Nkap : ${nkapText}`}
          >
            <span className={styles.pillSheen} aria-hidden="true" />
            <span className={styles.pillIconNkap} aria-hidden="true">
              <Image src={sysAsset("/assets/njambo/economy/nkap-64.webp")} alt="" width={18} height={18} />
            </span>
            <strong>{nkapText}</strong>
          </button>
        </div>
      </header>

      {/* ═══ 2. SÉLECTEUR DES 3 MODES (UNIFIÉ PARTOUT) ═══ */}
      <nav className={styles.modeRail} role="tablist" aria-label="Choisir le mode de jeu">
        {MODE_TABS.map((tab) => {
          const active = mode === tab.id;
          const needsAccount = isGuest && tab.id !== "bot";
          return (
            <button
              key={tab.id}
              data-nj-skin="none"
              type="button"
              role="tab"
              aria-selected={active}
              className={`${styles.modeTab} ${styles[`modeTab_${tab.tone}`]}${active ? ` ${styles.modeTabActive}` : ""}`}
              onClick={() => handleModeSwitch(tab.id)}
            >
              <span className={styles.modeTabIcon} aria-hidden="true">
                <NjamboIcon name={tab.icon} tone={tab.tone} size={20} />
              </span>
              <span className={styles.modeTabCopy}>
                <strong>{tab.shortLabel}</strong>
                <small>{needsAccount ? "Compte requis" : tab.chip}</small>
              </span>
              {needsAccount && <span className={styles.lockDot} aria-hidden="true">🔒</span>}
            </button>
          );
        })}
      </nav>

      {/* ═══ 3. ARÈNE UNIFIÉE : TABLE 3D VIVANTE + CONSOLE D'ÉLÉMENTS ═══ */}
      <div className={styles.arenaGrid}>
        {/* ─── TABLE DE JEU 3D VIVANTE (4 POINTS CARDINAUX + CARTES POSÉES) ─── */}
        <section ref={tableStageRef} className={`${styles.tableStage} ${stageAuraClass}`} aria-label="Aperçu vivant de la table Njambo">
          <div className={styles.stageGlow} aria-hidden="true" />
          <div className={styles.stageWatermark} aria-hidden="true">♠ ♥ ♦ ♣</div>

          {/* En-tête discret de table */}
          <div className={styles.stageTopMeta}>
            <span className={styles.stagePill}>
              <span className={styles.liveDot} aria-hidden="true" />
              {mode === "bot"
                ? `Table ${seats} joueurs · ${activeDiff.label}`
                : mode === "online"
                ? `Classé · ${seats} joueurs · ${publicRooms.length} salle${publicRooms.length > 1 ? "s" : ""}`
                : `Table privée · ${seats} places`}
            </span>
            <span className={styles.ngataSeal}>NGATA ×2</span>
          </div>

          {/* Zone centrale table + sièges en boussole */}
          <div className={`${styles.compassArena} ${styles[`compass_${seats}`]}`}>
            {/* Sièges adversaires dynamiques (North, NW/NE, West/North/East) */}
            {seatSlots.map((slot, idx) => {
              const seatPosClass = styles[`seat_${slot}`];

              if (mode === "bot") {
                const bot = BOTS[idx] ?? BOTS[0];
                return (
                  <div
                    key={`bot-${slot}-${bot.name}`}
                    className={`${styles.seatAnchor} ${seatPosClass}`}
                    style={{ "--seat-i": idx } as CSSProperties}
                  >
                    <div className={styles.opponentCardFan} aria-hidden="true">
                      <span className={styles.miniBackCard} />
                      <span className={styles.miniBackCard} />
                      <span className={styles.miniBackCard} />
                    </div>
                    <div className={styles.seatPortrait}>
                      <span className={styles.seatRing}>
                        <AvatarIllustration seed={bot.emoji} size={40} />
                      </span>
                      <span className={styles.seatBadge}>{activeDiff.stars}</span>
                    </div>
                    <span className={styles.seatTag}>{bot.name}</span>
                  </div>
                );
              }

              if (mode === "online") {
                const seed = ONLINE_SEAT_SEEDS[idx % ONLINE_SEAT_SEEDS.length];
                return (
                  <div
                    key={`online-${slot}`}
                    className={`${styles.seatAnchor} ${seatPosClass}`}
                    style={{ "--seat-i": idx } as CSSProperties}
                  >
                    <div className={styles.opponentCardFan} aria-hidden="true">
                      <span className={styles.miniBackCard} />
                      <span className={styles.miniBackCard} />
                      <span className={styles.miniBackCard} />
                    </div>
                    <div className={`${styles.seatPortrait} ${styles.seatRadar}`}>
                      <span className={styles.radarPulse} aria-hidden="true" />
                      <span className={styles.seatRing}>
                        <AvatarIllustration seed={seed} size={40} online />
                      </span>
                      <span className={styles.seatBadge}>#{idx + 1}</span>
                    </div>
                    <span className={styles.seatTag}>Adversaire</span>
                  </div>
                );
              }

              /* Mode Entre amis : siège invité réel ou bouton + Inviter cliquable */
              const friend = invitedProfiles[idx];
              return (
                <button
                  key={`friend-${slot}`}
                  data-nj-skin="none"
                  type="button"
                  className={`${styles.seatAnchor} ${styles.seatBtn} ${seatPosClass}`}
                  style={{ "--seat-i": idx } as CSSProperties}
                  onClick={() => (isGuest ? setAuthModalOpen(true) : setInviteModalOpen(true))}
                  aria-label={friend ? `Invité ${friend.name}, modifier les invités` : "Inviter un ami à cette place"}
                >
                  <div className={styles.opponentCardFan} aria-hidden="true">
                    <span className={styles.miniBackCard} />
                    <span className={styles.miniBackCard} />
                    <span className={styles.miniBackCard} />
                  </div>
                  {friend ? (
                    <>
                      <div className={styles.seatPortrait}>
                        <span className={styles.seatRing}>
                          <AvatarIllustration seed={friend.emoji} size={40} online={friend.online} />
                        </span>
                        <span className={styles.seatBadge}>✓</span>
                      </div>
                      <span className={styles.seatTag}>{friend.name}</span>
                    </>
                  ) : (
                    <>
                      <div className={styles.seatInviteOrb}>
                        <span>+</span>
                      </div>
                      <span className={styles.seatTag}>Inviter</span>
                    </>
                  )}
                </button>
              );
            })}

            {/* Tapis ovale 3D acajou & émeraude avec cartes distribuées + sabot + pot */}
            <div className={styles.tableOvalOuter}>
              <span className={`${styles.rivet} ${styles.rivetTL}`} aria-hidden="true" />
              <span className={`${styles.rivet} ${styles.rivetTR}`} aria-hidden="true" />
              <span className={`${styles.rivet} ${styles.rivetBL}`} aria-hidden="true" />
              <span className={`${styles.rivet} ${styles.rivetBR}`} aria-hidden="true" />

              <div className={styles.tableOvalFelt}>
                <span className={styles.feltStitch} aria-hidden="true" />
                <span className={styles.feltLightSweep} aria-hidden="true" />

                {/* Sabot / Pioche 3D cliquable + jeton Dealer à gauche */}
                <button
                  data-nj-skin="none"
                  data-sound="off"
                  type="button"
                  className={styles.deckStack}
                  onClick={handleRedealPreview}
                  title="Redistribuer l'aperçu du pli"
                  aria-label="Redistribuer les 4 cartes d'aperçu sur le tapis"
                >
                  <span className={styles.deckLayer3} aria-hidden="true" />
                  <span className={styles.deckLayer2} aria-hidden="true" />
                  <span className={styles.deckLayer1} aria-hidden="true" />
                  <span className={styles.dealerButton} aria-hidden="true">D</span>
                </button>

                {/* Éventail central de 4 vraies cartes Njambo posées en pli sur le tapis */}
                <div key={`${mode}-${dealCycle}`} className={styles.centerTrickFan} aria-hidden="true">
                  <div className={`${styles.trickCardSlot} ${styles.trickFarLeft}${dealCycle > 0 ? ` ${styles.trickDealIn}` : ""}`} style={{ "--deal-delay": "0ms" } as CSSProperties}>
                    <PlayCard card={trickCards[0]} w={42} rot={-20} />
                  </div>
                  <div className={`${styles.trickCardSlot} ${styles.trickMidLeft}${dealCycle > 0 ? ` ${styles.trickDealIn}` : ""}`} style={{ "--deal-delay": "55ms" } as CSSProperties}>
                    <PlayCard card={trickCards[1]} w={46} rot={-6} lift={-6} glow />
                  </div>
                  <div className={`${styles.trickCardSlot} ${styles.trickMidRight}${dealCycle > 0 ? ` ${styles.trickDealIn}` : ""}`} style={{ "--deal-delay": "110ms" } as CSSProperties}>
                    <PlayCard card={trickCards[2]} w={44} rot={8} lift={-2} />
                  </div>
                  <div className={`${styles.trickCardSlot} ${styles.trickFarRight}${dealCycle > 0 ? ` ${styles.trickDealIn}` : ""}`} style={{ "--deal-delay": "165ms" } as CSSProperties}>
                    <PlayCard card={trickCards[3]} w={42} rot={22} lift={2} />
                  </div>
                </div>

                {/* Médaillon central du Pot (pièces qui croissent avec la mise + compteur roulant) */}
                <div ref={potPlaqueRef} className={styles.potPlaque}>
                  <span className={styles.potCoins} aria-hidden="true">
                    {Array.from({ length: stakeArt.count }, (_, idx) => (
                      <Image key={idx} src={stakeArt.src} alt="" width={28} height={28} />
                    ))}
                  </span>
                  <div className={styles.potText}>
                    <small>{botTraining ? "Mode invité" : `Gain vainqueur · ×2 (${(pot * 2).toLocaleString("fr-FR")})`}</small>
                    <strong>
                      {botTraining ? "Entraînement" : <AnimatedPotValue value={pot} enabled={motionProfile.enabled} />}
                    </strong>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Bord Sud : Ton siège + ta mini-main de cartes + tes 3 cartes Pouvoir en éventail */}
          <div className={styles.southBar}>
            <div className={styles.yourSeatCluster}>
              {showMiniHand && (
                <div className={styles.yourMiniHand} aria-hidden="true">
                  {PLAYER_HAND_PREVIEW.map((card, i) => (
                    <span key={card.id} className={styles[`handCard_${i}`]}>
                      <PlayCard card={card} w={30} />
                    </span>
                  ))}
                </div>
              )}
              <div className={styles.yourSeatPlaque}>
                <span className={styles.yourAvatarRing}>
                  <AvatarIllustration seed={playerEmoji} size={36} online />
                </span>
                <div className={styles.yourSeatMeta}>
                  <strong>{playerName}</strong>
                  <small>
                    {botTraining
                      ? "Gratuit · Sans énergie"
                      : `${requiredEnergy} énergie / table`}
                  </small>
                </div>
              </div>
            </div>

            {/* 3 cartes Pouvoir équipées façon éventail collectible cliquable */}
            <button
              data-nj-skin="none"
              type="button"
              className={styles.powerHandDock}
              data-academy-anchor="deck-fan"
              onClick={() => navigateTo("power_collection")}
              aria-label={`Cartes pouvoir équipées : ${equippedPowers.length} sur ${powerLimit}. Ouvrir mon deck`}
            >
              <div className={styles.powerMiniFan} aria-hidden="true">
                {Array.from({ length: Math.min(3, powerLimit) }, (_, slotIdx) => {
                  const id = equippedPowers[slotIdx];
                  const def = id ? POWER_CARDS_BY_ID[id] : null;
                  const pal = def ? CATEGORY_MOTIF_PALETTE[def.category] : null;
                  return (
                    <span
                      key={slotIdx}
                      className={`${styles.powerMiniCard} ${styles[`powerSlot_${slotIdx}`]}${def ? ` ${styles.powerFilled}` : ""}`}
                      style={
                        pal
                          ? ({
                              "--c-primary": pal.primary,
                              "--c-secondary": pal.secondary,
                              "--c-glow": pal.glow,
                              "--c-top": pal.clothTop,
                              "--c-bot": pal.clothBot,
                            } as CSSProperties)
                          : undefined
                      }
                    >
                      {def ? (
                        <>
                          <span className={styles.powerMiniArtMask}>
                            <Image src={def.art} powerArtSize="small" alt="" fill sizes="46px" className={styles.powerMiniImg} />
                          </span>
                          <PowerCardFrame
                            category={def.category}
                            rarity={def.rarity}
                            art={def.art}
                            cardBorder={def.border}
                            cardParticles={def.borderParticles}
                            className={styles.powerMiniMotif}
                            compact
                            disableParticles
                          />
                        </>
                      ) : (
                        <span className={styles.powerPlus}>+</span>
                      )}
                    </span>
                  );
                })}
              </div>
              <div className={styles.powerDockCopy}>
                <small>Deck</small>
                <strong>{equippedPowers.length}/{powerLimit}</strong>
              </div>
            </button>
          </div>
        </section>

        {/* ─── CONSOLE D'ÉLÉMENTS TACTILES (IDENTIQUE SUR LES 3 MODES, SEUL LE BLOC MODE CHANGE) ─── */}
        <section className={styles.consolePane} aria-label="Configuration de la partie">
          {/* ÉLÉMENT 1 : FORMAT DE TABLE (schémas de table ovale miniatures) */}
          <div className={styles.elementBlock}>
            <div className={styles.elementHead}>
              <span className={styles.elementTitle}>Format de table</span>
              <span className={styles.elementHint}>{seats} places autour du tapis</span>
            </div>

            <div className={styles.tableDiagramRow} role="radiogroup" aria-label="Nombre de joueurs">
              {TABLE_SIZES.map((opt) => {
                const active = seats === opt.seats;
                return (
                  <button
                    key={opt.seats}
                    data-nj-skin="none"
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`${styles.tableShapeBtn}${active ? ` ${styles.tableShapeActive}` : ""}`}
                    onClick={() => handleSeatsChange(opt.seats)}
                  >
                    <span className={`${styles.miniOvalIcon} ${styles[`dots_${opt.seats}`]}`} aria-hidden="true">
                      <span className={styles.dotS} style={{ "--dot-delay": "0s" } as CSSProperties} />
                      {opt.seats === 2 && <span className={styles.dotN} style={{ "--dot-delay": "0.9s" } as CSSProperties} />}
                      {opt.seats === 3 && (
                        <>
                          <span className={styles.dotNW} style={{ "--dot-delay": "0.7s" } as CSSProperties} />
                          <span className={styles.dotNE} style={{ "--dot-delay": "1.4s" } as CSSProperties} />
                        </>
                      )}
                      {opt.seats === 4 && (
                        <>
                          <span className={styles.dotN} style={{ "--dot-delay": "1.1s" } as CSSProperties} />
                          <span className={styles.dotW} style={{ "--dot-delay": "0.55s" } as CSSProperties} />
                          <span className={styles.dotE} style={{ "--dot-delay": "1.65s" } as CSSProperties} />
                        </>
                      )}
                    </span>
                    <span className={styles.tableShapeText}>
                      <strong>{opt.label}</strong>
                      <small>{opt.tag}</small>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* ÉLÉMENT 2 : JETONS DE MISE CIRCULAIRES (POKER CHIPS) */}
          <div className={styles.elementBlock}>
            <div className={styles.elementHead}>
              <span className={styles.elementTitle}>
                {botTraining ? "Mode d’entraînement" : "Jetons de mise"}
              </span>
              {/* Règles de la partie en rappel discret : le pot est déjà affiché sur le tapis */}
              <span
                className={`${styles.elementHint} ${styles.ruleHint}`}
                title={`${matchCount} manche${matchCount > 1 ? "s" : ""} · ${cfg.turnSeconds} s par tour${botTraining ? "" : " · mise pour toute la table"}`}
              >
                {matchCount} manche{matchCount > 1 ? "s" : ""} · {cfg.turnSeconds} s/tour
              </span>
            </div>

            {botTraining ? (
              <div className={styles.guestFreePlaque} role="status">
                <span className={styles.guestFreeIcon}>
                  <NjamboIcon name="sparkle" tone="gold" size={20} />
                </span>
                <div className={styles.guestFreeCopy}>
                  <strong>Partie libre sans mise</strong>
                  <small>Aucune énergie ni Nkap consommés en mode invité.</small>
                </div>
                <button
                  data-nj-skin="none"
                  type="button"
                  className={styles.inlineSignInBtn}
                  onClick={() => setAuthModalOpen(true)}
                >
                  Connexion
                </button>
              </div>
            ) : (
              <div className={styles.pokerChipTray} role="radiogroup" aria-label="Mise par table">
                {cfg.stakes.map((stake, idx) => {
                  const active = mise === stake;
                  const short = !isGuest && nkap < stake;
                  const chipArt = STAKE_ART[Math.min(idx, STAKE_ART.length - 1)];
                  const tierClass = idx === 0 ? styles.coinTier0 : idx === 1 ? styles.coinTier1 : styles.coinTier2;
                  return (
                    <button
                      key={stake}
                      data-nj-skin="none"
                      data-sound="off"
                      type="button"
                      role="radio"
                      aria-checked={active}
                      aria-label={`Mise de ${NKAP(stake)}${short ? ", solde insuffisant" : ""}`}
                      className={`${styles.casinoChip} ${tierClass}${active ? ` ${styles.casinoChipActive}` : ""}${short ? ` ${styles.casinoChipShort}` : ""}`}
                      style={{
                        "--chip-float-delay": `${idx * 0.7}s`,
                        "--chip-sheen-delay": `${idx * 0.65}s`,
                      } as CSSProperties}
                      onClick={(e) => handleStakeSelect(stake, idx, e.currentTarget)}
                    >
                      <span className={styles.chipInnerRing} aria-hidden="true" />
                      <span className={styles.chipSheenMask} aria-hidden="true" />
                      {active && motionMode === "full" && loopsReady && (
                        <>
                          <span className={`${styles.chipSpark} ${styles.chipSparkA}`} aria-hidden="true" />
                          <span className={`${styles.chipSpark} ${styles.chipSparkB}`} aria-hidden="true" />
                          <span className={`${styles.chipSpark} ${styles.chipSparkC}`} aria-hidden="true" />
                        </>
                      )}
                      <span className={styles.chipCoinArt} aria-hidden="true">
                        {Array.from({ length: chipArt.count }, (_, c) => (
                          <Image key={c} src={chipArt.src} alt="" width={22} height={22} />
                        ))}
                      </span>
                      <strong className={styles.chipValue}>{stake.toLocaleString("fr-FR")}</strong>
                      <small className={styles.chipUnit}>Nkap</small>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* ÉLÉMENT 3 : ZONE SPÉCIFIQUE AU MODE (SEULE ZONE QUI CHANGE !) */}
          <div className={styles.modeDynamicSlot}>
            {/* ── OPTION MODE SOLO IA : BLASONS DE DIFFICULTÉ ── */}
            {mode === "bot" && (
              <div className={styles.elementBlock}>
                <div className={styles.elementHead}>
                  <span className={styles.elementTitle}>Niveau des adversaires</span>
                  <span className={styles.elementHint}>{activeDiff.stars} {activeDiff.label}</span>
                </div>
                <div className={styles.crestRow} role="radiogroup" aria-label="Difficulté des IA">
                  {DIFFICULTIES.map((entry) => {
                    const active = difficulty === entry.key;
                    return (
                      <button
                        key={entry.key}
                        data-nj-skin="none"
                        data-sound="off"
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`${styles.diffCrest} ${styles[entry.crestClass]}${active ? ` ${styles.diffCrestActive}` : ""}`}
                        onClick={() => handleDifficultySelect(entry.key)}
                      >
                        <span className={styles.crestStars} aria-hidden="true">
                          {Array.from({ length: entry.starCount }, (_, sIdx) => (
                            <span key={sIdx} style={{ "--star-delay": `${sIdx * 0.28}s` } as CSSProperties}>★</span>
                          ))}
                        </span>
                        <strong>{entry.label}</strong>
                        <small>{entry.sub}</small>
                      </button>
                    );
                  })}
                </div>
                <p className={styles.diffFlavorNote}>{activeDiff.flavor}</p>
              </div>
            )}

            {/* ── OPTION MODE EN LIGNE : SALLES PUBLIQUES EN DIRECT ── */}
            {mode === "online" && (
              <div className={styles.elementBlock}>
                <div className={styles.elementHead}>
                  <span className={styles.elementTitle}>Salles publiques</span>
                  <div className={styles.onlineHeadRight}>
                    <span className={styles.countBadge}>{publicRooms.length}</span>
                    {!isGuest && (
                      <button
                        ref={refreshBtnRef}
                        data-nj-skin="none"
                        type="button"
                        className={styles.refreshMiniBtn}
                        onClick={handleRefreshRooms}
                        aria-label="Actualiser les salles publiques"
                      >
                        ↻
                      </button>
                    )}
                  </div>
                </div>

                {isGuest ? (
                  <div className={styles.guestLockCard}>
                    <span className={styles.guestLockIcon}>
                      <NjamboIcon name="online" tone="teal" size={22} />
                    </span>
                    <div className={styles.guestLockCopy}>
                      <strong>Connecte-toi pour le Classé</strong>
                      <small>Affronte le quartier, gagne des Nkap et grimpe au classement.</small>
                    </div>
                  </div>
                ) : publicRooms.length === 0 ? (
                  <div className={styles.emptyRoomsPlaque}>
                    <NjamboIcon name="online" tone="teal" size={18} />
                    <span>
                      {roomsSearched
                        ? "Aucune table ouverte pour l’instant — crée la première !"
                        : "Recherche des tables en cours…"}
                    </span>
                  </div>
                ) : (
                  <div className={styles.roomsTicketStrip} role="group" aria-label="Salles publiques disponibles">
                    {publicRooms.map((room) => (
                      <button
                        key={room.id}
                        data-nj-skin="none"
                        type="button"
                        disabled={busy || !canLaunchOnline || room.stake > nkap}
                        className={styles.roomTicketBtn}
                        onClick={() => { void handleOnlineJoinRoom(room.id); }}
                      >
                        <span className={styles.ticketCode}>{room.code}</span>
                        <span className={styles.ticketMeta}>
                          <strong>{room.stake}</strong> · {room.players.length}/{room.maxPlayers}J
                        </span>
                        <span className={styles.ticketGo}>Rejoindre →</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ── OPTION MODE ENTRE AMIS : TICKET CODE + INVITER ── */}
            {mode === "friends" && (
              <div className={styles.elementBlock}>
                <div className={styles.elementHead}>
                  <span className={styles.elementTitle}>Code &amp; Invités</span>
                  {!isGuest && (
                    <button
                      data-nj-skin="none"
                      type="button"
                      className={styles.inviteOpenBtn}
                      onClick={() => setInviteModalOpen(true)}
                    >
                      + Inviter ({selectedFriends.size}/{opponentCount})
                    </button>
                  )}
                </div>

                {isGuest ? (
                  <div className={`${styles.guestLockCard} ${styles.guestLockPink}`}>
                    <span className={styles.guestLockIcon}>
                      <NjamboIcon name="friends" tone="pink" size={22} />
                    </span>
                    <div className={styles.guestLockCopy}>
                      <strong>Connecte-toi pour inviter tes amis</strong>
                      <small>Crée une salle privée ou rejoins une table avec un code secret.</small>
                    </div>
                  </div>
                ) : (
                  <form
                    className={styles.vipTicketForm}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleFriendsJoinCode();
                    }}
                  >
                    <span className={styles.vipTicketIcon} aria-hidden="true">
                      <NjamboIcon name="code" tone="gold" size={18} />
                    </span>
                    <input
                      value={joinCode}
                      onChange={(e) => {
                        setJoinCode(e.target.value.toUpperCase());
                        clearError();
                      }}
                      placeholder="CODE (EX. NJAM7K2)"
                      maxLength={7}
                      autoComplete="off"
                      aria-label="Rejoindre avec un code de salle"
                      className={styles.vipCodeInput}
                    />
                    <button
                      data-nj-skin="none"
                      type="submit"
                      disabled={busy || joinCode.trim().length < 4}
                      className={styles.vipJoinStamp}
                    >
                      {busy ? "…" : "Entrer"}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>

          {/* ALERTES ÉVENTUELLES */}
          {(roomError || (!isGuest && (!enoughNkap || !enoughEnergy))) && (
            <div className={styles.alertRibbon} role="alert">
              {roomError
                ? roomError
                : !enoughNkap
                ? "Nkap insuffisants pour cette mise."
                : `Il faut ${requiredEnergy} énergie pour lancer cette manche.`}
            </div>
          )}

          {/* ÉLÉMENT 4 : BOUTON(S) 3D DE LANCEMENT */}
          <div className={styles.launchZone}>
            {mode === "bot" && (
              <button
                data-nj-skin="none"
                type="button"
                disabled={!canLaunchBot}
                className={`${styles.heroCta} ${styles.ctaGold}`}
                onClick={handleBotLaunch}
              >
                <span className={styles.ctaSheen} aria-hidden="true" />
                <span className={styles.ctaIcon} aria-hidden="true">
                  <NjamboIcon name="play" tone="gold" size={24} />
                </span>
                <span className={styles.ctaCopy}>
                  <strong>À LA TABLE</strong>
                  <small>
                    {botTraining
                      ? `Entraînement · ${opponentCount} IA (${activeDiff.label})`
                      : `Miser ${mise.toLocaleString("fr-FR")} Nkap · ${opponentCount} IA · −${requiredEnergy} ⚡`}
                  </small>
                </span>
                <span className={styles.ctaArrow} aria-hidden="true">→</span>
              </button>
            )}

            {mode === "online" && (
              isGuest ? (
                <button
                  data-nj-skin="none"
                  type="button"
                  className={`${styles.heroCta} ${styles.ctaTeal}`}
                  onClick={() => setAuthModalOpen(true)}
                >
                  <span className={styles.ctaSheen} aria-hidden="true" />
                  <span className={styles.ctaIcon} aria-hidden="true">
                    <NjamboIcon name="profile" tone="teal" size={24} />
                  </span>
                  <span className={styles.ctaCopy}>
                    <strong>SE CONNECTER</strong>
                    <small>Débloquer les tables classées en ligne</small>
                  </span>
                  <span className={styles.ctaArrow} aria-hidden="true">→</span>
                </button>
              ) : (
                <div className={styles.dualCtaRow} aria-busy={busy}>
                  <button
                    data-nj-skin="none"
                    type="button"
                    disabled={!canLaunchOnline}
                    className={`${styles.heroCta} ${styles.ctaTeal} ${styles.dualPrimary}`}
                    onClick={() => { void handleOnlineAutoMatch(); }}
                  >
                    <span className={styles.ctaSheen} aria-hidden="true" />
                    <span className={styles.ctaCopy}>
                      <strong>{busy ? "…" : "PARTIE RAPIDE"}</strong>
                      <small>{mise.toLocaleString("fr-FR")} Nkap · −{requiredEnergy} ⚡</small>
                    </span>
                    <span className={styles.ctaArrow} aria-hidden="true">→</span>
                  </button>
                  <button
                    data-nj-skin="none"
                    type="button"
                    disabled={!canLaunchOnline}
                    className={`${styles.heroCta} ${styles.ctaGold} ${styles.dualSecondary}`}
                    onClick={() => { void handleOnlineCreate(); }}
                  >
                    <span className={styles.ctaCopy}>
                      <strong>{busy ? "…" : "CRÉER"}</strong>
                      <small>Table {seats}J</small>
                    </span>
                  </button>
                </div>
              )
            )}

            {mode === "friends" && (
              isGuest ? (
                <button
                  data-nj-skin="none"
                  type="button"
                  className={`${styles.heroCta} ${styles.ctaPink}`}
                  onClick={() => setAuthModalOpen(true)}
                >
                  <span className={styles.ctaSheen} aria-hidden="true" />
                  <span className={styles.ctaIcon} aria-hidden="true">
                    <NjamboIcon name="friends" tone="pink" size={24} />
                  </span>
                  <span className={styles.ctaCopy}>
                    <strong>SE CONNECTER</strong>
                    <small>Débloquer les tables privées entre amis</small>
                  </span>
                  <span className={styles.ctaArrow} aria-hidden="true">→</span>
                </button>
              ) : (
                <button
                  data-nj-skin="none"
                  type="button"
                  disabled={!canLaunchFriends}
                  className={`${styles.heroCta} ${styles.ctaPink}`}
                  onClick={() => { void handleFriendsCreate(); }}
                >
                  <span className={styles.ctaSheen} aria-hidden="true" />
                  <span className={styles.ctaIcon} aria-hidden="true">
                    <NjamboIcon name="friends" tone="pink" size={24} />
                  </span>
                  <span className={styles.ctaCopy}>
                    <strong>{busy ? "OUVERTURE…" : "OUVRIR LA TABLE"}</strong>
                    <small>
                      {selectedFriends.size > 0
                        ? `${selectedFriends.size} ami${selectedFriends.size > 1 ? "s" : ""} sélectionné${selectedFriends.size > 1 ? "s" : ""} · ${mise} Nkap · −${requiredEnergy} ⚡`
                        : `Créer un code privé · ${seats} places · −${requiredEnergy} ⚡`}
                    </small>
                  </span>
                  <span className={styles.ctaArrow} aria-hidden="true">→</span>
                </button>
              )
            )}
          </div>
        </section>
      </div>

      {/* ═══ MODALE CONNEXION (pour débloquer En ligne / Amis sans quitter la table) ═══ */}
      <GameModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        kicker="Compte Njambo"
        title={mode === "online" ? "Rejoindre le Classé" : mode === "friends" ? "Table privée entre amis" : "Sauvegarder ton compte"}
        tone={mode === "friends" ? "pink" : mode === "online" ? "teal" : "gold"}
      >
        <AuthGate tone={mode === "friends" ? "pink" : mode === "online" ? "teal" : "gold"} accountBar="none">
          <div className={styles.authDoneNote}>Compte connecté ! Tu peux lancer la table.</div>
        </AuthGate>
      </GameModal>

      {/* ═══ MODALE SÉLECTION D'AMIS À INVITER ═══ */}
      <GameModal
        open={inviteModalOpen}
        onClose={() => setInviteModalOpen(false)}
        kicker={`Table privée · ${selectedFriends.size}/${opponentCount} places`}
        title="Inviter autour de la table"
        tone="pink"
        footer={
          <button
            data-nj-skin="none"
            type="button"
            className={styles.modalConfirmBtn}
            onClick={() => setInviteModalOpen(false)}
          >
            Valider ({selectedFriends.size} invité{selectedFriends.size > 1 ? "s" : ""})
          </button>
        }
      >
        <div className={styles.inviteList}>
          {loadingPlayers && <div className={styles.inviteEmpty}>Chargement des joueurs en ligne…</div>}
          {!loadingPlayers && onlinePlayers.length === 0 && (
            <div className={styles.inviteEmpty}>
              Aucun autre joueur connecté pour le moment. Tu peux ouvrir la table et partager son code secret !
            </div>
          )}
          {onlinePlayers.map((player) => {
            const checked = selectedFriends.has(player.uid);
            return (
              <button
                key={player.uid}
                data-nj-skin="none"
                type="button"
                disabled={!player.online}
                className={`${styles.inviteRow}${checked ? ` ${styles.inviteRowSelected}` : ""}`}
                onClick={() => toggleFriend(player.uid, player.online)}
              >
                <AvatarIllustration seed={player.emoji} size={38} online={player.online} />
                <div className={styles.inviteCopy}>
                  <strong>{player.name}</strong>
                  <small>{player.online ? "En ligne" : "Hors ligne"}</small>
                </div>
                <span className={`${styles.inviteCheck}${checked ? ` ${styles.inviteCheckOn}` : ""}`}>
                  {checked ? "✓" : "+"}
                </span>
              </button>
            );
          })}
        </div>
      </GameModal>
    </GameShell>
  );
}
