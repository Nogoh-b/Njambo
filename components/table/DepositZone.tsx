"use client";

import { memo, forwardRef, useCallback, useEffect, useRef, useState } from "react";
import { PlayCard } from "@/components/cards/PlayCard";
import { NjamboIcon } from "@/components/ui/Art";
import { useRegisterZone, type ZoneKey } from "@/components/table/zones/ZoneRegistry";
import { elementCenterAndScale } from "@/components/table/zones/zonePose";
import { pilePose } from "@/engine/anim/v2/pose";
import { depositToss, tossOf } from "@/engine/depositToss";
import type { DepositedCard } from "@/types/game";
import styles from "./DepositZone.module.css";

/* ═══════════════ DepositZone — Emplacement gravé sur le feutre ═══════════════
   Le dépôt du joueur, posé sur le feutre, face à son siège.
   - Calques feutre pré-peints animés uniquement par `opacity` (zéro repaint CPU
     de box-shadow / radial-gradient à l'atterrissage d'une carte).
   - Sous-composants `DepositCard` & `DominantCrown` mémoïsés : les cartes déjà
     posées ne re-rendent plus leur SVG `<PlayCard>` quand une nouvelle arrive.
   - Expose un DepositHandle (registre de zones) : rects + mode sélection. */
interface DepositZoneProps {
  deposit: DepositedCard[];
  w: number;
  active: boolean;
  isDominant: boolean;
  /** Vrai quand le joueur glisse une carte jouable vers son dépôt. */
  dropReady?: boolean;
  effects?: boolean;
  /** Siège (pour l'enregistrement de zone). */
  seatIdx?: number;
}

interface DepositSelection {
  filter: (card: DepositedCard, cardIdx: number) => boolean;
  onPick: (cardIdx: number) => void;
}

const DominantCrown = memo(function DominantCrown({
  seatIdx,
  dropRot,
  effects,
}: {
  seatIdx: number;
  dropRot: number;
  effects: boolean;
}) {
  const gradId = `depCrownGold-${seatIdx}`;
  return (
    <div
      aria-label="Carte dominante du pli"
      className={`${styles.crownAnchor}${effects ? ` ${styles.crownAnchorAnim}` : ""}`}
    >
      <div className={styles.crownCounterRot} style={{ transform: `rotate(${-dropRot}deg)` }}>
        <div className={`${styles.crownMedallion}${effects ? ` ${styles.crownMedallionFloat}` : ""}`}>
          <svg width="23" height="23" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fffbe0" />
                <stop offset="44%" stopColor="#ffda54" />
                <stop offset="100%" stopColor="#d98a10" />
              </linearGradient>
            </defs>
            <path
              d="M2.8 18L1.8 8.2L7.6 12.2L12 4.6L16.4 12.2L22.2 8.2L21.2 18C21.1 19.1 20.1 20 19 20H5C3.9 20 2.9 19.1 2.8 18Z"
              fill={`url(#${gradId})`}
              stroke="#fff8cc"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            <rect x="4.6" y="16.8" width="14.8" height="2" rx="1" fill="#8f4f05" opacity="0.5" />
            <circle cx="12" cy="3.9" r="1.6" fill="#fffbe0" />
            <circle cx="2.1" cy="7.5" r="1.25" fill="#ffe680" />
            <circle cx="21.9" cy="7.5" r="1.25" fill="#ffe680" />
            <circle cx="12" cy="14" r="1.45" fill="#ff4772" stroke="#fff6cc" strokeWidth="0.7" />
          </svg>
        </div>
      </div>
    </div>
  );
});

interface DepositCardProps {
  card: DepositedCard;
  index: number;
  w: number;
  top: boolean;
  active: boolean;
  isDominant: boolean;
  effects: boolean;
  hidden: boolean;
  selectionActive: boolean;
  selectable: boolean;
  seatIdx: number;
  onPick?: (index: number) => void;
  setCardRef: (index: number, isTop: boolean, el: HTMLDivElement | null) => void;
}

