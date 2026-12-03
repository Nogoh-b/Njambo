/* ═══════════════ Cache bitmap LRU des faces de cartes SVG custom ═══════════════
   Pré-rasterise une seule fois chaque face SVG complexe (`CardFaceArt`) sur un
   canvas offscreen 220×319 (ratio exact 1 : 1,45, net jusqu'en Retina 3× pour
   les cartes de table 40–96 px).
   - Les tracés vectoriels (dégradés, motifs, clipPath, pips) sont peints via
     SVG → Image → Canvas 2D ;
   - Les nœuds `<text>` sont extraits puis dessinés directement en Canvas 2D
     avec les vraies polices chargées sur la page (`Bricolage Grotesque` /
     `Manrope`), ce qu'un SVG isolé dans `<img>` ne peut pas faire.
   - Les montages suivants (`FlyingCard`, `ChoreoLayer`, `DepositZone`) rendent
     un unique `<img>` pré-rasterisé (0 arbre SVG à re-parser / rasteriser au
     décollage d'un vol). */

import type { CardFaceId } from "@/domain/cardFaces";

/** Résolution offscreen (ratio 100 : 145) : net en 2×–3× DPR tout en restant léger en VRAM. */
export const CARD_FACE_BITMAP_W = 220;
export const CARD_FACE_BITMAP_H = 319;
export const MAX_CARD_FACE_BITMAPS = 96;

interface ExtractedText {
  content: string;
  x: number;
  y: number;
  fontSize: number;
  fontWeight: string;
  fontFamily: string;
  fill: string;
  opacity: number;
  textAnchor: string;
  letterSpacing: number;
  rotate180: boolean;
  translate: [number, number] | null;
}

const bitmapCache = new Map<string, string>();
const inflight = new Set<string>();

export function cardFaceBitmapKey(
  face: Exclude<CardFaceId, "classique">,
  rank: string,
  suit: string,
  fourColor: boolean,
): string {
  return `${face}|${rank}|${suit}|${fourColor ? "4" : "2"}`;
}

/** Retourne l'URL bitmap en cache (et rafraîchit sa position LRU), ou `null`. */
export function getCardFaceBitmap(key: string): string | null {
  const hit = bitmapCache.get(key);
  if (!hit) return null;
  // Rafraîchit la récence LRU (O(1) sur Map JS)
  bitmapCache.delete(key);
  bitmapCache.set(key, hit);
  return hit;
}

/** Insère une URL bitmap dans le cache LRU en bornant la mémoire et en révoquant les blobs évincés. */
export function setCardFaceBitmap(key: string, url: string): void {
  const previous = bitmapCache.get(key);
  if (previous && previous !== url && previous.startsWith("blob:")) {
    try {
      URL.revokeObjectURL(previous);
    } catch {
      /* ignore revoke errors */
    }
  }
  bitmapCache.delete(key);
  bitmapCache.set(key, url);
  while (bitmapCache.size > MAX_CARD_FACE_BITMAPS) {
    const oldest = bitmapCache.entries().next().value as [string, string] | undefined;
    if (!oldest) break;
    bitmapCache.delete(oldest[0]);
    if (oldest[1].startsWith("blob:")) {
      try {
        URL.revokeObjectURL(oldest[1]);
      } catch {
        /* ignore revoke errors */
      }
    }
  }
}

export function clearCardFaceBitmapCache(): void {
  bitmapCache.forEach((url) => {
    if (url.startsWith("blob:")) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* ignore revoke errors */
      }
    }
  });
  bitmapCache.clear();
  inflight.clear();
}

export function cardFaceBitmapCacheSize(): number {
  return bitmapCache.size;
}

/** Remplace `var(--font-display)` / `var(--font-sans)` par leurs valeurs résolues pour Canvas 2D. */
export function resolveCardFaceFontFamily(
  rawFamily: string,
  cssVars: { display?: string; sans?: string },
): string {
  let out = rawFamily;
  if (out.includes("var(--font-display)")) {
    out = out.replaceAll("var(--font-display)", cssVars.display?.trim() || "Georgia");
  }
  if (out.includes("var(--font-sans)")) {
    out = out.replaceAll("var(--font-sans)", cssVars.sans?.trim() || "system-ui");
  }
  return out;
}

function readPageFontVars(): { display?: string; sans?: string } {
  if (typeof window === "undefined" || typeof getComputedStyle !== "function") return {};
  try {
    const rootStyle = getComputedStyle(document.documentElement);
    const bodyStyle = document.body ? getComputedStyle(document.body) : rootStyle;
    const readVar = (name: string) =>
      bodyStyle.getPropertyValue(name).trim() || rootStyle.getPropertyValue(name).trim() || undefined;
    return {
      display: readVar("--font-display") ?? readVar("--font-bricolage"),
      sans: readVar("--font-sans") ?? readVar("--font-manrope"),
    };
  } catch {
    return {};
  }
}

