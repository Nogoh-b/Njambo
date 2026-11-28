/* ═══════════════ Académie A13 : équiper sa première carte ═══════════════
   Parcours guidé hors table, sur les vrais écrans : la carte offerte au
   chapitre 4 dans le classeur → sa fiche → « Équiper » → le deck → l'éventail
   de l'écran Jouer. Ce store ne sait que l'étape ; l'écran Collection lui
   signale la carte ouverte et l'équipement, le hook useEquipTour pilote le
   coach et la navigation. Quitter l'écran attendu arrête le parcours : la
   carte reste dans la Collection. Store externe (useSyncExternalStore), PUR. */

import type { CoachKey } from "@/engine/academy/types";
import type { AcademyAnchor } from "./coachDirector";

export type EquipTourStep = "find" | "equip" | "deck" | "play";

export interface EquipTourState {
  active: boolean;
  cardId: string | null;
  step: EquipTourStep;
  /** Carte dont la fiche est ouverte (fenêtre sur téléphone, panneau sur grand écran), signalée par la Collection. */
  detail: string | null;
}

/** Ce que l'application voit à chaque rendu. */
export interface EquipTourObservation {
  /** Écran affiché. */
  scene: string;
  /** La carte est dans la Collection du joueur (la récompense peut arriver après le départ). */
  owned: boolean;
  /** Deck actuel. */
  equipped: string[];
}

/** Bulle du coach pour une étape. */
export interface EquipTourGuide {
  key: CoachKey;
  focus: AcademyAnchor[];
  /** Bouton de la bulle (« Suivant », « Compris ») ; absent : on attend un geste du joueur. */
  action?: string;
}

/** Étape de progression qui note le parcours vu (une fois, rejouable depuis le hub). */
export const EQUIP_TOUR_STEP_ID = "tour-equip";

const SCENE_OF: Record<EquipTourStep, string> = { find: "power_collection", equip: "power_collection", deck: "power_collection", play: "bot_setup" };

/** Écran où se joue une étape (Collection, puis Jouer contre l'IA). */
export const equipTourScene = (step: EquipTourStep) => SCENE_OF[step];

const IDLE: EquipTourState = { active: false, cardId: null, step: "find", detail: null };

/** Bulle et zone éclairée d'une étape. */
export function equipTourGuide(state: EquipTourState, seen: EquipTourObservation, powerLimit: number): EquipTourGuide | null {
  if (!state.active || !state.cardId) return null;
  if (state.step === "find") {
    return seen.owned
      ? { key: "tour.find", focus: [`collection:${state.cardId}`] }
      : { key: "tour.wait", focus: [] };
  }
  if (state.step === "equip") {
    return { key: seen.equipped.length >= powerLimit ? "tour.equipFull" : "tour.equip", focus: ["equip-button"] };
  }
  if (state.step === "deck") return { key: "tour.deck", focus: ["deck-tray"], action: "Suivant" };
  return { key: "tour.play", focus: ["deck-fan"], action: "Compris" };
}

export class EquipTour {
  private state: EquipTourState = IDLE;
  /** L'écran de l'étape a été atteint : le quitter ensuite arrête le parcours. */
  private reached = false;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.state;

  getServerSnapshot = () => IDLE;

  /** Démarre sur la carte offerte ; l'application ouvre la Collection. */
  start(cardId: string) {
    this.reached = false;
    this.set({ active: true, cardId, step: "find", detail: null });
  }

  stop() {
    this.reached = false;
    this.set(IDLE);
  }

  /** « Suivant » (deck) puis « Compris » (écran Jouer). Renvoie true quand le parcours est fini. */
  next = (): boolean => {
    if (!this.state.active) return false;
    if (this.state.step === "deck") {
      this.reached = false;
      this.set({ ...this.state, step: "play" });
      return false;
    }
    if (this.state.step === "play") {
      this.stop();
      return true;
    }
    return false;
  };

  /** L'écran Collection ouvre ou ferme la fiche d'une carte. */
  showDetail = (cardId: string | null) => {
    if (this.state.active) this.set({ ...this.state, detail: cardId });
  };

  /** L'écran Collection vient de mettre une carte dans le deck (bouton ou glisser). */
  equipped = (cardId: string) => {
    const { active, step } = this.state;
    if (active && cardId === this.state.cardId && (step === "find" || step === "equip")) this.set({ ...this.state, step: "deck" });
  };

  /** Suit l'application ; renvoie false si le joueur a quitté le parcours (retour, autre écran). */
  observe(seen: EquipTourObservation): boolean {
    const { active, cardId, step, detail } = this.state;
    if (!active || !cardId) return true;
    if (seen.scene === SCENE_OF[step]) this.reached = true;
    else if (this.reached) {
      this.stop();
      return false;
    }
    if (!seen.owned) return true;
    if (step === "find" && detail === cardId) {
      // Déjà dans le deck (parcours rejoué) : rien à équiper, on montre le deck.
      this.set({ ...this.state, step: seen.equipped.includes(cardId) ? "deck" : "equip" });
    } else if (step === "equip" && detail !== cardId) {
      this.set({ ...this.state, step: "find" });
    }
    return true;
  }

  private set(state: EquipTourState) {
    if (state.active === this.state.active && state.cardId === this.state.cardId && state.step === this.state.step && state.detail === this.state.detail) return;
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }
}

export const equipTour = new EquipTour();
