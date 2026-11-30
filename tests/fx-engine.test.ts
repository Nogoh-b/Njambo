import { describe, expect, it } from "vitest";
import { FxEngine } from "../components/table/fx/fxEngine";

describe("moteur FX canvas de la table (fxEngine)", () => {
  it("lance un projectile parabolique, génère un impact puis revient à l'état repos", () => {
    const engine = new FxEngine({ random: () => 0.5 });
    expect(engine.isIdle()).toBe(true);

    engine.launch({
      fromSeat: 0,
      toTarget: 2,
      from: { x: 200, y: 500 },
      to: { x: 200, y: 100 },
      emoji: "🌶️",
      durationMs: 400,
    });
    expect(engine.isIdle()).toBe(false);
    expect(engine.projectiles).toHaveLength(1);

    // Mi-parcours : l'arc s'élève au-dessus de la ligne droite
    engine.step(40);
    expect(engine.projectiles[0].t).toBeCloseTo(0.1, 4);

    const impacts = [];
    for (let i = 0; i < 15; i += 1) {
      impacts.push(...engine.step(40));
    }
    expect(impacts.some((ev) => ev.kind === "impact" && ev.projectile.emoji === "🌶️")).toBe(true);
    expect(engine.projectiles).toHaveLength(0);

    // Fin des particules et ondes → retour au repos complet (rAF coupé)
    for (let i = 0; i < 120; i += 1) engine.step(32);
    expect(engine.isIdle()).toBe(true);
  });

  it("gère le ricochet sur bande et émet un événement bounce avant l'impact", () => {
    const engine = new FxEngine({ random: () => 0.5 });
    engine.launch({
      fromSeat: 0,
      toTarget: 1,
      from: { x: 200, y: 500 },
      to: { x: 80, y: 200 },
      ricochetPoint: { x: 350, y: 320 },
      emoji: "⚡",
      durationMs: 400,
    });

    const events = [];
    for (let i = 0; i < 16; i += 1) {
      events.push(...engine.step(35));
    }
    expect(events.map((e) => e.kind)).toEqual(["bounce", "impact"]);
  });

  it("détecte les collisions en plein vol quand activées et les ignore sinon", () => {
    const off = new FxEngine({ enableCollisions: false, random: () => 0.5 });
    off.launch({ fromSeat: 0, toTarget: 2, from: { x: 100, y: 300 }, to: { x: 100, y: 100 }, emoji: "🔥", durationMs: 300 });
    off.launch({ fromSeat: 2, toTarget: 0, from: { x: 100, y: 100 }, to: { x: 100, y: 300 }, emoji: "🧊", durationMs: 300 });
    const offEvents = [];
    for (let i = 0; i < 15; i += 1) offEvents.push(...off.step(30));
    expect(offEvents.some((e) => e.kind === "collision")).toBe(false);

    const on = new FxEngine({ enableCollisions: true, random: () => 0.5 });
    on.launch({ fromSeat: 0, toTarget: 2, from: { x: 100, y: 300 }, to: { x: 100, y: 100 }, emoji: "🔥", durationMs: 300, curveBias: 0 });
    on.launch({ fromSeat: 2, toTarget: 0, from: { x: 100, y: 100 }, to: { x: 100, y: 300 }, emoji: "🧊", durationMs: 300, curveBias: 0 });
    const onEvents = [];
    for (let i = 0; i < 15; i += 1) onEvents.push(...on.step(30));
    expect(onEvents.some((e) => e.kind === "collision")).toBe(true);
    expect(on.projectiles).toHaveLength(0);
  });

  it("respecte les bornes anti-spam et le mode lite (aucun decal / aucune onde)", () => {
    const lite = new FxEngine({ lite: true, maxProjectiles: 4, enableDecals: true, random: () => 0.5 });
    for (let i = 0; i < 10; i += 1) {
      lite.launch({ fromSeat: 0, toTarget: 1, from: { x: 0, y: 0 }, to: { x: 100, y: 100 }, emoji: "🍅", durationMs: 200 });
    }
    expect(lite.projectiles).toHaveLength(4);
    for (let i = 0; i < 10; i += 1) lite.step(40);
    expect(lite.decals).toHaveLength(0);
    expect(lite.shockwaves).toHaveLength(0);
  });

  it("permet la parade en plein vol qui renvoie le projectile à l'envoyeur", () => {
    const engine = new FxEngine({ random: () => 0.5 });
    const incoming = engine.launch({
      id: "shot_1",
      fromSeat: 2,
      toTarget: 0,
      from: { x: 200, y: 80 },
      to: { x: 200, y: 480 },
      emoji: "🌶️",
      durationMs: 500,
    });
    engine.step(48);
    const reflected = engine.parry(incoming.id, { x: 200, y: 80 });
    expect(reflected).not.toBeNull();
    expect(reflected?.fromSeat).toBe(0);
    expect(reflected?.toTarget).toBe(2);
    expect(reflected?.charged).toBe(true);
  });

  it("génère des traces sur le feutre (tomate / givre / piment) quand enableDecals est actif en mode non-lite", () => {
    const engine = new FxEngine({ enableDecals: true, lite: false, random: () => 0.5 });
    engine.launch({ fromSeat: 0, toTarget: 1, from: { x: 10, y: 10 }, to: { x: 120, y: 120 }, emoji: "🍅", charged: true, durationMs: 200 });
    engine.launch({ fromSeat: 0, toTarget: 2, from: { x: 10, y: 10 }, to: { x: 220, y: 120 }, emoji: "🧊", durationMs: 200 });
    for (let i = 0; i < 8; i += 1) engine.step(35);
    expect(engine.decals.map((d) => d.kind).sort()).toEqual(["frost", "splat"]);
  });

  it("joue les chorégraphies signatures (tam-tam 3 ondes, pluie de 7 cauris) et les braises d'ambiance", () => {
    const engine = new FxEngine({ enableSignatureFx: true, enableEmbers: true, lite: false, random: () => 0.1 });
    engine.setViewport(400, 700);
    engine.launch({ fromSeat: 0, toTarget: 1, from: { x: 200, y: 500 }, to: { x: 100, y: 200 }, emoji: "🥁", durationMs: 150 });
    engine.launch({ fromSeat: 0, toTarget: 2, from: { x: 200, y: 500 }, to: { x: 200, y: 120 }, emoji: "🪙", durationMs: 150 });

    for (let i = 0; i < 5; i += 1) engine.step(40);
    // 3 ondes tam-tam + 1 onde cauris
    expect(engine.shockwaves.length).toBeGreaterThanOrEqual(4);
    expect(engine.particles.some((p) => p.glyph === "🪙")).toBe(true);
    expect(engine.embers.length).toBeGreaterThan(0);
    expect(engine.isIdle()).toBe(false);

    // En mode lite : coupe automatiquement les braises
    engine.setOptions({ lite: true });
    expect(engine.embers).toHaveLength(0);
  });
});
