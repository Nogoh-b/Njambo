"use client";

/* Accès commun aux mini-jeux : état du jour (parties gratuites / restantes),
   capacité à payer, et appels serveur. Le serveur reste seul juge : ces
   valeurs ne servent qu'à l'affichage. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEconomy } from "@/contexts/EconomyContext";
import { useAuth } from "@/hooks/useAuth";
import {
  MINI_GAMES_BY_ID,
  doualaDayKey,
  freePlaysLeft,
  playsLeft,
  type HiLoGuess,
  type InstantScript,
  type MiniGameCost,
  type MiniGameId,
  type MiniGameSession,
  type Reward,
} from "@/domain";
import { sysAsset } from "@/lib/assetPack";

export interface InstantResult {
  reward: Reward;
  script: InstantScript;
  free: boolean;
}

export function costLabel(cost: MiniGameCost): string {
  if (cost.type === "nkap") return `${cost.amount} Nkap`;
  if (cost.type === "cauris") return `${cost.amount} cauris`;
  if (cost.type === "ticket") return `${cost.amount} ticket Bronze`;
  return "Gratuit";
}

export function costIcon(cost: MiniGameCost): string | null {
  if (cost.type === "nkap") return sysAsset("/assets/njambo/economy/nkap-stack-64.webp");
  if (cost.type === "cauris") return sysAsset("/assets/njambo/economy/cauris-pouch-64.webp");
  if (cost.type === "ticket") return sysAsset("/assets/njambo/tickets/ticket-bronze-64.webp");
  return null;
}

/** Messages lisibles pour les refus du serveur. */
export function miniGameError(cause: unknown): string {
  const reason = cause instanceof Error ? cause.message : String(cause ?? "");
  if (/INSUFFICIENT_TICKETS/.test(reason)) return "Il te faut un ticket Bronze pour gratter.";
  if (/INSUFFICIENT_CAURIS/.test(reason)) return "Pas assez de cauris pour cette partie.";
  if (/INSUFFICIENT_NKAP/.test(reason)) return "Pas assez de Nkap pour cette partie.";
  if (/MINIGAME_DAILY_LIMIT/.test(reason)) return "Tu as joué toutes tes parties du jour. Reviens demain !";
  if (/SPENDING_BLOCKED/.test(reason)) return "Les dépenses sont bloquées sur ton compte.";
  if (/SESSION_IN_PROGRESS/.test(reason)) return "Termine d’abord ta partie de Plus haut ou plus bas.";
  if (/NO_SPIN_AVAILABLE/.test(reason)) return "Plus de lancer offert : tourne avec tes cauris.";
  if (/NO_ACTIVE_SESSION/.test(reason)) return "Cette partie est déjà terminée. Relance-en une nouvelle.";
  if (/AUTH_REQUIRED/.test(reason)) return "Connecte-toi pour jouer.";
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(reason)) return "Pas de connexion au serveur. Vérifie ton réseau et réessaie.";
  return "La partie n’a pas pu démarrer. Réessaie dans un instant.";
}

export function useMiniGames() {
  const { user } = useAuth();
  const { economy, inventory, command } = useEconomy();
  const guest = !user || user.isAnonymous === true;
  const day = doualaDayKey();

  const status = useCallback((id: MiniGameId) => {
    const game = MINI_GAMES_BY_ID[id];
    const free = freePlaysLeft(economy?.minigames, id, day);
    const left = playsLeft(economy?.minigames, id, day);
    const cost = game.cost;
    const affordable = free > 0 || (
      cost.type === "nkap" ? (economy?.nkap ?? 0) >= cost.amount
        : cost.type === "cauris" ? (economy?.cauris ?? 0) >= cost.amount
        : cost.type === "ticket" ? Number(inventory.tickets?.[cost.tier] ?? 0) >= cost.amount
        : false
    );
    /** Raison, connue d'avance, pour laquelle une partie serait refusée (null : on peut jouer). */
    const blocked = !economy
      ? null
      : left < 1
        ? "Reviens demain"
        : free < 1 && economy.spendingBlocked
          ? "Dépenses bloquées"
          : !affordable
            ? `Il te faut ${costLabel(cost)}`
            : null;
    return { game, free, left, blocked, affordable: affordable && left > 0 && !economy?.spendingBlocked };
  }, [day, economy, inventory.tickets]);

  const api = useMemo(() => ({
    play: (gameId: MiniGameId, choice?: number) =>
      command<InstantResult>("playMiniGame", { gameId, ...(choice !== undefined ? { choice } : {}) }),
    /** Lancer offert de la roue (7 connexions = 1 lancer). */
    spinLoyalty: () => command<{ reward: Reward }>("spinLoyaltyWheel"),
    startHiLo: () => command<{ session: MiniGameSession; resumed: boolean }>("startHiLo"),
    guessHiLo: (sessionId: string, guess: HiLoGuess) =>
      command<{ next: number; won: boolean; wins: number; multiplier: number; finished: boolean; reward: Reward | null }>("guessHiLo", { sessionId, guess }),
    cashOutHiLo: (sessionId: string) => command<{ reward: Reward; wins: number }>("cashOutHiLo", { sessionId }),
    startSkill: (gameId: MiniGameId) => command<{ session: MiniGameSession }>("startSkillGame", { gameId }),
    finishSkill: (sessionId: string, score: number, timeLeftMs = 0) =>
      command<{ reward: Reward }>("finishSkillGame", { sessionId, score, timeLeftMs }),
  }), [command]);

  return { guest, economy, inventory, status, api, session: economy?.minigameSession ?? null };
}

