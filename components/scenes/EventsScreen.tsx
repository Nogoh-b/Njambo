"use client";

import Image from "@/components/ui/GameImage";
import { eventArt } from "@/lib/eventArt";
import { eventCountdown } from "@/lib/eventCountdown";
import { TICKET_ART, rewardVisual } from "@/lib/eventRewards";
import { useSeasons } from "@/hooks/useSeasons";
import { canClaimTier, reachedTiers } from "@/domain";
import { memo, useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { type EventVersion } from "@/domain";
import { useAuth } from "@/hooks/useAuth";
import { useInventory } from "@/contexts/EconomyContext";
import { useGame } from "@/contexts/GameContext";
import { useLiveOpsEventsState, usePlayerEventRuns, type PlayerEventRun } from "@/hooks/useLiveOpsContent";
import { useMotionProfile, usePageActive } from "@/lib/motion";
import { EventCountdown } from "@/components/events/EventCountdown";
import { AuthGate } from "@/components/ui/AuthGate";
import { GameModal } from "@/components/ui/GameModal";
import { GameShell } from "@/components/ui/GameShell";
import { NjamboIcon } from "@/components/ui/Art";
import { t } from "@/lib/i18n";
import styles from "./EventsScreen.module.css";
import { prefetchAssets } from "@/lib/assets/AssetLoader";
import { eventDetailManifest, eventsManifest } from "@/lib/assets/manifests";
import { preloadScene } from "@/lib/scenePreload";

const TER_SPARKS: Array<{ x: string; size: string; dur: string; delay: string; sway: string; color: string }> = [
  { x: "9%", size: "4px", dur: "8.4s", delay: "-1.2s", sway: "18px", color: "#ffcf40" },
  { x: "21%", size: "3px", dur: "9.8s", delay: "-5.1s", sway: "-14px", color: "#ff7296" },
  { x: "35%", size: "5px", dur: "7.6s", delay: "-2.9s", sway: "22px", color: "#ffe388" },
  { x: "48%", size: "3.5px", dur: "10.2s", delay: "-6.4s", sway: "-18px", color: "#1de4be" },
  { x: "62%", size: "4.5px", dur: "8.9s", delay: "-0.7s", sway: "15px", color: "#ffcf40" },
  { x: "75%", size: "3px", dur: "9.4s", delay: "-4.3s", sway: "-20px", color: "#ff7296" },
  { x: "86%", size: "4.5px", dur: "7.8s", delay: "-3.6s", sway: "16px", color: "#ffe388" },
  { x: "93%", size: "3.5px", dur: "10.6s", delay: "-7.2s", sway: "-12px", color: "#1de4be" },
];

type EventState = "active" | "upcoming" | "ended" | "full" | "eliminated" | "completed";

const EVENT_STATES: Record<EventState, { label: string; className: string }> = {
  active: { label: "En direct", className: "stateLive" },
  upcoming: { label: "Bientôt", className: "stateSoon" },
  ended: { label: "Terminé", className: "stateEnded" },
  full: { label: "Complet", className: "stateEnded" },
  eliminated: { label: "Éliminé · Non remporté", className: "stateEliminated" },
  completed: { label: "Grand Prix remporté ✓", className: "stateCompleted" },
};

const EVENT_DATE_FORMATTER = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  timeZone: "Africa/Douala",
});

/** Nombre de cartes montées dès la 1re image (au-delà : après la transition d'entrée). */
const EVENTS_INITIAL_BATCH = 4;

function eventState(event: EventVersion, now: number): EventState {
  const capacity = event as EventVersion & { full?: boolean; capacityReached?: boolean };
  if (event.startsAt > now) return "upcoming";
  if (event.endsAt <= now || !event.published) return "ended";
  if (capacity.full || capacity.capacityReached) return "full";
  return "active";
}

function eventDates(event: EventVersion) {
  const start = event.startsAt <= 0 ? "Maintenant" : EVENT_DATE_FORMATTER.format(event.startsAt);
  return `${start} – ${EVENT_DATE_FORMATTER.format(event.endsAt)}`;
}