function parseTransformAncestors(
  el: Element,
  stopAt: Element,
): { rotate180: boolean; translate: [number, number] | null } {
  let rotate180 = false;
  let translate: [number, number] | null = null;
  let cur: Element | null = el.parentElement;
  while (cur && cur !== stopAt) {
    const t = cur.getAttribute("transform");
    if (t) {
      if (/rotate\(\s*180\b/.test(t)) rotate180 = true;
      const tr = t.match(/translate\(\s*(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)\s*\)/);
      if (tr) translate = [Number(tr[1]), Number(tr[2])];
    }
    cur = cur.parentElement;
  }
  return { rotate180, translate };
}

function drawExtractedTexts(ctx: CanvasRenderingContext2D, texts: ExtractedText[]): void {
  const scaleX = CARD_FACE_BITMAP_W / 100;
  const scaleY = CARD_FACE_BITMAP_H / 145;
  for (const item of texts) {
    ctx.save();
    ctx.scale(scaleX, scaleY);
    if (item.rotate180) {
      ctx.translate(50, 72.5);
      ctx.rotate(Math.PI);
      ctx.translate(-50, -72.5);
    }
    if (item.translate) {
      ctx.translate(item.translate[0], item.translate[1]);
    }
    ctx.globalAlpha = item.opacity;
    ctx.fillStyle = item.fill;
    ctx.font = `${item.fontWeight} ${item.fontSize}px ${item.fontFamily}`;
    ctx.textAlign =
      item.textAnchor === "middle"
        ? "center"
        : item.textAnchor === "end"
          ? "right"
          : "left";
    ctx.textBaseline = "alphabetic";
    // Supporte letterSpacing natif (Chromium/Firefox/Safari récents) avec repli propre.
    if (item.letterSpacing !== 0 && "letterSpacing" in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${item.letterSpacing}px`;
    }
    ctx.fillText(item.content, item.x, item.y);
    ctx.restore();
  }
}

/** Planifie en tâche de fond la mise en cache bitmap d'une face SVG déjà montée. */
export function scheduleCardFaceBitmapCache(key: string, svgEl: SVGSVGElement): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {};
  if (bitmapCache.has(key) || inflight.has(key)) return () => {};

  let cancelled = false;
  const run = async () => {
    if (cancelled || bitmapCache.has(key) || inflight.has(key)) return;
    inflight.add(key);
    try {
      // Attend les polices web chargées pour ne jamais figer une police de secours dans le bitmap.
      if (document.fonts?.ready) {
        await Promise.race([
          document.fonts.ready,
          new Promise<void>((resolve) => setTimeout(resolve, 1200)),
        ]);
      }
      if (cancelled || bitmapCache.has(key) || !svgEl.isConnected) return;

      const cssVars = readPageFontVars();
      const clone = svgEl.cloneNode(true) as SVGSVGElement;
      clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      clone.setAttribute("width", String(CARD_FACE_BITMAP_W));
      clone.setAttribute("height", String(CARD_FACE_BITMAP_H));
      clone.removeAttribute("style");

      // Extrait les <text> pour les dessiner sur Canvas 2D avec les vraies polices web.
      const extracted: ExtractedText[] = [];
      const textNodes = Array.from(clone.querySelectorAll("text"));
      for (const node of textNodes) {
        const content = node.textContent ?? "";
        if (!content) {
          node.remove();
          continue;
        }
        const { rotate180, translate } = parseTransformAncestors(node, clone);
        const rawFamily = node.getAttribute("font-family") || "sans-serif";
        extracted.push({
          content,
          x: Number(node.getAttribute("x") ?? 0),
          y: Number(node.getAttribute("y") ?? 0),
          fontSize: Number(node.getAttribute("font-size") ?? 16),
          fontWeight: node.getAttribute("font-weight") || "900",
          fontFamily: resolveCardFaceFontFamily(rawFamily, cssVars),
          fill: node.getAttribute("fill") || "#1b1010",
          opacity: Number(node.getAttribute("opacity") ?? 1),
          textAnchor: node.getAttribute("text-anchor") || "start",
          letterSpacing: Number(node.getAttribute("letter-spacing") ?? 0),
          rotate180,
          translate,
        });
        node.remove();
      }

      const markup = new XMLSerializer().serializeToString(clone);
      const svgBlob = new Blob([markup], { type: "image/svg+xml;charset=utf-8" });
      const svgUrl = URL.createObjectURL(svgBlob);
      try {
        const img = new Image();
        img.decoding = "async";
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error("svg raster load failed"));
          img.src = svgUrl;
        });
        if (cancelled || bitmapCache.has(key)) return;

        const canvas = document.createElement("canvas");
        canvas.width = CARD_FACE_BITMAP_W;
        canvas.height = CARD_FACE_BITMAP_H;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        ctx.drawImage(img, 0, 0, CARD_FACE_BITMAP_W, CARD_FACE_BITMAP_H);
        if (extracted.length > 0) drawExtractedTexts(ctx, extracted);

        const pngUrl = await new Promise<string | null>((resolve) => {
          if (typeof canvas.toBlob === "function") {
            canvas.toBlob((blob) => {
              resolve(blob ? URL.createObjectURL(blob) : null);
            }, "image/png");
          } else {
            try {
              resolve(canvas.toDataURL("image/png"));
            } catch {
              resolve(null);
            }
          }
        });
        if (!cancelled && pngUrl) {
          setCardFaceBitmap(key, pngUrl);
        } else if (pngUrl && pngUrl.startsWith("blob:")) {
          URL.revokeObjectURL(pngUrl);
        }
      } finally {
        URL.revokeObjectURL(svgUrl);
      }
    } catch {
      /* échec silencieux : le rendu SVG natif reste actif */
    } finally {
      inflight.delete(key);
    }
  };

  const idleWindow = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof idleWindow.requestIdleCallback === "function") {
    const id = idleWindow.requestIdleCallback(() => void run(), { timeout: 600 });
    return () => {
      cancelled = true;
      idleWindow.cancelIdleCallback?.(id);
    };
  }
  const timer = window.setTimeout(() => void run(), 32);
  return () => {
    cancelled = true;
    window.clearTimeout(timer);
  };
}
