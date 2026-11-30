import { describe, expect, it } from "vitest";
import { CODE_POWER_MODULES, listPowerModules } from "../config/powers";
import { drawPowerCards, powerDrawPool } from "../engine/power/draw";
import { createSandboxTable, runSandboxActivation } from "../engine/power/sandbox";
import { nextTrickSeat } from "../engine/rules";
import { redactActivationForBroadcast } from "../functions/src/powerCommands";

describe("Boussole du Carrefour", () => {
  const script = CODE_POWER_MODULES.boussole_carrefour.script;

  it("inverse les tours, saute un joueur qui a déjà joué et peut rétablir le sens normal", () => {
    const { state: initial } = createSandboxTable({ players: 4, trickStarted: true });
    const table = createSandboxTable({ players: 4, trickStarted: true });
    const reversed = runSandboxActivation(table, script);
    expect(reversed.impact).toBe(true);
    expect(reversed.resolved?.turnDirection).toBe(-1);
    expect(reversed.after.state.turnDirection).toBe(-1);

    const playedBefore = new Set(initial.trickPlays.map((play) => play.playerIdx));
    expect(nextTrickSeat(0, 4, -1, (seat) => !playedBefore.has(seat))).toBe(2);
    expect(nextTrickSeat(0, 4, undefined, (seat) => !playedBefore.has(seat))).toBe(1);
    expect(runSandboxActivation(reversed.after, script).after.state.turnDirection).toBe(1);
  });

  it("refuse en duel", () => {
    const result = runSandboxActivation(createSandboxTable({ players: 2 }), script);
    expect(result.refusal).toBe("Ce pouvoir demande au moins trois joueurs.");
    expect(result.impact).toBe(false);
  });
});

describe("tirages de pouvoirs temporaires", () => {
  it.each([
    ["sac_cauris", ["common", "common", "common"]],
    ["coffre_notable", ["common", "common", "rare"]],
    ["coffre_chefferie", ["common", "rare", "epic"]],
  ] as const)("%s tire trois pouvoirs privés de la rareté attendue", (id, rarities) => {
    const table = createSandboxTable();
    table.state.players[0].equippedPowers = [id, "pluie_etoiles"];
    const result = runSandboxActivation(table, CODE_POWER_MODULES[id].script);
    const drawn = result.after.state.players[0].temporaryPowers ?? [];
    expect(result.impact).toBe(true);
    expect(new Set(drawn).size).toBe(3);
    expect(drawn).not.toContain("pluie_etoiles");
    expect(drawn).not.toContain(id);
    expect(drawn.map((card) => CODE_POWER_MODULES[card].def.rarity)).toEqual(rarities);
    expect(result.resolved?.drawnPowerIds).toEqual(drawn);
    expect(result.after.state.players[1].temporaryPowers).toBeUndefined();
    expect(result.after.state.players[0].equippedPowers).toEqual([id, "pluie_etoiles"]);
  });

  it("exclut les cartes déjà jouées, les tirages, et refuse un tirage incomplet", () => {
    const table = createSandboxTable();
    const pool = powerDrawPool(listPowerModules());
    expect(pool.map(({ id }) => id)).not.toContain("sac_cauris");
    expect(pool.map(({ id }) => id)).not.toContain("troc_cible");
    const ctx = { state: table.state, activatedBy: 0, targets: [], deck: table.deck, maxValue: 10,
      drawPool: pool.filter(({ rarity }) => rarity === "common").slice(0, 3), randomIndex: () => 0 };
    const draw = drawPowerCards(ctx, "common", "sac_cauris");
    expect(draw).toHaveLength(3);
    table.state.players[0].powerActivations = [{ cardId: draw[0], activatedByUid: "local", trickNo: 1, used: true, playId: "seen" }];
    expect(drawPowerCards(ctx, "common", "sac_cauris")).toEqual([]);
    table.state.players[0].powerActivations = [];
    table.state.players[0].temporaryPowers = [draw[0]];
    expect(drawPowerCards(ctx, "common", "sac_cauris")).toEqual([]);
  });

  it("masque les identifiants des pouvoirs tirés lors de la diffusion", () => {
    const drawnPowerIds = ["vent_nord", "main_griot", "tambour_appel"];
    const result = redactActivationForBroadcast({
      cardId: "sac_cauris", activatedByUid: "joueur", trickNo: 1, used: true, playId: "tirage",
      resolved: { targetSeats: [], impact: true, drawnPowerIds },
    });
    expect(result.resolved?.drawnPowerIds).toBeUndefined();
    expect(result.used).toBe(true);
    expect(result.cardId).toBe("sac_cauris");
  });

  it("ne produit aucun tirage sous le Silence du Sorcier", () => {
    const table = createSandboxTable();
    table.state.activePowerEffects = [{ cardId: "silence_sorcier", activatedBy: 1, scopeTrickNo: 2, counterNext: true }];
    const result = runSandboxActivation(table, CODE_POWER_MODULES.sac_cauris.script);
    expect(result.blocked).toBe(true);
    expect(result.after.state.players[0].temporaryPowers).toBeUndefined();
  });
});

describe("Chasse au 3", () => {
  it("vérifie la carte offerte et rend le pouvoir si la pioche n’a pas de 3", () => {
    const table = createSandboxTable();
    const player = table.state.players[0];
    player.hand = [
      { id: "5♥", value: 5, rank: "5", suit: "♥", color: "red" },
      { id: "8♦", value: 8, rank: "8", suit: "♦", color: "red" },
    ];
    table.deck = [{ id: "3♣", value: 3, rank: "3", suit: "♣", color: "black" }];
    const script = CODE_POWER_MODULES.chasse_au_trois.script;
    const bad = runSandboxActivation(table, script, { choices: { give: { cardIdx: 0, cardId: "5♥" } } });
    expect(bad.impact).toBe(false);
    const good = runSandboxActivation(table, script, { choices: { give: { cardIdx: 1, cardId: "8♦" } } });
    expect(good.after.state.players[0].hand.map(({ id }) => id)).toEqual(["5♥", "3♣"]);
    expect(good.after.deck.map(({ id }) => id)).toEqual(["8♦"]);
    table.deck = [{ id: "4♣", value: 4, rank: "4", suit: "♣", color: "black" }];
    expect(runSandboxActivation(table, script).impact).toBe(false);
  });
});
