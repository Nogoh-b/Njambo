import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sameAvailableEnergy } from "../contexts/EconomyContext";
import {
  __resetOpenModalStackForTests,
  getOpenModalIndex,
  getTopOpenModalId,
  popOpenModal,
  pushOpenModal,
  subscribeOpenModalStack,
} from "../lib/modalStack";
import {
  MAX_KEPT_IMAGES,
  MAX_KEPT_IMAGES_COMPACT,
  resolveMaxKeptImages,
} from "../lib/assets/AssetLoader";
import { requestMotionProbe } from "../lib/motion";

const root = process.cwd();
const readSrc = (rel: string) => readFileSync(resolve(root, rel), "utf8").replace(/\r\n/g, "\n");

describe("isolation inter-écrans — performance des animations", () => {
  afterEach(() => {
    __resetOpenModalStackForTests();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("sameAvailableEnergy évite les re-rendus EconomyContext toutes les 15 s quand l'énergie ne change pas", () => {
    const base = { available: 85, unlimited: false, unlimitedUntil: 0, nextUnitAt: 1_700_000_000_000 };
    expect(sameAvailableEnergy(base, { ...base })).toBe(true);
    expect(sameAvailableEnergy(base, { ...base, available: 86 })).toBe(false);
    expect(sameAvailableEnergy(base, { ...base, unlimited: true })).toBe(false);
    expect(sameAvailableEnergy(base, { ...base, unlimitedUntil: 1_700_000_123_000 })).toBe(false);
    expect(sameAvailableEnergy(base, { ...base, nextUnitAt: null })).toBe(false);
  });

  it("modalStack suit la modale au premier plan pour mettre en pause PowerCardParticles en dessous", () => {
    const events: Array<string | null> = [];
    const unsubscribe = subscribeOpenModalStack(() => events.push(getTopOpenModalId()));

    expect(getTopOpenModalId()).toBeNull();
    pushOpenModal("modal-shop");
    expect(getTopOpenModalId()).toBe("modal-shop");
    expect(getOpenModalIndex("modal-shop")).toBe(0);

    pushOpenModal("modal-card-detail");
    expect(getTopOpenModalId()).toBe("modal-card-detail");
    expect(getOpenModalIndex("modal-card-detail")).toBe(1);

    popOpenModal("modal-card-detail");
    expect(getTopOpenModalId()).toBe("modal-shop");

    popOpenModal("modal-shop");
    expect(getTopOpenModalId()).toBeNull();
    expect(events).toEqual(["modal-shop", "modal-card-detail", "modal-shop", null]);

    unsubscribe();
  });

  it("resolveMaxKeptImages réduit le cache bitmap sur mobile ou appareil ≤ 4 Go", () => {
    vi.stubGlobal("window", {
      innerWidth: 1440,
      innerHeight: 900,
      navigator: { deviceMemory: 8 },
      matchMedia: () => ({ matches: false }),
    });
    expect(resolveMaxKeptImages()).toBe(MAX_KEPT_IMAGES);

    vi.stubGlobal("window", {
      innerWidth: 1440,
      innerHeight: 900,
      navigator: { deviceMemory: 4 },
      matchMedia: () => ({ matches: false }),
    });
    expect(resolveMaxKeptImages()).toBe(MAX_KEPT_IMAGES_COMPACT);

    vi.stubGlobal("window", {
      innerWidth: 390,
      innerHeight: 844,
      navigator: { deviceMemory: 8 },
      matchMedia: () => ({ matches: true }),
    });
    expect(resolveMaxKeptImages()).toBe(MAX_KEPT_IMAGES_COMPACT);
  });

  it("requestMotionProbe est annulable avant échéance pour ne pas sonder l'écran suivant", () => {
    vi.useFakeTimers();
    const dispatchEvent = vi.fn();
    vi.stubGlobal("window", {
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
      dispatchEvent,
    });
    const onDispatch = vi.fn();

    const cancel = requestMotionProbe(1200, onDispatch);
    vi.advanceTimersByTime(600);
    cancel();
    vi.advanceTimersByTime(1000);

    expect(onDispatch).not.toHaveBeenCalled();
    expect(dispatchEvent).not.toHaveBeenCalled();

    requestMotionProbe(1200, onDispatch);
    vi.advanceTimersByTime(1200);
    expect(onDispatch).toHaveBeenCalledTimes(1);
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
  });

  it("idlePreload se met en pause pendant les phases actives puis reprend proprement", async () => {
    vi.useFakeTimers();
    vi.resetModules();

    const prefetchAssets = vi.fn();
    const loadGsap = vi.fn(() => Promise.resolve());
    const loadPowerParticles = vi.fn(() => Promise.resolve());
    const preloadScene = vi.fn();

    vi.doMock("@/lib/assets/AssetLoader", () => ({ prefetchAssets }));
    vi.doMock("@/lib/assets/manifests", () => ({
      menuManifest: () => ({ background: [{ kind: "image", url: "/bg.webp" }] }),
    }));
    vi.doMock("@/lib/motion", () => ({ loadGsap }));
    vi.doMock("@/lib/scenePreload", () => ({
      IDLE_PREFETCH_SCENES: ["play"],
      loadPowerParticles,
      preloadScene,
    }));

    vi.stubGlobal("window", {
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
      requestIdleCallback: (cb: () => void) => globalThis.setTimeout(cb, 0),
    });

    const idle = await import("@/lib/idlePreload");
    idle.__resetIdlePreloadForTests();

    const releaseMatch = idle.acquireIdlePreloadPause("active-match");
    const releaseProbe = idle.acquireIdlePreloadPause("motion-probe");
    expect(idle.isIdlePreloadPaused()).toBe(true);

    idle.schedulePostSplashPreload();
    await vi.advanceTimersByTimeAsync(2000);
    // Tant que la pause est active, aucune tâche d'arrière-plan ne démarre.
    expect(prefetchAssets).not.toHaveBeenCalled();

    releaseMatch();
    expect(idle.isIdlePreloadPaused()).toBe(true);
    await vi.advanceTimersByTimeAsync(500);
    expect(prefetchAssets).not.toHaveBeenCalled();

    // Libération du dernier verrou → reprise automatique
    releaseProbe();
    expect(idle.isIdlePreloadPaused()).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(prefetchAssets).toHaveBeenCalledTimes(1);

    idle.__resetIdlePreloadForTests();
    vi.doUnmock("@/lib/assets/AssetLoader");
    vi.doUnmock("@/lib/assets/manifests");
    vi.doUnmock("@/lib/motion");
    vi.doUnmock("@/lib/scenePreload");
  });

  it("vérifie les gardes d'isolation sur MenuScreen, TableScreen, EventDetailScreen, PowerCardParticles et NjamboApp", () => {
    const menuTsx = readSrc("components/scenes/MenuScreen.tsx");
    const menuCss = readSrc("components/scenes/MenuScreen.module.css");
    expect(menuTsx).toContain("const reactionsActive = motionFeatures.reactions && !dormant;");
    expect(menuTsx).toContain("if (dormant) return;");
    expect(menuTsx).toContain("dormant={dormant || !revealed}");
    expect(menuCss).not.toMatch(/(?:^|\n)\.tableSunburst\s*\{[^}]*will-change:\s*transform/);
    expect(menuCss).toMatch(/\.motionFull\.loopsReady:not\(\.pagePaused\)\s+\.tableSunburst\s*\{[^}]*will-change:\s*transform/);

    const tableTsx = readSrc("components/scenes/TableScreen.tsx");
    expect(tableTsx).toContain("useGameStable()");
    expect(tableTsx).not.toContain("useGame()");
    expect(tableTsx).toContain("if (waitForReveal || paused || motionProbeRequestedRef.current) return;");
    expect(tableTsx).toContain("standby={waitForReveal}");
    expect(tableTsx).toContain("!isGameEnded &&\n    !waitForReveal &&");
    expect(tableTsx).toContain("!isGameEnded && !waitForReveal && showTableAmbiance");

    const eventDetailTsx = readSrc("components/scenes/EventDetailScreen.tsx");
    expect(eventDetailTsx).toContain("const pageActive = usePageActive() && !waitingInMatchmaking;");
    expect(eventDetailTsx).toContain("paused={waitingInMatchmaking}");

    const particlesTsx = readSrc("components/power/PowerCardParticles.tsx");
    expect(particlesTsx).toContain("subscribeOpenModalStack");
    expect(particlesTsx).toContain("data-game-modal-id");

    const modalTsx = readSrc("components/ui/GameModal.tsx");
    expect(modalTsx).toContain("data-game-modal-id={titleId}");

    const appTsx = readSrc("components/NjamboApp.tsx");
    expect(appTsx).toContain("useLobbySession()");
    expect(appTsx).toContain('acquireIdlePreloadPause("active-match")');
    expect(appTsx).toContain("<MotionProfileProvider clientOnly revealed={revealed}>");

    const gameCtxTsx = readSrc("contexts/GameContext.tsx");
    const stableType = gameCtxTsx.match(/export type GameStableContextValue = Pick<[\s\S]*?>;/)?.[0] ?? "";
    expect(stableType).not.toContain('"eventReturn"');
  });
});
