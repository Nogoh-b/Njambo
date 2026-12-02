"use client";

import { memo, useLayoutEffect, useRef, type CSSProperties } from "react";
import { GAME_CONFIG } from "@/config/gameConfig";
import { T } from "@/config/theme";
import { PlayCard } from "@/components/cards/PlayCard";
import type { Flight } from "@/types/game";

/* ═══════════════ FILE: components/table/FlyingCard.tsx ═══════════════
   Vol main → dépôt 100 % Web Animations API sur le thread compositeur GPU
   (zéro Framer Motion, transform uniquement, zéro blur/reflow).
   - Joueur local : la carte quitte son emplacement (ou son point de relâchement
     au drag) face visible et glisse en arc fluide vers son dépôt.
   - Adversaires / bots (Solo & Multijoueur) : la carte quitte l'éventail face
     cachée puis se retourne en 3D (rotateY) en plein vol pour se révéler juste
     avant d'atterrir sur le dépôt. */
interface FlyingCardProps {
  f: Flight;
  effects?: boolean;
  /** Mode balanced: réduit les particules de pouvoir à 3. */
  balanced?: boolean;
}

const FLIGHT_EASING = "cubic-bezier(0.22, 0.88, 0.28, 1)";
const FLIP_EASING = "cubic-bezier(0.25, 0.85, 0.35, 1)";

export const FlyingCard = memo(function FlyingCard({ f, effects = true, balanced = false }: FlyingCardProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const flipperRef = useRef<HTMLDivElement | null>(null);
  const onFinishedRef = useRef(f.onFinished);
  onFinishedRef.current = f.onFinished;

  const dur = f.durationMs ?? GAME_CONFIG.anim.dropFlight;
  const w = f.w;
  const h = w * 1.45;
  const radius = Math.max(8, w * 0.14);

  const fromCx = f.from.left + f.from.width / 2;
  const fromCy = f.from.top + f.from.height / 2;
  const toCx = f.to.left + f.to.width / 2;
  const toCy = f.to.top + f.to.height / 2;
  const dx = toCx - fromCx;
  const dy = toCy - fromCy;

  const startScale = Math.max(Math.max(f.from.width * 0.72, 34) / w, 0.42);
  const startRot = f.angle > 180 ? f.angle - 360 : f.angle;
  const arc = -Math.min(76, Math.max(28, Math.hypot(dx, dy) * 0.16));
  const fxColor = f.fxTone ? T[f.fxTone] : T.gold;

  // Flip 3D mi-parcours pour les coups adverses (sauf si faceUp forcé explicitement par un pouvoir).
  const flipMidFlight = f.faceUp === undefined && !f.isYou && f.card.rank !== "?";
  const showFaceDirectly = f.faceUp ?? f.isYou;

  const initialTransform = effects
    ? `translate3d(0px, 0px, 0) rotate(${startRot - 8}deg) scale(${(startScale * 1.04).toFixed(4)})`
    : `translate3d(0px, 0px, 0) rotate(${startRot}deg) scale(${startScale.toFixed(4)})`;

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || typeof root.animate !== "function") return;

    const keyframes: Keyframe[] = effects
      ? [
          {
            offset: 0,
            transform: `translate3d(0px, 0px, 0) rotate(${startRot - 8}deg) scale(${(startScale * 1.04).toFixed(4)})`,
            easing: FLIGHT_EASING,
          },
          {
            offset: 0.46,
            transform: `translate3d(${(dx * 0.52).toFixed(2)}px, ${(dy * 0.44 + arc).toFixed(2)}px, 0) rotate(${((startRot + f.dropRot) * 0.5).toFixed(2)}deg) scale(1.08)`,
            easing: FLIGHT_EASING,
          },
          {
            offset: 1,
            transform: `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) rotate(${f.dropRot.toFixed(2)}deg) scale(1)`,
          },
        ]
      : [
          {
            offset: 0,
            transform: `translate3d(0px, 0px, 0) rotate(${startRot}deg) scale(${startScale.toFixed(4)})`,
            easing: FLIGHT_EASING,
          },
          {
            offset: 1,
            transform: `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) rotate(${f.dropRot.toFixed(2)}deg) scale(1)`,
          },
        ];

    const moveAnim = root.animate(keyframes, {
      duration: Math.max(40, dur),
      fill: "forwards",
    });

    let cancelled = false;
    void moveAnim.finished.then(
      () => {
        if (!cancelled) onFinishedRef.current?.();
      },
      () => {
        /* ignore cancelled animation */
      },
    );

    let flipAnim: Animation | null = null;
    if (flipMidFlight && flipperRef.current && typeof flipperRef.current.animate === "function") {
      flipAnim = flipperRef.current.animate(
        [{ transform: "rotateY(0deg)" }, { transform: "rotateY(180deg)" }],
        {
          duration: Math.max(40, Math.round(dur * 0.62)),
          delay: Math.round(dur * 0.14),
          easing: FLIP_EASING,
          fill: "forwards",
        },
      );
    }

    return () => {
      cancelled = true;
      moveAnim.cancel();
      flipAnim?.cancel();
    };
  }, [arc, dur, dx, dy, effects, f.dropRot, flipMidFlight, startRot, startScale]);

  return (
    <div
      ref={rootRef}
      className={f.fxPreset ? `nj-flight-fx-${f.fxPreset}` : undefined}
      style={{
        position: "fixed",
        left: fromCx - w / 2,
        top: fromCy - h / 2,
        width: w,
        height: h,
        zIndex: 300,
        pointerEvents: "none",
        willChange: "transform",
        transform: initialTransform,
        perspective: flipMidFlight ? 600 : undefined,
        "--flight-dur": `${dur}ms`,
        "--flight-fx-color": fxColor,
      } as CSSProperties}
    >
      {(effects || f.fxPreset) && (
        <span className="nj-flying-card-trail" aria-hidden="true">
          {f.fxPreset && Array.from({ length: effects ? (balanced ? 3 : 6) : 3 }, (_, index) => (
            <i
              key={index}
              style={{
                "--trail-index": index,
                "--trail-left": `${10 + index * 9}%`,
                "--trail-top": `${16 + (index % 4) * 17}%`,
                "--trail-size": `${3 + index * 0.35}px`,
              } as CSSProperties}
            />
          ))}
        </span>
      )}

      {flipMidFlight ? (
        <div
          ref={flipperRef}
          className={f.fxPreset ? "nj-flying-card-fx" : undefined}
          style={{
            position: "relative",
            width: w,
            height: h,
            transformStyle: "preserve-3d",
            willChange: "transform",
            borderRadius: radius,
            boxShadow: effects ? "0 14px 20px rgba(0,0,0,.52)" : undefined,
          }}
        >
          {/* Dos visible au départ de la main adverse */}
          <div style={{ position: "absolute", inset: 0, backfaceVisibility: "hidden" }}>
            <PlayCard card={f.card} w={w} hidden />
          </div>
          {/* Face révélée en plein vol avant l'atterrissage sur le dépôt */}
          <div style={{ position: "absolute", inset: 0, backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}>
            <PlayCard card={f.card} w={w} hidden={false} />
          </div>
        </div>
      ) : (
        <div
          className={f.fxPreset ? "nj-flying-card-fx" : undefined}
          style={effects ? { borderRadius: radius, boxShadow: "0 14px 20px rgba(0,0,0,.52)" } : undefined}
        >
          <PlayCard card={f.card} w={w} hidden={!showFaceDirectly} />
        </div>
      )}
    </div>
  );
});
