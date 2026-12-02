"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { onSnapshot, doc } from "@/lib/firestoreClient";
import { db } from "@/lib/firebase";
import { backendCallable } from "@/lib/backendCallable";
import { generateSecureId } from "@/lib/cryptoUtils";
import { useAuth } from "@/hooks/useAuth";
import { resolveEventTheme } from "@/lib/eventTheme";
import { NjamboIcon } from "@/components/ui/Art";
import type { EventMatchmakingInfo } from "@/hooks/useLiveOpsContent";
import styles from "./EventMatchmakingOverlay.module.css";

type RunStatus = "active" | "matchmaking" | "completed" | "eliminated" | "left" | "no_match";

export type EventMatchmakingAbortReason = "cancelled" | "no_match" | "eliminated" | "completed" | "left" | "error";

interface RunDoc {
  versionSnapshot?: { eventId: string; theme?: { accent?: string; label?: string; tone?: string } };
  status: RunStatus;
  currentMatchId?: string | null;
  stageIndex: number;
  matchmaking?: EventMatchmakingInfo | null;
}

interface StartMatchWaitingResponse {
  waiting: true;
  status: "matchmaking";
  runId: string;
  playersFound: number;
  playersRequired: number;
  players?: Array<{ uid: string; name: string; emoji: string }>;
}

interface StartMatchStartedResponse {
  matchId: string;
  match?: {
    participants?: Array<{ uid: string; name: string; emoji: string }>;
  };
}

export interface EventMatchmakingOverlayProps {
  /** runId du run PvP en cours (status: matchmaking). */
  runId: string;
  /** eventId pour le thème visuel. */
  eventId: string;
  /** Titre de l'étape courante (ex: "Le Marché du Mboa"). */
  stageTitle: string;
  /** Nombre de joueurs requis pour cette table. */
  requiredPlayers: number;
  /** Appelé UNIQUEMENT une fois l'interface d'attente complète (tous les joueurs
   *  réunis et matchId créé côté serveur) pour ouvrir ensuite la table. */
  onMatchStart: (matchId: string) => void;
  /** Appelé si le joueur quitte la file ou si le run expire/est annulé/terminé. */
  onAbort: (reason?: EventMatchmakingAbortReason) => void;
  /** Intercepteur du bouton Retour matériel/navigateur. */
  onBackRequestRef?: { current: (() => "stay" | "handled") | null };
}

const COMPLETE_HOLD_MS = 850;

/**
 * Interface d'attente de joueurs affichée AVANT d'entrer dans la table d'un
 * événement PvP. Inscrit le joueur dans la file via `startMatch`, affiche les
 * places se remplir en temps réel (via `event_runs/{runId}.matchmaking`), et
 * n'autorise l'entrée sur la table qu'une fois tous les joueurs réunis.
 */
