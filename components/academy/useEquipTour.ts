"use client";

/* Académie A13 : pilote du parcours « équiper sa première carte ». Monté une
   fois au niveau de l'application : il suit l'écran et la Collection, fait
   avancer le parcours, affiche le coach (mode guidé : seule la zone éclairée
   répond) et ouvre l'écran Jouer pour la dernière étape. Fini, passé ou
   abandonné (retour, autre écran), le parcours est noté vu. */

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { POWER_CARDS_BY_ID } from "@/config/powerCards";
import { useOptionalEconomy } from "@/contexts/EconomyContext";
import { useGame } from "@/contexts/GameContext";
import { academyProgress } from "@/lib/academy/academyProgress";
import { coachDirector } from "@/lib/academy/coachDirector";
import { EQUIP_TOUR_STEP_ID, equipTour, equipTourGuide, equipTourScene } from "@/lib/academy/equipTour";

const noop = () => {};

/** Fin du parcours, quelle qu'en soit la raison : il ne sera plus proposé (rejouable depuis le hub). */
function endTour() {
  equipTour.stop();
  academyProgress.stepDone(EQUIP_TOUR_STEP_ID);
}

export function useEquipTour() {
  const { scene, navigateTo, cfg } = useGame();
  const tour = useSyncExternalStore(equipTour.subscribe, equipTour.getSnapshot, equipTour.getServerSnapshot);
  const inventory = useOptionalEconomy()?.inventory;
  const owned = Boolean(tour.cardId && inventory?.cards?.[tour.cardId]);
  const equipped = useMemo(() => (inventory?.equippedCards ?? []) as string[], [inventory]);
  const onStepScene = tour.active && scene === equipTourScene(tour.step);
  const cfgRef = useRef(cfg);
  cfgRef.current = cfg;

  // Suivre l'application : la fiche ouverte fait avancer, quitter l'écran arrête.
  useEffect(() => {
    if (tour.active && !equipTour.observe({ scene, owned, equipped })) endTour();
  }, [tour, scene, owned, equipped]);

  // Dernière étape : l'écran Jouer contre l'IA, où le deck suit le joueur.
  useEffect(() => {
    if (tour.active && tour.step === "play" && scene !== equipTourScene("play")) navigateTo("bot_setup");
  }, [tour.active, tour.step, scene, navigateTo]);

  // Le coach, le temps que l'étape soit à l'écran.
  useEffect(() => {
    if (!onStepScene) return;
    coachDirector.start({
      cfg: cfgRef.current,
      hold: noop,
      retry: noop,
      finish: noop,
      skip: endTour,
      proceed: () => {
        if (equipTour.next()) endTour();
      },
    });
    return () => coachDirector.stop();
  }, [onStepScene]);

  useEffect(() => {
    if (!onStepScene) return;
    const guide = equipTourGuide(tour, { scene, owned, equipped }, cfg.maxEquippedPowers);
    const power = tour.cardId ? POWER_CARDS_BY_ID[tour.cardId]?.name ?? tour.cardId : "";
    if (guide) coachDirector.guide({ ...guide, vars: { power } });
  }, [onStepScene, tour, scene, owned, equipped, cfg.maxEquippedPowers]);
}
