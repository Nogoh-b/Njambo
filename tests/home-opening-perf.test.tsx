import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const root = process.cwd();
const readSrc = (rel: string) => readFileSync(resolve(root, rel), "utf8");

describe("ouverture Accueil — Axe 1 (déduplication assetPack & différé des préchargements)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("setImportedPacks et setSystemPacks ignorent les snapshots identiques sans recalculer :root", async () => {
    const setProperty = vi.fn();
    vi.stubGlobal("document", { documentElement: { style: { setProperty } } });
    const assetPack = await import("@/lib/assetPack");
    // Aligne l'état de départ sur []
    assetPack.setImportedPacks([]);
    assetPack.setSystemPacks([]);
    setProperty.mockClear();

    // Réception répétée de snapshots identiques au boot → 0 écriture CSS :root
    assetPack.setImportedPacks([]);
    assetPack.setSystemPacks([]);
    assetPack.setImportedPacks([]);
    assetPack.setSystemPacks([]);

    expect(setProperty).not.toHaveBeenCalled();
  });

  it("idlePreload attend la fenêtre de calme post-ouverture et sépare images et audio", () => {
    const idleSrc = readSrc("lib/idlePreload.ts");
    expect(idleSrc).toContain("POST_OPENING_QUIET_MS");
    expect(idleSrc).toContain('ref.kind === "image"');
    expect(idleSrc).toContain('ref.kind === "audio"');
  });

  it("NjamboApp diffère SCENE_APPROACH et passe dormant + revealed à MenuScreen", () => {
    const appSrc = readSrc("components/NjamboApp.tsx");
    expect(appSrc).toContain("const delayMs = scene === \"menu\" ? 1400 : 800;");
    expect(appSrc).toContain("dormant={!onMenu || !revealed}");
    expect(appSrc).toContain("revealed={revealed}");
  });
});

describe("ouverture Accueil — Axe 2 (Splash sans re-rendu 60 fps & pré-montage derrière Splash)", () => {
  it("SplashScreen pilote la barre de progression via refs DOM sans prefetch background en sortie", () => {
    const splashSrc = readSrc("components/scenes/SplashScreen.tsx");
    expect(splashSrc).toContain("barFillRef");
    expect(splashSrc).toContain("pctTextRef");
    expect(splashSrc).not.toContain("setDisplayPct");
    expect(splashSrc).not.toContain("setLoadedSteps");
    expect(splashSrc).not.toContain("prefetchAssets(manifest.background)");
    expect(splashSrc).toContain("onPreMountApp");
  });

  it("AppBootstrap pré-monte Runtime avec revealed={false} sous le Splash", () => {
    const bootSrc = readSrc("components/AppBootstrap.tsx");
    expect(bootSrc).toContain("<Runtime revealed={false} />");
    expect(bootSrc).toContain("<Runtime revealed />");
    expect(bootSrc).not.toContain("prefetchAssets(manifest.background)");
  });

  it("GameContext initialise audioPrefs de façon synchrone et diffère la musique d'ouverture", () => {
    const gameCtxSrc = readSrc("contexts/GameContext.tsx");
    expect(gameCtxSrc).toContain('useState<StoredAudioSettings>(() =>');
    expect(gameCtxSrc).not.toContain("setAudioPrefs(loadAudioSettings())");
    expect(gameCtxSrc).toContain("initialMusicBootedRef");
  });
});

describe("ouverture Accueil — Axe 3 (GPU MenuScreen & boucles décoratives après entrée)", () => {
  it("MenuScreen n'utilise plus Framer Motion pour les 5 entrées et attend loopsReady pour les boucles", () => {
    const menuSrc = readSrc("components/scenes/MenuScreen.tsx");
    expect(menuSrc).not.toContain('from "motion/react"');
    expect(menuSrc).toContain("useLiveOpsEvents()");
    expect(menuSrc).not.toContain("useLiveOpsContent(");
    expect(menuSrc).toContain("styles.entrancesActive");
    expect(menuSrc).toContain("styles.awaitingReveal");
    expect(menuSrc).toContain("styles.loopsReady");
    // Bug 10 → 6 sparks corrigé : respecte HOME_MOTION_FEATURES[mode].ambientSparkCount
    expect(menuSrc).toContain("Math.min(SPARKS.length, motionFeatures.ambientSparkCount)");
  });

  it("MenuScreen.module.css coupe les doubles drop-shadow imbriqués et conditionne les boucles à .loopsReady", () => {
    const css = readSrc("components/scenes/MenuScreen.module.css");
    expect(css).toContain(".lobbyScene :global(.njambo-asset-icon)");
    expect(css).toContain(".motionFull.loopsReady:not(.pagePaused) .salonSpotlight");
    expect(css).toContain(".motionFull.loopsReady:not(.pagePaused) .tableSunburst");
    expect(css).toContain(".motionFull.loopsReady:not(.pagePaused) .heroPlayBtn:not(.heroPlayResume)");
    expect(css).toContain(".entrancesActive .playCard");
    expect(css).not.toMatch(/\.cardCenterSuit\s*\{[^}]*filter:\s*drop-shadow/);
  });
});

