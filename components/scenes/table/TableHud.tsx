"use client";

/* ═══════════════ HUD de la table (Capsule haute, Ligne tactique, Pouvoirs) ═══════════════
   - Compteur de pot animé avec interpolation douce (`AnimatedPotValue`).
   - En portrait, allège la capsule haute (le pot reste au centre au-dessus de la pioche)
     et met en avant le badge « Ngata · ×2 si 3 » au 5e pli décisif.
   - Cartes pouvoir compactes sans canvas de particules, avec indicateur cadenas si bloquée
     et double-tap d'activation rapide pendant son tour. */

import { memo, useEffect, useRef, useState, type CSSProperties } from "react";
import { PowerCardView } from "@/components/power/PowerCardView";
import { NjamboIcon } from "@/components/ui/Art";
import { Chip } from "@/components/ui/Chip";
import {
  TableMenuButton,
  TablePowerTray,
  TableStatusBar,
  TableStatusMessage,
  TableTurnStatus,
} from "@/components/ui/TableLayout";
import { DEV } from "@/config/devConfig";
import { POWER_CARDS_BY_ID } from "@/config/powerCards";
import { NKAP } from "@/data/mock";
import type { Card, PowerCardId, TrickPlay } from "@/types/game";
import styles from "../TableScreen.module.css";

const DOUBLE_TAP_MS = 340;

function useAnimatedNumber(target: number, enabled: boolean): number {
  const [displayed, setDisplayed] = useState(target);
  const currentRef = useRef(target);

  useEffect(() => {
    if (!enabled || currentRef.current === target) {
      currentRef.current = target;
      setDisplayed(target);
      return;
    }
    const from = currentRef.current;
    const diff = target - from;
    const duration = Math.min(480, Math.max(200, Math.abs(diff) * 0.45));
    const start = performance.now();
    let rafId = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const value = Math.round(from + diff * eased);
      currentRef.current = value;
      setDisplayed(value);
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        currentRef.current = target;
        setDisplayed(target);
      }
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [enabled, target]);

  return displayed;
}

export interface LastTrickSnapshot {
  trickNo: number;
  winnerName: string;
  plays: Array<{
    playerName: string;
    rank: string;
    suit: string;
    isRed: boolean;
    won: boolean;
  }>;
}