const DepositCard = memo(function DepositCard({
  card,
  index,
  w,
  top,
  active,
  isDominant,
  effects,
  hidden,
  selectionActive,
  selectable,
  seatIdx,
  onPick,
  setCardRef,
}: DepositCardProps) {
  const toss = tossOf(card);
  const dropRot = toss.dropRot;
  const showCrown = top && isDominant;
  const cardRadius = Math.max(8, w * 0.14);

  const refCb = useCallback(
    (el: HTMLDivElement | null) => setCardRef(index, top, el),
    [index, setCardRef, top],
  );
  const handleClick = useCallback(() => {
    if (selectable && onPick) onPick(index);
  }, [index, onPick, selectable]);

  const shellClass = [
    styles.cardShell,
    effects && top ? "nj-deposit-card-landed" : "",
    effects && top ? styles.cardLandedAnim : "",
    showCrown ? styles.cardShellDominant : top ? styles.cardShellTop : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      ref={refCb}
      className={styles.cardSlot}
      onClick={selectable ? handleClick : undefined}
      style={{
        transform: `translate3d(${toss.dx}px, ${toss.dy}px, 0) rotate(${dropRot}deg)`,
        cursor: selectable ? "pointer" : undefined,
        opacity: hidden ? 0 : selectionActive && !selectable ? 0.5 : 1,
        pointerEvents: selectionActive ? "auto" : undefined,
        zIndex: showCrown ? 6 : top ? 3 : 1,
      }}
    >
      <div className={shellClass} style={{ borderRadius: cardRadius }}>
        <PlayCard card={card} w={w} glow={(effects && top && (active || isDominant)) || selectable} />
        {effects && card.powerTag && (card.effectiveValue != null || card.effectiveSuit) && (
          <div className="nj-deposit-power-tag" aria-label="Carte boostée">
            <NjamboIcon name="spark" tone="gold" size={10} />
            <span>
              {card.effectiveValue != null && card.effectiveValue !== card.value
                ? `${card.value}→${card.effectiveValue}`
                : card.effectiveSuit
                  ? `${card.suit}→${card.effectiveSuit}`
                  : ""}
            </span>
          </div>
        )}
        {showCrown && <DominantCrown seatIdx={seatIdx} dropRot={dropRot} effects={effects} />}
      </div>
    </div>
  );
});

