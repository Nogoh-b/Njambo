"use client";

import Image from "@/components/ui/GameImage";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useSfx } from "@gxe/react";
import { canRevive, normalizeEventVersion, type EventStage, type EventVersion } from "@/domain";
import { TICKET_ART, rewardVisual } from "@/lib/eventRewards";
import { useAuth } from "@/hooks/useAuth";
import { useEconomy } from "@/contexts/EconomyContext";
import { useGame } from "@/contexts/GameContext";
import { useLiveOpsEventsState, usePlayerEventRuns, type PlayerEventRun } from "@/hooks/useLiveOpsContent";
import { useMotionProfile, usePageActive } from "@/lib/motion";
import { EventCountdown } from "@/components/events/EventCountdown";
import { prefetchAssets } from "@/lib/assets/AssetLoader";
import { eventDetailManifest } from "@/lib/assets/manifests";
import { AuthGate } from "@/components/ui/AuthGate";
import { GameModal } from "@/components/ui/GameModal";
import { GameShell } from "@/components/ui/GameShell";
import { NjamboIcon } from "@/components/ui/Art";
import { resolveEventTheme } from "@/lib/eventTheme";
import { eventArt } from "@/lib/eventArt";
import { eventCountdown } from "@/lib/eventCountdown";
import { useEventLeaderboard } from "@/hooks/useEventLeaderboard";
import { EventLeaderboardPanel } from "./EventLeaderboardPanel";
import { EventBossIntro } from "./EventBossIntro";
import { EventChallenges, useEventChallenges } from "./EventChallenges";
import { playGameSound } from "@/lib/audio/audioCatalogStore";
import { LOSE_SOUND, WIN_SOUND } from "@/lib/gxeSfx";
import { eventOutcomeFromMatch } from "@/lib/eventOutcome";
import { EventOutcomeOverlay, resolveEventOutcome, type EventOutcome } from "./EventOutcomeOverlay";
import styles from "./EventDetailScreen.module.css";

const MAP_SPARKS: Array<{ x: string; size: string; dur: string; delay: string; sway: string }> = [
  { x: "12%", size: "3.5px", dur: "7.8s", delay: "-1.1s", sway: "16px" },
  { x: "28%", size: "4.5px", dur: "8.9s", delay: "-4.4s", sway: "-14px" },
  { x: "45%", size: "3px", dur: "7.2s", delay: "-2.3s", sway: "18px" },
  { x: "61%", size: "4px", dur: "9.4s", delay: "-6.2s", sway: "-16px" },
  { x: "76%", size: "3.5px", dur: "8.1s", delay: "-0.8s", sway: "14px" },
  { x: "88%", size: "4.5px", dur: "7.5s", delay: "-3.5s", sway: "-12px" },
];

type StageState = "completed" | "current" | "locked";

const DIFFICULTY_META: Record<
  EventStage["difficulty"],
  { label: string; stars: string; className: string }
> = {
  facile: { label: "Facile", stars: "★", className: "diffEasy" },
  normal: { label: "Normal", stars: "★★", className: "diffNormal" },
  difficile: { label: "Difficile", stars: "★★★", className: "diffHard" },
  elite: { label: "Élite", stars: "★★★★", className: "diffElite" },
};

const DETAIL_DATE_FORMATTER = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  timeZone: "Africa/Douala",
});

function eventDates(event: EventVersion) {
  const start = event.startsAt <= 0 ? "Dès maintenant" : DETAIL_DATE_FORMATTER.format(event.startsAt);
  return `${start} — ${DETAIL_DATE_FORMATTER.format(event.endsAt)}`;
}

function computeStageState(run: PlayerEventRun | undefined, idx: number): StageState {
  if (!run) return idx === 0 ? "current" : "locked";
  if (run.status === "completed") return "completed";
  if (run.status === "eliminated") return idx < run.stageIndex ? "completed" : "locked";
  if (idx < run.stageIndex) return "completed";
  if (idx === run.stageIndex) return "current";
  return "locked";
}