export const TableTopHud = memo(function TableTopHud({
  trickNo,
  cardsPerPlayer,
  isFinalTrick,
  ledSuit,
  suitIsRed,
  hasSeenQuickHelp,
  gameMode,
  connectionStatus,
  seriesSummary,
  showFocusToggle = false,
  focusMuted = false,
  onToggleFocus,
  audioEnabled,
  onToggleAudio,
  autoSortHand,
  onToggleAutoSort,
  confirmTapToPlay,
  onToggleConfirmTap,
  lastTrick,
  onOpenQuickHelp,
  onMenuTap,
}: {
  trickNo: number;
  cardsPerPlayer: number;
  isFinalTrick: boolean;
  ledSuit: string | null;
  suitIsRed: boolean;
  hasSeenQuickHelp: boolean;
  gameMode: "bot" | "online" | "friends" | "event";
  connectionStatus: { label: string; urgent: boolean } | null;
  seriesSummary?: { label: string; detail: string } | null;
  showFocusToggle?: boolean;
  focusMuted?: boolean;
  onToggleFocus?: () => void;
  audioEnabled?: boolean;
  onToggleAudio?: () => void;
  autoSortHand?: boolean;
  onToggleAutoSort?: () => void;
  confirmTapToPlay?: boolean;
  onToggleConfirmTap?: () => void;
  lastTrick?: LastTrickSnapshot | null;
  onOpenQuickHelp: () => void;
  onMenuTap: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [peekLastTrick, setPeekLastTrick] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!peekLastTrick) return;
    const t = setTimeout(() => setPeekLastTrick(false), 3800);
    return () => clearTimeout(t);
  }, [peekLastTrick, lastTrick?.trickNo]);

  useEffect(() => {
    if (!lastTrick) setPeekLastTrick(false);
  }, [lastTrick]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  return (
    <TableStatusBar>
      {seriesSummary ? (
        <span className={styles.seriesMiniPill} title={seriesSummary.detail} aria-label={seriesSummary.detail}>
          {seriesSummary.label}
        </span>
      ) : (
        <span aria-hidden="true" style={{ pointerEvents: "none" }} />
      )}

      <div
        className={`${styles.royalCapsule}${isFinalTrick ? ` ${styles.royalCapsuleFinal}` : ""}`}
        aria-label={`Tour ${Math.min(trickNo, cardsPerPlayer)} sur ${cardsPerPlayer}, tendance ${ledSuit ?? "libre"}`}
      >
        {/* Progression visuelle des 5 plis (la 5e = couronne Ngata) */}
        <span
          className={styles.trickDots}
          title={`Tour ${Math.min(trickNo, cardsPerPlayer)}/${cardsPerPlayer}${isFinalTrick ? " · Décisif (Ngata)" : ""}`}
        >
          {Array.from({ length: cardsPerPlayer }, (_, idx) => {
            const step = idx + 1;
            const isLast = step === cardsPerPlayer;
            const done = step < trickNo;
            const now = step === Math.min(trickNo, cardsPerPlayer);
            if (isLast) {
              return (
                <span
                  key={step}
                  className={`${styles.trickCrown}${now ? ` ${styles.trickCrownLive}` : ""}`}
                  aria-hidden="true"
                >
                  <NjamboIcon name="crown" tone="gold" size={14} />
                </span>
              );
            }
            return (
              <span
                key={step}
                className={`${styles.trickDot}${done ? ` ${styles.trickDotDone}` : now ? ` ${styles.trickDotNow}` : ""}`}
                aria-hidden="true"
              />
            );
          })}
        </span>

        <span className={styles.capsuleSep} aria-hidden="true" />

        {/* Zéro doublon de Pot : le Pot reste unique sur le tapis central */}
        {isFinalTrick ? (
          <span className={styles.capsuleNgataTag} title="Dernier pli décisif — un 3 double les gains">
            NGATA · 3=×2
          </span>
        ) : (
          <span className={styles.capsuleTrickLabel}>
            Pli {Math.min(trickNo, cardsPerPlayer)}/{cardsPerPlayer}
          </span>
        )}

        <span className={styles.capsuleSep} aria-hidden="true" />

        {/* Tendance ultra-lisible */}
        <span
          className={`${styles.capsuleSuit}${!ledSuit ? ` ${styles.capsuleSuitEmpty}` : suitIsRed ? ` ${styles.capsuleSuitRed}` : ""}`}
          title={ledSuit ? `Tendance : ${ledSuit}` : "Tendance libre"}
        >
          {ledSuit ?? "—"}
        </span>
      </div>

      {/* Menu unique ⋯ : regroupe Règles (?), Mode Focus (🔇/🔊) et Quitter (🏠) */}
      <div ref={menuRef} className={styles.tableMenuWrap}>
        <TableMenuButton
          onClick={() => setMenuOpen((v) => !v)}
          label={menuOpen ? "Fermer le menu de la table" : "Menu de la table"}
        >
          <span className={styles.tableMenuDots} aria-hidden="true">⋯</span>
          {!hasSeenQuickHelp && !menuOpen && <span className={styles.tableMenuDot} aria-hidden="true" />}
        </TableMenuButton>

        {menuOpen && (
          <div className={styles.tableMenuPopover} role="menu" aria-label="Options de la table">
            <button
              data-nj-skin="none"
              type="button"
              role="menuitem"
              className={styles.tableMenuItem}
              onClick={() => {
                setMenuOpen(false);
                onOpenQuickHelp();
              }}
            >
              <span aria-hidden="true">?</span>
              <span>Règles & mémo</span>
            </button>

            {showFocusToggle && onToggleFocus && (
              <button
                data-nj-skin="none"
                type="button"
                role="menuitem"
                className={styles.tableMenuItem}
                onClick={() => {
                  setMenuOpen(false);
                  onToggleFocus();
                }}
              >
                <span aria-hidden="true">{focusMuted ? "🔊" : "🔇"}</span>
                <span>{focusMuted ? "Réactiver le social" : "Mode Focus"}</span>
              </button>
            )}

            {onToggleAudio && (
              <button
                data-nj-skin="none"
                type="button"
                role="menuitem"
                className={styles.tableMenuItem}
                onClick={() => {
                  setMenuOpen(false);
                  onToggleAudio();
                }}
              >
                <span aria-hidden="true">{audioEnabled ? "🔊" : "🔇"}</span>
                <span>{audioEnabled ? "Sons : activés" : "Sons : coupés"}</span>
              </button>
            )}

            {onToggleAutoSort && (
              <button
                data-nj-skin="none"
                type="button"
                role="menuitem"
                className={styles.tableMenuItem}
                onClick={() => {
                  setMenuOpen(false);
                  onToggleAutoSort();
                }}
              >
                <span aria-hidden="true">🃏</span>
                <span>Tri auto : {autoSortHand ? "ON" : "OFF"}</span>
              </button>
            )}

            {onToggleConfirmTap && (
              <button
                data-nj-skin="none"
                type="button"
                role="menuitem"
                className={styles.tableMenuItem}
                onClick={() => {
                  setMenuOpen(false);
                  onToggleConfirmTap();
                }}
              >
                <span aria-hidden="true">👆</span>
                <span>2 taps pour jouer : {confirmTapToPlay ? "ON" : "OFF"}</span>
              </button>
            )}

            {lastTrick && lastTrick.plays.length > 0 && (
              <button
                data-nj-skin="none"
                type="button"
                role="menuitem"
                className={styles.tableMenuItem}
                onClick={() => {
                  setMenuOpen(false);
                  setPeekLastTrick(true);
                }}
              >
                <span aria-hidden="true">⏮</span>
                <span>Dernier pli (Pli {lastTrick.trickNo})</span>
              </button>
            )}

            <button
              data-nj-skin="none"
              type="button"
              role="menuitem"
              className={`${styles.tableMenuItem} ${styles.tableMenuItemDanger}`}
              onClick={() => {
                setMenuOpen(false);
                onMenuTap();
              }}
            >
              <NjamboIcon name="home" tone="light" size={14} />
              <span>Quitter la partie</span>
            </button>
          </div>
        )}
      </div>

      {peekLastTrick && lastTrick && (
        <button
          data-nj-skin="none"
          type="button"
          className={styles.lastTrickStrip}
          data-last-trick-strip="true"
          onClick={() => setPeekLastTrick(false)}
          aria-label="Fermer l'aperçu du dernier pli"
        >
          <span className={styles.lastTrickMeta}>Pli {lastTrick.trickNo} · {lastTrick.winnerName}</span>
          <span className={styles.lastTrickCards}>
            {lastTrick.plays.map((play, idx) => (
              <span
                key={`${play.playerName}-${idx}`}
                className={`${styles.lastTrickCard}${play.won ? ` ${styles.lastTrickCardWon}` : ""}`}
              >
                <b className={play.isRed ? styles.suitRed : styles.suitLight}>{play.rank}{play.suit}</b>
                <small>{play.playerName.slice(0, 6)}</small>
              </span>
            ))}
          </span>
        </button>
      )}

      {gameMode !== "bot" && connectionStatus && (
        <TableStatusMessage urgent={connectionStatus.urgent}>
          <Chip
            strong
            tone={connectionStatus.urgent ? "pink" : "gold"}
            style={{ fontSize: 10.5, padding: "4px 9px" }}
          >
            {connectionStatus.label}
          </Chip>
        </TableStatusMessage>
      )}
    </TableStatusBar>
  );
});

