import { describe, expect, it } from "vitest";
import {
  CAURIS_TIERS,
  HILO_MAX_STEPS,
  HILO_MULTIPLIERS,
  HILO_RANK_MAX,
  HILO_RANK_MIN,
  MINI_GAMES,
  PLI_HAND_SIZE,
  SKILL_GAME_IDS,
  TAMTAM_MAX_LEVEL,
  WHEEL_SPIN_CAURIS,
  coinRainReward,
  isMiniGameId,
  isSkillGameId,
  pliReward,
  pliRound,
  pliWins,
  skillGameReward,
  tamtamMaxLevelFor,
  tamtamReward,
  dicePayout,
  freePlaysLeft,
  hiloGuessWins,
  hiloPayout,
  hiloRankFromRoll,
  hiloWinChance,
  memoryReward,
  playInstantGame,
  playsLeft,
  recordPlay,
  totalFreePlaysLeft,
  type MiniGameDailyState,
} from "../domain/minigames";
import { WHEEL_REWARDS, type Reward } from "../domain/catalog";

/** Générateur déterministe (mulberry32) pour des tirages reproductibles. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const key = (value: unknown) => JSON.stringify(value);

describe("mini-jeux : scripts cohérents avec le lot tiré", () => {
  it("ticket à gratter : exactement un symbole apparaît 3 fois, et c'est le lot", () => {
    const roll = seeded(1);
    for (let i = 0; i < 500; i++) {
      const { reward, script } = playInstantGame("scratch", roll);
      if (script.game !== "scratch") throw new Error("script");
      expect(script.cells).toHaveLength(6);
      const counts = new Map<number, number>();
      script.cells.forEach((c) => counts.set(c, (counts.get(c) ?? 0) + 1));
      const triples = [...counts].filter(([, n]) => n >= 3);
      expect(triples).toEqual([[script.winning, 3]]);
      expect(key(script.symbols[script.winning])).toBe(key(reward));
    }
  });

  it("cauris : le lot correspond au nombre de cauris ouverts", () => {
    const roll = seeded(2);
    for (let i = 0; i < 300; i++) {
      const { reward, script } = playInstantGame("cauris", roll);
      if (script.game !== "cauris") throw new Error("script");
      const open = script.faces.filter(Boolean).length;
      const tier = CAURIS_TIERS.find((t) => t.counts.includes(open))!;
      expect(key(reward)).toBe(key(tier.reward));
    }
  });

  it("dés : somme et double payés selon le barème", () => {
    const roll = seeded(3);
    for (let i = 0; i < 300; i++) {
      const { reward, script } = playInstantGame("dice", roll);
      if (script.game !== "dice") throw new Error("script");
      const [a, b] = script.dice;
      expect(a).toBeGreaterThanOrEqual(1);
      expect(b).toBeLessThanOrEqual(6);
      expect(reward).toEqual({ type: "nkap", amount: dicePayout(a + b) * (a === b ? 2 : 1) });
    }
  });

  it("carte / coffres : le lot est sous le choix du joueur, les autres sont différents", () => {
    const roll = seeded(4);
    for (const game of ["pick", "chests"] as const) {
      for (let choice = 0; choice < 3; choice++) {
        for (let i = 0; i < 100; i++) {
          const { reward, script } = playInstantGame(game, roll, choice);
          if (script.game !== game) throw new Error("script");
          expect(script.items).toHaveLength(3);
          expect(key(script.items[choice])).toBe(key(reward));
          script.items.forEach((item, idx) => {
            if (idx !== choice) expect(key(item)).not.toBe(key(reward));
          });
        }
      }
    }
  });
});

describe("mini-jeux : économie saine", () => {
  it("dés : en moyenne, une partie rapporte moins que ses 100 Nkap", () => {
    let total = 0;
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) total += dicePayout(a + b) * (a === b ? 2 : 1);
    expect(total / 36).toBeLessThan(100);
  });

  it("plus haut / plus bas : même un joueur parfait récupère moins que sa mise", () => {
    // Programmation dynamique exacte : meilleure stratégie (deviner + encaisser au bon moment).
    const ranks = Array.from({ length: HILO_RANK_MAX - HILO_RANK_MIN + 1 }, (_, i) => HILO_RANK_MIN + i);
    const memo = new Map<string, number>();
    const value = (k: number, v: number): number => {
      const id = `${k}:${v}`;
      if (memo.has(id)) return memo.get(id)!;
      let best = k >= 1 ? HILO_MULTIPLIERS[k] : -1;
      if (k < HILO_MAX_STEPS) {
        for (const guess of ["higher", "lower"] as const) {
          const ev = ranks.reduce((sum, w) => sum + (hiloGuessWins(v, w, guess) ? value(k + 1, w) : 0), 0) / ranks.length;
          best = Math.max(best, ev);
        }
      } else best = HILO_MULTIPLIERS[k];
      memo.set(id, best);
      return best;
    };
    const ev = ranks.reduce((sum, v) => sum + value(0, v), 0) / ranks.length;
    expect(ev).toBeLessThan(0.9);
    expect(hiloPayout(100, HILO_MAX_STEPS)).toBe(500);
  });

  it("plus haut / plus bas : cartes de 3 à 10, une égalité perd", () => {
    expect(hiloRankFromRoll(0)).toBe(3);
    expect(hiloRankFromRoll(0.9999)).toBe(10);
    expect(hiloGuessWins(5, 5, "higher")).toBe(false);
    expect(hiloGuessWins(5, 5, "lower")).toBe(false);
    expect(hiloGuessWins(5, 6, "higher")).toBe(true);
  });

  it("plus haut / plus bas : chances affichées sur les boutons", () => {
    expect(hiloWinChance(3, "higher")).toBe(88); // 7 cartes sur 8
    expect(hiloWinChance(3, "lower")).toBe(0);
    expect(hiloWinChance(10, "lower")).toBe(88);
    expect(hiloWinChance(7, "higher")).toBe(38); // 8, 9, 10
    expect(hiloWinChance(7, "lower")).toBe(50); // 3 à 6
  });

  it("jeux d'adresse : gains plafonnés quoi que le téléphone envoie", () => {
    expect(memoryReward(999, 999_999)).toEqual({ type: "nkap", amount: 100 });
    expect(memoryReward(0, 0)).toEqual({ type: "nkap", amount: 10 });
    expect(coinRainReward(10_000)).toEqual({ type: "nkap", amount: 144 });
    expect(coinRainReward(-5)).toEqual({ type: "nkap", amount: 10 });
  });
});

describe("mini-jeux : parties gratuites et limites du jour", () => {
  it("compte les parties par jour et repart à zéro le lendemain", () => {
    let state: MiniGameDailyState | undefined;
    expect(freePlaysLeft(state, "memory", "2026-11-23")).toBe(3);
    state = recordPlay(state, "memory", "2026-11-23");
    state = recordPlay(state, "memory", "2026-11-23");
    expect(freePlaysLeft(state, "memory", "2026-11-23")).toBe(1);
    expect(playsLeft(state, "memory", "2026-11-23")).toBe(1);
    expect(freePlaysLeft(state, "memory", "2026-11-24")).toBe(3);
    const fresh = MINI_GAMES.reduce((sum, g) => sum + g.freePerDay, 0);
    expect(totalFreePlaysLeft(undefined, "2026-11-23")).toBe(fresh);
  });

  it("chaque jeu a un coût ou des parties gratuites, et une limite", () => {
    for (const game of MINI_GAMES) {
      expect(game.maxPerDay).toBeGreaterThanOrEqual(game.freePerDay);
      expect(game.cost.type !== "free" || game.freePerDay > 0).toBe(true);
    }
  });
});

describe("mini-jeux d'adresse : Pli éclair", () => {
  it("chaque manche a exactement une carte gagnante, et c'est `winner`", () => {
    const roll = seeded(7);
    for (let i = 0; i < 2_000; i++) {
      const round = pliRound(roll);
      expect(round.hand).toHaveLength(PLI_HAND_SIZE);
      const winners = round.hand.map((card, idx) => (pliWins(round.led, card) ? idx : -1)).filter((idx) => idx >= 0);
      expect(winners).toEqual([round.winner]);
      const ids = new Set([round.led, ...round.hand].map((card) => `${card.suit}:${card.value}`));
      expect(ids.size).toBe(PLI_HAND_SIZE + 1); // aucune carte en double
      for (const card of [round.led, ...round.hand]) {
        expect(card.value).toBeGreaterThanOrEqual(3);
        expect(card.value).toBeLessThanOrEqual(10);
        expect(card.suit).toBeGreaterThanOrEqual(0);
        expect(card.suit).toBeLessThan(4);
      }
    }
  });

  it("un tirage dégénéré (toujours 0 ou presque 1) termine quand même la main", () => {
    for (const value of [0, 0.999999]) {
      const round = pliRound(() => value);
      expect(round.hand).toHaveLength(PLI_HAND_SIZE);
      expect(pliWins(round.led, round.hand[round.winner])).toBe(true);
    }
  });

  it("la gagnante n'est pas toujours à la même place", () => {
    const roll = seeded(8);
    const places = new Set(Array.from({ length: 200 }, () => pliRound(roll).winner));
    expect(places.size).toBe(PLI_HAND_SIZE);
  });
});

describe("mini-jeux d'adresse : gains contrôlés par le serveur", () => {
  it("la liste des jeux d'adresse suit le catalogue", () => {
    expect([...SKILL_GAME_IDS].sort()).toEqual(["coinrain", "memory", "pli", "tamtam"]);
    expect(isSkillGameId("pli")).toBe(true);
    expect(isSkillGameId("dice")).toBe(false);
    // Les noms hérités d'Object.prototype ne sont pas des jeux.
    expect(isMiniGameId("toString")).toBe(false);
    expect(isMiniGameId("constructor")).toBe(false);
  });

  it("paires et pluie : même barème qu'avant", () => {
    expect(skillGameReward("memory", { score: 6, timeLeftMs: 10_000, elapsedMs: 15_000 })).toEqual(memoryReward(6, 10_000));
    expect(skillGameReward("memory", { score: 6, timeLeftMs: 25_000, elapsedMs: 2_000 })).toEqual(memoryReward(2, 25_000));
    expect(skillGameReward("coinrain", { score: 20, elapsedMs: 10_100 })).toEqual(coinRainReward(20));
    expect(skillGameReward("coinrain", { score: 36, elapsedMs: 3_000 })).toEqual(coinRainReward(0));
  });

  it("pli éclair : le score est borné par le temps écoulé et plafonné", () => {
    expect(skillGameReward("pli", { score: 999, elapsedMs: 1_000 })).toEqual(pliReward(2));
    expect(skillGameReward("pli", { score: 18, elapsedMs: 20_000 })).toEqual(pliReward(18));
    expect(skillGameReward("pli", { score: 999, elapsedMs: 999_999 })).toEqual({ type: "nkap", amount: 100 });
    expect(skillGameReward("pli", { score: -3, elapsedMs: 20_000 })).toEqual({ type: "nkap", amount: 10 });
    expect(skillGameReward("pli", { score: Number.NaN, elapsedMs: 20_000 })).toEqual({ type: "nkap", amount: 10 });
  });

  it("tam-tam : un niveau élevé exige du temps", () => {
    expect(tamtamMaxLevelFor(0)).toBe(0);
    expect(tamtamMaxLevelFor(420)).toBe(1);
    expect(tamtamMaxLevelFor(999_999_999)).toBe(TAMTAM_MAX_LEVEL);
    // Niveau 10 : 55 coups écoutés puis rejoués, au moins 23,1 s.
    expect(tamtamMaxLevelFor(23_099)).toBe(9);
    expect(tamtamMaxLevelFor(23_100)).toBe(10);
    expect(skillGameReward("tamtam", { score: 20, elapsedMs: 5_000 })).toEqual(tamtamReward(tamtamMaxLevelFor(5_000)));
    expect(skillGameReward("tamtam", { score: 99, elapsedMs: 999_999 })).toEqual({ type: "nkap", amount: 100 });
  });

  it("un jeu qui n'est pas d'adresse n'a pas de gain de score", () => {
    expect(() => skillGameReward("dice", { score: 1, elapsedMs: 1 })).toThrow("NOT_A_SKILL_GAME");
  });
});

describe("roue des retrouvailles payante (cauris)", () => {
  it("tire un lot de la roue, avec les mêmes chances que le lancer offert", () => {
    const roll = seeded(11);
    const counts = new Map<string, number>();
    const N = 20_000;
    for (let i = 0; i < N; i++) {
      const { reward, script } = playInstantGame("wheel", roll);
      expect(script).toEqual({ game: "wheel" });
      const k = key(reward);
      expect(WHEEL_REWARDS.some((entry) => key(entry.value) === k)).toBe(true);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const total = WHEEL_REWARDS.reduce((sum, entry) => sum + entry.weight, 0);
    for (const entry of WHEEL_REWARDS) {
      expect((counts.get(key(entry.value)) ?? 0) / N).toBeCloseTo(entry.weight / total, 1);
    }
  });

  it("un tour rapporte en moyenne moins que son prix, aux prix de la boutique", () => {
    // Prix boutique en cauris : 20 cauris = 1 000 Nkap, ticket Bronze 20, pass 1 h 25, Livre Normal 20.
    const inCauris = (reward: Reward): number =>
      reward.type === "nkap" ? reward.amount / 50
        : reward.type === "cauris" ? reward.amount
        : reward.type === "ticket" ? 20
        : reward.type === "energy_pass" ? 25
        : reward.type === "booster_book" ? 20
        : 0;
    const total = WHEEL_REWARDS.reduce((sum, entry) => sum + entry.weight, 0);
    const ev = WHEEL_REWARDS.reduce((sum, entry) => sum + inCauris(entry.value) * entry.weight, 0) / total;
    expect(ev).toBeLessThan(WHEEL_SPIN_CAURIS);
    expect(ev / WHEEL_SPIN_CAURIS).toBeGreaterThan(0.85); // reste attractif
    const wheel = MINI_GAMES.find((game) => game.id === "wheel")!;
    expect(wheel.cost).toEqual({ type: "cauris", amount: WHEEL_SPIN_CAURIS });
    expect(wheel.freePerDay).toBe(0); // le gratuit reste le lancer de fidélité (7 connexions)
  });
});
