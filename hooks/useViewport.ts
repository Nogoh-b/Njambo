"use client";

import { useEffect, useState } from "react";

/* ═══════════════ FILE: hooks/useViewport.ts ═══════════════
   Throttlé sur requestAnimationFrame + écoute visualViewport (barres
   d'adresse PWA mobile) + garde d'égalité (zéro re-rendu superflu). */
export interface Viewport {
  w: number;
  h: number;
  portrait: boolean;
}

function getViewport(): Viewport {
  if (typeof window === "undefined") return { w: 400, h: 800, portrait: true };
  const vv = window.visualViewport;
  const w = Math.round(vv?.width ?? window.innerWidth);
  const h = Math.round(vv?.height ?? window.innerHeight);
  return { w, h, portrait: h >= w };
}

export function useViewport(): Viewport {
  const [v, setV] = useState<Viewport>(getViewport);
  useEffect(() => {
    let rafId: number | null = null;
    const flush = () => {
      rafId = null;
      const next = getViewport();
      setV((prev) => (prev.w === next.w && prev.h === next.h && prev.portrait === next.portrait ? prev : next));
    };
    const on = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(flush);
    };
    window.addEventListener("resize", on, { passive: true });
    window.addEventListener("orientationchange", on, { passive: true });
    const vv = window.visualViewport;
    vv?.addEventListener("resize", on, { passive: true });
    return () => {
      window.removeEventListener("resize", on);
      window.removeEventListener("orientationchange", on);
      vv?.removeEventListener("resize", on);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);
  return v;
}