const HAND_NOTICE_COLORS: Record<string, string> = {
  gold: "#ffcf40",
  teal: "#1de4be",
  pink: "#ff5b82",
  cobalt: "#6fa8ff",
};

/** Effet actif sur ta main (affiché dans le slot bas exclusif à la place de la pilule de tour). */
export const TableHandNoticePill = memo(function TableHandNoticePill({
  bottomOffset,
  motionEnabled,
  text,
  tone,
}: {
  bottomOffset: number;
  motionEnabled: boolean;
  text: string;
  tone: string;
}) {
  const accent = HAND_NOTICE_COLORS[tone] ?? HAND_NOTICE_COLORS.teal;
  return (
    <TableTurnStatus bottomOffset={bottomOffset} motionEnabled={motionEnabled}>
      <div
        className={styles.handNoticePill}
        data-hand-notice="true"
        style={{ "--hand-notice-accent": accent } as CSSProperties}
      >
        {text}
      </div>
    </TableTurnStatus>
  );
});

export const TableTurnPill = memo(function TableTurnPill({
  bottomOffset,
  motionEnabled,
  isFinalTrick,
  ledSuit,
  suitIsRed,
  yourHand,
  trickPlays,
  liveDominantIdx,
  turnDirection,
}: {
  bottomOffset: number;
  motionEnabled: boolean;
  isFinalTrick: boolean;
  ledSuit: string | null;
  suitIsRed: boolean;
  yourHand?: readonly Card[];
  trickPlays: readonly TrickPlay[];
  liveDominantIdx: number | null;
  turnDirection?: 1 | -1;
}) {
  const dominantPlay =
    liveDominantIdx !== null
      ? trickPlays.find((tp) => tp.playerIdx === liveDominantIdx) ?? trickPlays[0]
      : trickPlays[0];
  const hasLedSuit = Boolean(ledSuit && yourHand?.some((c) => c.suit === ledSuit));
  const canBeatDominant = Boolean(
    ledSuit &&
      hasLedSuit &&
      dominantPlay &&
      yourHand?.some((c) => c.suit === ledSuit && c.value > (dominantPlay.card.effectiveValue ?? dominantPlay.card.value)),
  );
  const hasThreeForDouble = Boolean(isFinalTrick && yourHand?.some((c) => c.value === 3 && (!ledSuit || c.suit === ledSuit)));
  const suitClass = suitIsRed ? styles.suitRed : styles.suitLight;

  return (
    <TableTurnStatus bottomOffset={bottomOffset} motionEnabled={motionEnabled}>
      <div className={`${styles.turnPill}${isFinalTrick ? ` ${styles.turnPillFinal}` : ""}`}>
        <span className={styles.turnDot} aria-hidden="true" />
        {!ledSuit ? (
          isFinalTrick ? (
            <span>🔥 Ngata · {hasThreeForDouble ? "Un 3 double (×2) !" : "Tendance libre"}</span>
          ) : (
            <span>À toi · Tendance libre</span>
          )
        ) : hasLedSuit ? (
          <span>
            Suis <b className={suitClass}>{ledSuit}</b>
            {dominantPlay ? (
              canBeatDominant ? (
                <>
                  {" "}· Bats{" "}
                  <b className={styles.beatTag}>
                    {dominantPlay.card.effectiveValue ?? dominantPlay.card.rank}
                    <span className={suitClass}>{dominantPlay.card.effectiveSuit ?? dominantPlay.card.suit}</span>
                  </b>
                </>
              ) : (
                <> · Joue petit</>
              )
            ) : null}
          </span>
        ) : (
          <span>
            Hors <b className={suitClass}>{ledSuit}</b> · Libre
          </span>
        )}
        {turnDirection === -1 && <span>· ⇄</span>}
      </div>
    </TableTurnStatus>
  );
});