export function EventMatchmakingOverlay({
  runId,
  eventId,
  stageTitle,
  requiredPlayers,
  onMatchStart,
  onAbort,
  onBackRequestRef,
}: EventMatchmakingOverlayProps) {
  const { user } = useAuth();
  const [status, setStatus] = useState<RunStatus>("matchmaking");
  const [elapsed, setElapsed] = useState(0);
  const [snapshotTheme, setSnapshotTheme] = useState<RunDoc["versionSnapshot"] | null>(null);
  const [queueInfo, setQueueInfo] = useState<EventMatchmakingInfo>(() => ({
    playersFound: 1,
    playersRequired: Math.max(2, requiredPlayers),
    players: user ? [{ uid: user.uid, name: user.name, emoji: user.emoji }] : [],
    complete: false,
  }));
  const [matchedId, setMatchedId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const startedRef = useRef(false);
  const abortedRef = useRef(false);
  const enterTimerRef = useRef<number | null>(null);
  const onMatchStartRef = useRef(onMatchStart);
  onMatchStartRef.current = onMatchStart;
  const onAbortRef = useRef(onAbort);
  onAbortRef.current = onAbort;

  const theme = resolveEventTheme(snapshotTheme ?? eventId);

  const triggerTableEntry = useCallback((matchId: string, players?: Array<{ uid: string; name: string; emoji: string }>) => {
    if (startedRef.current || abortedRef.current) return;
    startedRef.current = true;
    setMatchedId(matchId);
    setErrorText(null);
    setQueueInfo((prev) => {
      const targetReq = Math.max(2, prev.playersRequired || requiredPlayers);
      const nextPlayers = players && players.length > 0 ? players : prev.players;
      return {
        ...prev,
        playersFound: targetReq,
        playersRequired: targetReq,
        players: nextPlayers,
        complete: true,
      };
    });
    if (enterTimerRef.current !== null) window.clearTimeout(enterTimerRef.current);
    enterTimerRef.current = window.setTimeout(() => {
      enterTimerRef.current = null;
      onMatchStartRef.current(matchId);
    }, COMPLETE_HOLD_MS);
  }, [requiredPlayers]);

  const finishAbort = useCallback((reason: EventMatchmakingAbortReason) => {
    if (startedRef.current || abortedRef.current) return;
    abortedRef.current = true;
    if (enterTimerRef.current !== null) {
      window.clearTimeout(enterTimerRef.current);
      enterTimerRef.current = null;
    }
    onAbortRef.current(reason);
  }, []);

  useEffect(() => () => {
    if (enterTimerRef.current !== null) {
      window.clearTimeout(enterTimerRef.current);
      enterTimerRef.current = null;
    }
  }, []);

  // 1. Inscription immédiate dans la file serveur dès l'ouverture de l'interface d'attente.
  useEffect(() => {
    let active = true;
    const call = backendCallable<Record<string, unknown>, StartMatchWaitingResponse | StartMatchStartedResponse>("startMatch");
    void call({
      idempotencyKey: `mm_${runId}_${generateSecureId(16)}`,
      mode: "event",
      stake: 0,
      botCount: 0,
      eventRunId: runId,
    })
      .then((response) => {
        if (!active || startedRef.current || abortedRef.current) return;
        const payload = response.data;
        if ("waiting" in payload && payload.waiting) {
          setQueueInfo((prev) => ({
            playersFound: Math.max(1, payload.playersFound),
            playersRequired: Math.max(2, payload.playersRequired || prev.playersRequired),
            players: payload.players && payload.players.length > 0 ? payload.players : prev.players,
            complete: false,
          }));
          return;
        }
        if ("matchId" in payload && typeof payload.matchId === "string" && payload.matchId) {
          triggerTableEntry(payload.matchId, payload.match?.participants);
        }
      })
      .catch((cause) => {
        if (!active || startedRef.current || abortedRef.current) return;
        const msg = cause instanceof Error && cause.message ? cause.message : "Impossible de rejoindre la file PvP.";
        setErrorText(msg);
      });
    return () => {
      active = false;
    };
  }, [runId, triggerTableEntry]);

  // 2. Suivi temps réel de `event_runs/{runId}` : compteur de joueurs + déclenchement à la complétion.
  useEffect(() => {
    const unsub = onSnapshot(doc(db, "event_runs", runId), (snapshot) => {
      if (!snapshot.exists()) {
        finishAbort("error");
        return;
      }
      const data = snapshot.data() as RunDoc;
      if (data.versionSnapshot?.theme) setSnapshotTheme(data.versionSnapshot);
      setStatus(data.status);
      if (data.matchmaking && typeof data.matchmaking.playersFound === "number") {
        setQueueInfo({
          ...data.matchmaking,
          playersFound: Math.max(1, data.matchmaking.playersFound),
          playersRequired: Math.max(2, data.matchmaking.playersRequired || requiredPlayers),
          players: Array.isArray(data.matchmaking.players) ? data.matchmaking.players : [],
        });
      }
      if (typeof data.currentMatchId === "string" && data.currentMatchId) {
        triggerTableEntry(data.currentMatchId, data.matchmaking?.players);
      } else if (data.status === "no_match" || data.status === "eliminated" || data.status === "left" || data.status === "completed") {
        finishAbort(data.status);
      }
    }, () => {
      // Erreur réseau transitoire : on reste dans la file.
    });
    return unsub;
  }, [runId, requiredPlayers, triggerTableEntry, finishAbort]);

  // Chronomètre d'attente.
  useEffect(() => {
    if (matchedId) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [matchedId]);

  const handleCancel = useCallback(async () => {
    if (cancelling || startedRef.current || matchedId) return;
    setCancelling(true);
    try {
      const cancel = backendCallable<Record<string, unknown>, { cancelled: boolean; matchId?: string }>("cancelEventMatchmaking");
      const res = await cancel({ idempotencyKey: `cancel_mm_${generateSecureId(20)}`, runId });
      if (res.data?.matchId) {
        triggerTableEntry(res.data.matchId);
        return;
      }
      finishAbort("cancelled");
    } catch {
      finishAbort("cancelled");
    } finally {
      setCancelling(false);
    }
  }, [cancelling, finishAbort, matchedId, runId, triggerTableEntry]);

  useEffect(() => {
    if (!onBackRequestRef) return;
    onBackRequestRef.current = () => {
      if (matchedId || startedRef.current) return "stay";
      void handleCancel();
      return "handled";
    };
    return () => {
      onBackRequestRef.current = null;
    };
  }, [handleCancel, matchedId, onBackRequestRef]);

  const effectiveRequired = Math.max(2, queueInfo.playersRequired || requiredPlayers);
  const isComplete = Boolean(matchedId || queueInfo.complete);
  const effectiveFound = isComplete
    ? effectiveRequired
    : Math.max(1, Math.min(effectiveRequired, queueInfo.playersFound || 1));

  // Liste des joueurs présents avec « Toi » en premier.
  const orderedJoined = useMemo(() => {
    const raw = queueInfo.players ?? [];
    const me = raw.find((p) => user?.uid && p.uid === user.uid)
      ?? { uid: user?.uid ?? "self", name: user?.name ?? "Toi", emoji: user?.emoji ?? "🎴" };
    const others = raw.filter((p) => p.uid !== me.uid);
    const merged = [me, ...others];
    while (merged.length < effectiveFound) {
      merged.push({ uid: `peer_${merged.length}`, name: `Joueur ${merged.length + 1}`, emoji: "🎴" });
    }
    return merged.slice(0, effectiveRequired);
  }, [effectiveFound, effectiveRequired, queueInfo.players, user]);

  const missingCount = Math.max(0, effectiveRequired - orderedJoined.length);
  const progressPct = Math.round((effectiveFound / effectiveRequired) * 100);
  const minutes = Math.floor(elapsed / 60);
  const seconds = elapsed % 60;
  const timeLabel = `${minutes}:${seconds.toString().padStart(2, "0")}`;

  return (
    <div
      className={`${styles.overlay}${isComplete ? ` ${styles.overlayComplete}` : ""}`}
      role="dialog"
      aria-label={isComplete ? "Table complète, entrée en cours" : "Interface d'attente de joueurs"}
      aria-modal="true"
    >
      <div className={styles.backdrop} aria-hidden="true" />
      <div className={styles.panel} style={{ "--event-accent": theme.accent, "--event-accent-soft": theme.accentSoft } as CSSProperties}>
        <div className={`${styles.radar}${isComplete ? ` ${styles.radarComplete}` : ""}`} aria-hidden="true">
          <span className={styles.radarCore} />
          {!isComplete && (
            <>
              <span className={styles.radarRing} />
              <span className={`${styles.radarRing} ${styles.radarRing2}`} />
              <span className={`${styles.radarRing} ${styles.radarRing3}`} />
            </>
          )}
          <NjamboIcon name={isComplete ? "check" : "users"} tone={isComplete ? "teal" : "pink"} size={32} />
        </div>

        <p className={styles.kicker}>{theme.label}</p>
        <h2 className={styles.title}>
          {isComplete ? "Table complète !" : "En attente de joueurs"}
        </h2>
        <p className={styles.stage}>{stageTitle}</p>

        {/* Jauge de remplissage de la table */}
        <div className={styles.progressWrap} aria-live="polite">
          <div className={styles.progressHead}>
            <strong>{effectiveFound} / {effectiveRequired} joueurs</strong>
            <span>{isComplete ? "Complet ✓" : `${missingCount} place${missingCount > 1 ? "s" : ""} restante${missingCount > 1 ? "s" : ""}`}</span>
          </div>
          <div className={styles.progressTrack} aria-hidden="true">
            <span className={styles.progressFill} style={{ width: `${progressPct}%` }} />
          </div>
        </div>

        <div className={styles.slots} aria-label={`${effectiveFound} joueurs sur ${effectiveRequired}`}>
          {orderedJoined.map((player, index) => {
            const isSelf = index === 0;
            return (
              <span
                key={player.uid}
                className={`${styles.slot} ${isSelf ? styles.slotYou : styles.slotJoined}`}
              >
                <NjamboIcon name="check" tone="teal" size={16} />
                <span className={styles.slotName}>{isSelf ? "Toi" : player.name}</span>
              </span>
            );
          })}
          {Array.from({ length: missingCount }, (_, index) => (
            <span key={`pending-${index}`} className={`${styles.slot} ${styles.slotPending}`} aria-hidden="true">
              <span className={styles.slotDot} />
            </span>
          ))}
        </div>

        {errorText ? (
          <p className={styles.errorText} role="alert">{errorText}</p>
        ) : (
          <p className={styles.hint}>
            {isComplete ? (
              <>
                Les <strong>{effectiveRequired} joueurs</strong> sont réunis.
                Ouverture de la table en cours…
              </>
            ) : (
              <>
                La table ouvrira dès que les <strong>{effectiveRequired} joueurs</strong> seront présents.
                Ton ticket est réservé.
              </>
            )}
          </p>
        )}

        <div className={styles.meta}>
          <span><NjamboIcon name="hourglass" tone="light" size={16} /> {timeLabel}</span>
          <span className={`${styles.statusPill}${isComplete ? ` ${styles.statusComplete}` : ""}`}>
            {isComplete ? "Table prête" : status === "matchmaking" ? "En attente" : status}
          </span>
        </div>

        {!isComplete && (
          <button
            type="button"
            data-nj-skin="none"
            className={styles.cancelBtn}
            disabled={cancelling}
            onClick={() => void handleCancel()}
          >
            {cancelling ? "Sortie de la file…" : "Retour à l'événement"}
          </button>
        )}
      </div>
    </div>
  );
}
