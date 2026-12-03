"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { GAME_CONFIG } from "@/config/gameConfig";
import { MotionCard } from "@/components/cards/MotionCard";
import type { DealOrigin } from "@/components/cards/PlayCard";
import { useRegisterZone, type HandHighlightStyle, type ZoneKey } from "@/components/table/zones/ZoneRegistry";
import { angleFromDeckToHand, shortestAngleDelta } from "@/components/table/zones/deckAim";
import { elementCenterAndScale } from "@/components/table/zones/zonePose";
import { fanPose, fanRestLift } from "@/engine/anim/v2/pose";
import { triggerHaptic } from "@/lib/haptics";
import type { MotionProps, PanInfo } from "motion/react";
import type { Card } from "@/types/game";
import styles from "./Fan.module.css";

/* ═══════════════ FILE: components/table/Fan.tsx ═══════════════
   Éventail générique : le siège fait pivoter l'éventail entier,
   donc le même composant sert pour le bas, la gauche, le haut, la droite.
   - Distribution réelle : mesure le vecteur exact (pioche centrale → chaque
     carte) dans le repère pivoté du siège pour un vol 100% GPU sans lag.
   - Clé React stable (`card.id`) : aucun démontage/remontage de la main
     quand une carte est jouée.
   - Glisser-déposer + flick par vélocité + redressement dynamique sous le doigt
     + lancement du vol depuis le point exact de relâchement. */

