/* Lien direct vers l'Académie, en attendant le hub (A6) ; consommé une fois au démarrage :
   - `/?academie=bases` : parcours des chapitres 1 à 3, puis la partie de fin ;
   - `/?academie=finale` : la partie de fin seule ;
   - `/?academie=pouvoirs` : le chapitre 4 (les 4 gestes des pouvoirs) ;
   - `/?academie=porte` : la porte d'entrée, comme au premier lancement ;
   - `/?academie=equiper` : le parcours « équiper ma carte » (A13) ;
   - `/?academie=ch1-follow` : une scène seule. */

import { BASICS_COURSE, FINAL_GAME_STEP, POWERS_COURSE, type AcademyStep } from "@/data/academy/course";
import { ACADEMY_SCENES } from "@/data/academy/scenes";
import type { AcademyScene } from "@/engine/academy/types";

const COURSES: Record<string, AcademyStep[]> = { bases: BASICS_COURSE, finale: [FINAL_GAME_STEP], pouvoirs: POWERS_COURSE };

export function consumeAcademyDeepLink(): { course?: AcademyStep[]; scene?: AcademyScene; door?: true; equipTour?: true } | null {
  if (typeof window === "undefined") return null;
  const url = new URL(window.location.href);
  const id = url.searchParams.get("academie");
  if (!id) return null;
  url.searchParams.delete("academie");
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  if (id === "porte") return { door: true };
  if (id === "equiper") return { equipTour: true };
  if (COURSES[id]) return { course: COURSES[id] };
  const scene = ACADEMY_SCENES.find((candidate) => candidate.id === id);
  return scene ? { scene } : null;
}