export const DepositZone = memo(forwardRef<HTMLDivElement, DepositZoneProps>(function DepositZone(
  { deposit, w, active, isDominant, dropReady = false, effects = true, seatIdx },
  ref,
) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const topCardRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [selection, setSelection] = useState<DepositSelection | null>(null);
  const selectionRef = useRef<DepositSelection | null>(null);
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => new Set());
  const depositRef = useRef(deposit);
  depositRef.current = deposit;
  const hideTimers = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  useEffect(() => () => hideTimers.current.forEach(clearTimeout), []);

  const setCardRef = useCallback((index: number, isTop: boolean, el: HTMLDivElement | null) => {
    cardRefs.current[index] = el;
    if (isTop) topCardRef.current = el;
  }, []);

  const handlePick = useCallback((index: number) => {
    selectionRef.current?.onPick(index);
  }, []);

  useRegisterZone(seatIdx !== undefined ? (`deposit:${seatIdx}` as ZoneKey) : undefined, {
    getRect: () => rootRef.current?.getBoundingClientRect() ?? null,
    getElement: () => rootRef.current,
    getTopCardRect: () =>
      topCardRef.current?.getBoundingClientRect() ??
      rootRef.current?.getBoundingClientRect() ??
      null,
    getCardRect: (cardIdx: number) =>
      cardRefs.current[cardIdx]?.getBoundingClientRect() ??
      rootRef.current?.getBoundingClientRect() ??
      null,
    hideCardsFor: (cardIdxs: number[], durationMs: number) => {
      const ids = cardIdxs.map((idx) => depositRef.current[idx]?.id).filter((id): id is string => !!id);
      setHiddenIds((current) => new Set([...current, ...ids]));
      hideTimers.current.push(
        setTimeout(
          () => setHiddenIds((current) => new Set([...current].filter((id) => !ids.includes(id)))),
          durationMs,
        ),
      );
    },
    poseOf: (cardIdx: number, _count?: number, cardId?: string) => {
      const root = rootRef.current;
      if (!root) return null;
      const { x, y, scale } = elementCenterAndScale(root);
      const placed = cardId ? depositRef.current.find((card) => card.id === cardId) : depositRef.current[cardIdx];
      const toss = placed ? tossOf(placed) : cardId ? depositToss(cardId) : null;
      return pilePose({ center: { x, y }, cardWidth: w * scale, scale }, cardIdx, toss);
    },
    beginSelection: (filter: DepositSelection["filter"], onPick: DepositSelection["onPick"]) => {
      const sel: DepositSelection = { filter, onPick };
      selectionRef.current = sel;
      setSelection(sel);
      return () => {
        if (selectionRef.current === sel) {
          selectionRef.current = null;
          setSelection(null);
        }
      };
    },
  });

  const h = w * 1.45;
  const cardRadius = Math.max(8, w * 0.14);
  const showActiveRing = active && !isDominant && !dropReady;
  const showDominantRing = isDominant && !dropReady;

  return (
    <div
      ref={(el) => {
        rootRef.current = el;
        if (typeof ref === "function") ref(el);
        else if (ref) ref.current = el;
      }}
      className={styles.root}
      data-deposit-dominant={isDominant ? "true" : undefined}
      style={{
        width: w * 1.55,
        height: h * 1.15,
      }}
    >
      {/* Calques feutre pré-peints (transitions 100 % opacity/transform, zéro repaint CPU) */}
      <div className={`${styles.feltLayer} ${styles.feltIdle}`} aria-hidden="true" />
      <div className={`${styles.feltLayer} ${styles.feltActive}${showActiveRing ? ` ${styles.feltVisible}` : ""}`} aria-hidden="true" />
      <div className={`${styles.feltLayer} ${styles.feltDominant}${showDominantRing ? ` ${styles.feltVisible}` : ""}`} aria-hidden="true" />
      <div className={`${styles.feltLayer} ${styles.feltDropReady}${dropReady ? ` ${styles.feltDropVisible}` : ""}`} aria-hidden="true" />

      {deposit.map((c, i) => {
        const top = i === deposit.length - 1;
        // Hors sélection de pouvoir, toutes les cartes des plis passés se tassent discrètement sous la carte du pli en cours.
        const buried = !selection && !top;
        if (buried) {
          const toss = tossOf(c);
          return (
            <div
              key={c.id + i}
              ref={(el) => {
                cardRefs.current[i] = el;
              }}
              className={styles.buriedCard}
              style={{
                width: w,
                height: h,
                borderRadius: cardRadius,
                transform: `translate3d(${Math.round(toss.dx * 0.16)}px, ${Math.round(toss.dy * 0.16)}px, 0) rotate(${Math.round(toss.dropRot * 0.35)}deg) scale(0.94)`,
                opacity: hiddenIds.has(c.id) ? 0 : 0.44,
              }}
            />
          );
        }

        const selectable = selection ? selection.filter(c, i) : false;
        return (
          <DepositCard
            key={c.id + i}
            card={c}
            index={i}
            w={w}
            top={top}
            active={active}
            isDominant={isDominant}
            effects={effects}
            hidden={hiddenIds.has(c.id)}
            selectionActive={Boolean(selection)}
            selectable={selectable}
            seatIdx={seatIdx ?? 0}
            onPick={selection ? handlePick : undefined}
            setCardRef={setCardRef}
          />
        );
      })}
    </div>
  );
}));
