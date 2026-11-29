"use client";

/* Retour immédiat au toucher dans les mini-jeux : un son court (catalogue audio,
   réglable dans la Régie) et une vibration très brève quand l'appareil le permet.
   Appelé dans les gestionnaires d'appui : le navigateur n'autorise la vibration
   qu'après un geste de l'utilisateur. */

import { playGameSound } from "@/lib/audio/audioCatalogStore";

function buzz(pattern: number | number[]) {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Vibration refusée (iOS, réglage du navigateur) : sans effet.
  }
}

/** Appui sur un élément de jeu : carte retournée, coffre, tambour, pièce… */
export function tapFeedback() {
  playGameSound("minigame_action");
  buzz(8);
}

/** Bon coup (paire trouvée, pli gagné…) : vibration un peu plus franche, sans son en plus. */
export function goodFeedback() {
  buzz(16);
}

/** Mauvais coup : son d'erreur et double vibration. */
export function badFeedback() {
  playGameSound("ui_error");
  buzz([22, 40, 22]);
}
