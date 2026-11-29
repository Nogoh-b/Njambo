"use client";

/* Retour immédiat dans les mini-jeux : sons du catalogue audio (réglables dans la
   Régie → Sons & Audio, catégorie « Gains, résultats & mini-jeux ») et vibrations
   très brèves quand l'appareil le permet.
   - Les séries (pli éclair, paires, pièces, échelle…) montent d'un cran de hauteur
     à chaque bon coup : `step` règle la vitesse de lecture du son.
   - Appelé dans les gestionnaires d'appui : le navigateur n'autorise la vibration
     qu'après un geste de l'utilisateur. */

import { useEffect } from "react";
import type { GameSoundId } from "@/domain";
import { audioEngine } from "@/lib/audio/AudioEngine";
import { playGameSound, resolveGameSound } from "@/lib/audio/audioCatalogStore";

function buzz(pattern: number | number[]) {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Vibration refusée (iOS, réglage du navigateur) : sans effet.
  }
}

/** Hauteur d'un coup de série : +6 % par cran, plafonnée (au-delà, ça devient criard). */
export function seriesRate(step: number, perStep = 0.06, max = 1.7): number {
  return Math.min(max, 1 + Math.max(0, step) * perStep);
}

/** Appui sur un élément de jeu : carte retournée, coffre, tambour, pièce… */
export function tapFeedback() {
  playGameSound("minigame_action");
  buzz(8);
}

/** Bon coup d'une série (pli gagné, paire trouvée, rythme rejoué…) : son qui monte avec `step`. */
export function goodFeedback(step = 0) {
  playGameSound("minigame_coin", { rate: seriesRate(step) });
  buzz(16);
}

/** Mauvais coup : son d'erreur et double vibration. */
export function badFeedback() {
  playGameSound("ui_error");
  buzz([22, 40, 22]);
}

/** Coup manqué sans gravité (paire ratée) : cliquetis grave, vibration à peine sensible. */
export function missFeedback() {
  playGameSound("minigame_tick", { rate: 0.72, volume: 0.8 });
  buzz(12);
}

/** Pièce attrapée / pièce qui rejoint le portefeuille. */
export function coinFeedback(step = 0, volume = 1) {
  playGameSound("minigame_coin", { rate: seriesRate(step, 0.045, 1.6), volume });
}

/** Lancer (dés, cauris), ticket imprimé. */
export function throwFeedback() {
  playGameSound("minigame_throw");
  buzz(10);
}

/** Révélation : dé posé, cauri retombé, carte ou coffre ouverts. `pan` ∈ [-1, 1] place le son. */
export function revealFeedback(pan = 0, volume = 1) {
  playGameSound("minigame_reveal", { pan, volume });
}

/** Cliquetis discret (dés qui ralentissent, marche de l'échelle) ; `step` le fait monter. */
export function tickFeedback(step = 0, volume = 1) {
  playGameSound("minigame_tick", { rate: seriesRate(step, 0.08, 2), volume });
}

/** Dernières secondes d'un jeu chronométré. */
export function countdownFeedback(last = false) {
  playGameSound("minigame_countdown", { rate: last ? 0.82 : 1 });
  buzz(last ? 24 : 6);
}

/** Partie perdue (Plus haut ou plus bas, tam-tam). */
export function loseFeedback() {
  playGameSound("minigame_lose");
  buzz([30, 60, 30]);
}

/** Fin de partie gagnante : gros lot / record ou lot normal. */
export function winFeedback(big: boolean) {
  playGameSound(big ? "minigame_big_win" : "minigame_win");
  buzz(big ? [20, 50, 20, 50, 40] : 20);
}

const MINIGAME_SOUNDS: GameSoundId[] = [
  "minigame_action", "minigame_win", "minigame_big_win", "minigame_coin", "minigame_throw",
  "minigame_reveal", "minigame_tick", "minigame_countdown", "minigame_lose", "ui_error",
];

/** Précharge les sons des mini-jeux à l'ouverture de l'écran : le premier appui sonne tout de suite
 *  (un son pas encore chargé après 450 ms est abandonné par le moteur audio). */
export function usePreloadMiniGameSounds() {
  useEffect(() => {
    const id = window.setTimeout(() => {
      for (const sound of MINIGAME_SOUNDS) {
        const { enabled, url, pool } = resolveGameSound(sound);
        if (!enabled || !url) continue;
        void audioEngine.preloadSample(url);
        pool?.forEach((variant) => void audioEngine.preloadSample(variant));
      }
    }, 350);
    return () => window.clearTimeout(id);
  }, []);
}

/** Tic des 3 dernières secondes d'un jeu chronométré (replanifié si `endsAt` bouge : pénalités). */
export function useCountdownTicks(endsAt: number, active: boolean, seconds = 3) {
  useEffect(() => {
    if (!active || !endsAt) return;
    const timers: number[] = [];
    for (let s = seconds; s >= 1; s--) {
      const delay = endsAt - s * 1_000 - Date.now();
      if (delay >= 0) timers.push(window.setTimeout(() => countdownFeedback(s === 1), delay));
    }
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [endsAt, active, seconds]);
}
