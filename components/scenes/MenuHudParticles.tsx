"use client";

/* ═══════════════ Particules dédiées au HUD haut de l'Accueil (Canvas unique) ═══════════════
   Un seul petit <canvas> limité à la bande `.topHud` (~100 px de haut, DPR plafonné à 1,5)
   anime des particules propres à chaque élément du haut sans aucun re-rendu React :
   - `crest`  : poussières & micro-étoiles d'or autour du blason joueur ;
   - `energy` : étincelles turquoise qui s'élèvent de la fiole & jauge ;
   - `nkap`   : étoiles 4 branches & paillettes dorées ;
   - `koris`  : perles nacrées & éclats rose-ivoire.

   Garde-fous 60 FPS :
   - 0 `getBoundingClientRect()` dans la boucle chaude (ancres mises en cache sur ResizeObserver) ;
   - ~30 fps en mode ambiant seul, 60 fps uniquement pendant les ~650 ms d'un burst ;
   - Pause & arrêt total du rAF quand `dormant`, `!active`, `document.hidden`, `lite`/`off`
     ou lorsqu'une `GameModal` recouvre l'écran (`subscribeOpenModalStack`). */

import { forwardRef, memo, useEffect, useImperativeHandle, useRef } from "react";
import { getTopOpenModalId, subscribeOpenModalStack } from "@/lib/modalStack";
import type { HomeMotionMode } from "@/lib/homeArcadeMotion";

export type HudParticleTarget = "crest" | "energy" | "nkap" | "koris" | "notif";

export interface MenuHudParticlesHandle {
  /** Tire un éclat ponctuel sur l'un des éléments du HUD haut. */
  burst: (target: HudParticleTarget, count?: number) => void;
}

interface MenuHudParticlesProps {
  /** Référence du conteneur `.topHud` servant à situer les ancres `[data-hud-anchor]`. */
  hudRef: React.RefObject<HTMLElement | null>;
  /** Profil d'animation de l'accueil (full / balanced / lite / off). */
  motionMode: HomeMotionMode;
  /** True uniquement quand l'accueil est visible, actif et que les boucles sont prêtes. */
  active: boolean;
  /** True lorsqu'il y a au moins une notification/demande non lue (micro-étincelles roses sur la cloche). */
  notifActive?: boolean;
  className?: string;
}

interface HudParticle {
  shape: "spark" | "star" | "pearl" | "dot";
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  age: number;
  life: number;
  burst: boolean;
}

interface AnchorBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const MAX_HUD_CANVAS_DPR = 1.5;