/* ═══ Sentier de mini-tables isolé (mémoïsé) ═══ */
const CampaignTrail = memo(function CampaignTrail({
  event,
  run,
  inspectedIndex,
  freshUnlockIndex,
  cascadeOn,
  onSelectStage,
}: {
  event: EventVersion;
  run: PlayerEventRun | undefined;
  inspectedIndex: number;
  freshUnlockIndex: number | null;
  cascadeOn: boolean;
  onSelectStage: (index: number) => void;
}) {
  const grandWon = run?.status === "completed";
  const grandLost = run?.status === "eliminated";
  const eliminatedStageIdx = grandLost ? Math.min(run.stageIndex, Math.max(0, event.stages.length - 1)) : -1;

  return (
    <div className={styles.trailViewport}>
      <ol className={styles.trailList} aria-label="Étapes du parcours">
        {event.stages.map((stage, idx) => {
          const state = computeStageState(run, idx);
          const eliminatedHere = idx === eliminatedStageIdx;
          const selected = idx === inspectedIndex;
          const diff = DIFFICULTY_META[stage.difficulty];
          const isBoss = Boolean(stage.boss) || idx === event.stages.length - 1;
          const laneClass = idx % 2 === 0 ? styles.laneLeft : styles.laneRight;
          const firstReward = stage.reward[0] ? rewardVisual(stage.reward[0]) : null;

          return (
            <li
              key={stage.id}
              className={`${styles.trailItem} ${laneClass}`}
              style={{ "--enter-delay": cascadeOn ? `${Math.min(idx, 5) * 60}ms` : "0ms" } as CSSProperties}
              aria-current={state === "current" ? "step" : undefined}
            >
              <button
                data-nj-skin="none"
                type="button"
                aria-pressed={selected}
                className={`${styles.tableNodeBtn} ${styles[`state_${state}`]}${eliminatedHere ? ` ${styles.state_eliminated}` : ""}${selected ? ` ${styles.nodeSelected}` : ""}${isBoss ? ` ${styles.nodeBoss}` : ""}${idx === freshUnlockIndex ? ` ${styles.nodeJustUnlocked}` : ""}`}
                onClick={() => onSelectStage(idx)}
                aria-label={`Table ${stage.order} : ${stage.title}, ${diff.label}, ${stage.playerCount} joueurs`}
              >
                {state === "current" && (
                  <span className={styles.currentBeacon} aria-hidden="true" />
                )}

                {state === "current" && (
                  <span className={styles.nextBadge}>
                    {run ? "EN COURS" : "DÉPART"}
                  </span>
                )}

                {eliminatedHere && (
                  <span className={`${styles.nextBadge} ${styles.eliminatedBadge}`}>
                    ÉLIMINÉ
                  </span>
                )}

                <span className={styles.miniTableShell}>
                  <span className={`${styles.miniSeatDot} ${styles.msN}`} aria-hidden="true" />
                  <span className={`${styles.miniSeatDot} ${styles.msS}`} aria-hidden="true" />
                  {stage.playerCount >= 3 && (
                    <span className={`${styles.miniSeatDot} ${styles.msW}`} aria-hidden="true" />
                  )}
                  {stage.playerCount >= 4 && (
                    <span className={`${styles.miniSeatDot} ${styles.msE}`} aria-hidden="true" />
                  )}

                  <span className={styles.miniTableFelt}>
                    <span className={styles.miniFeltCards} aria-hidden="true">
                      <span className={styles.miniCardChip} />
                      <span className={styles.miniCardChip} />
                    </span>
                    <span className={styles.miniStageMedal}>
                      {state === "completed" ? "✓" : eliminatedHere ? "✕" : isBoss ? <NjamboIcon name="crown" tone="gold" size={14} /> : stage.order}
                    </span>
                  </span>
                </span>

                <span className={styles.nodeCaption}>
                  <strong className={styles.nodeTitle}>{stage.title}</strong>
                  <span className={styles.nodeSubRow}>
                    <span className={`${styles.nodeStars} ${styles[diff.className]}`}>
                      {diff.stars}
                    </span>
                    {firstReward && (
                      <span className={`${styles.nodeLoot}${state === "completed" ? ` ${styles.nodeLootWon}` : ""}${eliminatedHere ? ` ${styles.nodeLootLost}` : ""}`}>
                        {state === "completed" ? `✓ ${firstReward.label}` : `+${firstReward.label}`}
                      </span>
                    )}
                  </span>
                </span>
              </button>

              <span
                className={`${styles.goldenWire}${state === "completed" ? ` ${styles.goldenWireLit}` : ""}${freshUnlockIndex !== null && idx === freshUnlockIndex - 1 ? ` ${styles.goldenWireIgnite}` : ""}`}
                aria-hidden="true"
              />
            </li>
          );
        })}

        {/* ── SOMMET DU SENTIER : PIÉDESTAL DU COFFRE GRAND PRIX ── */}
        <li
          className={`${styles.trailItem} ${styles.laneCenter}`}
          style={{ "--enter-delay": cascadeOn ? `${Math.min(event.stages.length, 5) * 60 + 50}ms` : "0ms" } as CSSProperties}
        >
          <div
            className={`${styles.grandPrizePedestal}${grandWon ? ` ${styles.pedestalWon}` : ""}${grandLost ? ` ${styles.pedestalLost}` : ""}`}
            aria-label={grandWon ? "Grand Prix remporté" : grandLost ? "Grand Prix non remporté" : "Coffre du Grand Prix final"}
          >
            <span className={styles.pedestalRays} aria-hidden="true" />
            <span className={styles.pedestalSheen} aria-hidden="true" />
            <span className={styles.pedestalGlow} aria-hidden="true" />
            <span className={`${styles.pedestalCrown}${grandWon ? ` ${styles.pedestalCrownWon}` : ""}${grandLost ? ` ${styles.pedestalCrownLost}` : ""}`}>
              {grandWon
                ? run?.perfect
                  ? "🏆 GRAND PRIX · PARFAIT ✓"
                  : "🏆 GRAND PRIX REMPORTÉ ✓"
                : grandLost
                ? "✕ GRAND PRIX NON REMPORTÉ"
                : "GRAND PRIX"}
            </span>
            <div className={styles.pedestalLootIcons}>
              {event.finalReward.map((reward, rIdx) => {
                const vis = rewardVisual(reward);
                return (
                  <span key={rIdx} className={`${styles.pedestalLootItem}${grandWon ? ` ${styles.pedestalLootWon}` : ""}${grandLost ? ` ${styles.pedestalLootLost}` : ""}`}>
                    <Image src={vis.src} unoptimized={vis.src.startsWith("http")} alt="" width={30} height={30} />
                    <strong>{vis.label}</strong>
                  </span>
                );
              })}
            </div>
          </div>
        </li>
      </ol>
    </div>
  );
});

