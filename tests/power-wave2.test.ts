import { afterEach, describe, expect, it, vi } from "vitest";
import { CODE_POWER_MODULES } from "../config/powers";
import { powerRequiresTarget } from "../config/powers/registry";
import { reflectScript, resolveEcho } from "../engine/power/activate";
import { applyTrickPowerRewards } from "../engine/power/rewards";
import { createSandboxTable, runSandboxActivation, type SandboxTable } from "../engine/power/sandbox";
import { validatePowerCard } from "../engine/power/validate";
import type { PowerScript } from "../engine/power/types";
import type { ActivePowerEffect } from "../types/game";

const script = (id: keyof typeof CODE_POWER_MODULES) => CODE_POWER_MODULES[id].script;
const scriptOf = (id: string) => CODE_POWER_MODULES[id]?.script;
const withEffects = (table: SandboxTable, effects: ActivePowerEffect[]): SandboxTable => {
  table.state.activePowerEffects = effects;
  return table;
};

afterEach(() => vi.restoreAllMocks());

describe("deuxième vague : ciblage", () => {
  it("le jeu choisit les cibles de Ngam, du Hibou et de la Danse (pas de sélection)", () => {
    for (const id of ["ngam_araignee", "regard_hibou", "danse_bikutsi", "echo_tamtam", "oracle_cauris"]) expect(powerRequiresTarget(id), id).toBe(false);
    for (const id of ["liane_fon", "vent_harmattan", "main_leste", "mvet_conteur", "oeil_sorcier"]) expect(powerRequiresTarget(id), id).toBe(true);
  });
});

describe("Silence du Sorcier", () => {
  it("annule le prochain pouvoir d'un adversaire, pas ceux de son porteur", () => {
    const silence: ActivePowerEffect = { cardId: "silence_sorcier", activatedBy: 1, scopeTrickNo: 1, counterNext: true };
    const countered = runSandboxActivation(withEffects(createSandboxTable({ seed: 3 }), [silence]), script("tambour_appel"));
    expect(countered.blocked).toBe(true);
    expect(countered.after.state.activePowerEffects).toEqual([]);
    expect(countered.after.timers[0]).toBe(countered.before.timers[0]);
    const own = runSandboxActivation(withEffects(createSandboxTable({ seed: 3 }), [{ ...silence, activatedBy: 0 }]), script("tambour_appel"));
    expect(own.blocked).toBe(false);
    expect(own.impact).toBe(true);
  });

  it("laisse passer une activation secrète (Masque du Bluffeur)", () => {
    const silence: ActivePowerEffect = { cardId: "silence_sorcier", activatedBy: 1, scopeTrickNo: 1, counterNext: true };
    const outcome = runSandboxActivation(withEffects(createSandboxTable({ seed: 3 }), [silence]), script("masque_bluffeur"));
    expect(outcome.blocked).toBe(false);
    expect(outcome.after.state.activePowerEffects?.some((effect) => effect.counterNext)).toBe(true);
  });
});

describe("Miroir du Marabout", () => {
  const mirror: ActivePowerEffect = { cardId: "miroir_marabout", activatedBy: 1, scopeTrickNo: 1, blocks: ["targeted"], shield: true, reflect: true };

  it("renvoie le Sable du Temps à son lanceur", () => {
    const outcome = runSandboxActivation(withEffects(createSandboxTable({ seed: 2 }), [mirror]), script("sable_temps"), { requestedTarget: 1 });
    expect(outcome.blocked).toBe(true);
    expect(outcome.after.timers[0]).toBe(outcome.before.timers[0] - 6);
    expect(outcome.after.pendingPenalty[1] ?? 0).toBe(0);
    expect(outcome.after.state.activePowerEffects).toEqual([]);
  });

  it("renvoie Coupe-Circuit et le Sceau ; bloque seulement l'Œil du Sorcier", () => {
    const cut = runSandboxActivation(withEffects(createSandboxTable({ seed: 2 }), [mirror]), script("coupe_circuit"), { requestedTarget: 1 });
    expect(cut.after.restrictions[0]?.mode).toBe("forceSelector");
    expect(cut.after.restrictions[1]).toBeUndefined();
    const eye = runSandboxActivation(withEffects(createSandboxTable({ seed: 2 }), [mirror]), script("oeil_sorcier"), { requestedTarget: 1 });
    expect(eye.blocked).toBe(true);
    expect(eye.plan).toEqual([]);
    expect(reflectScript(script("oeil_sorcier"))).toBeNull();
    expect(reflectScript(script("sceau_entrave"))?.steps[0].ops?.[0]).toMatchObject({ op: "blockNextLegalCard", player: "target" });
  });
});