export const TablePowerDeck = memo(function TablePowerDeck({
  portrait,
  cockpitBottom,
  bottomOffsetOverride,
  curved = false,
  isTestPowerMode,
  testDrawerOpen,
  equippedPowers,
  temporaryPowerCount,
  usedPowers,
  targetingCard,
  previewPowerCard,
  isYourTurnReady,
  blockedReasonOf,
  onToggleTestDrawer,
  onPreviewPower,
  onQuickActivatePower,
  onCancelTargeting,
}: {
  portrait: boolean;
  cockpitBottom: number;
  bottomOffsetOverride?: number;
  curved?: boolean;
  isTestPowerMode: boolean;
  testDrawerOpen: boolean;
  equippedPowers: readonly PowerCardId[];
  temporaryPowerCount: number;
  usedPowers: ReadonlySet<PowerCardId>;
  targetingCard: PowerCardId | null;
  previewPowerCard: PowerCardId | null;
  isYourTurnReady: boolean;
  blockedReasonOf: (cardId: PowerCardId) => string | null;
  onToggleTestDrawer: () => void;
  onPreviewPower: (cardId: PowerCardId) => void;
  onQuickActivatePower: (cardId: PowerCardId) => void;
  onCancelTargeting: () => void;
}) {
  const lastTapRef = useRef<{ cardId: PowerCardId; at: number } | null>(null);
  const resolvedBottom = bottomOffsetOverride !== undefined ? bottomOffsetOverride : portrait ? cockpitBottom : undefined;

  return (
    <TablePowerTray bottomOffset={resolvedBottom} curved={curved}>
      {isTestPowerMode ? (
        <button
          data-nj-skin="none"
          type="button"
          data-power-slot="deck"
          className={styles.testTriggerBtn}
          onClick={onToggleTestDrawer}
          aria-expanded={testDrawerOpen}
          aria-label={`Ouvrir les ${equippedPowers.length} cartes pouvoir`}
        >
          <span className={styles.testTriggerFan} aria-hidden="true">
            <span className={styles.testTriggerMini} />
            <span className={styles.testTriggerMini} />
            <span className={styles.testTriggerMini} />
          </span>
          <span className={styles.testTriggerCopy}>
            <small>{temporaryPowerCount > 0 ? `${temporaryPowerCount} temporaire(s)` : "Mon deck"}</small>
            <strong>{equippedPowers.length} pouvoirs</strong>
          </span>
        </button>
      ) : (
        equippedPowers.map((cardId, idx) => {
          const def = POWER_CARDS_BY_ID[cardId];
          if (!def) return null;
          const used = Boolean(def.disabled) || (!DEV.unlimitedPowers && usedPowers.has(cardId));
          const blockedReason = used ? null : blockedReasonOf(cardId);
          const blocked = blockedReason !== null;
          const ready = isYourTurnReady && !used && !blocked;
          const active = targetingCard === cardId || previewPowerCard === cardId;
          const mid = (equippedPowers.length - 1) / 2;
          const rot = (idx - mid) * 7;
          const yShift = Math.abs(idx - mid) * 3;
          return (
            <button
              data-nj-skin="none"
              data-power-slot={cardId}
              key={cardId}
              type="button"
              className={`${styles.prodPowerBtn}${active ? ` ${styles.prodPowerBtnActive}` : ""}${ready ? ` ${styles.prodPowerBtnReady}` : ""}`}
              onClick={() => {
                if (targetingCard === cardId) {
                  onCancelTargeting();
                  return;
                }
                const now = Date.now();
                const last = lastTapRef.current;
                if (ready && last && last.cardId === cardId && now - last.at <= DOUBLE_TAP_MS) {
                  lastTapRef.current = null;
                  onQuickActivatePower(cardId);
                  return;
                }
                lastTapRef.current = { cardId, at: now };
                onPreviewPower(cardId);
              }}
              aria-label={`${def.name}${blocked ? ` — indisponible : ${blockedReason}` : ready ? " — prêt (double-tap pour activer)" : " — voir l'effet"}`}
              aria-pressed={active}
              title={`${def.name}${blocked ? ` (${blockedReason})` : ready ? " — double-clic pour activer vite" : ""} — ${def.description}`}
              style={
                {
                  "--fan-rot": `${rot}deg`,
                  "--fan-y": `${yShift}px`,
                  "--fan-ml": idx === 0 ? "0px" : "-7px",
                  opacity: used ? 0.44 : blocked ? 0.62 : isYourTurnReady ? 1 : 0.84,
                } as CSSProperties
              }
            >
              {/* disableParticles coupe les 1–3 boucles Canvas 60 fps sur les micro-cartes 36–48 px */}
              <PowerCardView card={def} compact disableParticles showMeta={false} selected={active} disabled={used} />
              {used && (
                <span className={styles.powerUsedOverlay}>
                  <NjamboIcon name="check" tone="light" size={16} />
                </span>
              )}
              {blocked && !used && (
                <span className={styles.powerBlockedBadge} aria-hidden="true" title={blockedReason ?? undefined}>
                  🔒
                </span>
              )}
            </button>
          );
        })
      )}
    </TablePowerTray>
  );
});