export interface CardReleasePoint {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Ordre d'affichage alterné noir / rouge / noir / rouge pour distinguer les couleurs en un clin d'œil. */
const SUIT_SORT_ORDER: Record<string, number> = {
  "♠": 0,
  "♥": 1,
  "♣": 2,
  "♦": 3,
};

/** Calcule l'indice de slot visuel (0..k-1) de chaque carte triée par couleur puis valeur croissante,
 *  sans déplacer les nœuds DOM (les index moteur et les ancrages ZoneRegistry restent 100 % alignés). */
export function computeSortedHandSlots(
  cards: readonly Pick<Card, "id" | "suit" | "value">[],
  collapsedIds?: ReadonlySet<string>,
): number[] {
  const visible = cards
    .map((card, index) => ({ card, index }))
    .filter(({ card }) => !(collapsedIds?.has(card.id) ?? false));
  visible.sort((a, b) => {
    const suitDiff = (SUIT_SORT_ORDER[a.card.suit] ?? 9) - (SUIT_SORT_ORDER[b.card.suit] ?? 9);
    if (suitDiff !== 0) return suitDiff;
    if (a.card.value !== b.card.value) return a.card.value - b.card.value;
    return a.card.id.localeCompare(b.card.id);
  });
  const slots = new Array<number>(cards.length).fill(0);
  visible.forEach(({ index }, slot) => {
    slots[index] = slot;
  });
  return slots;
}

interface FanProps {
  cards: Card[];
  w: number;
  faceUp: boolean;
  seatIdx: number;
  seatAngle?: number;
  playerCount: number;
  dealing: boolean;
  /** Rythme de la donne de la partie (défaut : celui du jeu). */
  dealPerCardMs?: number;
  dealFlightMs?: number;
  /** Cadence totale entre deux lancements (délai + rotation de la pioche). Défaut : dealPerCardMs. */
  dealStepMs?: number;
  /** Décalage avant la 1re carte distribuée (ms — dure le temps du mélange du paquet). */
  dealOffsetMs?: number;
  /** Départ de chaque carte de ce joueur après le mélange (ms, calendrier de la pioche). Prioritaire sur `dealStepMs`. */
  dealLaunchMs?: number[];
  legal: number[] | null;
  /** Index de carte focalisée au clavier (← / → sur desktop). */
  focusedCardIdx?: number | null;
  /** Index de carte pré-sélectionnée (mode 2-taps mobile). */
  armedCardIdx?: number | null;
  /** Trie visuellement la main du joueur par couleur & valeur (sans casser les index moteur). */
  autoSortHand?: boolean;
  /** Cartes jouables qui battent la carte dominante actuelle du pli (repère discret or). */
  winningCardIds?: ReadonlySet<string>;
  /** Cartes « 3 » jouables au 5e pli Ngata qui doublent les gains (pastille ×2). */
  ngataDoubleCardIds?: ReadonlySet<string>;
  onCardClick: (cardIdx: number, release?: CardReleasePoint) => void;
  /** Vrai si les animations sont activées (drag + hover). */
  motionOn?: boolean;
  /** Rect de la zone de dépôt cible (viewport) pour le hit-test du drag. */
  getDropRect?: () => DOMRect | null;
  /** Rect de la pioche centrale (viewport) pour faire partir la donne du paquet. */
  getDeckRect?: () => DOMRect | null;
  /** Notifie la table quand le joueur glisse une carte (illumine le dépôt cible). */
  onDragActive?: (active: boolean) => void;
  /** Vrai quand ce siège adverse est en surbrillance pour son tour (lueur + vague de réflexion). */
  activeTurn?: boolean;
  /** Vrai au 5e pli décisif (Ngata) : teinte or-rubis sur la lueur adverse. */
  finalTrick?: boolean;
}

/** Le point (viewport) est-il à l'intérieur du rect, avec une marge tolérante ? */
function pointInside(point: { x: number; y: number }, r: DOMRect, pad = 92): boolean {
  return (
    point.x >= r.left - pad &&
    point.x <= r.right + pad &&
    point.y >= r.top - pad &&
    point.y <= r.bottom + pad
  );
}

const HIGHLIGHT_CLASS: Record<HandHighlightStyle, string> = {
  recommend: "nj-recommended-card",
  swapped: "nj-swapped-card",
  locked: "nj-locked-card",
  boosted: "nj-boosted-card",
};

const TAP_ONLY_ANIM: MotionProps = { whileTap: { scale: 1.04 } };

interface FanCardProps {
  card: Card;
  index: number;
  w: number;
  faceUp: boolean;
  selectable: boolean;
  playable: boolean;
  draggable: boolean;
  focused: boolean;
  armed: boolean;
  visualSlot: number;
  cardClassName?: string;
  rot: number;
  lift: number;
  dim: boolean;
  isCollapsed: boolean;
  isHidden: boolean;
  shiftX: number;
  reflowTransition?: string;
  dealDelay: number | null;
  dealDuration: number;
  dealOrigin: DealOrigin | null;
  onPick?: (cardIdx: number) => void;
  onCardClick: (cardIdx: number, release?: CardReleasePoint) => void;
  onDragActive?: (active: boolean) => void;
  getDropRect?: () => DOMRect | null;
}

const FanCard = memo(function FanCard({
  card,
  index,
  w,
  faceUp,
  selectable,
  playable,
  draggable,
  focused,
  armed,
  visualSlot,
  cardClassName,
  rot,
  lift,
  dim,
  isCollapsed,
  isHidden,
  shiftX,
  reflowTransition,
  dealDelay,
  dealDuration,
  dealOrigin,
  onPick,
  onCardClick,
  onDragActive,
  getDropRect,
}: FanCardProps) {
  const handleTap = useCallback(() => {
    if (selectable && onPick) onPick(index);
    else if (playable) onCardClick(index);
  }, [index, onCardClick, onPick, playable, selectable]);

  const cardStyle = useMemo<CSSProperties>(
    () => ({
      marginLeft: index === 0 ? 0 : -(w * 0.5),
      translate: shiftX !== 0 ? `${shiftX}px 0` : undefined,
      visibility: isHidden ? "hidden" : "visible",
      pointerEvents: isCollapsed ? "none" : undefined,
      transition: reflowTransition,
      zIndex: focused || armed ? 60 : faceUp ? visualSlot + 1 : undefined,
      ...(!faceUp ? { "--opp-idx": index } : {}),
    } as CSSProperties),
    [armed, faceUp, focused, index, isCollapsed, isHidden, reflowTransition, shiftX, visualSlot, w],
  );

  const anim = useMemo<MotionProps | undefined>(() => {
    if (draggable) {
      return {
        drag: true,
        dragSnapToOrigin: true,
        dragElastic: 0.42,
        whileHover: { y: -w * 0.16, scale: 1.05 },
        whileTap: { scale: 1.04 },
        // Redresse la carte vers 0° sous le doigt/curseur pendant le drag.
        whileDrag: { scale: 1.14, rotate: -rot, zIndex: 200 },
        onDragStart: () => {
          onDragActive?.(true);
          triggerHaptic("cardTap");
        },
        onDragEnd: (_e: unknown, info: PanInfo) => {
          onDragActive?.(false);
          const r = getDropRect?.();
          const swipedUp = info.offset.y < -60;
          const flickedUp = info.velocity.y < -320 && info.offset.y < -22;
          if (swipedUp || flickedUp || (r && pointInside(info.point, r))) {
            onCardClick(index, {
              x: info.point.x,
              y: info.point.y,
              width: w,
              height: w * 1.45,
            });
          }
        },
      };
    }
    return playable ? TAP_ONLY_ANIM : undefined;
  }, [draggable, getDropRect, index, onCardClick, onDragActive, playable, rot, w]);

  return (
    <MotionCard
      className={cardClassName}
      academyCard={faceUp ? card.id : undefined}
      card={card}
      hidden={!faceUp}
      w={w}
      rot={focused || armed ? 0 : rot}
      lift={focused || armed ? -w * 0.36 : lift}
      dim={dim}
      glow={playable || focused || armed}
      onClick={selectable || playable ? handleTap : undefined}
      dealDelay={dealDelay}
      dealDuration={dealDuration}
      dealOrigin={dealOrigin}
      style={cardStyle}
      anim={anim}
    />
  );
});

interface HandHighlight {
  style: HandHighlightStyle;
  cardIdx?: number;
  cardIds?: string[];
}

interface HandSelection {
  filter: (card: Card, cardIdx: number) => boolean;
  onPick: (cardIdx: number) => void;
}

export const Fan = memo(function Fan({
  cards,
  w,
  faceUp,
  seatIdx,
  seatAngle = 0,
  playerCount,
  dealing,
  dealPerCardMs = GAME_CONFIG.anim.dealPerCard,
  dealFlightMs = GAME_CONFIG.anim.dealFlight,
  dealStepMs,
  dealOffsetMs = 0,
  dealLaunchMs,
  legal,
  focusedCardIdx = null,
  armedCardIdx = null,
  autoSortHand = false,
  winningCardIds,
  ngataDoubleCardIds,
  onCardClick,
  motionOn = true,
  getDropRect,
  getDeckRect,
  onDragActive,
  activeTurn = false,
  finalTrick = false,
}: FanProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [highlight, setHighlight] = useState<HandHighlight | null>(null);
  const [hiddenIndexes, setHiddenIndexes] = useState<Set<number>>(() => new Set());
  const [selection, setSelection] = useState<HandSelection | null>(null);
  const [dealOrigins, setDealOrigins] = useState<DealOrigin[] | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectionRef = useRef<HandSelection | null>(null);
  const [collapsed, setCollapsed] = useState<{ ids: Set<string>; ms: number }>(() => ({ ids: new Set(), ms: 0 }));
  const [room, setRoom] = useState<{ count: number; ms: number }>({ count: 0, ms: 0 });
  const [dimKeep, setDimKeep] = useState<Set<string> | null>(null);
  const [tempHidden, setTempHidden] = useState<Set<string>>(() => new Set());
  const motifTimers = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  const roomRef = useRef(room);
  roomRef.current = room;
  const later = (ms: number, fn: () => void) => { motifTimers.current.push(setTimeout(fn, ms)); };
  const idsOf = (idxs: number[]) => idxs.map((i) => cardsRef.current[i]?.id).filter((id): id is string => !!id);
  useEffect(() => () => motifTimers.current.forEach(clearTimeout), []);

  const handKey = cards.map((card) => card.id).join(",");
  useLayoutEffect(() => {
    setRoom((current) => (current.count ? { count: 0, ms: 0 } : current));
    setCollapsed((current) => (current.ids.size ? { ids: new Set(), ms: 0 } : current));
    setHiddenIndexes((current) => (current.size ? new Set() : current));
  }, [handKey]);

  const computePoseOf = (cardIdx: number, count?: number) => {
    const root = rootRef.current;
    if (!root) return null;
    const n = count ?? cardsRef.current.length;
    const { x, y, scale } = elementCenterAndScale(root, seatAngle);
    const current = n === cardsRef.current.length;
    const visualIdx =
      current && faceUp && autoSortHand && !dealing && cardIdx >= 0 && cardIdx < cardsRef.current.length
        ? computeSortedHandSlots(cardsRef.current)[cardIdx]
        : cardIdx;
    const lift = (index: number, total: number) =>
      (current && faceUp && legal?.includes(index) ? -w * 0.24 : fanRestLift(index, total)) * scale;
    return fanPose(
      { center: { x, y }, axis: seatAngle, cardWidth: w * scale, step: (w / 2) * scale, rotStep: 8, face: faceUp ? 0 : 180, lift },
      visualIdx,
      n,
    );
  };

  const cardRect = useCallback((cardIdx: number): DOMRect | null => {
    const children = rootRef.current?.children;
    if (!children || children.length === 0) return rootRef.current?.getBoundingClientRect() ?? null;
    const clamped = Math.max(0, Math.min(children.length - 1, cardIdx));
    const el = children[clamped] as HTMLElement | undefined;
    return el?.getBoundingClientRect() ?? rootRef.current?.getBoundingClientRect() ?? null;
  }, []);

  useRegisterZone(`hand:${seatIdx}` as ZoneKey, {
    getRect: () => rootRef.current?.getBoundingClientRect() ?? null,
    getElement: () => rootRef.current,
    getCardRect: cardRect,
    highlightCards: ({ cardIdx, cardIds, style, durationMs }) => {
      setHighlight({ style, cardIdx, cardIds });
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = setTimeout(() => {
        setHighlight(null);
        highlightTimerRef.current = null;
      }, durationMs);
    },
    setHiddenCard: (cardIdx: number | null) =>
      setHiddenIndexes((current) => {
        if (cardIdx == null) return current.size ? new Set() : current;
        if (current.size === 1 && current.has(cardIdx)) return current;
        return new Set([cardIdx]);
      }),
    setHiddenCards: (cardIdxs: number[]) =>
      setHiddenIndexes((current) => {
        if (cardIdxs.length === 0 && current.size === 0) return current;
        return new Set(cardIdxs);
      }),
    beginSelection: (filter: HandSelection["filter"], onPick: HandSelection["onPick"]) => {
      const sel: HandSelection = { filter, onPick };
      selectionRef.current = sel;
      setSelection(sel);
      return () => {
        if (selectionRef.current === sel) {
          selectionRef.current = null;
          setSelection(null);
        }
      };
    },
    cardCount: () => cardsRef.current.length,
    getCardSlot: (cardIdx: number) => {
      const root = rootRef.current;
      if (!root) return null;
      const el = root.children[cardIdx] as HTMLElement | undefined;
      if (!el) {
        const pose = computePoseOf(cardIdx, cardsRef.current.length + roomRef.current.count);
        return pose ? { x: pose.x, y: pose.y, width: pose.width, rotate: pose.rotate } : null;
      }
      const box = el.getBoundingClientRect();
      const rootBox = root.getBoundingClientRect();
      const scale = Math.sqrt((rootBox.width * rootBox.height) / Math.max(1, root.offsetWidth * root.offsetHeight));
      const total = root.children.length + roomRef.current.count;
      return { x: box.left + box.width / 2, y: box.top + box.height / 2, width: el.offsetWidth * scale, rotate: seatAngle + (cardIdx - (total - 1) / 2) * 8 };
    },
    collapseCards: (cardIdxs: number[], durationMs: number) => {
      const ids = idsOf(cardIdxs);
      if (ids.length === 0) return;
      setCollapsed((current) => ({ ids: new Set([...current.ids, ...ids]), ms: durationMs }));
      later(6000, () =>
        setCollapsed((current) => {
          if (!ids.some((id) => current.ids.has(id))) return current;
          return { ids: new Set([...current.ids].filter((id) => !ids.includes(id))), ms: current.ms };
        }),
      );
    },
    makeRoom: (count: number, durationMs: number) => {
      setRoom({ count, ms: durationMs });
      later(durationMs + 2500, () => setRoom((current) => (current.count === count ? { count: 0, ms: 0 } : current)));
    },
    dimCards: (keepIdxs: number[], durationMs: number) => {
      setDimKeep(new Set(idsOf(keepIdxs)));
      later(durationMs, () => setDimKeep(null));
    },
    hideCardsFor: (cardIdxs: number[], durationMs: number) => {
      const ids = idsOf(cardIdxs);
      if (ids.length === 0) return;
      setTempHidden((current) => new Set([...current, ...ids]));
      later(durationMs, () =>
        setTempHidden((current) => {
          if (!ids.some((id) => current.has(id))) return current;
          return new Set([...current].filter((id) => !ids.includes(id)));
        }),
      );
    },
    hideCardsUntil: (entries: Array<{ index: number; durationMs: number }>) => {
      const items = entries
        .map(({ index, durationMs }) => ({ id: cardsRef.current[index]?.id, durationMs }))
        .filter((item): item is { id: string; durationMs: number } => Boolean(item.id));
      if (items.length === 0) return;
      setTempHidden((current) => {
        const next = new Set(current);
        for (const item of items) next.add(item.id);
        return next;
      });
      for (const { id, durationMs } of items) {
        later(durationMs, () =>
          setTempHidden((current) => {
            if (!current.has(id)) return current;
            const next = new Set(current);
            next.delete(id);
            return next;
          }),
        );
      }
    },
    poseOf: computePoseOf,
  });

  useLayoutEffect(() => {
    if (!dealing || cards.length === 0) {
      setDealOrigins(null);
      return;
    }
    const root = rootRef.current;
    const deckRect = getDeckRect?.() ?? null;
    if (!root || !deckRect) {
      setDealOrigins(null);
      return;
    }
    const deckCx = deckRect.left + deckRect.width / 2;
    const deckCy = deckRect.top + deckRect.height / 2;
    const rad = (seatAngle * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const scale = Math.max(0.45, Math.min(1.05, deckRect.width / Math.max(24, w)));
    const rootRect = root.getBoundingClientRect();
    const aim = angleFromDeckToHand(
      { x: deckCx, y: deckCy },
      { x: rootRect.left + rootRect.width / 2, y: rootRect.top + rootRect.height / 2 },
      seatAngle,
    );
    const rot = shortestAngleDelta(0, aim - seatAngle);
    const startRot = rot > 90 ? rot - 180 : rot <= -90 ? rot + 180 : rot;

    const origins: DealOrigin[] = Array.from({ length: cards.length }, (_, ci) => {
      const child = root.children[ci] as HTMLElement | undefined;
      const box = child?.getBoundingClientRect() ?? rootRect;
      const wx = deckCx - (box.left + box.width / 2);
      const wy = deckCy - (box.top + box.height / 2);
      return {
        dx: wx * cos + wy * sin,
        dy: -wx * sin + wy * cos,
        scale,
        rot: startRot,
      };
    });
    setDealOrigins(origins);
  }, [dealing, cards.length, getDeckRect, seatAngle, w]);

  const visibleCount = cards.reduce((acc, card) => acc + (collapsed.ids.has(card.id) ? 0 : 1), 0);
  const totalSlots = visibleCount + room.count;
  const sortActive = Boolean(faceUp && autoSortHand && !dealing);
  const sortedSlots = useMemo(
    () => (sortActive ? computeSortedHandSlots(cards, collapsed.ids) : null),
    [cards, collapsed.ids, sortActive],
  );
  const isReflowing = collapsed.ids.size > 0 || room.count > 0 || sortActive;
  const reflowDurationMs = collapsed.ids.size > 0 ? (collapsed.ms || 180) : room.count > 0 ? (room.ms || 180) : 220;
  const c = (Math.max(1, visibleCount) - 1) / 2;
  let visibleCursor = 0;
  const oppRootClass = !faceUp
    ? activeTurn
      ? finalTrick
        ? styles.oppFanNgata
        : styles.oppFanActive
      : styles.oppFanIdle
    : undefined;

  return (
    <div
      ref={rootRef}
      className={oppRootClass}
      role={faceUp ? "group" : undefined}
      aria-label={faceUp ? `Votre main, ${cards.length} cartes` : undefined}
      aria-hidden={faceUp ? undefined : true}
      data-opp-turn={!faceUp && activeTurn ? "true" : undefined}
      data-academy-anchor={faceUp ? "hand" : undefined}
      style={{ display: "flex", pointerEvents: faceUp ? "auto" : "none" }}
    >
      {cards.map((card, ci) => {
        const selectable = selection ? selection.filter(card, ci) : false;
        const playable = selection ? selectable : Boolean(faceUp && legal?.includes(ci));
        const draggable = !selection && playable && motionOn && !dealing;
        const focused = faceUp && playable && focusedCardIdx === ci;
        const armed = faceUp && playable && !selection && armedCardIdx === ci;
        const highlighted =
          highlight != null &&
          (highlight.cardIdx === ci || (highlight.cardIds?.includes(card.id) ?? false));
        const isCollapsed = collapsed.ids.has(card.id);
        const slotIdx = isCollapsed
          ? Math.min(visibleCursor, Math.max(0, visibleCount - 1))
          : sortedSlots
            ? sortedSlots[ci]
            : visibleCursor++;
        const shiftX = isCollapsed ? 0 : ((slotIdx - ci) - (totalSlots - cards.length) / 2) * (w * 0.5);
        const oppCardClass = !faceUp
          ? activeTurn && !dealing
            ? [
                styles.oppCardActive,
                finalTrick ? styles.oppCardNgata : "",
                !motionOn ? styles.oppStatic : "",
              ].filter(Boolean).join(" ")
            : styles.oppCardIdle
          : undefined;
        const isNgataDouble = faceUp && playable && !selection && Boolean(ngataDoubleCardIds?.has(card.id));
        const isWinning = faceUp && playable && !selection && !isNgataDouble && Boolean(winningCardIds?.has(card.id));
        const cardClassName = [
          highlighted ? HIGHLIGHT_CLASS[highlight.style] : "",
          oppCardClass ?? "",
          armed ? styles.playerCardArmed : "",
          !armed && isNgataDouble ? styles.playerCardNgataDouble : "",
          !armed && isWinning ? styles.playerCardWinning : "",
        ].filter(Boolean).join(" ") || undefined;
        const isHidden = isCollapsed || hiddenIndexes.has(ci) || tempHidden.has(card.id);
        const reflowTransition = !dealing && isReflowing ? `translate ${reflowDurationMs}ms cubic-bezier(.22,1,.36,1)` : undefined;
        return (
          <FanCard
            key={card.id}
            card={card}
            index={ci}
            w={w}
            faceUp={faceUp}
            selectable={selectable}
            playable={playable}
            draggable={draggable}
            focused={focused}
            armed={armed}
            visualSlot={slotIdx}
            cardClassName={cardClassName}
            rot={(slotIdx - c) * 8}
            lift={playable ? -w * 0.24 : Math.pow(Math.abs(slotIdx - c), 1.5) * 4}
            dim={(faceUp && ((selection != null && !selectable) || (selection == null && legal != null && !playable))) || (dimKeep != null && !dimKeep.has(card.id))}
            isCollapsed={isCollapsed}
            isHidden={isHidden}
            shiftX={shiftX}
            reflowTransition={reflowTransition}
            dealDelay={dealing ? dealOffsetMs + (dealLaunchMs?.[ci] ?? (ci * playerCount + seatIdx) * (dealStepMs ?? dealPerCardMs)) : null}
            dealDuration={dealFlightMs}
            dealOrigin={dealing ? (dealOrigins?.[ci] ?? null) : null}
            onPick={selection?.onPick}
            onCardClick={onCardClick}
            onDragActive={onDragActive}
            getDropRect={getDropRect}
          />
        );
      })}
    </div>
  );
});
