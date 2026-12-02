"use client";

import { createContext, createElement, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { useReducedMotion } from "motion/react";
import type { Variants } from "motion/react";
import { useSettings } from "@/contexts/SettingsContext";
import { acquireIdlePreloadPause } from "@/lib/idlePreload";
import { MOTION_DURATION_MS } from "@/lib/motionTokens";
import {
  lowerMotionLevel,
  lowestMotionLevel,
  preferenceMotionLevel,
  shouldDegradeMotion,
  type MotionCapabilities,
  type MotionLevel,
} from "@/lib/motionPolicy";

/* ═══════════════ FILE: lib/motion.ts ═══════════════
   Fondation transversale du système d'animation (Framer Motion + GSAP + tsparticles).
   Toute animation doit passer par `useMotionEnabled()` pour respecter à la fois
   le toggle utilisateur `animationsOn` ET la préférence système `prefers-reduced-motion`. */

/** Vrai si les animations doivent jouer : toggle app activé ET pas de reduced-motion système. */
export type { MotionLevel } from "@/lib/motionPolicy";

export { MOTION_DURATION_MS } from "@/lib/motionTokens";

export type MotionProfileMode = MotionLevel | "off";

export interface MotionProfile {
  enabled: boolean;
  level: MotionLevel;
  mode: MotionProfileMode;
  reduced: boolean;
  allowNavigationMotion: boolean;
  allowDecorativeLoop: boolean;
  allowParticles: boolean;
  allowFilterFx: boolean;
  allowEntranceCascade: boolean;
  allowLongCascade: boolean;
}

type MotionEnv = MotionCapabilities;

/** Env par défaut, utilisé au SSR ET au premier rendu client (hydration-safe).
    Donne le niveau "balanced" — la vraie mesure arrive après montage. */
const SSR_MOTION_ENV: MotionEnv = { width: 1280, height: 720, hardwareConcurrency: 8, deviceMemory: 8 };

function getMotionEnv(): MotionEnv {
  if (typeof window === "undefined") {
    return SSR_MOTION_ENV;
  }
  const nav = window.navigator as Navigator & { deviceMemory?: number };
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    hardwareConcurrency: nav.hardwareConcurrency || 8,
    deviceMemory: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    coarsePointer: window.matchMedia?.("(pointer: coarse)").matches,
  };
}

const MotionProfileContext = createContext<MotionProfile | null>(null);

const MOTION_PROBE_EVENT = "njambo:motion-probe";

/** Demande une nouvelle mesure de fluidité (ex. à l'ouverture effective de la table).
 *  Sans effet si le joueur a choisi un niveau fixe dans les Options.
 *  Retourne une fonction d'annulation (évite qu'un écran démonté sonde l'écran suivant). */
export function requestMotionProbe(delayMs = 1_200, onDispatch?: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const timerId = window.setTimeout(() => {
    onDispatch?.();
    window.dispatchEvent(new Event(MOTION_PROBE_EVENT));
  }, delayMs);
  return () => window.clearTimeout(timerId);
}

