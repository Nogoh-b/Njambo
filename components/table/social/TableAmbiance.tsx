"use client";

/* ═══════════════ TableAmbiance — Humeurs, Parallaxe, Jetons Nkap & Hype ═══════════════
   Regroupe les couches d'ambiance Phase 6 pilotées par les flags admin :
   - `parallax25D` : halo de lampe GPU réactif au curseur (--nj-px / --nj-py)
   - `moodStates` : ambiance Calme → Tension → Ngata + teinte pouvoir 1,1 s
   - `chipStack` : pile physique de jetons Nkap qui grandit selon le pot et les plis
   - `hypeMeter` : jauge d'ambiance 0–100 % + bouton « 🔥 RAFALE ×3 » en Overdrive */

import { memo, type CSSProperties, type RefObject } from "react";
import styles from "./TableAmbiance.module.css";

export type TableMood = "calm" | "tension" | "ngata";

interface TableAmbianceProps {
  showParallax?: boolean;
  parallaxLightRef?: RefObject<HTMLDivElement | null>;
  showMood?: boolean;
  mood: TableMood;
  powerTintColor?: string | null;
  showChipStack?: boolean;
  pot: number;
  trickNo: number;
  centerTop?: string;
  showHype?: boolean;
  hype: number;
  overdriveAt: number;
  canRafale?: boolean;
  rafaleBottom?: number;
  onRafale?: () => void;
}

export const TableAmbiance = memo(function TableAmbiance({
  showParallax = false,
  parallaxLightRef,
  showMood = false,
  mood,
  powerTintColor = null,
  showChipStack = false,
  pot,
  trickNo,
  centerTop = "48%",
  showHype = false,
  hype,
  overdriveAt,
  canRafale = false,
  rafaleBottom,
  onRafale,
}: TableAmbianceProps) {
  const overdrive = showHype && hype >= overdriveAt;
  const clampedHype = Math.max(0, Math.min(100, Math.round(hype)));
  const chipCount = showChipStack
    ? Math.max(2, Math.min(9, Math.round(pot / 400) + Math.min(trickNo, 5)))
    : 0;
  const activeMood = overdrive ? "overdrive" : mood;

  return (
    <>
      {showParallax && (
        <div
          ref={parallaxLightRef}
          className={styles.parallaxLight}
          data-table-parallax="true"
          aria-hidden="true"
        />
      )}

      {(showMood || overdrive) && (
        <div className={styles.moodHost} data-table-mood={activeMood} aria-hidden="true">
          <span className={`${styles.moodLayer} ${styles.moodTension}${activeMood === "tension" ? ` ${styles.moodVisible}` : ""}`} />
          <span className={`${styles.moodLayer} ${styles.moodNgata}${activeMood === "ngata" ? ` ${styles.moodVisible}` : ""}`} />
          <span className={`${styles.moodLayer} ${styles.moodOverdrive}${activeMood === "overdrive" ? ` ${styles.moodVisible}` : ""}`} />
        </div>
      )}

      {showMood && (
        <div
          className={`${styles.powerTint}${powerTintColor ? ` ${styles.powerTintOn}` : ""}`}
          style={
            powerTintColor
              ? { background: `radial-gradient(ellipse at 50% 45%, ${powerTintColor}, transparent 72%)` }
              : undefined
          }
          aria-hidden="true"
        />
      )}

      {showChipStack && chipCount > 0 && (
        <div
          className={styles.chipStack}
          style={{ "--nj-chip-top": centerTop } as CSSProperties}
          data-table-chip-stack={chipCount}
          aria-hidden="true"
        >
          {Array.from({ length: chipCount }, (_, idx) => (
            <span key={idx} className={styles.chipDisc} />
          ))}
        </div>
      )}

      {/* Jauge de Hype contextuelle : masquée au repos (< 40 %) pour garder le haut de la table dégagé */}
      {showHype && (overdrive || clampedHype >= 40) && (
        <div
          className={`${styles.hypeBar}${overdrive ? ` ${styles.hypeBarOverdrive}` : ""}`}
          data-hype-meter="true"
          data-overdrive={overdrive ? "true" : "false"}
          aria-label={`Ambiance de la table : ${clampedHype} pour cent`}
        >
          <span>{overdrive ? `⚡ OVERDRIVE ${clampedHype}%` : `🔥 ${clampedHype}%`}</span>
          <span className={styles.hypeTrack}>
            <span className={styles.hypeFill} style={{ transform: `scaleX(${clampedHype / 100})` }} />
          </span>
        </div>
      )}

      {overdrive && canRafale && onRafale && (
        <button
          data-nj-skin="none"
          type="button"
          className={styles.rafaleBtn}
          data-rafale-btn="true"
          style={rafaleBottom !== undefined ? ({ "--nj-rafale-bottom": `${rafaleBottom}px` } as CSSProperties) : undefined}
          onClick={onRafale}
        >
          🔥 RAFALE ×3 !
        </button>
      )}
    </>
  );
});
