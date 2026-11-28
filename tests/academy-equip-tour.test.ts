import { describe, expect, it, vi } from "vitest";
import { GAME_CONFIG } from "../config/gameConfig";
import { ACADEMY_TEXTS_FR } from "../data/academy/fr";
import { DEFAULT_ACADEMY_REWARDS, academyRewardCard } from "../domain/academyRewards";
import { CoachDirector, type CoachControls } from "../lib/academy/coachDirector";
import { EquipTour, equipTourGuide, type EquipTourObservation } from "../lib/academy/equipTour";

const CARD = "tambour_appel";
const seen = (overrides: Partial<EquipTourObservation> = {}): EquipTourObservation => ({
  scene: "power_collection", owned: true, equipped: [], ...overrides,
});

function started() {
  const tour = new EquipTour();
  tour.start(CARD);
  return tour;
}

describe("parcours : équiper sa première carte", () => {
  it("vise la carte offerte au chapitre 4", () => {
    expect(academyRewardCard(DEFAULT_ACADEMY_REWARDS, "ch4")).toBe(CARD);
    expect(academyRewardCard(DEFAULT_ACADEMY_REWARDS, "ch1")).toBeNull();
  });

  it("enchaîne classeur → fiche → « Équiper » → deck → écran Jouer", () => {
    const tour = started();
    // La récompense n'est pas encore arrivée : le coach la fait attendre.
    tour.observe(seen({ owned: false }));
    expect(equipTourGuide(tour.getSnapshot(), seen({ owned: false }), 3)).toMatchObject({ key: "tour.wait", focus: [] });
    expect(equipTourGuide(tour.getSnapshot(), seen(), 3)).toEqual({ key: "tour.find", focus: [`collection:${CARD}`] });

    tour.showDetail(CARD);
    tour.observe(seen());
    expect(tour.getSnapshot().step).toBe("equip");
    expect(equipTourGuide(tour.getSnapshot(), seen(), 3)).toEqual({ key: "tour.equip", focus: ["equip-button"] });

    tour.equipped(CARD);
    expect(tour.getSnapshot().step).toBe("deck");
    expect(equipTourGuide(tour.getSnapshot(), seen({ equipped: [CARD] }), 3)).toEqual({ key: "tour.deck", focus: ["deck-tray"], action: "Suivant" });

    expect(tour.next()).toBe(false);
    // En route vers l'écran Jouer : la Collection encore affichée n'arrête pas le parcours.
    expect(tour.observe(seen({ equipped: [CARD] }))).toBe(true);
    expect(tour.observe(seen({ scene: "bot_setup", equipped: [CARD] }))).toBe(true);
    expect(equipTourGuide(tour.getSnapshot(), seen(), 3)).toEqual({ key: "tour.play", focus: ["deck-fan"], action: "Compris" });
    expect(tour.next()).toBe(true);
    expect(tour.getSnapshot().active).toBe(false);
  });

  it("s'arrête si le joueur quitte l'écran (retour arrière), sans rien perdre", () => {
    const tour = started();
    tour.observe(seen());
    expect(tour.observe(seen({ scene: "menu" }))).toBe(false);
    expect(tour.getSnapshot().active).toBe(false);
  });

  it("revient à la carte si la fiche se ferme sans équiper", () => {
    const tour = started();
    tour.showDetail(CARD);
    tour.observe(seen());
    tour.showDetail(null);
    tour.observe(seen());
    expect(tour.getSnapshot().step).toBe("find");
  });

  it("passe au deck si la carte y est déjà (parcours rejoué)", () => {
    const tour = started();
    tour.showDetail(CARD);
    tour.observe(seen({ equipped: [CARD] }));
    expect(tour.getSnapshot().step).toBe("deck");
  });

  it("annonce le remplacement quand le deck est plein", () => {
    const tour = started();
    tour.showDetail(CARD);
    tour.observe(seen());
    expect(equipTourGuide(tour.getSnapshot(), seen({ equipped: ["a", "b", "c"] }), 3)?.key).toBe("tour.equipFull");
  });

  it("a une réplique pour chaque étape", () => {
    for (const key of ["tour.wait", "tour.find", "tour.equip", "tour.equipFull", "tour.deck", "tour.play"]) {
      expect(ACADEMY_TEXTS_FR).toHaveProperty([key]);
    }
  });
});

describe("coach en mode guidé", () => {
  const controls = (extra: Partial<CoachControls> = {}): CoachControls => ({
    cfg: GAME_CONFIG, hold: vi.fn(), retry: vi.fn(), skip: vi.fn(), finish: vi.fn(), ...extra,
  });

  it("éclaire la zone, bloque le reste et ne garde que le bouton de l'étape", () => {
    const director = new CoachDirector();
    const proceed = vi.fn();
    director.start(controls({ proceed }));
    director.guide({ key: "tour.find", vars: { power: "Tambour d'Appel" }, focus: [`collection:${CARD}`] });
    expect(director.getSnapshot()).toMatchObject({ block: true, veil: true, action: null, focus: [`collection:${CARD}`] });
    expect(director.getSnapshot().line?.text).toContain("Tambour d'Appel");
    director.proceed(); // pas de bouton à cette étape
    expect(proceed).not.toHaveBeenCalled();

    director.guide({ key: "tour.deck", focus: ["deck-tray"], action: "Suivant" });
    director.proceed();
    expect(proceed).toHaveBeenCalledOnce();
    expect(director.getSnapshot().line?.text).toContain(String(GAME_CONFIG.maxEquippedPowers));
  });

  it("propose « Viens l'équiper » à la fin réussie du chapitre 4 seulement", () => {
    const equip = vi.fn();
    const director = new CoachDirector();
    director.start(controls({ equip }));
    director.dispatch({ type: "end", outcome: "success", roundEnd: null, coach: "ch4.defense.success" });
    expect(director.getSnapshot().end).toEqual({ outcome: "success", offer: true });
    director.equip();
    expect(equip).toHaveBeenCalledOnce();

    const plain = new CoachDirector();
    plain.start(controls());
    plain.dispatch({ type: "end", outcome: "success", roundEnd: null, coach: "ch1.success" });
    expect(plain.getSnapshot().end).toEqual({ outcome: "success", offer: false });
  });
});
