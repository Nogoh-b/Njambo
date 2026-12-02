import { describe, expect, it } from "vitest";
import { DEFAULT_EVENTS } from "../domain";
import { eventOutcomeFromMatch, resolveEventOutcome } from "../lib/eventOutcome";
import type { MatchEventOutcome } from "../types/game";

const mboa = DEFAULT_EVENTS.find((event) => event.eventId === "defi_du_mboa")!;

describe("resolveEventOutcome", () => {
  it("détecte une table validée et donne la récompense de la table franchie", () => {
    const outcome = resolveEventOutcome(mboa, { stageIndex: 1, losses: 0 }, { status: "active", stageIndex: 2, losses: 0 });
    expect(outcome).toEqual({ kind: "advance", stageIndex: 1, losses: 0, rewards: mboa.stages[1].reward });
  });

  it("détecte une vie perdue sans perte de progression", () => {
    const outcome = resolveEventOutcome(mboa, { stageIndex: 2, losses: 1 }, { status: "active", stageIndex: 2, losses: 2 });
    expect(outcome).toEqual({ kind: "life_lost", stageIndex: 2, losses: 2 });
  });

  it("détecte l'élimination", () => {
    const outcome = resolveEventOutcome(mboa, { stageIndex: 2, losses: 2 }, { status: "eliminated", stageIndex: 2, losses: 3 });
    expect(outcome?.kind).toBe("eliminated");
  });

  it("détecte le grand prix avec récompense de table + récompense finale", () => {
    const last = mboa.stages.length - 1;
    const outcome = resolveEventOutcome(mboa, { stageIndex: last, losses: 1 }, { status: "completed", stageIndex: last, losses: 1 });
    expect(outcome).toEqual({ kind: "completed", stageIndex: last, losses: 1, rewards: [...mboa.stages[last].reward, ...mboa.finalReward] });
  });

  it("ne renvoie rien tant que le serveur n'a pas réglé la partie", () => {
    expect(resolveEventOutcome(mboa, { stageIndex: 1, losses: 1 }, { status: "active", stageIndex: 1, losses: 1 })).toBeNull();
    expect(resolveEventOutcome(mboa, { stageIndex: 1, losses: 1 }, { status: "matchmaking", stageIndex: 1, losses: 1 })).toBeNull();
  });
});

describe("points de classement dans les conséquences", () => {
  it("expose les points gagnés quand le run porte un score", () => {
    const outcome = resolveEventOutcome(mboa, { stageIndex: 1, losses: 0, score: 100 }, { status: "active", stageIndex: 2, losses: 0, score: 200 });
    expect(outcome).toMatchObject({ kind: "advance", pointsGained: 100 });
  });
  it("n'invente pas de points sans classement", () => {
    const outcome = resolveEventOutcome(mboa, { stageIndex: 1, losses: 0 }, { status: "active", stageIndex: 2, losses: 0 });
    expect(outcome && "pointsGained" in outcome).toBe(false);
  });
});

describe("parcours parfait dans les conséquences", () => {
  it("ajoute le bonus parfait et marque la variante", () => {
    const event = { ...mboa, perfectRun: { reward: [{ type: "cauris" as const, amount: 33 }] } };
    const last = event.stages.length - 1;
    const outcome = resolveEventOutcome(event, { stageIndex: last, losses: 0 }, { status: "completed", stageIndex: last, losses: 0, perfect: true });
    expect(outcome).toMatchObject({ kind: "completed", perfect: true });
    expect(outcome && "rewards" in outcome ? outcome.rewards.at(-1) : null).toEqual({ type: "cauris", amount: 33 });
  });
});

describe("eventOutcomeFromMatch — conversion du bilan autoritaire de fin de manche", () => {
  const base: MatchEventOutcome = {
    eventId: mboa.eventId,
    eventTitle: mboa.title,
    runId: "run_1",
    mode: "pve",
    won: true,
    kind: "advance",
    stageIndex: 1,
    stageOrder: 2,
    stageTitle: "Table 2",
    totalStages: 4,
    losses: 0,
    allowedLosses: 3,
    rewards: [{ type: "nkap", amount: 500 }],
    stageRewards: [{ type: "nkap", amount: 500 }],
    grandPrizeWon: false,
    pointsGained: 120,
    seasonPoints: 40,
  };

  it("conserve les récompenses, points et saison pour une table validée", () => {
    expect(eventOutcomeFromMatch(base)).toEqual({
      kind: "advance",
      stageIndex: 1,
      losses: 0,
      rewards: [{ type: "nkap", amount: 500 }],
      pointsGained: 120,
      seasonPoints: 40,
    });
  });

  it("marque le grand prix et le parcours parfait sur complétion", () => {
    const completed = eventOutcomeFromMatch({
      ...base,
      kind: "completed",
      stageIndex: 3,
      stageOrder: 4,
      grandPrizeWon: true,
      perfect: true,
      rewards: [{ type: "nkap", amount: 1500 }, { type: "cauris", amount: 50 }],
    });
    expect(completed).toEqual({
      kind: "completed",
      stageIndex: 3,
      losses: 0,
      rewards: [{ type: "nkap", amount: 1500 }, { type: "cauris", amount: 50 }],
      pointsGained: 120,
      perfect: true,
      seasonPoints: 40,
    });
  });

  it("retourne life_lost et eliminated sans récompenses en cas de défaite", () => {
    expect(eventOutcomeFromMatch({ ...base, won: false, kind: "life_lost", losses: 1, rewards: [] })).toEqual({
      kind: "life_lost",
      stageIndex: 1,
      losses: 1,
    });
    expect(eventOutcomeFromMatch({ ...base, won: false, kind: "eliminated", losses: 3, rewards: [] })).toEqual({
      kind: "eliminated",
      stageIndex: 1,
      losses: 3,
    });
  });
});
