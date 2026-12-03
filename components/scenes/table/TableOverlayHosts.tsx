"use client";

/* ═══════════════ Hôtes abonnés aux stores de la table ═══════════════
   Chaque composant ci-dessous s'abonne finement à son store externe via
   `useSyncExternalStore` afin que TableScreen ne se re-rende jamais pour :
   - les ticks du minuteur (1 Hz) ;
   - les transitions de surbrillance entre adversaires (SpotlightStore) ;
   - le glisser-déposer de la main locale (DragStateStore) ;
   - les vols de cartes, éclats, bannières, flashs, teintes, hype ;
   - le chat de table, les bulles, combos, ripostes et parades (TableSocialStore). */

import { memo, useCallback, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from "react";
import { PlayCard } from "@/components/cards/PlayCard";
import tableStyles from "../TableScreen.module.css";
import { Avatar, type OpponentPowerSlot } from "@/components/table/Avatar";
import { DepositZone } from "@/components/table/DepositZone";
import { Fan, type CardReleasePoint } from "@/components/table/Fan";
import { FlyingCard } from "@/components/table/FlyingCard";
import { PlayerHandArc, type PlayerHandArcAnchor } from "@/components/table/PlayerHandArc";
import { TableFxCanvas, type TableFxCanvasHandle } from "@/components/table/fx/TableFxCanvas";
import type { FxImpactEvent, FxTarget } from "@/components/table/fx/fxEngine";
import {
  EmoteLauncher,
  type EmoteTargetOption,
  type EmoteThrowOptions,
  type ParryPrompt,
  type RipostePrompt,
} from "@/components/table/social/EmoteLauncher";
import { TableAmbiance, type TableMood } from "@/components/table/social/TableAmbiance";
import { TableChat } from "@/components/table/social/TableChat";
import type { DeckMotionStore } from "@/components/table/zones/DeckZone";
import { NjamboIcon, NjamboMark } from "@/components/ui/Art";
import { Chip } from "@/components/ui/Chip";
import { TableLiveRegion, TableTurnSpotlight, type TableSeatEdge } from "@/components/ui/TableLayout";
import { useGsapTimeline, type MotionLevel } from "@/lib/motion";
import type { DepositedCard, Phase, Player } from "@/types/game";
import type {
  DragStateStore,
  HypeStore,
  MomentOverlay,
  SpotlightStore,
  TableOverlayStore,
  TableSocialStore,
  TransientAnimationStore,
  TurnTimerStore,
} from "./tableStores";
import { seatEdgeFor } from "./useTableLayout";

/* ── Projecteur de tour (0 re-rendu TableLayout / TableScreen) ── */
export const TurnSpotlightHost = memo(function TurnSpotlightHost({
  spotlightStore,
  playerCount,
  isGameEnded,
}: {
  spotlightStore: SpotlightStore;
  playerCount: number;
  isGameEnded: boolean;
}) {
  const getEdge = useCallback((): TableSeatEdge | null => {
    if (isGameEnded || playerCount === 0) return null;
    const seat = spotlightStore.getActiveSeat();
    if (seat === null || seat >= playerCount) return null;
    return seatEdgeFor(seat, playerCount);
  }, [isGameEnded, playerCount, spotlightStore]);

  const edge = useSyncExternalStore(spotlightStore.subscribe, getEdge, getEdge);
  return <TableTurnSpotlight edge={edge} />;
});

/* ── Avatar + Minuteur + Surbrillance par siège ── */
interface TimerAvatarProps {
  store: TurnTimerStore;
  spotlightStore: SpotlightStore;
  player: Player;
  seatIdx: number;
  isGameEnded: boolean;
  roundIntro: boolean;
  liteMotion: boolean;
  turnSeconds: number;
  size: number;
  style: CSSProperties;
  motionEnabled: boolean;
  compactHorizontal?: boolean;
  showCardCount?: boolean;
  unlimitedTime?: boolean;
  opponentPowers?: OpponentPowerSlot[];
}

export const TimerAvatar = memo(function TimerAvatar({
  store,
  spotlightStore,
  player,
  seatIdx,
  isGameEnded,
  roundIntro,
  liteMotion,
  turnSeconds,
  size,
  style,
  motionEnabled,
  compactHorizontal = false,
  showCardCount = false,
  unlimitedTime = false,
  opponentPowers,
}: TimerAvatarProps) {
  const getActive = useCallback(
    () => !isGameEnded && spotlightStore.isSeatActive(seatIdx),
    [isGameEnded, seatIdx, spotlightStore],
  );
  const active = useSyncExternalStore(spotlightStore.subscribe, getActive, getActive);
  const seconds = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  const className = [
    "nj-avatar-seat",
    motionEnabled && active ? "nj-avatar-seat-active" : "",
    motionEnabled && !liteMotion && roundIntro ? "nj-round-seat-reveal" : "",
    motionEnabled && active && !unlimitedTime && seconds <= 5 ? "nj-avatar-seat-urgent" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={className} style={style} data-academy-anchor={`seat:${seatIdx}`}>
      <Avatar
        p={player}
        seatIdx={seatIdx}
        active={active}
        seconds={active ? seconds : turnSeconds}
        turnSeconds={turnSeconds}
        size={size}
        compactHorizontal={compactHorizontal}
        showCardCount={showCardCount}
        unlimitedTime={unlimitedTime}
        opponentPowers={opponentPowers}
      />
    </div>
  );
});

/* ── Arche cosmétique abonnée au SpotlightStore pour SON siège uniquement ── */
export const SeatHandArcHost = memo(function SeatHandArcHost({
  spotlightStore,
  seatIdx,
  isGameEnded,
  edge,
  customAnchor,
  width,
  height,
  dealing,
  finalTrick,
  sideTop,
  topPadPx,
  assetUrl,
  animated,
  motionEnabled,
}: {
  spotlightStore: SpotlightStore;
  seatIdx: number;
  isGameEnded: boolean;
  edge: TableSeatEdge;
  customAnchor?: PlayerHandArcAnchor;
  width: number;
  height: number;
  dealing: boolean;
  finalTrick: boolean;
  sideTop: string;
  topPadPx: number;
  assetUrl?: string | null;
  animated: boolean;
  motionEnabled: boolean;
}) {
  const getActive = useCallback(
    () => !isGameEnded && spotlightStore.isSeatActive(seatIdx),
    [isGameEnded, seatIdx, spotlightStore],
  );
  const active = useSyncExternalStore(spotlightStore.subscribe, getActive, getActive);

  return (
    <PlayerHandArc
      edge={edge}
      customAnchor={customAnchor}
      width={width}
      height={height}
      active={active}
      dealing={dealing}
      finalTrick={finalTrick}
      sideTop={sideTop}
      topPadPx={topPadPx}
      assetUrl={assetUrl}
      animated={animated}
      motionEnabled={motionEnabled}
    />
  );
});

/* ── Main de joueur abonnée au SpotlightStore pour SON siège uniquement ── */
export const SeatFanHost = memo(function SeatFanHost({
  spotlightStore,
  player,
  seatIdx,
  edge,
  anchor,
  isGameEnded,
  phase,
  roundIntro,
  liteMotion,
  motionEnabled,
  forceExpanded,
  playerHandTuckY,
  fanHb,
  cardW,
  playerCount,
  dealing,
  dealPerCardMs,
  dealFlightMs,
  dealStepMs,
  dealLaunchMs,
  dealOffsetMs,
  legal,
  focusedCardIdx,
  armedCardIdx,
  autoSortHand = false,
  winningCardIds,
  ngataDoubleCardIds,
  onCardClick,
  getDropRect,
  getDeckRect,
  onDragActive,
  finalTrick,
  alwaysVisibleOpp = false,
  playerRestScale = 0.74,
  oppRestScale = 0.72,
  oppExpandedScale = 1.04,
  oppRestDy,
  oppExpandedDy,
}: {
  spotlightStore: SpotlightStore;
  player: Player;
  seatIdx: number;
  edge: TableSeatEdge;
  anchor: { left: string; top: string; angle: number };
  isGameEnded: boolean;
  phase: Phase;
  roundIntro: boolean;
  liteMotion: boolean;
  motionEnabled: boolean;
  forceExpanded: boolean;
  playerHandTuckY: number;
  fanHb: number;
  cardW: number;
  playerCount: number;
  dealing: boolean;
  dealPerCardMs: number;
  dealFlightMs: number;
  dealStepMs: number;
  dealLaunchMs?: number[];
  dealOffsetMs: number;
  legal: number[] | null;
  focusedCardIdx?: number | null;
  armedCardIdx?: number | null;
  autoSortHand?: boolean;
  winningCardIds?: ReadonlySet<string>;
  ngataDoubleCardIds?: ReadonlySet<string>;
  onCardClick: (cardIdx: number, release?: CardReleasePoint) => void;
  getDropRect?: () => DOMRect | null;
  getDeckRect?: () => DOMRect | null;
  onDragActive?: (active: boolean) => void;
  finalTrick: boolean;
  alwaysVisibleOpp?: boolean;
  playerRestScale?: number;
  oppRestScale?: number;
  oppExpandedScale?: number;
  oppRestDy?: number;
  oppExpandedDy?: number;
}) {
  const getSpotlight = useCallback(
    () => !isGameEnded && spotlightStore.isSeatActive(seatIdx),
    [isGameEnded, seatIdx, spotlightStore],
  );
  const isSeatSpotlight = useSyncExternalStore(spotlightStore.subscribe, getSpotlight, getSpotlight);

  const isSeatExpanded = player.isYou
    ? isSeatSpotlight || phase === "dealing" || forceExpanded
    : isSeatSpotlight || forceExpanded;

  const dy = player.isYou
    ? isSeatExpanded
      ? 0
      : playerHandTuckY
    : alwaysVisibleOpp
      ? isSeatExpanded
        ? (oppExpandedDy ?? -Math.round(fanHb * 0.14))
        : (oppRestDy ?? 0)
      : edge === "top"
        ? isSeatExpanded
          ? -Math.round(fanHb * 0.14)
          : Math.round(fanHb * 0.52)
        : isSeatExpanded
          ? -Math.round(fanHb * 0.3)
          : Math.round(fanHb * 0.24);
  const seatScale = player.isYou
    ? isSeatExpanded
      ? 1
      : playerRestScale
    : isSeatExpanded
      ? oppExpandedScale
      : oppRestScale;
  const handTransform = `translate(-50%,-50%) rotate(${anchor.angle}deg) translateY(${dy}px) scale(${seatScale})`;
  const handTransition = motionEnabled
    ? isSeatExpanded
      ? "transform 360ms cubic-bezier(0.22, 1.12, 0.36, 1)"
      : "transform 340ms cubic-bezier(0.25, 0.9, 0.35, 1)"
    : undefined;

  return (
    <div
      className={`nj-hand-seat${motionEnabled && !liteMotion && roundIntro ? " nj-round-hand-reveal" : ""}`}
      data-seat-edge={edge}
      data-player-hand={player.isYou || undefined}
      data-hand-expanded={isSeatExpanded ? "true" : "false"}
      style={
        {
          position: "absolute",
          left: anchor.left,
          top: anchor.top,
          transform: handTransform,
          transition: handTransition,
          willChange: motionEnabled && (isSeatSpotlight || dealing) ? "transform" : undefined,
          zIndex: player.isYou ? 30 : isSeatSpotlight ? 17 : 15,
          "--seat-delay": `${seatIdx * 90}ms`,
        } as CSSProperties
      }
    >
      <Fan
        cards={player.hand}
        w={cardW}
        faceUp={player.isYou}
        seatIdx={seatIdx}
        seatAngle={anchor.angle}
        playerCount={playerCount}
        dealing={dealing}
        dealPerCardMs={dealPerCardMs}
        dealFlightMs={dealFlightMs}
        dealStepMs={dealStepMs}
        dealLaunchMs={dealLaunchMs}
        dealOffsetMs={dealOffsetMs}
        legal={player.isYou ? legal : null}
        focusedCardIdx={player.isYou ? focusedCardIdx : null}
        armedCardIdx={player.isYou ? armedCardIdx : null}
        autoSortHand={player.isYou && autoSortHand}
        winningCardIds={player.isYou ? winningCardIds : undefined}
        ngataDoubleCardIds={player.isYou ? ngataDoubleCardIds : undefined}
        onCardClick={onCardClick}
        motionOn={motionEnabled}
        getDropRect={player.isYou ? getDropRect : undefined}
        getDeckRect={getDeckRect}
        onDragActive={player.isYou ? onDragActive : undefined}
        activeTurn={!player.isYou && isSeatSpotlight}
        finalTrick={finalTrick}
      />
    </div>
  );
});

/* ── Dépôt abonné au DragStateStore (uniquement siège 0) ── */
const noopSubscribe = () => () => {};
const getFalse = () => false;

export const SeatDepositHost = memo(function SeatDepositHost({
  dragStore,
  seatIdx,
  isYou,
  isYourTurn,
  deposit,
  w,
  active,
  isDominant,
  effects,
  pos,
}: {
  dragStore: DragStateStore;
  seatIdx: number;
  isYou: boolean;
  isYourTurn: boolean;
  deposit: DepositedCard[];
  w: number;
  active: boolean;
  isDominant: boolean;
  effects: boolean;
  pos: { left: string; top: string };
}) {
  const isDragging = useSyncExternalStore(
    isYou ? dragStore.subscribe : noopSubscribe,
    isYou ? dragStore.getSnapshot : getFalse,
    getFalse,
  );
  const depositClass = effects
    ? isDominant
      ? "nj-deposit-seat nj-deposit-seat-dominant"
      : active
        ? "nj-deposit-seat nj-deposit-seat-active"
        : "nj-deposit-seat"
    : undefined;

  return (
    <div
      className={depositClass}
      data-academy-anchor={`deposit:${seatIdx}`}
      style={{
        position: "absolute",
        left: pos.left,
        top: pos.top,
        transform: "translate(-50%,-50%)",
        zIndex: isDominant ? 18 : 10,
      }}
    >
      <DepositZone
        seatIdx={seatIdx}
        deposit={deposit}
        w={w}
        active={active}
        isDominant={isDominant}
        dropReady={isYou && isYourTurn && isDragging}
        effects={effects}
      />
    </div>
  );
});

/* ── Calque vols, éclats de secours et bulles de réaction ── */
export const TransientAnimationLayer = memo(function TransientAnimationLayer({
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

export const TableBanner = memo(function TableBanner({
  deckStore,
  overlayStore,
  isGameEnded,
  suppressed = false,
  portrait,
  motionEnabled,
}: {
  deckStore: DeckMotionStore;
  overlayStore: TableOverlayStore;
  isGameEnded: boolean;
  /** Masque la bannière quand une annonce prioritaire (pouvoir ou moment cérémoniel) occupe déjà l'écran. */
  suppressed?: boolean;
  portrait: boolean;
  motionEnabled: boolean;
}) {
  const deckStage = useSyncExternalStore(deckStore.subscribe, deckStore.getStage, deckStore.getStage);
  const banner = useSyncExternalStore(overlayStore.subscribe, overlayStore.getBanner, overlayStore.getBanner);
  const text = banner || (deckStage === "shuffling" ? "Mélange des cartes…" : "");
  if (isGameEnded || suppressed || !text) return null;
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

export const TableGoldFlashHost = memo(function TableGoldFlashHost({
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

export const TableLiveRegionHost = memo(function TableLiveRegionHost({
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

export const TableReactionHost = memo(function TableReactionHost({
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

export const TableFxCanvasHost = memo(function TableFxCanvasHost({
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
  canvasRef: RefObject<TableFxCanvasHandle | null>;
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

export const TableAmbianceHost = memo(function TableAmbianceHost({
  hypeStore,
  overlayStore,
  showParallax,
  parallaxLightRef,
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
  parallaxLightRef?: RefObject<HTMLDivElement | null>;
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
      parallaxLightRef={parallaxLightRef}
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

/* ── Hôte social (chat + lanceur d'émojis abonnés au TableSocialStore) ── */
export const TableSocialHost = memo(function TableSocialHost({
  socialStore,
  showChat,
  chatQuickPhrases,
  chatAllowFreeText,
  chatMaxLength,
  chatCooldownMs,
  chatShowTicker,
  chatAllowLikes,
  showEmoteLauncher,
  activeEmotePack,
  emoteTargets,
  allowPotTarget,
  allowCharged,
  allowDrag,
  allowRicochet,
  allowRiposte,
  allowParry,
  emoteCooldownMs,
  bottomOffset,
  leftOffsetPx = 0,
  seatPosition,
  onSendChat,
  onLikeBubble,
  onThrowEmote,
  onSelfBubble,
  onRiposte,
  onParry,
}: {
  socialStore: TableSocialStore;
  showChat: boolean;
  chatQuickPhrases: readonly string[];
  chatAllowFreeText: boolean;
  chatMaxLength: number;
  chatCooldownMs: number;
  chatShowTicker: boolean;
  chatAllowLikes: boolean;
  showEmoteLauncher: boolean;
  activeEmotePack: readonly string[];
  emoteTargets: readonly EmoteTargetOption[];
  allowPotTarget: boolean;
  allowCharged: boolean;
  allowDrag: boolean;
  allowRicochet: boolean;
  allowRiposte: boolean;
  allowParry: boolean;
  emoteCooldownMs: number;
  bottomOffset: number;
  leftOffsetPx?: number;
  seatPosition: (uiIdx: number) => { left: string; top: string };
  onSendChat: (text: string, quick: boolean) => void;
  onLikeBubble: (key: string) => void;
  onThrowEmote: (emoji: string, target: FxTarget, options?: EmoteThrowOptions) => void;
  onSelfBubble: (emoji: string) => void;
  onRiposte: (prompt: RipostePrompt) => void;
  onParry: (prompt: ParryPrompt) => void;
}) {
  const social = useSyncExternalStore(
    socialStore.subscribe,
    socialStore.getSnapshot,
    socialStore.getSnapshot,
  );
  const unified = showChat && showEmoteLauncher;
  const [activeTab, setActiveTab] = useState<"emote" | "chat" | null>(null);
  const [seenChatCount, setSeenChatCount] = useState(0);
  const unreadChat = activeTab === "chat" ? 0 : Math.max(0, social.chatMessages.length - seenChatCount);

  const openTab = (tab: "emote" | "chat" | null) => {
    setActiveTab(tab);
    if (tab === "chat") setSeenChatCount(social.chatMessages.length);
  };

  return (
    <>
      {showChat && (
        <TableChat
          messages={social.chatMessages}
          bubbles={social.chatBubbles}
          quickPhrases={chatQuickPhrases}
          allowFreeText={chatAllowFreeText}
          maxLength={chatMaxLength}
          cooldownMs={chatCooldownMs}
          showTicker={chatShowTicker}
          allowLikes={chatAllowLikes}
          bottomOffset={bottomOffset}
          leftOffsetPx={leftOffsetPx}
          externalOpen={unified ? activeTab === "chat" : undefined}
          onOpenChange={unified ? (next) => openTab(next ? "chat" : null) : undefined}
          hideToggle={unified}
          seatPosition={seatPosition}
          onSend={onSendChat}
          onLikeBubble={onLikeBubble}
        />
      )}
      {showEmoteLauncher && (
        <EmoteLauncher
          emotes={activeEmotePack}
          targets={emoteTargets}
          allowPotTarget={allowPotTarget}
          allowCharged={allowCharged}
          allowDrag={allowDrag}
          allowRicochet={allowRicochet}
          comboCount={allowRiposte ? social.emoteCombo : 0}
          ripostePrompt={allowRiposte ? social.ripostePrompt : null}
          parryPrompt={allowParry ? social.parryPrompt : null}
          cooldownMs={emoteCooldownMs}
          bottomOffset={bottomOffset}
          leftOffsetPx={leftOffsetPx}
          externalOpen={unified ? activeTab === "emote" : undefined}
          onOpenChange={unified ? (next) => openTab(next ? "emote" : null) : undefined}
          hideToggle={unified}
          onThrow={onThrowEmote}
          onSelfBubble={onSelfBubble}
          onRiposte={onRiposte}
          onParry={onParry}
        />
      )}
      {unified && (
        <div
          className={tableStyles.socialUnifiedDock}
          style={
            {
              "--nj-social-bottom": `${bottomOffset}px`,
              "--nj-social-left-offset": `${leftOffsetPx}px`,
            } as CSSProperties
          }
          data-social-unified-dock="true"
        >
          <button
            data-nj-skin="none"
            type="button"
            className={tableStyles.socialUnifiedBtn}
            aria-expanded={activeTab !== null}
            aria-label={activeTab !== null ? "Fermer le social" : "Ouvrir émojis et chat"}
            onClick={() => openTab(activeTab !== null ? null : "emote")}
          >
            <span>{activeTab !== null ? "×" : "💬"}</span>
            {activeTab === null && unreadChat > 0 && (
              <span className={tableStyles.socialUnifiedBadge}>{unreadChat > 9 ? "9+" : unreadChat}</span>
            )}
          </button>
          {activeTab !== null && (
            <div className={tableStyles.socialUnifiedTabs} role="tablist" aria-label="Outils sociaux">
              <button
                data-nj-skin="none"
                type="button"
                role="tab"
                aria-selected={activeTab === "emote"}
                className={`${tableStyles.socialUnifiedTab}${activeTab === "emote" ? ` ${tableStyles.socialUnifiedTabActive}` : ""}`}
                onClick={() => openTab("emote")}
              >
                🌶️ Émojis
              </button>
              <button
                data-nj-skin="none"
                type="button"
                role="tab"
                aria-selected={activeTab === "chat"}
                className={`${tableStyles.socialUnifiedTab}${activeTab === "chat" ? ` ${tableStyles.socialUnifiedTabActive}` : ""}`}
                onClick={() => openTab("chat")}
              >
                💬 Chat{unreadChat > 0 ? ` (${unreadChat})` : ""}
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
});

/* ── Overlay cérémoniel GSAP (ouverture, victoire, Ngata) ── */
export const GameMomentOverlay = memo(function GameMomentOverlay({
  moment,
  motionLevel,
}: {
  moment: MomentOverlay;
  motionLevel: MotionLevel;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const lite = motionLevel === "lite";
  const balanced = motionLevel === "balanced";

  useGsapTimeline(!lite, rootRef, (gsap) => {
    const durationSec = Math.max(0.72, ((moment.durationMs ?? 1550) / 1000) * (lite ? 0.62 : balanced ? 0.8 : 1));
    const exitLead = lite ? 0.22 : balanced ? 0.28 : 0.34;
    const exitAt = Math.max(lite ? 0.48 : 0.72, durationSec - exitLead);
    const cross = exitAt + 0.34;

    const tl = gsap.timeline({ defaults: { ease: "power3.out" } });

    tl.fromTo(rootRef.current, { opacity: 0 }, { opacity: 1, duration: 0.16 }, 0)
      .to(rootRef.current, { opacity: 0, duration: 0.32, ease: "power1.in" }, exitAt + 0.02);

    tl.fromTo(".nj-moment-halo",
      { opacity: 0, scale: 0.72, rotate: -18 },
      { opacity: 0.95, scale: 1, rotate: 6, duration: 0.5, ease: "power2.out" }, 0)
      .to(".nj-moment-halo", { opacity: 0, scale: 1.18, rotate: 36, duration: 0.6, ease: "power1.in" }, exitAt - 0.15);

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
});