export function resolveHudParticleCap(mode: HomeMotionMode): number {
  if (mode === "full") return 34;
  if (mode === "balanced") return 18;
  return 0;
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  alpha: number,
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2;
    ctx.lineTo(x + Math.cos(a) * r * 1.45, y + Math.sin(a) * r * 1.45);
    ctx.lineTo(x + Math.cos(a + Math.PI / 4) * r * 0.42, y + Math.sin(a + Math.PI / 4) * r * 0.42);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Vol physique ponctuel de pièces en arc WAAPI (`transform` + `opacity` 100 % compositor GPU)
 * vers la capsule cible du HUD (0 re-rendu React, 0 boucle permanente).
 */
export function launchHudCoinArc(
  fromEl: Element | null | undefined,
  toEl: Element | null | undefined,
  options: {
    tone?: "gold" | "pink";
    count?: number;
    onArrive?: () => void;
  } = {},
): void {
  if (typeof window === "undefined" || typeof document === "undefined" || !fromEl || !toEl) {
    options.onArrive?.();
    return;
  }
  const fromRect = fromEl.getBoundingClientRect();
  const toRect = toEl.getBoundingClientRect();
  if (fromRect.width === 0 || toRect.width === 0) {
    options.onArrive?.();
    return;
  }

  const count = Math.max(1, Math.min(8, options.count ?? 6));
  const tone = options.tone ?? "gold";
  const sx = fromRect.left + fromRect.width / 2;
  const sy = fromRect.top + fromRect.height / 2;
  const ex = toRect.left + toRect.width / 2;
  const ey = toRect.top + toRect.height / 2;

  const isGold = tone === "gold";
  let arrived = false;
  const notifyOnce = () => {
    if (arrived) return;
    arrived = true;
    options.onArrive?.();
  };

  for (let i = 0; i < count; i += 1) {
    const coin = document.createElement("span");
    coin.setAttribute("aria-hidden", "true");
    coin.textContent = isGold ? "N" : "✦";
    coin.style.position = "fixed";
    coin.style.left = `${sx - 10}px`;
    coin.style.top = `${sy - 10}px`;
    coin.style.width = "20px";
    coin.style.height = "20px";
    coin.style.borderRadius = "999px";
    coin.style.display = "grid";
    coin.style.placeItems = "center";
    coin.style.fontSize = "11px";
    coin.style.fontWeight = "900";
    coin.style.pointerEvents = "none";
    coin.style.zIndex = "360";
    coin.style.color = isGold ? "#2b1502" : "#fff5f8";
    coin.style.border = isGold ? "1.5px solid #fff7cf" : "1.5px solid #ffd1e0";
    coin.style.background = isGold
      ? "radial-gradient(circle at 30% 25%, #fff6be, #ffbe26 65%, #b36204)"
      : "radial-gradient(circle at 30% 25%, #ffe3ed, #ff4f7e 65%, #941136)";
    coin.style.boxShadow = isGold
      ? "0 4px 12px rgba(255, 207, 64, 0.55)"
      : "0 4px 12px rgba(255, 71, 114, 0.55)";
    document.body.appendChild(coin);

    const spreadX = (Math.random() - 0.5) * 76;
    const midX = (sx + ex) / 2 + spreadX;
    const midY = Math.min(sy, ey) - 28 - Math.random() * 44;
    const duration = 500 + i * 32;
    const delay = i * 48;

    if (typeof coin.animate === "function") {
      const anim = coin.animate(
        [
          { transform: "translate3d(0, 0, 0) scale(0.48)", opacity: 0.25 },
          {
            transform: `translate3d(${midX - sx}px, ${midY - sy}px, 0) scale(1.14) rotate(180deg)`,
            opacity: 1,
            offset: 0.48,
          },
          {
            transform: `translate3d(${ex - sx}px, ${ey - sy}px, 0) scale(0.62) rotate(360deg)`,
            opacity: 0.85,
          },
        ],
        {
          duration,
          delay,
          easing: "cubic-bezier(0.22, 0.85, 0.35, 1)",
          fill: "forwards",
        },
      );
      anim.onfinish = () => {
        coin.remove();
        if (i === count - 1) notifyOnce();
      };
      anim.oncancel = () => {
        coin.remove();
        if (i === count - 1) notifyOnce();
      };
    } else {
      coin.remove();
      if (i === count - 1) notifyOnce();
    }
  }
}

export const MenuHudParticles = memo(forwardRef<MenuHudParticlesHandle, MenuHudParticlesProps>(function MenuHudParticles(
  { hudRef, motionMode, active, notifActive = false, className },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const apiRef = useRef<MenuHudParticlesHandle>({ burst: () => {} });
  const notifActiveRef = useRef(notifActive);

  useEffect(() => {
    notifActiveRef.current = notifActive;
  }, [notifActive]);

  useImperativeHandle(ref, () => ({
    burst(target, count) {
      apiRef.current.burst(target, count);
    },
  }));

  useEffect(() => {
    const cap = resolveHudParticleCap(motionMode);
    const canvas = canvasRef.current;
    const hud = hudRef.current;
    if (!canvas || !hud || cap <= 0 || typeof window === "undefined") {
      apiRef.current = { burst: () => {} };
      return;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const particles: HudParticle[] = [];
    const anchors: Partial<Record<HudParticleTarget, AnchorBox>> = {};
    let width = 0;
    let height = 0;
    let rafId: number | null = null;
    let lastTs = 0;
    let emitAcc = 0;
    let modalOccluded = getTopOpenModalId() !== null;
    const activeRef = { current: active };

    const measure = () => {
      const canvasRect = canvas.getBoundingClientRect();
      const nextW = Math.round(canvasRect.width);
      const nextH = Math.round(canvasRect.height);
      if (nextW < 24 || nextH < 24) {
        width = 0;
        height = 0;
        return;
      }
      if (nextW !== width || nextH !== height) {
        const dpr = Math.min(window.devicePixelRatio || 1, MAX_HUD_CANVAS_DPR);
        width = nextW;
        height = nextH;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      const targets: HudParticleTarget[] = ["crest", "energy", "nkap", "koris", "notif"];
      for (const target of targets) {
        const el = hud.querySelector<HTMLElement>(`[data-hud-anchor="${target}"]`);
        if (!el) {
          delete anchors[target];
          continue;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          delete anchors[target];
          continue;
        }
        anchors[target] = {
          x: rect.left - canvasRect.left,
          y: rect.top - canvasRect.top,
          w: rect.width,
          h: rect.height,
        };
      }
    };

    const spawn = (target: HudParticleTarget, burst: boolean) => {
      const box = anchors[target];
      if (!box) return;
      const px = target === "crest" && !burst
        ? box.x + 8 + Math.random() * Math.min(54, Math.max(16, box.w * 0.35))
        : burst
          ? box.x + box.w * (0.2 + Math.random() * 0.6)
          : box.x + 6 + Math.random() * Math.max(10, box.w - 12);
      const py = burst
        ? box.y + box.h * 0.5
        : box.y + box.h * (0.25 + Math.random() * 0.65);
      const angle = Math.random() * Math.PI * 2;
      const speed = burst ? 22 + Math.random() * 36 : 0;

      if (target === "energy") {
        particles.push({
          shape: "spark",
          x: px,
          y: py,
          vx: burst ? Math.cos(angle) * speed : (Math.random() - 0.5) * 6.5,
          vy: burst ? Math.sin(angle) * speed - 12 : -(5.5 + Math.random() * 6.5),
          size: burst ? 2.0 + Math.random() * 1.5 : 1.35 + Math.random() * 1.15,
          color: Math.random() < 0.45 ? "#d8fff8" : "#1de4be",
          age: 0,
          life: burst ? 0.72 + Math.random() * 0.28 : 1.65 + Math.random() * 0.95,
          burst,
        });
      } else if (target === "nkap") {
        particles.push({
          shape: Math.random() < 0.58 ? "star" : "dot",
          x: px,
          y: py,
          vx: burst ? Math.cos(angle) * speed : (Math.random() - 0.5) * 5,
          vy: burst ? Math.sin(angle) * speed - 14 : -(4.8 + Math.random() * 5.8),
          size: burst ? 2.4 + Math.random() * 1.8 : 1.65 + Math.random() * 1.45,
          color: Math.random() < 0.42 ? "#fff9d6" : "#ffcf40",
          age: 0,
          life: burst ? 0.78 + Math.random() * 0.3 : 1.85 + Math.random() * 0.95,
          burst,
        });
      } else if (target === "koris" || target === "notif") {
        particles.push({
          shape: target === "notif" ? "dot" : Math.random() < 0.45 ? "star" : "pearl",
          x: px,
          y: py,
          vx: burst ? Math.cos(angle) * speed : (Math.random() - 0.5) * 5.5,
          vy: burst ? Math.sin(angle) * speed - 11 : -(4.5 + Math.random() * 5.5),
          size: burst ? 2.2 + Math.random() * 1.7 : target === "notif" ? 1.4 + Math.random() * 1.1 : 1.55 + Math.random() * 1.35,
          color: Math.random() < 0.45 ? "#fff0f6" : "#ff6b98",
          age: 0,
          life: burst ? 0.78 + Math.random() * 0.3 : 1.75 + Math.random() * 0.9,
          burst,
        });
      } else {
        particles.push({
          shape: Math.random() < 0.5 ? "star" : "dot",
          x: px,
          y: py,
          vx: burst ? Math.cos(angle) * speed : (Math.random() - 0.5) * 4.5,
          vy: burst ? Math.sin(angle) * speed - 11 : -(4.5 + Math.random() * 5.2),
          size: burst ? 2.1 + Math.random() * 1.6 : 1.45 + Math.random() * 1.25,
          color: "#ffe896",
          age: 0,
          life: burst ? 0.75 + Math.random() * 0.28 : 1.85 + Math.random() * 0.9,
          burst,
        });
      }
    };

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastTs = 0;
    };

    const canRun = () =>
      activeRef.current &&
      !modalOccluded &&
      !(typeof document !== "undefined" && document.hidden) &&
      width >= 24 &&
      height >= 24;

    const emitIntervalSec = motionMode === "full" ? 0.22 : 0.36;

    const tick = (now: number) => {
      rafId = null;
      if (!canRun()) {
        if (particles.length > 0) {
          particles.length = 0;
          ctx.clearRect(0, 0, width, height);
        }
        lastTs = 0;
        return;
      }

      const hasBurst = particles.some((p) => p.burst);
      const rawDtMs = lastTs > 0 ? now - lastTs : 16.67;
      // En profil balanced (ambiant seul), cadence à ~30 fps pour alléger les appareils modestes ;
      // en profil full ou pendant un burst, rendu fluide à 60 fps sur cette minuscule bande (~100 px).
      if (motionMode !== "full" && !hasBurst && lastTs > 0 && rawDtMs < 31) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min(0.05, rawDtMs / 1000);
      lastTs = now;

      emitAcc += dt;
      if (emitAcc >= emitIntervalSec && particles.length < cap) {
        emitAcc = 0;
        const roll = Math.random();
        if (roll < 0.26) spawn("energy", false);
        else if (roll < 0.56) spawn("nkap", false);
        else if (roll < 0.8) spawn("koris", false);
        else if (notifActiveRef.current && roll >= 0.9) spawn("notif", false);
        else spawn("crest", false);
      }

      ctx.clearRect(0, 0, width, height);
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const p = particles[i]!;
        p.age += dt;
        if (p.age >= p.life) {
          particles.splice(i, 1);
          continue;
        }
        if (p.burst) {
          const damp = Math.pow(0.26, dt);
          p.vx *= damp;
          p.vy *= damp;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.shape === "spark" && !p.burst) p.x += Math.sin(p.age * 4.2) * 3.5 * dt;
        const u = p.age / p.life;
        // Courbe sinusoïdale soyeuse en ambiance (apparition et disparition sans à-coup)
        const alpha = p.burst
          ? (u < 0.14 ? u / 0.14 : Math.max(0, 1 - (u - 0.14) / 0.86))
          : Math.sin(u * Math.PI) * 0.88;

        if (p.shape === "star") {
          drawFourPointStar(ctx, p.x, p.y, p.size, p.color, alpha);
        } else if (p.shape === "pearl") {
          ctx.save();
          ctx.globalAlpha = alpha * 0.9;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(p.x - p.size * 0.3, p.y - p.size * 0.3, p.size * 0.35, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else {
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    const syncRunning = () => {
      if (canRun()) {
        if (rafId === null) {
          lastTs = performance.now();
          rafId = requestAnimationFrame(tick);
        }
      } else {
        stopLoop();
        if (particles.length > 0 && width > 0 && height > 0) {
          particles.length = 0;
          ctx.clearRect(0, 0, width, height);
        }
      }
    };

    apiRef.current = {
      burst(target, count = motionMode === "full" ? 12 : 7) {
        if (!canRun()) return;
        if (!anchors[target]) measure();
        const budget = Math.min(count, Math.max(0, cap + 16 - particles.length));
        for (let i = 0; i < budget; i += 1) spawn(target, true);
        syncRunning();
      },
    };

    measure();
    syncRunning();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        measure();
        syncRunning();
      });
      ro.observe(hud);
    }
    const onResize = () => {
      measure();
      syncRunning();
    };
    const onVisibility = () => syncRunning();
    const unsubModal = subscribeOpenModalStack(() => {
      const next = getTopOpenModalId() !== null;
      if (next === modalOccluded) return;
      modalOccluded = next;
      syncRunning();
    });

    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      activeRef.current = false;
      apiRef.current = { burst: () => {} };
      stopLoop();
      ro?.disconnect();
      unsubModal();
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
      if (width > 0 && height > 0) ctx.clearRect(0, 0, width, height);
    };
  }, [active, hudRef, motionMode]);

  if (resolveHudParticleCap(motionMode) <= 0) return null;
  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}));