const EventGalaCard = memo(function EventGalaCard({
  event,
  index,
  run,
  ticketCount,
  now,
  cascadeOn,
  loopsReady,
  onOpenDetail,
  onRefreshNow,
}: {
  event: EventVersion;
  index: number;
  run: PlayerEventRun | undefined;
  ticketCount: number;
  now: number;
  cascadeOn: boolean;
  loopsReady: boolean;
  onOpenDetail: (eventId: string) => void;
  onRefreshNow: () => void;
}) {
  const availability = eventState(event, now);
  const runCompleted = run?.status === "completed";
  const runEliminated = run?.status === "eliminated";
  const runActive = Boolean(run && (run.status === "active" || run.status === "matchmaking"));
  const state: EventState = runCompleted ? "completed" : runEliminated ? "eliminated" : availability;
  const status = EVENT_STATES[state];
  const art = eventArt(event, "thumb");
  const isPvp = event.mode === "pvp";
  const stageCount = event.stages.length;
  const completedStages = runCompleted
    ? stageCount
    : runEliminated
    ? Math.min(run.stageIndex, stageCount)
    : (run?.stageIndex ?? 0);
  const lossesUsed = run?.losses ?? 0;
  const livesLeft = Math.max(0, event.allowedLosses - lossesUsed);
  const countdown = eventCountdown(event, now);
  const animateEnter = cascadeOn && index < EVENTS_INITIAL_BATCH;

  return (
    <article
      className={`${styles.galaTicket} ${isPvp ? styles.themeTeal : styles.themeGold}${animateEnter ? ` ${styles.galaTicketEnter}` : ""}`}
      style={{
        "--foil-delay": `${0.7 + index * 2.1}s`,
        "--enter-delay": animateEnter ? `${Math.min(index, 4) * 80}ms` : "0ms",
      } as CSSProperties}
      onClick={() => onOpenDetail(event.eventId)}
      onPointerEnter={() => preloadScene("event_detail")}
      onPointerDown={() => preloadScene("event_detail")}
    >
      <span className={styles.ticketFoilSheen} aria-hidden="true" />

      {/* ─── PARTIE HAUTE : AFFICHE ILLUSTRÉE + SENTIER MINI-TABLES ─── */}
      <div className={styles.posterTopZone}>
        <Image
          src={art.src}
          unoptimized={art.remote}
          alt=""
          fill
          priority={index === 0}
          sizes="(min-width: 780px) 48vw, 96vw"
          className={styles.posterArt}
        />
        <span className={styles.posterShade} aria-hidden="true" />
        <span className={styles.posterInnerRim} aria-hidden="true" />

        {/* Sceau de statut + Souche de billet physique */}
        <div className={styles.posterBadgesRow}>
          <span className={`${styles.statusSeal} ${styles[status.className]}`}>
            <span className={styles.statusDot} aria-hidden="true" />
            {status.label}
          </span>

          <div className={`${styles.entryPassTag} ${styles[`tier_${event.ticketTier}`]}`}>
            <Image src={TICKET_ART[event.ticketTier]} alt="" width={20} height={20} />
            <div className={styles.entryPassCopy}>
              <small>Ticket {event.ticketTier}</small>
              <strong>{ticketCount > 0 ? `×${ticketCount} prêt` : "Boutique"}</strong>
            </div>
          </div>
        </div>

        {/* Bandeau milieu : titre + mode */}
        <div className={styles.posterTitleBlock}>
          <div className={styles.modeMetaRow}>
            <span className={styles.modePill}>
              <NjamboIcon name={isPvp ? "users" : "bot"} tone={isPvp ? "teal" : "gold"} size={14} />
              {isPvp ? "Tournoi PvP" : "Défi IA"}
            </span>
            {!countdown || countdown.phase === "ended" ? (
              <span className={styles.datePill}>{eventDates(event)}</span>
            ) : (
              <span className={`${styles.datePill}${countdown.endingSoon ? ` ${styles.datePillSoon}` : ""}`}>
                {countdown.endingSoon ? "⏳ " : ""}{countdown.label}
              </span>
            )}
          </div>
          <h2>{event.title}</h2>
          <p className={styles.posterDesc}>{event.description}</p>
        </div>

        {/* Chronomètre live animé (horloge 1 s partagée + animations conservées) */}
        <EventCountdown
          startsAt={event.startsAt}
          endsAt={event.endsAt}
          accent={isPvp ? "teal" : "gold"}
          variant="card"
          className={styles.cardCountdown}
          loopsReady={loopsReady}
          onBoundaryReached={onRefreshNow}
        />

        {/* Mini-sentier de tables ovales en aperçu vivant sur l'affiche */}
        <div className={styles.miniTrailBar} aria-label={`Parcours de ${stageCount} tables`}>
          <div className={styles.miniTrailNodes}>
            {event.stages.map((stage, sIdx) => {
              const done = Boolean(run && sIdx < completedStages);
              const eliminatedHere = Boolean(runEliminated && sIdx === Math.min(completedStages, Math.max(0, stageCount - 1)));
              const current = Boolean(
                (runActive && sIdx === completedStages) || (!run && sIdx === 0),
              );
              return (
                <div key={stage.id} className={styles.miniTrailStep}>
                  <span
                    className={`${styles.miniOvalNode}${done ? ` ${styles.miniOvalDone}` : ""}${eliminatedHere ? ` ${styles.miniOvalEliminated}` : ""}${current ? ` ${styles.miniOvalNow}` : ""}`}
                    title={stage.title}
                  >
                    {done ? "✓" : eliminatedHere ? "✕" : stage.order}
                  </span>
                  <span
                    className={`${styles.miniTrailWire}${done ? ` ${styles.miniTrailWireLit}` : ""}`}
                    aria-hidden="true"
                  />
                </div>
              );
            })}
            <span
              className={`${styles.miniTrophyGoal}${runCompleted ? ` ${styles.miniTrophyWon}` : ""}${runEliminated ? ` ${styles.miniTrophyLost}` : ""}`}
              aria-hidden="true"
            >
              <NjamboIcon name={runCompleted ? "crown" : "trophy"} tone="gold" size={16} />
            </span>
          </div>

          {/* Jetons de vies physiques */}
          <div className={styles.livesPips} title={`${livesLeft}/${event.allowedLosses} vies`}>
            {Array.from({ length: event.allowedLosses }, (_, lIdx) => {
              const alive = lIdx < livesLeft;
              return (
                <span
                  key={lIdx}
                  className={`${styles.lifePip}${alive ? ` ${styles.lifeAlive}` : ` ${styles.lifeSpent}`}`}
                  aria-hidden="true"
                >
                  ♦
                </span>
              );
            })}
            <span className={styles.livesCaption}>{livesLeft}/{event.allowedLosses} vies</span>
          </div>
        </div>
      </div>

      {/* ─── PERFORATION DE BILLET AVEC ENCOCHES SEMI-CIRCULAIRES ─── */}
      <div className={styles.ticketPerforation} aria-hidden="true">
        <span className={styles.notchLeft} />
        <span className={styles.perfDashes} />
        <span className={styles.notchRight} />
      </div>

      {/* ─── SOUCHE BASSE : TRÉSOR FINAL 2,5D + BOUTON 3D ─── */}
      <div className={styles.ticketStubBody}>
        <div className={styles.prizeShowcase}>
          <span
            className={`${styles.prizeEyebrow}${runCompleted ? ` ${styles.prizeEyebrowWon}` : ""}${runEliminated ? ` ${styles.prizeEyebrowLost}` : ""}`}
          >
            {runCompleted
              ? "🏆 Grand Prix remporté ✓"
              : runEliminated
              ? "✕ Grand Prix non remporté"
              : "Grand Prix final"}
          </span>
          <div className={styles.prizeItemsRow}>
            {event.finalReward.map((reward, rIdx) => {
              const vis = rewardVisual(reward);
              return (
                <span
                  key={rIdx}
                  className={`${styles.prizeItemChip}${runCompleted ? ` ${styles.prizeItemChipWon}` : ""}${runEliminated ? ` ${styles.prizeItemChipLost}` : ""}`}
                >
                  <Image src={vis.src} unoptimized={vis.src.startsWith("http")} alt="" width={24} height={24} />
                  <strong>{vis.label}</strong>
                </span>
              );
            })}
          </div>
        </div>

        <button
          data-nj-skin="none"
          type="button"
          className={styles.galaCta}
          onClick={(e) => {
            e.stopPropagation();
            onOpenDetail(event.eventId);
          }}
        >
          <span className={styles.ctaSheen} aria-hidden="true" />
          <span className={styles.ctaCopy}>
            <strong>
              {runCompleted
                ? "PRIX REMPORTÉ · REJOUER"
                : runEliminated
                ? "NON REMPORTÉ · RECOMMENCER"
                : runActive
                ? `REPRENDRE · ÉTAPE ${Math.min(completedStages + 1, stageCount)}`
                : "OUVRIR LE PLATEAU"}
            </strong>
            <small>
              {runCompleted
                ? "Grand Prix acquis · tente un nouveau parcours"
                : runEliminated
                ? "Éliminé · ouvre le plateau pour retenter"
                : runActive
                ? `${livesLeft} vie${livesLeft > 1 ? "s" : ""} restante${livesLeft > 1 ? "s" : ""} sur ${event.allowedLosses}`
                : `${stageCount} tables à conquérir`}
            </small>
          </span>
          <span className={styles.ctaArrow} aria-hidden="true">→</span>
        </button>
      </div>
    </article>
  );
});

