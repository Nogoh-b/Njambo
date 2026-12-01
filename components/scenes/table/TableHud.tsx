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

export const TableTopHud = memo(function TableTopHud({
  trickNo,
  cardsPerPlayer,
  isFinalTrick,
  displayedPot,
  ledSuit,
  suitIsRed,
  portrait,
  motionEnabled,
  hasSeenQuickHelp,
  gameMode,
  connectionStatus,
  onOpenQuickHelp,
  onMenuTap,
}: {
  trickNo: number;
  cardsPerPlayer: number;
  isFinalTrick: boolean;
  displayedPot: number;
  ledSuit: string | null;
  suitIsRed: boolean;
  portrait: boolean;
  motionEnabled: boolean;
  hasSeenQuickHelp: boolean;
  gameMode: "bot" | "online" | "friends" | "event";
  connectionStatus: { label: string; urgent: boolean } | null;
  onOpenQuickHelp: () => void;
  onMenuTap: () => void;
}) {
  const animatedPot = useAnimatedNumber(displayedPot, motionEnabled);

  return (
    <TableStatusBar>
      <button
        data-nj-skin="none"
        type="button"
        onClick={onOpenQuickHelp}
        aria-label="Aide et mémo des règles"
        className={`${styles.helpBtn}${hasSeenQuickHelp ? "" : ` ${styles.helpBtnNew}`}`}
      >
        ?
      </button>

      <div
        className={`${styles.royalCapsule}${isFinalTrick ? ` ${styles.royalCapsuleFinal}` : ""}`}
        aria-label={`Tour ${Math.min(trickNo, cardsPerPlayer)} sur ${cardsPerPlayer}, pot ${NKAP(displayedPot)}, tendance ${ledSuit ?? "libre"}`}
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

        {/* En portrait : évite la redondance avec le médaillon Pot central (affiche Ngata ×2 au 5e tour ou Pot en paysage) */}
        {portrait && isFinalTrick ? (
          <span className={styles.capsuleNgataTag} title="Dernier pli décisif — un 3 double les gains">
            NGATA · 3=×2
          </span>
        ) : !portrait ? (
          <span className={styles.capsulePot}>
            <NjamboIcon name="coin" tone="gold" size={15} />
            <span>{NKAP(animatedPot)}</span>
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

      <TableMenuButton onClick={onMenuTap} label="Retour au menu">
        <NjamboIcon name="home" tone="light" size={20} />
      </TableMenuButton>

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
            <span>🔥 Ngata (5e tour) · {hasThreeForDouble ? "Un 3 peut doubler (×2) !" : "Donne la tendance !"}</span>
          ) : (
            <span>À toi · Donne la tendance</span>
          )
        ) : hasLedSuit ? (
          <span>
            À toi · Suis <b className={suitClass}>{ledSuit}</b>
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
            Hors <b className={suitClass}>{ledSuit}</b> · Défausse libre
          </span>
        )}
        {turnDirection === -1 && <span>· Sens inversé</span>}
      </div>
    </TableTurnStatus>
  );
});

export const TablePowerDeck = memo(function TablePowerDeck({
  portrait,
  cockpitBottom,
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

  return (
    <TablePowerTray bottomOffset={portrait ? cockpitBottom : undefined}>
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
