"use client";

/* ═══════════════ Stores externes de la table (zéro re-rendu TableScreen) ═══════════════
   Isole toutes les fréquences rapides / transitoires hors du state racine de
   TableScreen :
   - TurnTimerStore          : décompte 1 Hz du minuteur
   - SpotlightStore          : surbrillance de tour par siège (zéro re-rendu TableScreen sur tours bots)
   - DragStateStore          : état glisser-déposer de la main locale → dépôt 0
   - TransientAnimationStore : cartes en vol, éclats, bulles de réaction
   - TableOverlayStore       : bannière, pop-up réaction, flash or, teinte pouvoir, annonce ARIA
   - TableSocialStore        : chat, bulles, combo émotes, prompts riposte/parade
   - HypeStore               : jauge d'ambiance 0–100 % avec refroidissement automatique
   - TimerBag                : registre centralisé de setTimeout sans fuites */

import type { Flight } from "@/types/game";
import type { ParryPrompt, RipostePrompt } from "@/components/table/social/EmoteLauncher";
import type { TableChatLogItem, TableSpeechBubble } from "@/components/table/social/TableChat";

export interface CardBurst {
  key: string;
  left: number;
  top: number;
  tone: string;
}

export type ReactionTone = "gold" | "teal" | "pink";

export interface TableReaction {
  key: string;
  label: string;
  detail?: string;
  tone: ReactionTone;
}

export type MomentOverlayType = "roundStart" | "yourTurn" | "dominance" | "win" | "doubleWin";
export type MomentOverlayAsset = "cards" | "mark" | "crown" | "trophy" | "coin";

export interface MomentOverlay {
  key: string;
  type: MomentOverlayType;
  title: string;
  subtitle?: string;
  tone: ReactionTone;
  asset: MomentOverlayAsset;
  /** Durée d'affichage (ms) — la timeline GSAP s'y cale (entrée + maintien + sortie). */
  durationMs?: number;
}

export interface ReactionBubble {
  key: string;
  uiIdx: number;
  emoji: string;
}

export interface TurnSpotlight {
  seatIdx: number | null;
  phase: "idle" | "entering" | "ready" | "exiting";
}

/** Registre centralisé de timers : un seul `clearAll()` garantit zéro fuite entre manches/démontage. */
export class TimerBag {
  private readonly handles = new Set<ReturnType<typeof setTimeout>>();

  set(fn: () => void, ms: number): ReturnType<typeof setTimeout> {
    const handle = setTimeout(() => {
      this.handles.delete(handle);
      fn();
    }, ms);
    this.handles.add(handle);
    return handle;
  }

  clear(handle: ReturnType<typeof setTimeout> | null | undefined): void {
    if (!handle) return;
    clearTimeout(handle);
    this.handles.delete(handle);
  }

  clearAll(): void {
    this.handles.forEach((handle) => clearTimeout(handle));
    this.handles.clear();
  }
}

export class TurnTimerStore {
  private seconds: number;
  private readonly listeners = new Set<() => void>();

  constructor(initialSeconds: number) {
    this.seconds = initialSeconds;
  }

  getSnapshot = () => this.seconds;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  set(seconds: number) {
    if (seconds === this.seconds) return;
    this.seconds = seconds;
    this.listeners.forEach((listener) => listener());
  }
}

/** Surbrillance de tour : seuls les sièges concernés et le projecteur se re-rendent
 *  lorsqu'un bot passe la main à un autre bot (zéro re-rendu de TableScreen). */
export class SpotlightStore {
  private snapshot: TurnSpotlight = { seatIdx: null, phase: "idle" };
  private readonly listeners = new Set<() => void>();

  getSnapshot = () => this.snapshot;

  getActiveSeat = (): number | null =>
    this.snapshot.phase === "entering" || this.snapshot.phase === "ready"
      ? this.snapshot.seatIdx
      : null;

  isSeatActive = (seatIdx: number): boolean => this.getActiveSeat() === seatIdx;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  set(next: TurnSpotlight) {
    if (next.seatIdx === this.snapshot.seatIdx && next.phase === this.snapshot.phase) return;
    this.snapshot = next;
    this.listeners.forEach((listener) => listener());
  }

