import { afterEach, describe, expect, it } from "vitest";
import { GAME_CONFIG } from "../config/gameConfig";
import { POWER_CARDS_BY_ID } from "../config/powerCards";
import { powerScriptOf } from "../config/powers";
import { availableChapters, POWERS_COURSE } from "../data/academy/course";
import { CH4_DIRECT, CH4_TARGETED } from "../data/academy/scenes";
import { AcademyTable } from "../engine/academy/table";
import { visibleConditionError } from "../engine/power/conditions";
import type { PowerCardId } from "../types/game";

const powersChapter = (cfg = GAME_CONFIG) => availableChapters(cfg).find((chapter) => chapter.id === "ch4");

describe("chapitre 4 dans le hub", () => {
  const saved = new Map<string, boolean | undefined>();
  afterEach(() => {
    for (const [cardId, archived] of saved) POWER_CARDS_BY_ID[cardId].archived = archived;
    saved.clear();
  });

  it("enchaîne les 4 gestes", () => {
    expect(POWERS_COURSE.map((step) => step.id)).toEqual(["ch4-direct", "ch4-targeted", "ch4-choice", "ch4-defense"]);
    expect(powersChapter()?.steps).toEqual(POWERS_COURSE);
  });

  it("disparaît quand les pouvoirs sont désactivés", () => {
    expect(powersChapter({ ...GAME_CONFIG, maxEquippedPowers: 0 })).toBeUndefined();
    expect(availableChapters({ ...GAME_CONFIG, maxEquippedPowers: 0 }).map((chapter) => chapter.id)).toEqual(["ch1", "ch2", "ch3", "final"]);
  });

  it("retire le geste dont la carte est archivée sans remplaçant", () => {
    saved.set("eclair_mfoundi", POWER_CARDS_BY_ID.eclair_mfoundi.archived);
    POWER_CARDS_BY_ID.eclair_mfoundi.archived = true;
    expect(powersChapter()?.steps.map((step) => step.id)).toEqual(["ch4-targeted", "ch4-choice", "ch4-defense"]);
  });
});

describe("carte grisée avec sa raison", () => {
  const reason = (cardId: PowerCardId, scene = CH4_DIRECT) =>
    visibleConditionError(powerScriptOf(cardId).conditions, new AcademyTable(scene).state(), 0);

  it("Cri du Chef seulement en lançant le pli", () => {
    expect(reason("cri_chef")).toBe("Cette carte se joue en ouvrant le pli.");
    expect(reason("cri_chef", CH4_TARGETED)).toBeNull();
  });

  it("Pagne Changeant seulement quand une tendance existe", () => {
    expect(reason("pagne_changeant", CH4_TARGETED)).toBe("Cette carte se joue quand une tendance existe.");
  });

  it("ne juge pas la pioche, cachée au joueur", () => {
    expect(reason("troc_cible")).toBeNull();
  });
});