/** Contrat commun des composants de jeu. */
export interface MiniGameProps {
  mg: ReturnType<typeof useMiniGames>;
  /** Lot dévoilé (fin de l'animation) : bandeau de gain, portefeuille mis à jour. `note` remplace
   *  la ligne « Ajouté à ton portefeuille » (record battu…). */
  onReward: (reward: Reward, note?: string) => void;
  /** Message d'erreur lisible (refus serveur…). */
  onError: (message: string) => void;
  /** Invité : ouvrir la connexion. */
  onAuth: () => void;
  /** Ouvre « Lots & chances ». */
  onOdds: () => void;
}

/* ═══ Jeux d'adresse : session serveur commune ═══
   La partie est comptée au départ. `finish` envoie le score une seule fois ; quitter
   l'écran en pleine partie envoie le score atteint (`progress`), pour ne pas perdre
   la partie déjà comptée. */

export function useSkillSession(props: MiniGameProps, gameId: MiniGameId) {
  const propsRef = useRef(props);
  propsRef.current = props;
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const sessionRef = useRef<string | null>(null);
  const mounted = useRef(true);
  /** Score courant, tenu à jour par le jeu (servira si l'on quitte en cours de partie). */
  const progress = useRef({ score: 0, timeLeftMs: 0 });

  const start = useCallback(async () => {
    const { mg, onAuth, onError } = propsRef.current;
    if (mg.guest) {
      onAuth();
      return false;
    }
    if (sessionRef.current) return false;
    setBusy(true);
    try {
      const { session } = await mg.api.startSkill(gameId);
      sessionRef.current = session.sessionId;
      progress.current = { score: 0, timeLeftMs: 0 };
      if (mounted.current) {
        setStartedAt(Date.now());
        setSessionId(session.sessionId);
      }
      return true;
    } catch (cause) {
      onError(miniGameError(cause));
      return false;
    } finally {
      if (mounted.current) setBusy(false);
    }
  }, [gameId]);

  const finish = useCallback(async (score: number, timeLeftMs = 0, note?: (reward: Reward) => string | undefined) => {
    const id = sessionRef.current;
    if (!id) return null;
    sessionRef.current = null;
    progress.current = { score, timeLeftMs };
    setFinishing(true);
    try {
      const res = await propsRef.current.mg.api.finishSkill(id, score, timeLeftMs);
      propsRef.current.onReward(res.reward, note?.(res.reward));
      return res.reward;
    } catch (cause) {
      propsRef.current.onError(miniGameError(cause));
      return null;
    } finally {
      if (mounted.current) {
        setSessionId(null);
        setFinishing(false);
      }
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const id = sessionRef.current;
      if (!id) return;
      sessionRef.current = null;
      const { score, timeLeftMs } = progress.current;
      const { mg, onReward } = propsRef.current;
      mg.api.finishSkill(id, score, timeLeftMs)
        .then((res) => onReward(res.reward, "Partie encaissée en quittant le jeu"))
        .catch(() => { /* la session expirera côté serveur */ });
    };
  }, []);

  return { running: sessionId !== null, sessionId, startedAt, busy, finishing, start, finish, progress };
}

/* ═══ Records personnels (sur cet appareil) ═══
   Simple motivation à rejouer : rien n'en dépend côté gains. Un record battu
   déclenche la fanfare et les confettis (note du bandeau qui commence par
   RECORD_PREFIX). */

const RECORD_PREFIX = "Nouveau record";

export function recordNote(detail: string): string {
  return `${RECORD_PREFIX} : ${detail}`;
}

export function isRecordNote(note: string | undefined): boolean {
  return Boolean(note?.startsWith(RECORD_PREFIX));
}

function readRecord(key: string): number | null {
  try {
    const raw = window.localStorage.getItem(key);
    const value = raw === null ? Number.NaN : Number(raw);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

export function useMiniGameRecord(gameId: MiniGameId) {
  const { user } = useAuth();
  const key = `nj-minigame-record:${user?.uid ?? "invite"}:${gameId}`;
  const [best, setBest] = useState<number | null>(null);
  useEffect(() => setBest(readRecord(key)), [key]);
  /** Enregistre un score ; renvoie vrai s'il bat l'ancien record (ou en établit un premier). */
  const submit = useCallback((score: number) => {
    if (!(score > 0)) return false;
    const previous = readRecord(key);
    if (previous !== null && score <= previous) return false;
    try {
      window.localStorage.setItem(key, String(score));
    } catch {
      // Stockage indisponible (navigation privée) : record non conservé.
    }
    setBest(score);
    return true;
  }, [key]);
  return { best, submit };
}
