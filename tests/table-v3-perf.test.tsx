import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  DragStateStore,
  SpotlightStore,
  TableSocialStore,
  TimerBag,
} from "../components/scenes/table/tableStores";
import { seatEdgeFor, seatPanFor } from "../components/scenes/table/useTableLayout";
import { FxEngine } from "../components/table/fx/fxEngine";
import { DepositZone } from "../components/table/DepositZone";
import { getHapticsEnabled, setHapticsEnabled, triggerHaptic } from "../lib/haptics";

describe("stores externes Vague 3 (zéro re-rendu TableScreen)", () => {
  it("SpotlightStore isole les transitions bots du siège joueur 0", () => {
    const store = new SpotlightStore();
    expect(store.getActiveSeat()).toBeNull();
    expect(store.isSeatActive(0)).toBe(false);

    store.set({ seatIdx: 1, phase: "ready" });
    expect(store.getActiveSeat()).toBe(1);
    expect(store.isSeatActive(0)).toBe(false);
    expect(store.isSeatActive(1)).toBe(true);

    store.set({ seatIdx: null, phase: "exiting" });
    expect(store.getActiveSeat()).toBeNull();
    expect(store.isSeatActive(0)).toBe(false);

    store.set({ seatIdx: 2, phase: "ready" });
    expect(store.getActiveSeat()).toBe(2);
    expect(store.isSeatActive(0)).toBe(false);
    expect(store.isSeatActive(2)).toBe(true);

    store.set({ seatIdx: 0, phase: "ready" });
    expect(store.isSeatActive(0)).toBe(true);

    // Identique → ne notifie pas les abonnés
    const spy = vi.fn();
    store.subscribe(spy);
    store.set({ seatIdx: 0, phase: "ready" });
    expect(spy).not.toHaveBeenCalled();

    store.reset();
    expect(store.getActiveSeat()).toBeNull();
    expect(spy).toHaveBeenCalledOnce();
  });

  it("DragStateStore et TableSocialStore dédupliquent et nettoient proprement", () => {
    const drag = new DragStateStore();
    const dragSpy = vi.fn();
    drag.subscribe(dragSpy);
    drag.set(false);
    expect(dragSpy).not.toHaveBeenCalled();
    drag.set(true);
    expect(drag.getSnapshot()).toBe(true);
    expect(dragSpy).toHaveBeenCalledOnce();

    const social = new TableSocialStore();
    social.setChatMessages(() => [{ key: "m1", seatIdx: 0, fromName: "Toi", text: "Ngata!", mine: true }]);
    social.setEmoteCombo((c) => c + 1);
    expect(social.getSnapshot().chatMessages).toHaveLength(1);
    expect(social.getSnapshot().emoteCombo).toBe(1);
    social.clearPrompts();
    expect(social.getSnapshot().emoteCombo).toBe(0);
    expect(social.getSnapshot().chatMessages).toHaveLength(1);
  });

  it("TimerBag annule tous les timers en attente sur clearAll()", () => {
    vi.useFakeTimers();
    const bag = new TimerBag();
    const fn = vi.fn();
    bag.set(fn, 100);
    bag.set(fn, 250);
    bag.clearAll();
    vi.advanceTimersByTime(500);
    expect(fn).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe("spatialisation audio & géométrie des sièges", () => {
  it("calcule les bords et panoramiques stéréo cohérents pour 2, 3 et 4 joueurs", () => {
    expect(seatEdgeFor(0, 4)).toBe("bottom");
    expect(seatEdgeFor(1, 4)).toBe("left");
    expect(seatEdgeFor(2, 4)).toBe("top");
    expect(seatEdgeFor(3, 4)).toBe("right");

    expect(seatPanFor(0, 4)).toBe(0);
    expect(seatPanFor(1, 4)).toBeLessThan(0);
    expect(seatPanFor(2, 4)).toBe(0);
    expect(seatPanFor(3, 4)).toBeGreaterThan(0);

    expect(seatPanFor(1, 3)).toBeLessThan(0);
    expect(seatPanFor(2, 3)).toBeGreaterThan(0);
    expect(seatPanFor(1, 2)).toBe(0);
  });
});

describe("FxEngine Vague 3 (éclats dépôt Canvas + braises 30 fps)", () => {
  it("crée des rayons d'impact à la pose et détecte le mode braises seules", () => {
    const engine = new FxEngine({ enableEmbers: true, random: () => 0.5 });
    expect(engine.isIdle()).toBe(false);
    expect(engine.isAmbientOnly()).toBe(true);

    engine.spawnCardBurst(120, 240, "#f2bb45");
    expect(engine.cardRays).toHaveLength(4);
    expect(engine.isAmbientOnly()).toBe(false);

    // Avance jusqu'à extinction des rayons
    for (let i = 0; i < 30; i += 1) engine.step(20);
    expect(engine.cardRays).toHaveLength(0);
    expect(engine.isAmbientOnly()).toBe(true);
  });
});

describe("DepositZone GPU & haptique", () => {
  it("rend DepositZone avec calques feutre GPU, cartes enterrées légères et couronne dominante", () => {
    const mk = (id: string, rank: string, value: number) => ({
      id,
      rank,
      value,
      suit: "♠",
      color: "#1e1e1e",
    });
    const markup = renderToStaticMarkup(
      <DepositZone
        seatIdx={0}
        deposit={[mk("c1", "4", 4), mk("c2", "6", 6), mk("c3", "9", 9)]}
        w={56}
        active
        isDominant
        effects
      />,
    );
    expect(markup).toContain('data-deposit-dominant="true"');
    expect(markup).toContain('aria-label="Carte dominante du pli"');
  });

  it("gère les préférences haptiques sans erreur côté serveur", () => {
    setHapticsEnabled(false);
    expect(getHapticsEnabled()).toBe(false);
    expect(() => triggerHaptic("cardTap")).not.toThrow();
    setHapticsEnabled(true);
    expect(getHapticsEnabled()).toBe(true);
  });
});