export const EventsScreen = memo(function EventsScreen() {
  const { navigateTo, goBack, backLabelFor, setEventDetailId } = useGame();
  const { user } = useAuth();
  const inventory = useInventory();
  const { events, eventsLoaded, error: contentError } = useLiveOpsEventsState();
  const { runs, error: runsError } = usePlayerEventRuns(user && !user.isAnonymous ? user.uid : undefined);
  const motionProfile = useMotionProfile();
  const pageActive = usePageActive();
  const tickets = useMemo(
    () => ({ bronze: 0, argent: 0, or: 0, ...(inventory.tickets ?? {}) }),
    [inventory.tickets],
  );
  const [now, setNow] = useState(() => Date.now());
  const { seasons } = useSeasons();
  const activeSeason = seasons?.[0] ?? null;
  const seasonClaimable = useMemo(
    () => Boolean(activeSeason && activeSeason.season.tiers.some((_, index) =>
      canClaimTier(activeSeason.season, activeSeason.progress, index, "free", now).ok
      || canClaimTier(activeSeason.season, activeSeason.progress, index, "premium", now).ok)),
    [activeSeason, now],
  );
  const [authOpen, setAuthOpen] = useState(false);
  const [showAllEvents, setShowAllEvents] = useState(() => events.length <= EVENTS_INITIAL_BATCH);
  const isGuest = !user || user.isAnonymous;
  const cascadeOn = motionProfile.enabled && motionProfile.allowEntranceCascade;
  const hoverOn = motionProfile.enabled && motionProfile.level !== "lite";
  const wantDecor = motionProfile.enabled && motionProfile.allowDecorativeLoop && pageActive;

  // Démarre les boucles décoratives (sparks, reflets, halos, shimmers) ~380 ms après
  // l'entrée pour conserver 100 % des animations sans surcharger la frame 0.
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

  const refreshNow = useCallback(() => setNow(Date.now()), []);

  useEffect(() => {
    if (showAllEvents || events.length <= EVENTS_INITIAL_BATCH) return;
    const timer = window.setTimeout(() => setShowAllEvents(true), 320);
    return () => window.clearTimeout(timer);
  }, [events.length, showAllEvents]);

  /* Chargeur d'assets : différé après la transition d'entrée et seulement une
     fois les événements réels connus (évite de télécharger les affiches des
     événements par défaut puis de tout remplacer). */
  useEffect(() => {
    if (!eventsLoaded) return;
    const timer = window.setTimeout(() => {
      prefetchAssets([
        ...eventsManifest(events).background,
        ...events.flatMap((event) => eventDetailManifest(event).critical),
      ]);
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [events, eventsLoaded]);

  const visibleEvents = useMemo(
    () => (showAllEvents ? events : events.slice(0, EVENTS_INITIAL_BATCH)),
    [events, showAllEvents],
  );

  const runsByEventId = useMemo(() => {
    const map = new Map<string, PlayerEventRun>();
    const rank = (status: string) =>
      status === "active" || status === "matchmaking"
        ? 0
        : status === "completed" || status === "eliminated"
        ? 1
        : 2;
    const sorted = [...runs]
      .filter((candidate) => rank(candidate.status) < 2)
      .sort((a, b) => rank(a.status) - rank(b.status) || Number(b.updatedAt ?? 0) - Number(a.updatedAt ?? 0));
    for (const candidate of sorted) {
      if (!map.has(candidate.eventId)) {
        map.set(candidate.eventId, candidate);
      }
    }
    return map;
  }, [runs]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isGuest && authOpen) setAuthOpen(false);
  }, [isGuest, authOpen]);

  const openDetail = useCallback((eventId: string) => {
    setEventDetailId(eventId);
    navigateTo("event_detail");
  }, [navigateTo, setEventDetailId]);

  const backLabel = backLabelFor("menu");

  return (
    <GameShell
      active="events"
      dock={false}
      scroll={false}
      className={styles.scene}
      contentClassName={[
        styles.frame,
        motionProfile.enabled ? styles.motionOn : "",
        hoverOn ? styles.hoverOn : "",
        cascadeOn ? styles.cascadeOn : "",
        decorOn ? styles.decorOn : "",
      ].filter(Boolean).join(" ")}
    >
      {/* ═══ AMBIANCE GALA SALON ROYAL ═══ */}
      <div className={`${styles.terAmbient}${decorOn ? ` ${styles.ambientActive}` : ""}`} aria-hidden="true">
        <span className={styles.terSpotlight} />
        {decorOn &&
          TER_SPARKS.map((spark, idx) => (
            <span
              key={idx}
              className={styles.terSpark}
              style={
                {
                  "--sx": spark.x,
                  "--ss": spark.size,
                  "--sd": spark.dur,
                  "--sdelay": spark.delay,
                  "--sway": spark.sway,
                  "--sc": spark.color,
                } as CSSProperties
              }
            />
          ))}
      </div>

      {/* ═══ HUD HAUT : RETOUR + TITRE + PORTE-BILLETS PHYSIQUES ═══ */}
      <header className={styles.hudBar}>
        <div className={styles.hudLeft}>
          <button
            data-nj-skin="none"
            type="button"
            className={styles.backBtn}
            onClick={() => goBack("menu")}
            aria-label={`Retour à ${backLabel}`}
          >
            <span aria-hidden="true">←</span>
            <span className={styles.backLabel}>{backLabel}</span>
          </button>

          <div className={styles.hudCopy}>
            <span className={styles.hudKicker}>{t("events.kicker")}</span>
            <h1>{t("events.title")}</h1>
          </div>
        </div>

        <div className={styles.hudRight}>
          {isGuest && (
            <button
              data-nj-skin="none"
              type="button"
              className={styles.guestMiniBtn}
              onClick={() => setAuthOpen(true)}
            >
              <NjamboIcon name="profile" tone="teal" size={15} />
              <span>Connexion</span>
            </button>
          )}

          <div className={styles.ticketRack} aria-label="Tes billets d'entrée">
            {(["bronze", "argent", "or"] as const).map((tier) => (
              <button
                key={tier}
                data-nj-skin="none"
                type="button"
                className={`${styles.ticketStubPill} ${styles[`tier_${tier}`]}`}
                onClick={() => navigateTo("shop")}
                title={`Tickets ${tier} : ${tickets[tier]} — Ouvrir la boutique`}
              >
                <Image src={TICKET_ART[tier]} alt="" width={19} height={19} />
                <strong>{tickets[tier]}</strong>
              </button>
            ))}
          </div>
        </div>
      </header>

      {(contentError || runsError) && (
        <div className={styles.errorStrip} role="alert">{runsError ?? contentError}</div>
      )}

      {/* ═══ PASSE DE SAISON (phase 6) ═══ */}
      {activeSeason && (
        <button data-nj-skin="none" type="button" className={styles.seasonBanner} onClick={() => navigateTo("season")}>
          <span className={styles.seasonIcon} aria-hidden="true">
            <NjamboIcon name="trophy" tone="gold" size={22} />
          </span>
          <span className={styles.seasonCopy}>
            <small>Passe de saison{activeSeason.progress.premium ? " · Premium" : ""}</small>
            <strong>{activeSeason.season.title}</strong>
          </span>
          <span className={styles.seasonPoints}>
            <strong>{activeSeason.progress.points} pts</strong>
            <small>Palier {reachedTiers(activeSeason.season, activeSeason.progress.points)}/{activeSeason.season.tiers.length}{seasonClaimable ? " · à récupérer !" : ""}</small>
          </span>
          <span aria-hidden="true">›</span>
        </button>
      )}

      {/* ═══ VITRINE DES BILLETS & AFFICHES DE GALA ═══ */}
      <section className={styles.galaStage} aria-label="Événements et tournois disponibles">
        <div className={styles.galaGrid}>
          {visibleEvents.map((event, index) => (
            <EventGalaCard
              key={event.eventId}
              event={event}
              index={index}
              run={runsByEventId.get(event.eventId)}
              ticketCount={tickets[event.ticketTier] ?? 0}
              now={now}
              cascadeOn={cascadeOn}
              loopsReady={loopsReady}
              onOpenDetail={openDetail}
              onRefreshNow={refreshNow}
            />
          ))}
        </div>
      </section>

      {/* Modale de connexion sans quitter la vitrine */}
      {(isGuest || authOpen) && (
        <GameModal
          open={authOpen}
          onClose={() => setAuthOpen(false)}
          kicker="Événements du Ter"
          title="Connecte ton compte"
          tone="gold"
        >
          {authOpen && (
            <AuthGate tone="gold" accountBar="none">
              <div className={styles.authDone}>Compte connecté ! Choisis ton événement.</div>
            </AuthGate>
          )}
        </GameModal>
      )}
    </GameShell>
  );
});