  update(updater: (current: TurnSpotlight) => TurnSpotlight) {
    this.set(updater(this.snapshot));
  }

  reset() {
    this.set({ seatIdx: null, phase: "idle" });
  }
}

/** État glisser-déposer d'une carte jouable : seul DepositZone du siège 0 s'y abonne. */
export class DragStateStore {
  private dragging = false;
  private readonly listeners = new Set<() => void>();

  getSnapshot = () => this.dragging;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  set = (active: boolean) => {
    if (active === this.dragging) return;
    this.dragging = active;
    this.listeners.forEach((listener) => listener());
  };
}

export interface TransientSnapshot {
  flights: Flight[];
  cardBursts: CardBurst[];
  reactionBubbles: ReactionBubble[];
}

export class TransientAnimationStore {
  private snapshot: TransientSnapshot = { flights: [], cardBursts: [], reactionBubbles: [] };
  private readonly listeners = new Set<() => void>();

  getSnapshot = () => this.snapshot;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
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
    if (
      this.snapshot.flights.length === 0
      && this.snapshot.cardBursts.length === 0
      && this.snapshot.reactionBubbles.length === 0
    ) {
      return;
    }
    this.update({ flights: [], cardBursts: [], reactionBubbles: [] });
  }
}

export class HypeStore {
  private value = 0;
  private decayPerSec = 0;
  private enabled = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly listeners = new Set<() => void>();

  getSnapshot = () => this.value;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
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

export interface TableOverlaySnapshot {
  banner: string;
  tableReaction: TableReaction | null;
  goldFlash: boolean;
  tableAnnouncement: string;
  powerTintColor: string | null;
}

/** Store externe pour les overlays transitoires (bannière, réaction, flash or,
 *  teinte d'ambiance, région live) : évite 4 à 6 re-rendus complets de TableScreen par pli. */
export class TableOverlayStore {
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
    return () => {
      this.listeners.delete(listener);
    };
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

export interface TableSocialSnapshot {
  chatMessages: TableChatLogItem[];
  chatBubbles: TableSpeechBubble[];
  emoteCombo: number;
  ripostePrompt: RipostePrompt | null;
  parryPrompt: ParryPrompt | null;
}

/** Store externe social (chat, bulles, combo, riposte, parade) :
 *  envoyer ou recevoir un message/émoji ne re-rend jamais TableScreen ni les cartes. */
export class TableSocialStore {
  private snapshot: TableSocialSnapshot = {
    chatMessages: [],
    chatBubbles: [],
    emoteCombo: 0,
    ripostePrompt: null,
    parryPrompt: null,
  };
  private readonly listeners = new Set<() => void>();

  getSnapshot = () => this.snapshot;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private patch(next: Partial<TableSocialSnapshot>) {
    this.snapshot = { ...this.snapshot, ...next };
    this.listeners.forEach((listener) => listener());
  }

  setChatMessages = (updater: (prev: TableChatLogItem[]) => TableChatLogItem[]) => {
    this.patch({ chatMessages: updater(this.snapshot.chatMessages) });
  };

  setChatBubbles = (updater: (prev: TableSpeechBubble[]) => TableSpeechBubble[]) => {
    this.patch({ chatBubbles: updater(this.snapshot.chatBubbles) });
  };

  setEmoteCombo = (updater: number | ((prev: number) => number)) => {
    const next = typeof updater === "function" ? updater(this.snapshot.emoteCombo) : updater;
    if (next === this.snapshot.emoteCombo) return;
    this.patch({ emoteCombo: next });
  };

  setRipostePrompt = (prompt: RipostePrompt | null) => {
    if (prompt === this.snapshot.ripostePrompt) return;
    this.patch({ ripostePrompt: prompt });
  };

  setParryPrompt = (prompt: ParryPrompt | null) => {
    if (prompt === this.snapshot.parryPrompt) return;
    this.patch({ parryPrompt: prompt });
  };

  clearPrompts = () => {
    if (!this.snapshot.ripostePrompt && !this.snapshot.parryPrompt && this.snapshot.emoteCombo === 0) return;
    this.patch({ ripostePrompt: null, parryPrompt: null, emoteCombo: 0 });
  };
}
