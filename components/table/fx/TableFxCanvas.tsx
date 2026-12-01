"use client";

/* ═══════════════ TableFxCanvas — Calque Canvas 2D unique (60 fps GPU) ═══════════════
   Affiche tous les projectiles d'émojis, particules, éclats d'atterrissage,
   ondes de choc et traces sur un seul calque `<canvas>` plein écran.
   Optimisations Vague 3 :
   - Contexte 2D mis en cache (`ctxRef`), zéro `getContext("2d")` par frame ;
   - Sprites émojis pré-rendus sur mini-canvas offscreen (zéro `ctx.font` / `fillText`
     vectoriel dans la boucle chaude) ;
   - Braises d'ambiance seules cadencées à ~30 fps au lieu de 60 fps ;
   - Pause automatique sur onglet masqué (`visibilitychange`) et arrêt total au repos. */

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
  spawnCardBurst: (x: number, y: number, color?: string) => void;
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

const EMOJI_SPRITE_CACHE = new Map<string, HTMLCanvasElement>();

function getEmojiSprite(emoji: string, px: number, dpr: number): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const key = `${emoji}:${px}:${dpr}`;
  const existing = EMOJI_SPRITE_CACHE.get(key);
  if (existing) return existing;
  if (EMOJI_SPRITE_CACHE.size > 48) EMOJI_SPRITE_CACHE.clear();
  try {
    const logical = Math.ceil(px * 1.45);
    const off = document.createElement("canvas");
    off.width = Math.round(logical * dpr);
    off.height = Math.round(logical * dpr);
    const octx = off.getContext("2d");
    if (!octx) return null;
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.font = `${px}px sans-serif`;
    octx.textAlign = "center";
    octx.textBaseline = "middle";
    octx.fillText(emoji, logical / 2, logical / 2);
    EMOJI_SPRITE_CACHE.set(key, off);
    return off;
  } catch {
    return null;
  }
}

export const TableFxCanvas = forwardRef<TableFxCanvasHandle, TableFxCanvasProps>(function TableFxCanvas(
  { lite = false, enableCollisions = false, enableDecals = false, enableSignatureFx = false, enableEmbers = false, onImpact },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const engineRef = useRef<FxEngine | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const dprRef = useRef<number>(1);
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
    dprRef.current = dpr;
    sizeRef.current = { w, h };
    engineRef.current?.setViewport(w, h);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = ctxRef.current ?? canvas.getContext("2d");
    ctxRef.current = ctx;
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const renderFrame = (now: number) => {
    rafRef.current = null;
    if (typeof document !== "undefined" && document.hidden) {
      lastTimeRef.current = 0;
      return;
    }
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    if (!canvas || !engine) return;
    const ctx = ctxRef.current ?? canvas.getContext("2d");
    ctxRef.current = ctx;
    if (!ctx) return;

    const rawDt = lastTimeRef.current > 0 ? now - lastTimeRef.current : 16.67;
    // Braises d'ambiance seules : 30 fps suffisent et divisent par 2 le fill-rate plein écran.
    if (engine.isAmbientOnly() && lastTimeRef.current > 0 && rawDt < 31) {
      rafRef.current = window.requestAnimationFrame(renderFrame);
      return;
    }
    lastTimeRef.current = now;

    const events = engine.step(rawDt);
    if (events.length > 0 && onImpactRef.current) {
      for (const ev of events) onImpactRef.current(ev);
    }

    const { w, h } = sizeRef.current;
    const dpr = dprRef.current;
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

    // 2. Rayons d'impact à l'atterrissage d'une carte
    if (engine.cardRays.length > 0) {
      ctx.lineCap = "round";
      ctx.lineWidth = 2;
      for (const ray of engine.cardRays) {
        const cos = Math.cos(ray.angle);
        const sin = Math.sin(ray.angle);
        const len = ray.len * (0.35 + (1 - ray.life) * 0.85);
        ctx.globalAlpha = Math.max(0, ray.life * 0.88);
        ctx.strokeStyle = ray.color;
        ctx.beginPath();
        ctx.moveTo(ray.x + cos * ray.dist, ray.y + sin * ray.dist);
        ctx.lineTo(ray.x + cos * (ray.dist + len), ray.y + sin * (ray.dist + len));
        ctx.stroke();
      }
    }

    // 3. Ondes de choc
    for (const sw of engine.shockwaves) {
      ctx.globalAlpha = Math.max(0, sw.life * 0.85);
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 4. Projectiles d'émojis en vol (sprites offscreen mis en cache)
    if (engine.projectiles.length > 0) {
      ctx.globalAlpha = 1;
      for (const p of engine.projectiles) {
        const baseScale = p.charged ? 1.42 : 0.92;
        const scale = baseScale + Math.sin(p.t * Math.PI) * (p.charged ? 0.65 : 0.52);
        const sprite = getEmojiSprite(p.emoji, 28, dpr);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.t * p.spin);
        ctx.scale(scale, scale);
        if (sprite) {
          const logical = sprite.width / dpr;
          ctx.drawImage(sprite, -logical / 2, -logical / 2, logical, logical);
        } else {
          ctx.font = "28px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(p.emoji, 0, 0);
        }
        ctx.restore();
      }
    }

    // 5. Particules d'éclat / traînée
    for (const pt of engine.particles) {
      ctx.globalAlpha = Math.max(0, pt.life);
      if (pt.glyph) {
        const sprite = getEmojiSprite(pt.glyph, 15, dpr);
        if (sprite) {
          const logical = sprite.width / dpr;
          ctx.drawImage(sprite, pt.x - logical / 2, pt.y - logical / 2, logical, logical);
        } else {
          ctx.font = "15px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(pt.glyph, pt.x, pt.y);
        }
      } else {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 6. Braises dorées d'ambiance (Ngata / Hype Overdrive, coupées en lite)
    if (engine.embers.length > 0) {
      ctx.fillStyle = "#ffcf40";
      for (const e of engine.embers) {
        ctx.globalAlpha = Math.max(0, e.life * 0.65);
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
        ctx.fill();
      }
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
    if (typeof document !== "undefined" && document.hidden) return;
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
    let resizeRaf: number | null = null;
    const onResize = () => {
      if (resizeRaf !== null) return;
      resizeRaf = window.requestAnimationFrame(() => {
        resizeRaf = null;
        resize();
      });
    };
    const onVisibility = () => {
      if (document.hidden) {
        if (rafRef.current !== null) {
          window.cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        lastTimeRef.current = 0;
      } else if (engineRef.current && !engineRef.current.isIdle()) {
        ensureRunning();
      }
    };
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
      if (resizeRaf !== null) window.cancelAnimationFrame(resizeRaf);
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
    spawnCardBurst(x, y, color = "#f2bb45") {
      engineRef.current?.spawnCardBurst(x, y, color);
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
      const ctx = ctxRef.current ?? canvasRef.current?.getContext("2d");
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
