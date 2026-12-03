"use client";

/* ═══════════════ EmoteLauncher — Lanceur d'émojis + Mécaniques Phase 5 ═══════════════
   - Clic simple : lancer parabolique vers un adversaire ou le Pot.
   - Maintenir (`allowCharged`) : charge un Méga-Tir (≥ 420 ms) avec jauge en direct.
   - Glisser (`allowDrag`) : flick d'un émoji directement vers gauche / haut / droite.
   - Ricochet (`allowRicochet`) : rebond contre la bande latérale en laiton.
   - Riposte (`riposteTarget`) & Parade (`parryPrompt`) : boutons réflexes dédiés. */

import { memo, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import type { FxTarget } from "@/components/table/fx/fxEngine";
import styles from "./EmoteLauncher.module.css";

export interface EmoteTargetOption {
  seatIdx: number;
  name: string;
  edge?: "top" | "left" | "right" | "bottom";
}

export interface EmoteThrowOptions {
  charged?: boolean;
  ricochet?: boolean;
  curveBias?: number;
}

export interface RipostePrompt {
  fromSeat: number;
  fromName: string;
  emoji: string;
}

export interface ParryPrompt {
  projectileId: string;
  fromSeat: number;
  emoji: string;
}

interface EmoteLauncherProps {
  emotes: readonly string[];
  targets: readonly EmoteTargetOption[];
  allowPotTarget?: boolean;
  allowCharged?: boolean;
  allowDrag?: boolean;
  allowRicochet?: boolean;
  comboCount?: number;
  ripostePrompt?: RipostePrompt | null;
  parryPrompt?: ParryPrompt | null;
  cooldownMs: number;
  bottomOffset?: number;
  leftOffsetPx?: number;
  /** Contrôle externe optionnel (utilisé par le bouton Social unifié). */
  externalOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideToggle?: boolean;
  onThrow: (emoji: string, target: FxTarget, options?: EmoteThrowOptions) => void;
  onSelfBubble: (emoji: string) => void;
  onRiposte?: (prompt: RipostePrompt) => void;
  onParry?: (prompt: ParryPrompt) => void;
}

const CHARGE_READY_MS = 420;
const CHARGE_FULL_MS = 620;

export const EmoteLauncher = memo(function EmoteLauncher({
  emotes,
  targets,
  allowPotTarget = false,
  allowCharged = false,
  allowDrag = false,
  allowRicochet = false,
  comboCount = 0,
  ripostePrompt = null,
  parryPrompt = null,
  cooldownMs,
  bottomOffset,
  leftOffsetPx = 0,
  externalOpen,
  onOpenChange,
  hideToggle = false,
  onThrow,
  onSelfBubble,
  onRiposte,
  onParry,
}: EmoteLauncherProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = externalOpen !== undefined ? externalOpen : internalOpen;
  const setOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === "function" ? next(open) : next;
    if (externalOpen === undefined) setInternalOpen(resolved);
    onOpenChange?.(resolved);
  };
  const [selected, setSelected] = useState<string>(emotes[0] ?? "🌶️");
  const [ricochetOn, setRicochetOn] = useState(false);
  const [chargePct, setChargePct] = useState<number | null>(null);
  const [coolingUntil, setCoolingUntil] = useState<number>(0);
  const [now, setNow] = useState<number>(0);

  const chargeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const chargeStartRef = useRef<number>(0);
  const chargeTargetRef = useRef<FxTarget | null>(null);

  useEffect(() => {
    if (!emotes.includes(selected) && emotes[0]) {
      setSelected(emotes[0]);
    }
  }, [emotes, selected]);

  useEffect(() => {
    if (!allowRicochet && ricochetOn) setRicochetOn(false);
  }, [allowRicochet, ricochetOn]);

  useEffect(() => {
    if (coolingUntil <= Date.now()) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(40, coolingUntil - Date.now() + 20));
    return () => clearTimeout(timer);
  }, [coolingUntil, now]);

  useEffect(() => {
    return () => {
      if (chargeTimerRef.current) clearInterval(chargeTimerRef.current);
    };
  }, []);

  const isCooling = coolingUntil > now && coolingUntil > Date.now();

  const triggerWithCooldown = (fn: () => void) => {
    if (isCooling) return;
    fn();
    const until = Date.now() + Math.max(300, cooldownMs);
    setNow(Date.now());
    setCoolingUntil(until);
    setOpen(false);
  };

  const stopCharge = (fire: boolean) => {
    if (chargeTimerRef.current) {
      clearInterval(chargeTimerRef.current);
      chargeTimerRef.current = null;
    }
    const target = chargeTargetRef.current;
    const heldMs = performance.now() - chargeStartRef.current;
    chargeTargetRef.current = null;
    setChargePct(null);
    if (fire && target !== null) {
      const charged = allowCharged && heldMs >= CHARGE_READY_MS;
      triggerWithCooldown(() =>
        onThrow(selected, target, {
          charged,
          ricochet: allowRicochet && ricochetOn,
        }),
      );
    }
  };

  const handleTargetPointerDown = (target: FxTarget) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (isCooling) return;
    if (!allowCharged) {
      triggerWithCooldown(() => onThrow(selected, target, { ricochet: allowRicochet && ricochetOn }));
      return;
    }
    e.preventDefault();
    chargeTargetRef.current = target;
    chargeStartRef.current = performance.now();
    setChargePct(6);
    if (chargeTimerRef.current) clearInterval(chargeTimerRef.current);
    chargeTimerRef.current = setInterval(() => {
      const pct = Math.min(100, Math.round(((performance.now() - chargeStartRef.current) / CHARGE_FULL_MS) * 100));
      setChargePct(pct);
    }, 35);

    const onUp = () => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      stopCharge(true);
    };
    const onCancel = () => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      stopCharge(false);
    };
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  const pickTargetFromFlick = (dx: number): FxTarget | null => {
    if (targets.length === 0) return null;
    if (targets.length === 1) return targets[0].seatIdx;
    const preferredEdge = dx < -36 ? "left" : dx > 36 ? "right" : "top";
    const byEdge = targets.find((t) => t.edge === preferredEdge);
    return (byEdge ?? targets[0]).seatIdx;
  };

  const handleEmojiPointerDown = (emoji: string) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    setSelected(emoji);
    if (!allowDrag || isCooling) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const onUp = (upEvent: PointerEvent) => {
      window.removeEventListener("pointerup", onUp);
      const dx = upEvent.clientX - startX;
      const dy = upEvent.clientY - startY;
      if (Math.hypot(dx, dy) > 34) {
        const target = pickTargetFromFlick(dx);
        if (target !== null) {
          triggerWithCooldown(() =>
            onThrow(emoji, target, {
              curveBias: Math.max(-70, Math.min(70, dx * 0.4)),
              ricochet: allowRicochet && (ricochetOn || Math.abs(dx) > 78),
            }),
          );
        }
      }
    };
    window.addEventListener("pointerup", onUp);
  };

  return (
    <>
      {/* Bouton réflexe Parade en plein vol (Itération 7) */}
      {parryPrompt && onParry && (
        <button
          data-nj-skin="none"
          type="button"
          className={styles.parryBtn}
          data-parry-btn="true"
          onClick={() => onParry(parryPrompt)}
        >
          🛡️ PARER {parryPrompt.emoji} !
        </button>
      )}

      {/* Bouton réflexe Riposte express (Itération 2) */}
      {ripostePrompt && !parryPrompt && onRiposte && (
        <button
          data-nj-skin="none"
          type="button"
          className={styles.riposteBtn}
          data-riposte-btn="true"
          onClick={() => onRiposte(ripostePrompt)}
        >
          ⚡ Riposter à {ripostePrompt.fromName} !
        </button>
      )}

      <div
        className={styles.dock}
        style={
          {
            ...(bottomOffset !== undefined ? { "--nj-emote-dock-bottom": `${bottomOffset}px` } : {}),
            ...(leftOffsetPx > 0 ? { "--nj-emote-dock-left-offset": `${leftOffsetPx}px` } : {}),
          } as CSSProperties
        }
        aria-label="Lancer d'émojis"
        data-emote-launcher="true"
      >
        {open && (
          <div className={styles.panel} role="dialog" aria-label="Choisir un émoji et une cible">
            <div className={styles.emojiRow}>
              {emotes.map((em) => (
                <button
                  key={em}
                  data-nj-skin="none"
                  type="button"
                  className={`${styles.emojiBtn}${selected === em ? ` ${styles.emojiBtnActive}` : ""}`}
                  aria-pressed={selected === em}
                  aria-label={`Sélectionner ${em}`}
                  onPointerDown={handleEmojiPointerDown(em)}
                  onClick={() => setSelected(em)}
                >
                  {em}
                </button>
              ))}
            </div>

            {chargePct !== null && (
              <div className={styles.chargeWrap} aria-live="polite">
                <span className={styles.chargeLabel}>
                  {chargePct >= 68 ? `💥 MÉGA ${selected} PRÊT !` : `⚡ Charge ${selected}…`}
                </span>
                <div className={styles.chargeTrack}>
                  <div className={styles.chargeFill} style={{ width: `${chargePct}%` }} />
                </div>
              </div>
            )}

            <div className={styles.targetRow}>
              {targets.map((t) => (
                <button
                  key={t.seatIdx}
                  data-nj-skin="none"
                  type="button"
                  className={styles.targetBtn}
                  disabled={isCooling}
                  onPointerDown={handleTargetPointerDown(t.seatIdx)}
                >
                  🎯 {t.name}
                </button>
              ))}
              {allowPotTarget && (
                <button
                  data-nj-skin="none"
                  type="button"
                  className={`${styles.targetBtn} ${styles.targetBtnPot}`}
                  disabled={isCooling}
                  onPointerDown={handleTargetPointerDown("pot")}
                >
                  🪙 Pot
                </button>
              )}
              <button
                data-nj-skin="none"
                type="button"
                className={styles.targetBtn}
                disabled={isCooling}
                onClick={() => triggerWithCooldown(() => onSelfBubble(selected))}
              >
                Moi
              </button>
            </div>

            {(allowRicochet || allowCharged || allowDrag) && (
              <div className={styles.modeRow}>
                {allowRicochet && (
                  <button
                    data-nj-skin="none"
                    type="button"
                    className={`${styles.ricochetToggle}${ricochetOn ? ` ${styles.ricochetToggleOn}` : ""}`}
                    aria-pressed={ricochetOn}
                    onClick={() => setRicochetOn((v) => !v)}
                  >
                    🎱 Bande {ricochetOn ? "ON" : "OFF"}
                  </button>
                )}
                <span className={styles.hint}>
                  {allowCharged
                    ? "Maintiens une cible = Méga-Tir"
                    : allowDrag
                      ? "Glisse un émoji vers un siège"
                      : "Choisis une cible"}
                </span>
              </div>
            )}
          </div>
        )}

        {!hideToggle && (
          <div className={styles.toggleRow}>
            <button
              data-nj-skin="none"
              type="button"
              className={`${styles.toggleBtn}${isCooling ? ` ${styles.toggleBtnCooldown}` : ""}`}
              aria-expanded={open}
              aria-label={open ? "Fermer le lanceur d'émojis" : "Lancer un émoji"}
              onClick={() => setOpen((v) => !v)}
            >
              {open ? "×" : selected}
            </button>
            {comboCount >= 2 && <span className={styles.comboBadge}>Combo ×{comboCount}</span>}
            {open && !allowCharged && !allowDrag && !allowRicochet && <span className={styles.hint}>Choisis une cible</span>}
          </div>
        )}
      </div>
    </>
  );
});