/** Rail tactique droit permanent pour la variante `octo_pro` sur bureau / paysage large. */
export const TableProSideRail = memo(function TableProSideRail({
  widthPx,
  trickNo,
  cardsPerPlayer,
  isFinalTrick,
  displayedPot,
  ledSuit,
  suitIsRed,
  motionEnabled,
  hasSeenQuickHelp,
  focusButtonVisible,
  focusMuted,
  isTestPowerMode,
  testDrawerOpen,
  equippedPowers,
  temporaryPowerCount,
  usedPowers,
  targetingCard,
  previewPowerCard,
  isYourTurnReady,
  blockedReasonOf,
  onOpenQuickHelp,
  onToggleFocus,
  onMenuTap,
  onToggleTestDrawer,
  onPreviewPower,
  onQuickActivatePower,
  onCancelTargeting,
}: {
  widthPx: number;
  trickNo: number;
  cardsPerPlayer: number;
  isFinalTrick: boolean;
  displayedPot: number;
  ledSuit: string | null;
  suitIsRed: boolean;
  motionEnabled: boolean;
  hasSeenQuickHelp: boolean;
  focusButtonVisible: boolean;
  focusMuted: boolean;
  isTestPowerMode: boolean;
  testDrawerOpen: boolean;
  equippedPowers: readonly PowerCardId[];
  temporaryPowerCount: number;
  usedPowers: ReadonlySet<PowerCardId>;
  targetingCard: PowerCardId | null;
  previewPowerCard: PowerCardId | null;
  isYourTurnReady: boolean;
  blockedReasonOf: (cardId: PowerCardId) => string | null;
  onOpenQuickHelp: () => void;
  onToggleFocus: () => void;
  onMenuTap: () => void;
  onToggleTestDrawer: () => void;
  onPreviewPower: (cardId: PowerCardId) => void;
  onQuickActivatePower: (cardId: PowerCardId) => void;
  onCancelTargeting: () => void;
}) {
  const animatedPot = useAnimatedNumber(displayedPot, motionEnabled);
  const lastTapRef = useRef<{ cardId: PowerCardId; at: number } | null>(null);

  return (
    <aside
      className={styles.proSideRail}
      style={{ width: widthPx }}
      aria-label="Panneau tactique de la table"
      data-pro-side-rail="true"
    >
      <div className={styles.proRailTop}>
        <span className={`${styles.proRailPhase}${isFinalTrick ? ` ${styles.proRailPhaseNgata}` : ""}`}>
          {isFinalTrick ? "🔥 NGATA · 3 = ×2" : `PLI ${Math.min(trickNo, cardsPerPlayer)} / ${cardsPerPlayer}`}
        </span>
        <div className={styles.proRailActions}>
          <button
            data-nj-skin="none"
            type="button"
            onClick={onOpenQuickHelp}
            aria-label="Aide et mémo des règles"
            className={`${styles.proRailIconBtn}${hasSeenQuickHelp ? "" : ` ${styles.helpBtnNew}`}`}
          >
            ?
          </button>
          {focusButtonVisible && (
            <button
              data-nj-skin="none"
              type="button"
              onClick={onToggleFocus}
              aria-pressed={focusMuted}
              aria-label={focusMuted ? "Réactiver le chat et les émojis" : "Couper le chat et les émojis"}
              className={styles.proRailIconBtn}
            >
              {focusMuted ? "🔇" : "🔊"}
            </button>
          )}
          <button
            data-nj-skin="none"
            type="button"
            onClick={onMenuTap}
            aria-label="Retour au menu"
            className={styles.proRailIconBtn}
          >
            <NjamboIcon name="home" tone="light" size={16} />
          </button>
        </div>
      </div>

      {/* Progression des 5 plis + Pot + Tendance géante */}
      <div className={styles.proRailStatusCard}>
        <div className={styles.proRailPotCol}>
          <span className={styles.proRailLabel}>Pot de la manche</span>
          <span className={styles.proRailPotVal}>
            <NjamboIcon name="coin" tone="gold" size={16} />
            <span>{NKAP(animatedPot)}</span>
          </span>
          <span className={styles.trickDots} style={{ marginTop: 4 }}>
            {Array.from({ length: cardsPerPlayer }, (_, idx) => {
              const step = idx + 1;
              const isLast = step === cardsPerPlayer;
              const done = step < trickNo;
              const now = step === Math.min(trickNo, cardsPerPlayer);
              if (isLast) {
                return (
                  <span key={step} className={`${styles.trickCrown}${now ? ` ${styles.trickCrownLive}` : ""}`} aria-hidden="true">
                    <NjamboIcon name="crown" tone="gold" size={13} />
                  </span>
                );
              }
              return (
                <span
                  key={step}
                  className={`${styles.trickDot}${done ? ` ${styles.trickDotDone}` : now ? ` ${styles.trickDotNow}` : ""}`}
                  aria-hidden="true"
                />
              );
            })}
          </span>
        </div>
        <div
          className={`${styles.proRailSuitBox}${!ledSuit ? ` ${styles.capsuleSuitEmpty}` : suitIsRed ? ` ${styles.capsuleSuitRed}` : ""}`}
          title={ledSuit ? `Tendance : ${ledSuit}` : "Tendance libre"}
        >
          {ledSuit ?? "—"}
        </div>
      </div>

      {/* Pouvoirs équipés lisibles en direct */}
      <div className={styles.proRailPowersSection}>
        <span className={styles.proRailLabel}>
          Pouvoirs équipés ({equippedPowers.length})
        </span>
        {equippedPowers.length === 0 ? (
          <p className={styles.proRailEmpty}>Aucun pouvoir équipé sur cette table.</p>
        ) : isTestPowerMode ? (
          <button
            data-nj-skin="none"
            type="button"
            className={styles.testTriggerBtn}
            style={{ width: "100%", justifyContent: "center" }}
            onClick={onToggleTestDrawer}
            aria-expanded={testDrawerOpen}
          >
            <span className={styles.testTriggerFan} aria-hidden="true">
              <span className={styles.testTriggerMini} />
              <span className={styles.testTriggerMini} />
              <span className={styles.testTriggerMini} />
            </span>
            <span className={styles.testTriggerCopy}>
              <small>{temporaryPowerCount > 0 ? `${temporaryPowerCount} temporaire(s)` : "Mode Test"}</small>
              <strong>Ouvrir les {equippedPowers.length} pouvoirs</strong>
            </span>
          </button>
        ) : (
          <div className={styles.proRailPowerList}>
            {equippedPowers.map((cardId) => {
              const def = POWER_CARDS_BY_ID[cardId];
              if (!def) return null;
              const used = Boolean(def.disabled) || (!DEV.unlimitedPowers && usedPowers.has(cardId));
              const blockedReason = used ? null : blockedReasonOf(cardId);
              const blocked = blockedReason !== null;
              const ready = isYourTurnReady && !used && !blocked;
              const active = targetingCard === cardId || previewPowerCard === cardId;
              return (
                <button
                  key={cardId}
                  data-nj-skin="none"
                  data-power-slot={cardId}
                  type="button"
                  className={`${styles.proRailPowerRow}${active ? ` ${styles.proRailPowerRowActive}` : ""}`}
                  style={{ opacity: used ? 0.48 : blocked ? 0.68 : 1 }}
                  onClick={() => {
                    if (targetingCard === cardId) {
                      onCancelTargeting();
                      return;
                    }
                    const now = Date.now();
                    const last = lastTapRef.current;
                    if (ready && last && last.cardId === cardId && now - last.at <= DOUBLE_TAP_MS) {
                      lastTapRef.current = null;
                      onQuickActivatePower(cardId);
                      return;
                    }
                    lastTapRef.current = { cardId, at: now };
                    onPreviewPower(cardId);
                  }}
                >
                  <span className={styles.proRailPowerThumb}>
                    <PowerCardView card={def} compact disableParticles showMeta={false} selected={active} disabled={used} />
                  </span>
                  <span className={styles.proRailPowerInfo}>
                    <strong>{def.name}</strong>
                    <small>{used ? "Déjà utilisé" : blocked ? blockedReason : ready ? "Prêt · double-clic" : def.category}</small>
                  </span>
                  <span className={`${styles.proRailPowerBadge}${ready ? ` ${styles.proRailPowerReady}` : ""}`}>
                    {used ? "✓" : blocked ? "🔒" : ready ? "PRÊT" : "INFO"}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
});