describe("Écho du Tam-tam", () => {
  it("rejoue le dernier pouvoir d'un adversaire contre son lanceur", () => {
    const outcome = runSandboxActivation(createSandboxTable({ seed: 4 }), script("echo_tamtam"), {
      history: [{ cardId: "sable_temps", seat: 2 }, { cardId: "tambour_appel", seat: 0 }], scriptOf,
    });
    expect(outcome.impact).toBe(true);
    expect(outcome.targets).toEqual([2]);
    expect(outcome.after.pendingPenalty[2]).toBe(6);
  });

  it("ne rejoue ni rien, ni une carte à clic, ni son propre pouvoir (carte non consommée)", () => {
    expect(runSandboxActivation(createSandboxTable(), script("echo_tamtam"), { scriptOf }).impact).toBe(false);
    expect("reason" in resolveEcho([{ cardId: "troc_cible", seat: 1 }], 0, 4, scriptOf)).toBe(true);
    expect("reason" in resolveEcho([{ cardId: "tambour_appel", seat: 0 }], 0, 4, scriptOf)).toBe(true);
    expect("reason" in resolveEcho([{ cardId: "echo_tamtam", seat: 1 }], 0, 4, scriptOf)).toBe(true);
  });

  it("l'écho reste seul et sans cible (validation)", () => {
    const card = JSON.parse(JSON.stringify(CODE_POWER_MODULES.echo_tamtam));
    card.script.steps[0].ops.push({ op: "potBonus", amount: 10, when: "now" });
    card.script.target = { count: "one", chooser: "activator" };
    expect(validatePowerCard(card).map((issue) => issue.path)).toEqual(["script.steps", "script.target.count"]);
  });
});

describe("Oracle des Cauris", () => {
  it("montre les cartes du dessus de la pioche sans y toucher", () => {
    const outcome = runSandboxActivation(createSandboxTable({ seed: 6 }), script("oracle_cauris"));
    expect(outcome.resolved?.peek?.map((card) => card.id)).toEqual(outcome.before.deck.slice(0, 3).map((card) => card.id));
    expect(outcome.resolved?.peekCount).toBe(3);
    expect(outcome.after.deck).toEqual(outcome.before.deck);
  });
});

describe("protections individuelles contre les effets de groupe", () => {
  it("Noix de Kola épargne son porteur du Cri du Chef", () => {
    const kola: ActivePowerEffect = { cardId: "noix_kola", activatedBy: 2, scopeTrickNo: 1, blocks: ["timer_attack"] };
    const outcome = runSandboxActivation(withEffects(createSandboxTable({ seed: 1 }), [kola]), script("cri_chef"));
    expect(outcome.impact).toBe(true);
    expect(outcome.resolved?.protectedSeats).toEqual([2]);
    expect(outcome.after.pendingPenalty[1]).toBe(3);
    expect(outcome.after.pendingPenalty[2] ?? 0).toBe(0);
  });

  it("Ngam : le joueur au bouclier est épargné, les autres mains sont lues", () => {
    const shield: ActivePowerEffect = { cardId: "bouclier_village", activatedBy: 1, scopeTrickNo: 1, blocks: ["targeted"], shield: true };
    const outcome = runSandboxActivation(withEffects(createSandboxTable({ seed: 1 }), [shield]), script("ngam_araignee"));
    expect(outcome.plan.filter((op) => op.op === "revealHand").map((op) => (op as { seat: number }).seat)).toEqual([2, 3]);
    expect(outcome.resolved?.protectedSeats).toEqual([1]);
  });

  it("Gris-gris bloque une entrave avant le bouclier (protection la plus précise)", () => {
    const effects: ActivePowerEffect[] = [
      { cardId: "bouclier_village", activatedBy: 1, scopeTrickNo: 1, blocks: ["targeted"], shield: true },
      { cardId: "gris_gris", activatedBy: 1, scopeTrickNo: 1, blocks: ["restrict"] },
    ];
    const outcome = runSandboxActivation(withEffects(createSandboxTable({ seed: 1 }), effects), script("liane_fon"), { requestedTarget: 1 });
    expect(outcome.blocked).toBe(true);
    expect(outcome.after.state.activePowerEffects?.map((effect) => effect.cardId)).toEqual(["bouclier_village"]);
  });
});

describe("cartes à briques existantes", () => {
  it("Main Leste : ta plus faible contre sa plus forte", () => {
    const outcome = runSandboxActivation(createSandboxTable({ seed: 8 }), script("main_leste"), { requestedTarget: 1 });
    const before = outcome.before.state.players;
    const weakest = Math.min(...before[0].hand.map((card) => card.value));
    const strongest = Math.max(...before[1].hand.map((card) => card.value));
    expect(outcome.after.state.players[0].hand.some((card) => card.value === strongest)).toBe(true);
    expect(outcome.after.state.players[1].hand.some((card) => card.value === weakest)).toBe(true);
  });

  it("Vent d'Harmattan : cartes cachées à tous, la plus forte de la cible part au fond", () => {
    const outcome = runSandboxActivation(createSandboxTable({ seed: 9 }), script("vent_harmattan"), { requestedTarget: 2 });
    expect(outcome.resolved?.moves?.every((move) => move.hiddenFor === "all")).toBe(true);
    const strongest = [...outcome.before.state.players[2].hand].sort((a, b) => b.value - a.value)[0];
    expect(outcome.after.deck.at(-1)?.id).toBe(strongest.id);
  });

  it("Rugissement de la Panthère : pot ×1,5 arrondi au Nkap", () => {
    const effect: ActivePowerEffect = { cardId: "rugissement_panthere", activatedBy: 0, scopeTrickNo: 2, scoreMultiplier: 1.5 };
    expect(applyTrickPowerRewards([effect], 2, 0, 333).pot).toBe(500);
    expect(applyTrickPowerRewards([effect], 2, 1, 333).pot).toBe(333);
  });

  it("Mvet du Conteur : échange puis lecture de la main de la cible", () => {
    const mvet: PowerScript = script("mvet_conteur");
    const outcome = runSandboxActivation(createSandboxTable({ seed: 5 }), mvet, { requestedTarget: 1 });
    expect(outcome.plan.map((op) => op.op)).toEqual(["swapPlayerCards", "revealHand"]);
  });
});
