import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AcademyChapters } from "../components/academy/AcademyChapters";
import { POWER_CARDS_BY_ID } from "../config/powerCards";
import { ACADEMY_CHAPTERS } from "../data/academy/course";
import {
  ACADEMY_REWARD_CHAPTERS,
  ACADEMY_REWARD_LIMITS,
  DEFAULT_ACADEMY_REWARDS,
  academyClaimsOf,
  normalizeAcademyRewards,
  validateAcademyRewards,
} from "../domain/academyRewards";
import { chapterValidated, chaptersToClaim } from "../lib/academy/academyClaims";
import { academyProgress } from "../lib/academy/academyProgress";
import { academyRewardLabel } from "../lib/academy/rewardLabel";

describe("récompenses de l'Académie", () => {
  it("récompense chaque chapitre du hub, avec une carte commune au chapitre 4 (D5)", () => {
    expect([...ACADEMY_REWARD_CHAPTERS].sort()).toEqual(ACADEMY_CHAPTERS.map((chapter) => chapter.id).sort());
    const card = DEFAULT_ACADEMY_REWARDS.ch4[0];
    expect(card.type === "card" && POWER_CARDS_BY_ID[card.cardId]?.rarity).toBe("common");
  });

  it("lit la config avec tolérance : chapitre absent → défaut, récompense invalide ignorée", () => {
    const rewards = normalizeAcademyRewards({
      ch1: [{ type: "nkap", amount: 250 }, { type: "ticket", tier: "or", amount: 1 }, { type: "nkap", amount: 999_999 }],
      final: [],
    });
    expect(rewards.ch1).toEqual([{ type: "nkap", amount: 250 }]);
    expect(rewards.final).toEqual([]);
    expect(rewards.ch2).toEqual(DEFAULT_ACADEMY_REWARDS.ch2);
    expect(normalizeAcademyRewards(undefined)).toEqual(DEFAULT_ACADEMY_REWARDS);
  });

  it("refuse dans l'admin ce qui s'achète ou dépasse les plafonds", () => {
    expect(validateAcademyRewards(DEFAULT_ACADEMY_REWARDS)).toBeNull();
    expect(validateAcademyRewards({ ...DEFAULT_ACADEMY_REWARDS, ch2: [{ type: "ticket", tier: "or", amount: 1 }] })).toContain("ch2");
    expect(validateAcademyRewards({ ...DEFAULT_ACADEMY_REWARDS, ch1: [{ type: "cauris", amount: ACADEMY_REWARD_LIMITS.cauris + 1 }] })).toContain("ch1");
    const tooMany = Array.from({ length: ACADEMY_REWARD_LIMITS.perChapter + 1 }, () => ({ type: "nkap", amount: 1 }));
    expect(validateAcademyRewards({ ...DEFAULT_ACADEMY_REWARDS, ch3: tooMany })).toContain("ch3");
    expect(validateAcademyRewards({ ...DEFAULT_ACADEMY_REWARDS, ch4: undefined })).toContain("ch4");
  });

  it("ne garde que les chapitres connus parmi les récompenses reçues", () => {
    expect(academyClaimsOf({ academyClaims: { ch1: 10, ch9: 11, ch2: "hier" } })).toEqual({ ch1: 10 });
    expect(academyClaimsOf(undefined)).toEqual({});
  });

  it("a un libellé court pour chaque récompense", () => {
    expect(academyRewardLabel({ type: "nkap", amount: 100 })).toBe("100 Nkap");
    expect(academyRewardLabel({ type: "cauris", amount: 20 })).toBe("20 Cauris");
    expect(academyRewardLabel({ type: "card", cardId: "tambour_appel", rarity: "village" })).toBe(`Carte ${POWER_CARDS_BY_ID.tambour_appel.name}`);
  });
});

describe("progression copiée sur le compte", () => {
  beforeEach(() => academyProgress.reset());
  const ch2 = ACADEMY_CHAPTERS.find((chapter) => chapter.id === "ch2")!;

  it("réclame les chapitres finis ici et pas encore récompensés", () => {
    academyProgress.stepDone("ch1");
    academyProgress.stepDone("ch2");
    const steps = academyProgress.getSnapshot().steps;
    expect(chaptersToClaim(ACADEMY_CHAPTERS, steps, {})).toEqual(["ch1", "ch2"]);
    expect(chaptersToClaim(ACADEMY_CHAPTERS, steps, { ch1: 5 })).toEqual(["ch2"]);
  });

  it("valide un chapitre récompensé sur le compte, même jamais joué sur cet appareil", () => {
    expect(chapterValidated(ch2, {}, {})).toBe(false);
    expect(chapterValidated(ch2, {}, { ch2: 5 })).toBe(true);
  });

  // Rendu serveur : la progression locale n'y est pas lue (« Crée ton compte » est vérifié au navigateur).
  it("montre la récompense dans le hub : à gagner, puis reçue", () => {
    const html = (claims: Record<string, number>) => renderToStaticMarkup(
      <AcademyChapters chapters={ACADEMY_CHAPTERS} rewards={DEFAULT_ACADEMY_REWARDS} claims={claims} signedIn />,
    );
    expect(html({})).toContain("À gagner : 20 Cauris");
    expect(html({ ch1: 5, ch2: 6 })).toContain("Reçu : 100 Nkap");
    expect(html({ ch1: 5, ch2: 6 })).toContain("2 / 5 validés");
  });
});
