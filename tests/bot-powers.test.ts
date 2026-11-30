import { afterEach, describe, expect, it, vi } from "vitest";
import { GAME_CONFIG } from "../config/gameConfig";
import { BOTS } from "../data/mock";
import {
  BOT_POWER_POOLS,
  botPowerActivationChance,
  botPowerTargetCount,
  isBotPlayablePower,
  selectBotPowerLoadout,
} from "../engine/botPowers";
import { listPowerModules } from "../config/powers";
import { LocalGameSync } from "../sync/LocalGameSync";
import type { Player, PowerCardId } from "../types/game";

vi.mock("@/config/devConfig", () => ({ DEV: { unlimitedTime: false, unlimitedPowers: false, enabled: false } }));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("cartes pouvoir de l'IA (parité avec le joueur)", () => {
  it("calcule la cible exactement selon le joueur et le plafond maxEquippedPowers", () => {
    expect(botPowerTargetCount(3, 3)).toBe(3);
    expect(botPowerTargetCount(2, 3)).toBe(2);
    expect(botPowerTargetCount(0, 3)).toBe(0);
    expect(botPowerTargetCount(4, 4)).toBe(4);
    expect(botPowerTargetCount(30, 3)).toBe(3);
    expect(botPowerTargetCount(3, 0)).toBe(0);
  });

  it("sélectionne le nombre exact de cartes distinctes et jouables pour chaque difficulté", () => {
    const playable = listPowerModules().filter(isBotPlayablePower).map((mod) => mod.def.id);
    for (const difficulty of ["easy", "normal", "hard"] as const) {
      for (const count of [0, 1, 2, 3, 5]) {
        const loadout = selectBotPowerLoadout({ count, difficulty, seatIndex: 1, availableCards: playable, seed: 2 });
        expect(loadout.length).toBe(count);
        expect(new Set(loadout).size).toBe(count);
        for (const id of loadout) expect(playable).toContain(id);
      }
      expect(BOT_POWER_POOLS[difficulty].length).toBeGreaterThanOrEqual(6);
      expect(botPowerActivationChance(difficulty)).toBeGreaterThan(0);
    }

    // Les différents sièges IA reçoivent des decks variés
    const bot1 = selectBotPowerLoadout({ count: 3, difficulty: "normal", seatIndex: 1, availableCards: playable, seed: 1 });
    const bot2 = selectBotPowerLoadout({ count: 3, difficulty: "normal", seatIndex: 2, availableCards: playable, seed: 1 });
    expect(bot1).not.toEqual(bot2);
  });

  it("donne à chaque IA le même nombre de cartes pouvoir que le joueur en solo (facile, normal, difficile)", () => {
    vi.useFakeTimers();
    const scenarios: Array<{ difficulty: "easy" | "normal" | "hard"; human: PowerCardId[]; limit: number }> = [
      { difficulty: "easy", human: ["tambour_appel", "feu_camp", "bouclier_village"], limit: 3 },
      { difficulty: "normal", human: ["eclair_mfoundi", "coupe_circuit"], limit: 3 },
      { difficulty: "hard", human: ["eclair_mfoundi", "filet_pecheur", "cauris_chanceux", "feu_camp"], limit: 4 },
      { difficulty: "normal", human: [], limit: 3 },
    ];

    for (const scenario of scenarios) {
      const cfg = structuredClone(GAME_CONFIG);
      cfg.maxEquippedPowers = scenario.limit;
      cfg.instantWin.enabled = false;
      const sync = new LocalGameSync({
        cfg,
        profile: { name: "Toi", emoji: "🎴", balance: 5000, equippedPowers: scenario.human },
        bots: BOTS,
        mise: 100,
        initialBotCount: 3,
        difficulty: scenario.difficulty,
        onResult: vi.fn(),
        onBanner: vi.fn(),
        onUpdateBalance: vi.fn(),
      });
      sync.start();
      const players = (sync as unknown as { players: Player[] }).players;
      expect(players[0].equippedPowers?.length).toBe(scenario.human.length);
      for (const bot of players.slice(1)) {
        expect(bot.equippedPowers?.length).toBe(scenario.human.length);
        expect(new Set(bot.equippedPowers).size).toBe(scenario.human.length);
      }
      sync.destroy();
    }
  });

  it("permet à une IA d'utiliser plusieurs de ses cartes pouvoir sur plusieurs tours", () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.01);
    const cfg = structuredClone(GAME_CONFIG);
    cfg.maxEquippedPowers = 3;
    cfg.instantWin.enabled = false;
    const sync = new LocalGameSync({
      cfg,
      profile: { name: "Toi", emoji: "🎴", balance: 5000, equippedPowers: ["tambour_appel", "feu_camp", "cauris_chanceux"] },
      bots: BOTS,
      mise: 100,
      initialBotCount: 1,
      difficulty: "easy",
      onResult: vi.fn(),
      onBanner: vi.fn(),
      onUpdateBalance: vi.fn(),
    });
    sync.start();
    const internal = sync as unknown as {
      players: Player[];
      phase: string;
      turnIdx: number;
      trickNo: number;
      stopAllTimers: () => void;
      maybeUseBotPower: () => number;
    };
    internal.stopAllTimers();
    internal.phase = "turns";
    internal.turnIdx = 1;
    // Donne 2 cartes pouvoir simples activables en début de manche au bot
    internal.players[1].equippedPowers = ["feu_camp", "cauris_chanceux", "tambour_appel"];
    internal.players[1].powerActivations = [];

    const pause1 = internal.maybeUseBotPower();
    expect(pause1).toBeGreaterThan(0);
    expect((internal.players[1].powerActivations ?? []).filter((a) => a.used).length).toBe(1);

    internal.trickNo = 2;
    const pause2 = internal.maybeUseBotPower();
    expect(pause2).toBeGreaterThan(0);
    expect((internal.players[1].powerActivations ?? []).filter((a) => a.used).length).toBe(2);

    sync.destroy();
  });
});