export function MotionProfileProvider({ children, clientOnly = false, revealed = true }: {
  children: ReactNode;
  /** Arbre jamais rendu côté serveur (le jeu, chargé par AppBootstrap) : l'appareil est lu dès le
   *  1er rendu. Sans cela, un téléphone affichait l'accueil en niveau maximal (calques, animations
   *  lourdes) puis basculait en Performance ~100 ms plus tard : double travail au démarrage. */
  clientOnly?: boolean;
  /** Attend la fin du SplashScreen avant de déclencher la sonde FPS de démarrage. */
  revealed?: boolean;
}) {
  const { animationsOn, motionQuality } = useSettings();
  const prefersReducedRaw = useReducedMotion();
  // HYDRATION (arbres pré-rendus) : le premier rendu client doit produire le MÊME HTML que le SSR
  // (le niveau de motion finit dans des className et styles inline). Les
  // signaux dépendants de l'appareil — viewport, CPU/RAM, prefers-reduced-motion —
  // ne sont donc lus qu'APRÈS montage ; le profil réel s'applique au re-render.
  const readNow = clientOnly && typeof window !== "undefined";
  const [env, setEnv] = useState<MotionEnv>(() => (readNow ? getMotionEnv() : SSR_MOTION_ENV));
  const [mounted, setMounted] = useState(readNow);
  const [runtimeLevel, setRuntimeLevel] = useState<MotionLevel | null>(null);

  useEffect(() => {
    setMounted(true);
    setEnv(getMotionEnv()); // première mesure réelle, post-hydratation

    const onResize = () => setEnv(getMotionEnv());
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, []);

  const selectedLevel = useMemo<MotionLevel>(() => {
    return preferenceMotionLevel(motionQuality, env);
  }, [env, motionQuality]);

  // Ref miroir: le sampler FPS lit selectedLevel sans en etre une dep
  // de useEffect. Un resize ne relance plus le sampler 3s en pleine partie.
  const selectedLevelRef = useRef<MotionLevel>(selectedLevel);
  selectedLevelRef.current = selectedLevel;

  useEffect(() => {
    if (motionQuality !== "auto") {
      setRuntimeLevel(null);
      return;
    }
    if (!mounted || !animationsOn || !revealed) return;
    let animationFrame = 0;
    let probing = false;
    let releasePreloadPause: (() => void) | null = null;

    const stopPause = () => {
      releasePreloadPause?.();
      releasePreloadPause = null;
    };

    // Mesure la fluidité pendant 3 s ; si plus de 10 % des images sont lentes,
    // on descend d'un cran (full → balanced → lite). On suspend `idlePreload`
    // pendant la mesure pour éviter qu'un préchargement en arrière-plan ne fasse
    // chuter le profil d'animation de toute la session.
    const runProbe = () => {
      if (probing || document.visibilityState !== "visible") return;
      probing = true;
      releasePreloadPause = acquireIdlePreloadPause("motion-probe");
      const startedAt = performance.now();
      let previous = startedAt;
      let total = 0;
      let slow = 0;
      const sample = (now: number) => {
        const delta = now - previous;
        previous = now;
        // Ignorer les sauts d'arrière-plan (>250ms) ; compter uniquement les vraies chutes (<30fps).
        if (total > 0 && delta > 34 && delta < 250 && document.visibilityState === "visible") {
          slow += 1;
        }
        if (delta < 250) {
          total += 1;
        }
        if (now - startedAt >= 3_000) {
          probing = false;
          stopPause();
          if (shouldDegradeMotion(total, slow)) {
            setRuntimeLevel((current) => lowerMotionLevel(current ?? selectedLevelRef.current));
          }
          return;
        }
        animationFrame = requestAnimationFrame(sample);
      };
      animationFrame = requestAnimationFrame(sample);
    };

    // 1re mesure après la fin de l'ouverture du Salon (~2,2 s post-révélation, hors fenêtre
    // d'animation d'entrée et d'amorçage audio), puis à l'ouverture effective de la table via requestMotionProbe().
    const warmupTimer = setTimeout(runProbe, 2_200);
    const onProbeRequest = () => runProbe();
    window.addEventListener(MOTION_PROBE_EVENT, onProbeRequest);
    return () => {
      clearTimeout(warmupTimer);
      window.removeEventListener(MOTION_PROBE_EVENT, onProbeRequest);
      cancelAnimationFrame(animationFrame);
      stopPause();
    };
  // selectedLevel absent des deps: le sampler tourne une seule fois par
  // session, pas a chaque resize. Valeur courante lue via selectedLevelRef.
  }, [animationsOn, motionQuality, mounted, revealed]);

  const prefersReduced = mounted ? prefersReducedRaw : false;

  const value = useMemo(() => {
    if (!animationsOn) {
      return {
        enabled: false,
        level: "lite" as const,
        mode: "off" as const,
        reduced: false,
        allowNavigationMotion: false,
        allowDecorativeLoop: false,
        allowParticles: false,
        allowFilterFx: false,
        allowEntranceCascade: false,
        allowLongCascade: false,
      };
    }

    if (prefersReduced) {
      return {
        enabled: false,
        level: "lite" as const,
        mode: "off" as const,
        reduced: true,
        allowNavigationMotion: true,
        allowDecorativeLoop: false,
        allowParticles: false,
        allowFilterFx: false,
        allowEntranceCascade: false,
        allowLongCascade: false,
      };
    }

    const level = runtimeLevel ? lowestMotionLevel(runtimeLevel, selectedLevel) : selectedLevel;
    return {
      enabled: true,
      level,
      mode: level,
      reduced: false,
      allowNavigationMotion: true,
      allowDecorativeLoop: level !== "lite",
      allowParticles: level === "full",
      allowFilterFx: level === "full",
      allowEntranceCascade: level !== "lite",
      allowLongCascade: level === "full",
    };
  }, [animationsOn, prefersReduced, runtimeLevel, selectedLevel]);

  return createElement(MotionProfileContext.Provider, { value }, children);
}

export function useMotionProfile(): MotionProfile {
  const value = useContext(MotionProfileContext);
  if (!value) throw new Error("useMotionProfile doit être utilisé sous MotionProfileProvider");
  return value;
}

export function useMotionEnabled(): boolean {
  return useMotionProfile().enabled;
}

function subscribePageActivity(onStoreChange: () => void): () => void {
  document.addEventListener("visibilitychange", onStoreChange);
  window.addEventListener("focus", onStoreChange);
  window.addEventListener("blur", onStoreChange);
  return () => {
    document.removeEventListener("visibilitychange", onStoreChange);
    window.removeEventListener("focus", onStoreChange);
    window.removeEventListener("blur", onStoreChange);
  };
}

function getPageActivitySnapshot(): boolean {
  return document.visibilityState === "visible" && document.hasFocus();
}

/** Suspend les boucles décoratives quand l'onglet est masqué ou la fenêtre inactive. */
export function usePageActive(): boolean {
  return useSyncExternalStore(subscribePageActivity, getPageActivitySnapshot, () => true);
}

interface EntranceAnimationOptions {
  duration?: number;
  step?: number;
  maxItems?: number;
}

export function getEntranceAnimationStyle(
  motion: Pick<MotionProfile, "enabled" | "level" | "allowEntranceCascade" | "allowLongCascade">,
  index: number,
  options: EntranceAnimationOptions = {},
): CSSProperties | undefined {
  if (!motion.enabled || !motion.allowEntranceCascade) return undefined;

  const baseDuration = options.duration ?? 0.3;
  const baseStep = options.step ?? 0.04;
  const duration = motion.level === "balanced" ? Math.min(baseDuration, 0.26) : baseDuration;
  const step = motion.level === "balanced" ? Math.min(baseStep, 0.03) : baseStep;
  const maxItems = options.maxItems ?? (motion.allowLongCascade ? 8 : 4);
  const cappedIndex = Math.min(index, maxItems);

  return {
    animation: `riseIn ${duration}s ${cappedIndex * step}s both`,
  };
}

/* GSAP est chargé dynamiquement côté client uniquement (jamais au SSR). */
type Gsap = typeof import("gsap")["gsap"];
let gsapPromise: Promise<Gsap> | null = null;
export function loadGsap(): Promise<Gsap> {
  gsapPromise ??= import("gsap").then((m) => m.gsap ?? m.default);
  return gsapPromise;
}

/**
 * Hook : joue une timeline GSAP au montage (et à chaque changement de `deps`),
 * gated par `enabled`. Le contexte GSAP est automatiquement nettoyé (revert)
 * au démontage — pas de fuite d'animation. Le callback reçoit l'instance gsap
 * et doit retourner la timeline (ou rien).
 *
 * @param enabled  résultat de useMotionEnabled() (ou une condition plus fine)
 * @param scopeRef élément racine servant de scope aux sélecteurs gsap
 * @param build    construit la timeline ; `gsap.context` scope les sélecteurs
 */
export function useGsapTimeline(
  enabled: boolean,
  scopeRef: React.RefObject<HTMLElement | null>,
  build: (gsap: Gsap) => void,
  deps: React.DependencyList = [],
): void {
  const buildRef = useRef(build);
  buildRef.current = build;

  useIsomorphicLayoutEffect(() => {
    if (!enabled || !scopeRef.current) return;
    let ctx: { revert: () => void } | null = null;
    let cancelled = false;
    loadGsap().then((gsap) => {
      if (cancelled || !scopeRef.current) return;
      ctx = gsap.context(() => buildRef.current(gsap), scopeRef.current);
    });
    return () => {
      cancelled = true;
      ctx?.revert();
    };
  }, [enabled, ...deps]);
}

/** useLayoutEffect côté client, useEffect côté serveur (évite le warning SSR). */
export const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

/* ═══════════════ Variants réutilisables (Framer Motion) ═══════════════ */

/** Transition de scène : fondu rapide 100 % GPU (sortie courte + entrée fluide). */
export const sceneVariants: Variants = {
  out: { opacity: 0 },
  in: {
    opacity: 1,
    transition: { duration: (MOTION_DURATION_MS.navigation * 0.65) / 1000, ease: [0.22, 0.85, 0.3, 1] },
  },
  exit: {
    opacity: 0,
    transition: { duration: (MOTION_DURATION_MS.navigation * 0.35) / 1000, ease: [0.4, 0, 1, 1] },
  },
};

/** Reduced motion conserve uniquement un fondu court, sans translation ni 3D. */
export const reducedSceneVariants: Variants = {
  out: { opacity: 0 },
  in: { opacity: 1, transition: { duration: 0.12, ease: "linear" } },
  exit: { opacity: 0, transition: { duration: 0.12, ease: "linear" } },
};

/** Feel du vol/atterrissage d'une carte (approxime cubic-bezier(.3,.75,.35,1) + overshoot). */
export const cardFlightTransition = {
  type: "spring" as const,
  stiffness: 520,
  damping: 34,
  mass: 0.9,
};

/** Pop d'atterrissage (remplace landPop). */
export const cardLandVariants: Variants = {
  init: { scale: 1.35, opacity: 0.85 },
  land: {
    scale: 1,
    opacity: 1,
    transition: { type: "spring", stiffness: 600, damping: 22 },
  },
};