/* ═══ Inspecteur de l'étape sélectionnée (mémoïsé, glissement CSS pur) ═══ */
const StageInspectorCard = memo(function StageInspectorCard({
  stage,
  totalStages,
  stageStateValue,
  isEliminatedHere = false,
  isPvp,
  hasSeason,
  defaultTurnSeconds,
}: {
  stage: EventStage;
  totalStages: number;
  stageStateValue: StageState;
  isEliminatedHere?: boolean;
  isPvp: boolean;
  hasSeason: boolean;
  defaultTurnSeconds: number;
}) {
  const diff = DIFFICULTY_META[stage.difficulty];
  const prizeWon = stageStateValue === "completed";

  return (
    <article className={styles.inspectorCard}>
      <div key={stage.id} className={styles.inspectorInner}>
        <div className={styles.inspectorTop}>
          <span className={styles.inspectorStepTag}>
            Table {stage.order} / {totalStages}
          </span>
          <span className={`${styles.inspectorStatePill} ${isEliminatedHere ? styles.pill_eliminated : styles[`pill_${stageStateValue}`]}`}>
            {prizeWon
              ? "Validée ✓"
              : isEliminatedHere
              ? "Éliminé ici"
              : stageStateValue === "current"
              ? "Prochaine table"
              : "À débloquer"}
          </span>
        </div>

        <h2 className={styles.inspectorTitle}>{stage.title}</h2>

        <div className={styles.inspectorSpecs}>
          <span className={`${styles.specCrest} ${styles[diff.className]}`}>
            <span className={styles.specStars}>{diff.stars}</span>
            <strong>{diff.label}</strong>
          </span>

          <span className={styles.specPill}>
            <NjamboIcon name={isPvp ? "users" : "bot"} tone={isPvp ? "teal" : "gold"} size={15} />
            <span>{stage.playerCount} joueurs</span>
          </span>

          {stage.crownsEnabled && (
            <span className={`${styles.specPill} ${styles.specGold}`}>
              <NjamboIcon name="crown" tone="gold" size={14} />
              <span>Couronnes</span>
            </span>
          )}

          {stage.powersAllowed && !stage.modifiers.includes("no_powers") && (
            <span className={styles.specPill}>
              <NjamboIcon name="sparkle" tone="cobalt" size={14} />
              <span>Pouvoirs</span>
            </span>
          )}
          {(stage.modifiers.includes("no_powers") || !stage.powersAllowed) && (
            <span className={`${styles.specPill} ${styles.specRule}`}>✕ Sans pouvoirs</span>
          )}
          {stage.modifiers.includes("double_stake") && (
            <span className={`${styles.specPill} ${styles.specRule}`}>×2 Mise doublée</span>
          )}
          <span className={`${styles.specPill} ${styles.specRule}`}>
            <NjamboIcon name="hourglass" tone="gold" size={13} />
            <span>{stage.modifiers.includes("turn_timer") ? stage.turnTimerSeconds ?? defaultTurnSeconds : defaultTurnSeconds} s par tour</span>
          </span>
          <span className={styles.specPill}>{stage.matchCount ?? 1} manche(s)</span>
          {hasSeason && stage.seasonPoints > 0 && (
            <span className={`${styles.specPill} ${styles.specGold}`}>
              <NjamboIcon name="trophy" tone="gold" size={13} />
              <span>+{stage.seasonPoints} pts de saison</span>
            </span>
          )}
          {stage.boss && (
            <span className={`${styles.specPill} ${styles.specBoss}`}>
              <NjamboIcon name="crown" tone="gold" size={13} />
              <span>Boss : {stage.boss.name}</span>
            </span>
          )}
        </div>

        <div className={styles.stageLootBox}>
          <div className={styles.stageLootHeader}>
            <small>Récompense de cette table</small>
            <span
              className={`${styles.lootStatus} ${
                prizeWon
                  ? styles.lootStatusWon
                  : isEliminatedHere
                  ? styles.lootStatusLost
                  : styles.lootStatusPending
              }`}
            >
              {prizeWon ? "✓ Prix remporté" : isEliminatedHere ? "✕ Prix non remporté" : "Prix à gagner"}
            </span>
          </div>
          <div className={styles.stageLootChips}>
            {stage.reward.map((reward, rIdx) => {
              const vis = rewardVisual(reward);
              return (
                <span
                  key={rIdx}
                  className={`${styles.lootChip}${prizeWon ? ` ${styles.lootChipWon}` : ""}${isEliminatedHere ? ` ${styles.lootChipLost}` : ""}`}
                >
                  <Image src={vis.src} unoptimized={vis.src.startsWith("http")} alt="" width={22} height={22} />
                  <strong>{vis.label}</strong>
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </article>
  );
});

export const EventDetailScreen = memo(function EventDetailScreen({
  onStart,
  previewEvent,
  waitingInMatchmaking = false,
}: {
  /** Aperçu admin : affiche cette fiche (brouillon) au lieu des données en ligne ; actions désactivées. */
  previewEvent?: EventVersion | null;
  /** Interface d'attente PvP ouverte par-dessus la fiche : suspend l'expiration d'eventReturn. */
  waitingInMatchmaking?: boolean;
  onStart?: (
    runId: string,
    mode: "pve" | "pvp",
    eventId: string,
    stage0?: { title: string; playerCount: number; currentMatchId?: string | null },
  ) => void;
}) {
  const { navigateTo, goBack, backLabelFor, eventDetailId, eventReturn, setEventReturn, cfg } = useGame();
  const gxeSfx = useSfx();
  const { user } = useAuth();
  const { economy, inventory, loading: economyLoading, command, refresh: refreshEconomy } = useEconomy();
  const { events, eventsLoaded, error: contentError } = useLiveOpsEventsState();
  const contentLoading = !eventsLoaded;
  const { runs, error: runsError } = usePlayerEventRuns(
    user && !user.isAnonymous ? user.uid : undefined,
  );
  const motionProfile = useMotionProfile();
  const pageActive = usePageActive() && !waitingInMatchmaking;
  const cascadeOn = motionProfile.enabled && motionProfile.allowEntranceCascade;
  const wantDecor = motionProfile.enabled && motionProfile.allowDecorativeLoop && pageActive;
  const [loopsReady, setLoopsReady] = useState(() => !cascadeOn && wantDecor);
  useEffect(() => {
    if (!wantDecor) {
      setLoopsReady(false);
      return;
    }
    if (!cascadeOn) {
      setLoopsReady(true);
      return;
    }
    const timer = window.setTimeout(() => setLoopsReady(true), 380);
    return () => window.clearTimeout(timer);
  }, [cascadeOn, wantDecor]);
  const decorOn = wantDecor && loopsReady;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    severity: "success" | "warning" | "error";
    text: string;
  } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [selectedStageIndex, setSelectedStageIndex] = useState<number>(0);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [boardView, setBoardView] = useState<"path" | "ranking">("path");
  /** Gemme qui se reforme après un rachat de vie (phase 4). */
  const [revivedGemIndex, setRevivedGemIndex] = useState<number | null>(null);
  const [bossIntro, setBossIntro] = useState<{ stage: EventStage; start: () => void } | null>(null);
  const [challengesOpen, setChallengesOpen] = useState(false);
  const [leaderboardRefresh, setLeaderboardRefresh] = useState(0);

  const refreshNow = useCallback(() => setNow(Date.now()), []);
  const handleSelectStage = useCallback((idx: number) => setSelectedStageIndex(idx), []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const preview = Boolean(previewEvent);
  const event = previewEvent ?? events.find((candidate) => candidate.eventId === eventDetailId) ?? null;
  const theme = resolveEventTheme(event);
  const rankingEnabled = Boolean(event?.leaderboard.enabled);
  const { data: leaderboard, error: leaderboardError, reload: reloadLeaderboard } = useEventLeaderboard(
    event?.eventId,
    rankingEnabled && !preview && Boolean(user),
    leaderboardRefresh,
    360,
  );
  const countdown = event ? eventCountdown(event, now) : null;
  /* Défis entre amis (phase 7) : badge du nombre de duels à traiter (différé après l'entrée). */
  const challengesEnabled = Boolean(event?.friendChallenges.enabled) && !preview && Boolean(user && !user.isAnonymous);
  const { challenges, reload: reloadChallenges } = useEventChallenges(event?.eventId ?? "", challengesEnabled, 360);
  const challengesToHandle = (challenges ?? []).filter((item) => item.status === "pending" && item.toUid === user?.uid).length;
  const challengesLive = (challenges ?? []).filter((item) => item.status === "accepted").length;
  const tickets = { bronze: 0, argent: 0, or: 0, ...(inventory.tickets ?? {}) };

  /* Parcours affiché : d'abord un parcours en cours (active/matchmaking),
     sinon le plus récent terminé (éliminé ou grand prix) pour afficher son
     bilan. L'ordre des documents n'est pas garanti : on trie explicitement. */
  const run = useMemo(() => {
    if (!event || preview) return undefined;
    const mine = runs
      .filter((candidate) => candidate.eventId === event.eventId)
      .sort((a, b) => Number(b.updatedAt ?? 0) - Number(a.updatedAt ?? 0));
    return (
      mine.find((candidate) => candidate.status === "active" || candidate.status === "matchmaking")
      ?? mine.find((candidate) => candidate.status === "eliminated" || candidate.status === "completed")
    );
  }, [event, runs, preview]);

  /* Compte à rebours du rachat de vie : rafraîchi chaque seconde tant qu'il court. */
  const eliminatedAt = run?.status === "eliminated" ? run.eliminatedAt ?? null : null;
  useEffect(() => {
    if (!eliminatedAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [eliminatedAt]);

  /* ── Conséquences de la dernière partie ──────────────────────────────
     eventReturn = photo du run prise avant la partie (enrichie du verdict
     autoritaire `matchOutcome` à la fin du match). Dès que le résultat est
     connu (matchOutcome direct ou run mis à jour côté serveur), on joue
     l'animation correspondante et on rafraîchit le portefeuille.
     Sans changement au bout de 8 s APRÈS le retour sur la fiche (partie
     annulée avant la donne…), la photo est simplement oubliée. */
  const [outcome, setOutcome] = useState<EventOutcome | null>(null);
  const [rankBefore, setRankBefore] = useState<number | null>(null);
  const [freshUnlockIndex, setFreshUnlockIndex] = useState<number | null>(null);
  const [breakingLifeIndex, setBreakingLifeIndex] = useState<number | null>(null);
  const outcomeTimerRef = useRef<number | null>(null);
  const returnWaitKeyRef = useRef<string | null>(null);
  const returnWaitStartedAtRef = useRef<number>(0);

  useEffect(() => {
    if (!eventReturn || !event || eventReturn.eventId !== event.eventId || waitingInMatchmaking || Boolean(bossIntro)) {
      if (outcomeTimerRef.current !== null) {
        window.clearTimeout(outcomeTimerRef.current);
        outcomeTimerRef.current = null;
      }
      return;
    }
    const updated = runs.find((candidate) => candidate.id === eventReturn.runId);
    const result = eventReturn.matchOutcome
      ? eventOutcomeFromMatch(eventReturn.matchOutcome)
      : updated
      ? resolveEventOutcome(event, eventReturn, updated)
      : null;
    if (result) {
      if (outcomeTimerRef.current !== null) {
        window.clearTimeout(outcomeTimerRef.current);
        outcomeTimerRef.current = null;
      }
      returnWaitKeyRef.current = null;
      setEventReturn(null);
      setOutcome(result);
      setRankBefore(eventReturn.rank ?? null);
      void refreshEconomy();
      if (rankingEnabled) setLeaderboardRefresh((key) => key + 1);
      if (result.kind === "advance") setFreshUnlockIndex(result.stageIndex + 1);
      if (result.kind === "life_lost" || result.kind === "eliminated") {
        setBreakingLifeIndex(Math.max(0, event.allowedLosses - result.losses));
      }
      playGameSound(result.kind === "advance" || result.kind === "completed" ? "event_advance" : "event_fail");
      void gxeSfx;
      void WIN_SOUND;
      void LOSE_SOUND;
      return;
    }
    const waitKey = `${eventReturn.runId}:${eventReturn.takenAt}`;
    if (returnWaitKeyRef.current !== waitKey) {
      returnWaitKeyRef.current = waitKey;
      returnWaitStartedAtRef.current = Date.now();
      if (outcomeTimerRef.current !== null) {
        window.clearTimeout(outcomeTimerRef.current);
        outcomeTimerRef.current = null;
      }
    }
    if (outcomeTimerRef.current === null) {
      const elapsedSinceReturn = Date.now() - returnWaitStartedAtRef.current;
      const remaining = Math.max(0, 8_000 - elapsedSinceReturn);
      outcomeTimerRef.current = window.setTimeout(() => {
        outcomeTimerRef.current = null;
        returnWaitKeyRef.current = null;
        setEventReturn(null);
      }, remaining);
    }
  }, [bossIntro, event, eventReturn, gxeSfx, rankingEnabled, refreshEconomy, runs, setEventReturn, waitingInMatchmaking]);

  useEffect(() => () => {
    if (outcomeTimerRef.current !== null) window.clearTimeout(outcomeTimerRef.current);
  }, []);

  /* Les marqueurs d'animation sur le plateau / le HUD s'effacent seuls. */
  useEffect(() => {
    if (freshUnlockIndex === null && breakingLifeIndex === null) return;
    const timer = window.setTimeout(() => {
      setFreshUnlockIndex(null);
      setBreakingLifeIndex(null);
    }, 2_600);
    return () => window.clearTimeout(timer);
  }, [freshUnlockIndex, breakingLifeIndex]);

  const rememberRunBeforeMatch = (runId: string, stageIndex: number, losses: number, score = 0) => {
    if (!event) return;
    if (outcomeTimerRef.current !== null) {
      window.clearTimeout(outcomeTimerRef.current);
      outcomeTimerRef.current = null;
    }
    setEventReturn({ runId, eventId: event.eventId, stageIndex, losses, score, rank: leaderboard?.me?.rank ?? null, takenAt: Date.now() });
  };

  const isGuest = !user || user.isAnonymous;

  /** Table de boss : présentation du boss, puis entrée à la table. */
  const withBossIntro = (stage: EventStage | undefined, start: () => void) => {
    if (stage?.boss) setBossIntro({ stage, start });
    else start();
  };

  useEffect(() => {
    if (!isGuest && authModalOpen) setAuthModalOpen(false);
  }, [isGuest, authModalOpen]);

  /* Sélectionner par défaut l'étape active (ou l'étape d'élimination / finale) */
  useEffect(() => {
    if (!event) return;
    if (run && run.status === "completed") {
      setSelectedStageIndex(Math.max(0, event.stages.length - 1));
    } else if (run) {
      setSelectedStageIndex(Math.min(run.stageIndex, Math.max(0, event.stages.length - 1)));
    } else {
      setSelectedStageIndex(0);
    }
  }, [event, run]);

  const availability = (() => {
    if (!event) return "loading";
    if (event.startsAt > now) return "upcoming";
    if (event.endsAt <= now || !event.published) return "ended";
    return "active";
  })();

  const ticketTier = event?.ticketTier ?? "bronze";
  const ticketCount = tickets[ticketTier] ?? 0;
  const hasTicket = ticketCount >= 1;
  const hasActiveRun = Boolean(run && (run.status === "active" || run.status === "matchmaking"));
  const canEnter = availability === "active" && !isGuest && !economyLoading && (hasActiveRun || hasTicket);

  const enter = async () => {
    if (!event) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await command<{ runId: string }>("joinEvent", { eventId: event.eventId });
      setMessage({
        severity: "success",
        text: `Ta place est réservée — participation ${result.runId.slice(0, 8)}…`,
      });
      const stage0 = event.stages[0];
      rememberRunBeforeMatch(result.runId, 0, 0);
      withBossIntro(stage0, () => onStart?.(
        result.runId,
        event.mode,
        event.eventId,
        stage0 ? { title: stage0.title, playerCount: stage0.playerCount } : undefined,
      ));
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "";
      const missingTicket = /ticket|insufficient/i.test(reason);
      setMessage({
        severity: missingTicket ? "warning" : "error",
        text: missingTicket
          ? "Il te manque le ticket demandé pour entrer dans ce Ter."
          : /unavailable|not-found/i.test(reason)
          ? "Ce rendez-vous du Ter n’est plus disponible."
          : "L’entrée dans le Ter a été refusée. Réessaie dans un instant.",
      });
    } finally {
      setBusy(false);
    }
  };

  const launchActiveRunStage = (
    targetRun: PlayerEventRun,
    override?: { stageIndex?: number; losses?: number; currentMatchId?: string | null },
  ) => {
    if (!event) return;
    const stageIdx = Math.min(
      Math.max(0, override?.stageIndex ?? targetRun.stageIndex),
      Math.max(0, event.stages.length - 1),
    );
    const losses = override?.losses ?? targetRun.losses;
    const matchId = override && "currentMatchId" in override
      ? override.currentMatchId ?? null
      : targetRun.currentMatchId ?? null;
    const stage = event.stages[stageIdx] ?? event.stages[0];
    rememberRunBeforeMatch(targetRun.id, stageIdx, losses, Number(targetRun.score ?? 0));
    withBossIntro(stage, () => onStart?.(
      targetRun.id,
      event.mode,
      event.eventId,
      stage ? { title: stage.title, playerCount: stage.playerCount, currentMatchId: matchId } : undefined,
    ));
  };

  const handlePrimaryAction = () => {
    if (!event) return;
    if (preview) {
      setMessage({ severity: "warning", text: "Aperçu admin : les actions sont désactivées." });
      return;
    }
    if (availability !== "active") return;
    if (isGuest) {
      setAuthModalOpen(true);
      return;
    }
    if (reviveOk) {
      void reviveRun();
      return;
    }
    if (hasActiveRun && run) {
      /* « matchmaking » = le run attend une table PvP : on ouvre d'abord
         l'interface d'attente complète avant d'entrer dans la table.
         Si `currentMatchId` est déjà assigné, on rejoint la table en cours. */
      launchActiveRunStage(run);
      return;
    }
    if (!hasTicket) {
      navigateTo("shop");
      return;
    }
    void enter();
  };

  useEffect(() => {
    if (!event) return;
    // Différé après l'entrée de la fiche pour ne pas concurrencer la cascade initiale.
    const timer = window.setTimeout(() => {
      prefetchAssets(eventDetailManifest(event).critical);
    }, 420);
    return () => window.clearTimeout(timer);
  }, [event]);

  /* État chargement ou introuvable */
  if ((contentLoading && !preview) || !event) {
    return (
      <GameShell active="events" dock={false} scroll={false} className={styles.scene} contentClassName={styles.frame}>
        <header className={styles.hudBar}>
          <div className={styles.hudLeft}>
            <button
              data-nj-skin="none"
              type="button"
              className={styles.backBtn}
              onClick={() => goBack("events")}
            >
              <span aria-hidden="true">←</span>
              <span>{backLabelFor("events")}</span>
            </button>
            <div className={styles.hudCopy}>
              <span className={styles.hudKicker}>Le Ter</span>
              <h1>{contentLoading ? "Chargement…" : "Événement introuvable"}</h1>
            </div>
          </div>
        </header>

        <div className={styles.fallbackCard}>
          <NjamboIcon name="trophy" tone="gold" size={44} />
          <strong>{contentLoading ? "Préparation du plateau de campagne…" : "Ce rendez-vous n’est plus disponible."}</strong>
          {(contentError || runsError) && <p>{runsError ?? contentError}</p>}
          {!contentLoading && (
            <button
              data-nj-skin="none"
              type="button"
              className={styles.fallbackBtn}
              onClick={() => navigateTo("events")}
            >
              Retour aux événements
            </button>
          )}
        </div>
      </GameShell>
    );
  }

  const art = eventArt(event).src;
  const isPvp = event.mode === "pvp";
  const lossesUsed = run?.losses ?? 0;
  const lossesLeft = Math.max(0, event.allowedLosses - lossesUsed);
  const activeStageIndex = run?.status === "eliminated" ? -1 : (run?.stageIndex ?? 0);
  const runCompleted = run?.status === "completed";

  /* Sauver une vie (phase 4) : règles du parcours (version figée à l'inscription). */
  const runVersion = run?.versionSnapshot ? normalizeEventVersion(run.versionSnapshot) : event;
  const reviveCheck = run && !preview ? canRevive(run, runVersion.revive, now) : null;
  const reviveOk = Boolean(reviveCheck?.ok) && availability === "active" && !isGuest;
  const caurisBalance = economy?.cauris ?? 0;
  const reviveCountdown = reviveCheck?.ok ? Math.max(0, reviveCheck.expiresAt - now) : 0;
  const reviveClock = `${Math.floor(reviveCountdown / 60_000)}:${String(Math.floor((reviveCountdown % 60_000) / 1000)).padStart(2, "0")}`;

  const reviveRun = async () => {
    if (!run || !reviveCheck?.ok) return;
    if (caurisBalance < reviveCheck.price) {
      setMessage({ severity: "warning", text: `Il te faut ${reviveCheck.price} Koris pour sauver une vie.` });
      navigateTo("shop");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await command("reviveEventRun", { runId: run.id });
      setOutcome(null);
      setRevivedGemIndex(Math.max(0, event.allowedLosses - run.losses));
      window.setTimeout(() => setRevivedGemIndex(null), 1_800);
      setMessage({ severity: "success", text: `Une vie sauvée pour ${reviveCheck.price} Koris — ton parcours continue !` });
      void refreshEconomy();
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "";
      setMessage({
        severity: "error",
        text: /WINDOW/.test(reason) ? "Trop tard : le délai pour sauver une vie est passé."
          : /LIMIT/.test(reason) ? "Tu as déjà utilisé tous les rachats de ce parcours."
          : /CAURIS/.test(reason) ? "Pas assez de Koris."
          : "Le rachat a échoué. Réessaie dans un instant.",
      });
    } finally {
      setBusy(false);
    }
  };

  const inspectedIndex = Math.min(selectedStageIndex, Math.max(0, event.stages.length - 1));
  const inspectedStage = event.stages[inspectedIndex] ?? event.stages[0];
  const inspectedState = computeStageState(run, inspectedIndex);
  const inspectedEliminatedHere = Boolean(
    run?.status === "eliminated" && inspectedIndex === Math.min(run.stageIndex, Math.max(0, event.stages.length - 1)),
  );

  const ctaContent = (() => {
    if (busy) return { title: "RÉSERVATION…", sub: "Validation du billet en cours" };
    if (availability === "upcoming") return { title: "BIENTÔT OUVERT", sub: eventDates(event) };
    if (availability === "ended") return { title: "ÉVÉNEMENT TERMINÉ", sub: "Rendez-vous au prochain tournoi" };
    if (isGuest) return { title: "SE CONNECTER", sub: "Sauvegarde ton parcours et utilise tes tickets" };
    if (reviveOk && reviveCheck) {
      return {
        title: `SAUVER UNE VIE · ${reviveCheck.price} KORIS`,
        sub: `Encore ${reviveClock} · ${reviveCheck.remaining} rachat${reviveCheck.remaining > 1 ? "s" : ""} possible${reviveCheck.remaining > 1 ? "s" : ""}`,
      };
    }
    if (hasActiveRun && run) {
      const lives = `${lossesLeft} vie${lossesLeft > 1 ? "s" : ""} restante${lossesLeft > 1 ? "s" : ""}`;
      return {
        title: run.currentMatchId
          ? `REPRENDRE LA TABLE ${Math.min(activeStageIndex + 1, event.stages.length)}`
          : `CONTINUER · TABLE ${Math.min(activeStageIndex + 1, event.stages.length)}`,
        sub: run.currentMatchId
          ? `${lives} · partie en cours · sans nouveau ticket`
          : isPvp
          ? `${lives} · salle d'attente PvP · sans nouveau ticket`
          : `${lives} · sans nouveau ticket`,
      };
    }
    if (!hasTicket) {
      return {
        title: `OBTENIR UN TICKET ${ticketTier.toUpperCase()}`,
        sub: "Ouvrir la boutique du quartier",
      };
    }
    if (run?.status === "eliminated") {
      return {
        title: "RECOMMENCER · 1 TICKET",
        sub: `Grand Prix non remporté · nouveau parcours (${event.allowedLosses} vies)`,
      };
    }
    if (runCompleted) {
      return {
        title: "REJOUER LE PARCOURS · 1 TICKET",
        sub: "🏆 Grand Prix déjà remporté — tente un nouveau parcours",
      };
    }
    return {
      title: isPvp ? "COMPOSTER 1 TICKET · SALLE PvP" : "COMPOSTER 1 TICKET · ENTRER",
      sub: `1 ticket = tout le parcours · ${event.stages.length} tables · ${event.allowedLosses} vies`,
    };
  })();

  const ctaDisabled =
    busy ||
    Boolean(outcome) ||
    availability !== "active" ||
    (!isGuest && hasTicket && !canEnter && !reviveOk);

  const themeClass = isPvp ? styles.themeTeal : styles.themeGold;
  const mapBgStyle = { "--event-art": `url(${art})` } as CSSProperties;

  /* Affichage immédiat du plateau : l'illustration de fond (28 % d'opacité)
     et les avatars de boss se préchargent sans bloquer l'ouverture. */
  return (
    <GameShell
      active="events"
      dock={false}
      scroll={false}
      className={`${styles.scene} ${themeClass}`}
      contentClassName={[
        styles.frame,
        motionProfile.enabled ? styles.motionOn : "",
        cascadeOn ? styles.cascadeOn : "",
        decorOn ? styles.decorOn : "",
      ].filter(Boolean).join(" ")}
    >
      {/* ═══ 1. HUD HAUT COMPACT ═══ */}
      <header className={styles.hudBar}>
        <div className={styles.hudLeft}>
          <button
            data-nj-skin="none"
            type="button"
            className={styles.backBtn}
            onClick={() => goBack("events")}
            aria-label={`Retour à ${backLabelFor("events")}`}
          >
            <span aria-hidden="true">←</span>
            <span className={styles.backLabel}>{backLabelFor("events")}</span>
          </button>

          <div className={styles.hudCopy}>
            <span className={styles.hudKicker}>{theme.label}</span>
            <h1>{event.title}</h1>
          </div>
        </div>

        <div className={styles.hudRight}>
          {/* Jetons de vies physiques */}
          <div className={styles.livesHudPill} title={`${lossesLeft} vie${lossesLeft > 1 ? "s" : ""} sur ${event.allowedLosses}`}>
            {Array.from({ length: event.allowedLosses }, (_, i) => (
              <span
                key={i}
                className={`${styles.lifeGem}${i < lossesLeft ? ` ${styles.lifeGemOn}` : ` ${styles.lifeGemOff}`}${i === breakingLifeIndex ? ` ${styles.lifeGemBreaking}` : ""}${i === revivedGemIndex ? ` ${styles.lifeGemReviving}` : ""}`}
                aria-hidden="true"
              >
                ♦
              </span>
            ))}
            <span className={styles.livesHudLabel}>{lossesLeft}/{event.allowedLosses}</span>
          </div>

          {/* Billet requis en stock */}
          <button
            data-nj-skin="none"
            type="button"
            className={`${styles.ticketHudPill} ${styles[`tier_${ticketTier}`]}`}
            onClick={() => navigateTo("shop")}
            aria-label={`Ticket ${ticketTier} en stock : ${ticketCount}`}
          >
            <Image src={TICKET_ART[ticketTier]} alt="" width={20} height={20} />
            <strong>×{ticketCount}</strong>
          </button>
        </div>
      </header>

      {/* Alertes ponctuelles */}
      {(message || contentError || runsError) && (
        <div
          className={`${styles.bannerToast} ${styles[`toast_${message?.severity ?? "warning"}`]}`}
          role="alert"
        >
          {message?.text ?? runsError ?? contentError}
        </div>
      )}

      {/* ═══ 2. ARÈNE CAMPAGNE : PLATEAU DE MINI-TABLES + CONSOLE INSPECTEUR ═══ */}
      <div className={styles.campaignGrid}>
        {/* ─── GAUCHE (DESKTOP) / HAUT (MOBILE) : PLATEAU DE MINI-TABLES RELIÉES ─── */}
        <section className={styles.mapBoard} style={mapBgStyle} aria-label="Plateau de campagne des tables">
          <div className={styles.mapArtLayer} aria-hidden="true" />
          <div className={styles.mapVignette} aria-hidden="true" />

          {decorOn && (
            <div className={styles.mapSparks} aria-hidden="true">
              {MAP_SPARKS.map((spark, idx) => (
                <span
                  key={idx}
                  className={styles.mapSpark}
                  style={
                    {
                      "--mx": spark.x,
                      "--ms": spark.size,
                      "--md": spark.dur,
                      "--mdelay": spark.delay,
                      "--msway": spark.sway,
                    } as CSSProperties
                  }
                />
              ))}
            </div>
          )}

          {/* En-tête du plateau : mode + chronomètre live animé */}
          <div className={styles.mapHeader}>
            <div className={styles.mapHeaderTop}>
              <span className={styles.mapModePill}>
                <NjamboIcon name={isPvp ? "users" : "bot"} tone={isPvp ? "teal" : "gold"} size={15} />
                <span>{isPvp ? "Tournoi PvP" : "Campagne IA"} · {countdown && countdown.phase !== "ended" ? countdown.label : eventDates(event)}</span>
              </span>
              {countdown?.endingSoon && <span className={styles.endingSoonPill} role="status">Dernières heures !</span>}
              {rankingEnabled ? (
                <span className={styles.viewSwitch} role="tablist" aria-label="Affichage">
                  <button data-nj-skin="none" type="button" role="tab" aria-selected={boardView === "path"} onClick={() => setBoardView("path")}>Parcours</button>
                  <button data-nj-skin="none" type="button" role="tab" aria-selected={boardView === "ranking"} onClick={() => setBoardView("ranking")}>
                    Classement{leaderboard?.me ? ` · ${leaderboard.me.rank}e` : ""}
                  </button>
                </span>
              ) : (
                <span className={styles.mapHintPill}>Touche une table pour l&apos;inspecter</span>
              )}
            </div>

            <EventCountdown
              startsAt={event.startsAt}
              endsAt={event.endsAt}
              accent={isPvp ? "teal" : "gold"}
              variant="banner"
              className={styles.detailCountdown}
              loopsReady={loopsReady}
              paused={waitingInMatchmaking}
              onBoundaryReached={refreshNow}
            />
          </div>

          {boardView === "ranking" && rankingEnabled ? (
            <EventLeaderboardPanel
              event={event}
              uid={user?.uid ?? null}
              data={leaderboard}
              error={leaderboardError}
              reload={() => void reloadLeaderboard()}
              preview={preview}
            />
          ) : (
            <CampaignTrail
              event={event}
              run={run}
              inspectedIndex={inspectedIndex}
              freshUnlockIndex={freshUnlockIndex}
              cascadeOn={cascadeOn}
              onSelectStage={handleSelectStage}
            />
          )}
        </section>

        {/* ─── DROITE (DESKTOP) / BAS (MOBILE) : CONSOLE INSPECTEUR + BILLET + CTA ─── */}
        <section
          className={styles.consolePane}
          aria-label="Détail de la table et participation"
        >
          {/* 1. INSPECTEUR DE LA TABLE SÉLECTIONNÉE (mémoïsé) */}
          <StageInspectorCard
            stage={inspectedStage}
            totalStages={event.stages.length}
            stageStateValue={inspectedState}
            isEliminatedHere={inspectedEliminatedHere}
            isPvp={isPvp}
            hasSeason={Boolean(event.seasonId)}
            defaultTurnSeconds={cfg.turnSeconds}
          />

          {/* 2. SOUCHE DE BILLET PERFORÉ + VIES & PROGRESSION */}
          <div className={`${styles.ticketStubCard} ${styles[`stub_${ticketTier}`]}`}>
            <span className={styles.stubNotchL} aria-hidden="true" />
            <span className={styles.stubNotchR} aria-hidden="true" />

            <div className={styles.stubLeft}>
              <Image src={TICKET_ART[ticketTier]} alt="" width={34} height={34} />
              <div className={styles.stubCopy}>
                <small>Droit d&apos;entrée</small>
                <strong>Ticket {ticketTier}</strong>
                <span className={hasTicket ? styles.stockOk : styles.stockLow}>
                  {isGuest
                    ? "Compte requis"
                    : hasTicket
                    ? `En stock : ×${ticketCount}`
                    : "Aucun en stock"}
                </span>
              </div>
            </div>

            <div className={styles.stubRight}>
              {run ? (
                <div className={styles.runMiniStatus}>
                  <small>Ta série</small>
                  <strong
                    className={
                      runCompleted
                        ? styles.statusWonText
                        : run.status === "eliminated"
                        ? styles.statusLostText
                        : undefined
                    }
                  >
                    {run.status === "eliminated"
                      ? "✕ Éliminé · Non remporté"
                      : runCompleted
                      ? "🏆 Grand prix remporté ✓"
                      : `Étape ${Math.min(activeStageIndex + 1, event.stages.length)}/${event.stages.length}`}
                  </strong>
                  <span className={styles.runMiniTrack}>
                    <span
                      style={{
                        width: runCompleted ? "100%" : `${Math.min(100, (Math.max(0, activeStageIndex) / event.stages.length) * 100)}%`,
                      }}
                    />
                  </span>
                </div>
              ) : !isGuest && !hasTicket ? (
                <button
                  data-nj-skin="none"
                  type="button"
                  className={styles.buyStubBtn}
                  onClick={() => navigateTo("shop")}
                >
                  + Boutique
                </button>
              ) : (
                <div className={styles.livesStubSummary}>
                  <small>Tolérance</small>
                  <strong>{event.allowedLosses} vies</strong>
                  <span>avant élimination</span>
                </div>
              )}
            </div>
          </div>

          {challengesEnabled && (
            <button data-nj-skin="none" type="button" className={styles.challengeBtn} onClick={() => setChallengesOpen(true)}>
              <NjamboIcon name="users" tone={isPvp ? "teal" : "gold"} size={15} />
              <span>{challengesToHandle > 0 ? `${challengesToHandle} défi${challengesToHandle > 1 ? "s" : ""} reçu${challengesToHandle > 1 ? "s" : ""} !` : challengesLive > 0 ? `${challengesLive} duel${challengesLive > 1 ? "s" : ""} en cours` : "Défier un ami"}</span>
              {challengesToHandle > 0 && <span className={styles.challengeDot} aria-hidden="true" />}
            </button>
          )}

          {/* 3. GROS BOUTON 3D D'ACTION */}
          <button
            data-nj-skin="none"
            type="button"
            disabled={ctaDisabled}
            className={styles.actionCta}
            onClick={handlePrimaryAction}
          >
            <span className={styles.ctaSheen} aria-hidden="true" />
            <span className={styles.ctaIcon} aria-hidden="true">
              <NjamboIcon
                name={busy ? "hourglass" : isGuest ? "profile" : !hasTicket && !hasActiveRun ? "coin" : "play"}
                tone={isPvp ? "teal" : "gold"}
                size={24}
              />
            </span>
            <span className={styles.ctaCopy}>
              <strong>{ctaContent.title}</strong>
              <small>{ctaContent.sub}</small>
            </span>
            <span className={styles.ctaArrow} aria-hidden="true">→</span>
          </button>
        </section>
      </div>

      {challengesOpen && user && (
        <GameModal open onClose={() => { setChallengesOpen(false); void reloadChallenges(); }} kicker="Défis entre amis" title="Duels" tone={isPvp ? "teal" : "gold"}>
          <EventChallenges event={event} uid={user.uid} onChanged={() => void reloadChallenges()} />
        </GameModal>
      )}

      {bossIntro && (
        <EventBossIntro
          stage={bossIntro.stage}
          onDone={() => { const start = bossIntro.start; setBossIntro(null); start(); }}
        />
      )}

      {outcome && (
        <EventOutcomeOverlay
          outcome={outcome}
          event={event}
          tone={isPvp ? "teal" : "gold"}
          ranking={rankingEnabled ? { rank: leaderboard?.me?.rank ?? null, previousRank: rankBefore } : undefined}
          revive={outcome.kind === "eliminated" && reviveOk && reviveCheck ? {
            price: reviveCheck.price,
            clock: reviveClock,
            remaining: reviveCheck.remaining,
            affordable: caurisBalance >= reviveCheck.price,
            busy,
            onRevive: () => void reviveRun(),
          } : undefined}
          onClose={() => setOutcome(null)}
          onContinue={outcome.kind === "advance" || outcome.kind === "life_lost"
            ? () => {
                const currentOutcome = outcome;
                setOutcome(null);
                if (run && (run.status === "active" || run.status === "matchmaking")) {
                  const nextStageIdx = currentOutcome.kind === "advance"
                    ? Math.min(event.stages.length - 1, Math.max(run.stageIndex, currentOutcome.stageIndex + 1))
                    : Math.min(event.stages.length - 1, Math.max(run.stageIndex, currentOutcome.stageIndex));
                  launchActiveRunStage(run, {
                    stageIndex: nextStageIdx,
                    losses: Math.max(run.losses, currentOutcome.losses),
                    currentMatchId: null,
                  });
                } else {
                  handlePrimaryAction();
                }
              }
            : undefined}
        />
      )}

      {/* Modale connexion en place (zéro sortie du plateau) */}
      {(isGuest || authModalOpen) && (
        <GameModal
          open={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
          kicker={event.title}
          title="Connecte-toi pour entrer"
          tone={isPvp ? "teal" : "gold"}
        >
          {authModalOpen && (
            <AuthGate tone={isPvp ? "teal" : "gold"} accountBar="none">
              <div className={styles.authDone}>Compte connecté ! Tu peux composter ton billet.</div>
            </AuthGate>
          )}
        </GameModal>
      )}
    </GameShell>
  );
});
