"use client";

/* ═══════════════ TableFxCanvas — Calque Canvas 2D unique (60 fps GPU) ═══════════════
   Affiche tous les projectiles d'émojis, particules, ondes de choc et traces sur
   un seul calque `<canvas>` plein écran `pointer-events: none`.
   La boucle `requestAnimationFrame` s'arrête automatiquement dès que le moteur est
   au repos (`engine.isIdle()`) → 0 % CPU/GPU entre deux effets. */

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import {
  FxEngine,
  type FxImpactEvent,
  type FxPoint,
  type FxProjectile,
  type FxProjectileInput,
} from "./fxEngine";

export interface TableFxCanvasHandle {
  launch: (input: FxProjectileInput) => FxProjectile | null;
  parry: (projectileId: string, returnTo: FxPoint) => FxProjectile | null;
  spawnBurst: (x: number, y: number, color?: string, count?: number, glyph?: string) => void;
  spawnShockwave: (x: number, y: number, color?: string, maxR?: number) => void;
  spawnDrumWaves: (x: number, y: number, color?: string) => void;
  clear: () => void;
}

interface TableFxCanvasProps {
  lite?: boolean;
  enableCollisions?: boolean;
  enableDecals?: boolean;
  enableSignatureFx?: boolean;
  enableEmbers?: boolean;
  onImpact?: (event: FxImpactEvent) => void;
}

export const TableFxCanvas = forwardRef<TableFxCanvasHandle, TableFxCanvasProps>(function TableFxCanvas(
  { lite = false, enableCollisions = false, enableDecals = false, enableSignatureFx = false, enableEmbers = false, onImpact },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<FxEngine | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const sizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const onImpactRef = useRef(onImpact);
  onImpactRef.current = onImpact;

  if (!engineRef.current) {
    engineRef.current = new FxEngine({ lite, enableCollisions, enableDecals, enableSignatureFx, enableEmbers });
  }

  const resize = () => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === "undefined") return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, lite ? 1 : 2);
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    sizeRef.current = { w, h };
    engineRef.current?.setViewport(w, h);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const renderFrame = (now: number) => {
    rafRef.current = null;
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    if (!canvas || !engine) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dt = lastTimeRef.current > 0 ? now - lastTimeRef.current : 16.67;
    lastTimeRef.current = now;

    const events = engine.step(dt);
    if (events.length > 0 && onImpactRef.current) {
      for (const ev of events) onImpactRef.current(ev);
    }

    const { w, h } = sizeRef.current;
    ctx.clearRect(0, 0, w, h);

    // 1. Traces éphémères sur le feutre (tomate, givre, fumée)
    for (const d of engine.decals) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.75, d.life);
      if (d.kind === "splat") {
        ctx.fillStyle = "#e11d48";
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r * 0.72, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(d.x - 9, d.y + d.drip, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(d.x + 10, d.y + d.drip * 0.7, 3.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.kind === "frost") {
        ctx.strokeStyle = "#93e5ff";
        ctx.lineWidth = 2;
        for (let k = 0; k < 6; k += 1) {
          const angle = (Math.PI / 3) * k;
          ctx.beginPath();
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(d.x + Math.cos(angle) * d.r, d.y + Math.sin(angle) * d.r);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = "rgba(255, 110, 36, 0.42)";
        ctx.beginPath();
        ctx.arc(d.x, d.y - (1 - d.life) * 22, d.r * (0.58 + (1 - d.life) * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 2. Ondes de choc
    for (const sw of engine.shockwaves) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, sw.life * 0.85);
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Projectiles d'émojis en vol
    for (const p of engine.projectiles) {
      const baseScale = p.charged ? 1.42 : 0.92;
      const scale = baseScale + Math.sin(p.t * Math.PI) * (p.charged ? 0.65 : 0.52);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.t * p.spin);
      ctx.scale(scale, scale);
      ctx.font = "28px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(p.emoji, 0, 0);
      ctx.restore();
    }

    // 4. Particules d'éclat / traînée
    for (const pt of engine.particles) {
      ctx.globalAlpha = Math.max(0, pt.life);
      if (pt.glyph) {
        ctx.font = "15px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(pt.glyph, pt.x, pt.y);
      } else {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 5. Braises dorées d'ambiance (Ngata / Hype Overdrive, coupées en lite)
    for (const e of engine.embers) {
      ctx.globalAlpha = Math.max(0, e.life * 0.65);
      ctx.fillStyle = "#ffcf40";
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (!engine.isIdle()) {
      rafRef.current = window.requestAnimationFrame(renderFrame);
    } else {
      lastTimeRef.current = 0;
    }
  };

  const ensureRunning = () => {
    if (rafRef.current !== null || typeof window === "undefined") return;
    if (sizeRef.current.w === 0) resize();
    lastTimeRef.current = performance.now();
    rafRef.current = window.requestAnimationFrame(renderFrame);
  };

  useEffect(() => {
    engineRef.current?.setOptions({ lite, enableCollisions, enableDecals, enableSignatureFx, enableEmbers });
    resize();
    if (enableEmbers && !lite) ensureRunning();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lite, enableCollisions, enableDecals, enableSignatureFx, enableEmbers]);

  useEffect(() => {
    resize();
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useImperativeHandle(ref, () => ({
    launch(input) {
      const engine = engineRef.current;
      if (!engine) return null;
      const proj = engine.launch(input);
      ensureRunning();
      return proj;
    },
    parry(projectileId, returnTo) {
      const engine = engineRef.current;
      if (!engine) return null;
      const proj = engine.parry(projectileId, returnTo);
      if (proj) ensureRunning();
      return proj;
    },
    spawnBurst(x, y, color = "#ffcf40", count = 10, glyph) {
      engineRef.current?.spawnBurst(x, y, color, count, 3, glyph);
      ensureRunning();
    },
    spawnShockwave(x, y, color = "#ffcf40", maxR = 54) {
      engineRef.current?.spawnShockwave(x, y, color, maxR);
      ensureRunning();
    },
    spawnDrumWaves(x, y, color = "#ffcf40") {
      engineRef.current?.spawnDrumWaves(x, y, color);
      ensureRunning();
    },
    clear() {
      engineRef.current?.clear();
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, sizeRef.current.w, sizeRef.current.h);
    },
  }));

  return (
    <canvas
      ref={canvasRef}
      data-table-fx-canvas="true"
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        width: "100%",
        height: "100%",
        zIndex: 310,
        pointerEvents: "none",
      }}
    />
  );
});