describe("ouverture Accueil — Axe 4 (multiplexage players/{uid} & déduplication socialCounts)", () => {
  it("subscribePlayerDoc partage une seule souscription onSnapshot pour plusieurs consommateurs", async () => {
    vi.resetModules();
    const onSnapshotMock = vi.fn((_ref: unknown, onNext: (snap: unknown) => void) => {
      onNext({ id: "u1", exists: () => true, data: () => ({ name: "Kamer" }), get: (k: string) => (k === "crowns" ? 1200 : undefined) });
      return vi.fn();
    });
    vi.doMock("@/lib/firestoreClient", () => ({
      doc: (_db: unknown, ...segs: string[]) => ({ type: "document", path: segs.join("/"), id: segs.at(-1) }),
      onSnapshot: onSnapshotMock,
    }));
    vi.doMock("@/lib/firebase", () => ({ db: {} }));

    const { subscribePlayerDoc } = await import("@/lib/playerDocStore");
    const cb1 = vi.fn();
    const cb2 = vi.fn();
    const cb3 = vi.fn();

    const u1 = subscribePlayerDoc("u1", cb1);
    const u2 = subscribePlayerDoc("u1", cb2);
    const u3 = subscribePlayerDoc("u1", cb3);

    expect(onSnapshotMock).toHaveBeenCalledTimes(1);
    expect(cb1).toHaveBeenCalledTimes(1);
    expect(cb2).toHaveBeenCalledTimes(1);
    expect(cb3).toHaveBeenCalledTimes(1);

    u1();
    u2();
    u3();
    vi.doUnmock("@/lib/firestoreClient");
    vi.doUnmock("@/lib/firebase");
  });

  it("listenSocialCounts n'émet rien sur les 4 snapshots initiaux à 0 puis émet sur un vrai changement", async () => {
    vi.resetModules();
    const handlers: Array<(snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => void> = [];
    vi.doMock("@/lib/firestoreClient", () => ({
      collection: (_db: unknown, ...segs: string[]) => ({ type: "collection", path: segs.join("/") }),
      doc: (_db: unknown, ...segs: string[]) => ({ type: "document", path: segs.join("/"), id: segs.at(-1) }),
      query: (src: unknown) => src,
      where: () => ({}),
      orderBy: () => ({}),
      limit: () => ({}),
      getDoc: vi.fn(),
      getDocs: vi.fn(),
      onSnapshot: (_target: unknown, onNext: (snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => void) => {
        handlers.push(onNext);
        return vi.fn();
      },
    }));
    vi.doMock("@/lib/firebase", () => ({ db: {} }));
    vi.doMock("@/lib/backend", () => ({ callBackend: vi.fn() }));

    const { listenSocialCounts } = await import("@/lib/socialData");
    const cb = vi.fn();
    const stop = listenSocialCounts("u42", cb);

    // 4 snapshots vides (notifications, conversations, requests in, requests out) → 0 callback !
    for (const h of handlers) h({ docs: [] });
    expect(cb).not.toHaveBeenCalled();

    // 1 notification non lue arrive → 1 seul callback !
    handlers[0]({ docs: [{ id: "n1", data: () => ({ read: false }) }] });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenLastCalledWith({ notifications: 1, messages: 0, requests: 0 });

    // Nouveau snapshot identique → toujours 1 seul callback
    handlers[0]({ docs: [{ id: "n1", data: () => ({ read: false }) }] });
    expect(cb).toHaveBeenCalledTimes(1);

    stop();
    vi.doUnmock("@/lib/firestoreClient");
    vi.doUnmock("@/lib/firebase");
    vi.doUnmock("@/lib/backend");
  });
});
