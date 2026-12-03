import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { launchStakeChipToss } from "../components/scenes/PlayArenaScreen";

const root = process.cwd();
const readSrc = (rel: string) => readFileSync(resolve(root, rel), "utf8").replace(/\r\n/g, "\n");

describe("page Jouer Itération 5 — garde-fous de fluidité 60 FPS", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("launchStakeChipToss est sans effet DOM si une ancre manque ou est invisible, et nettoie chaque jeton WAAPI", () => {
    const onArriveMissing = vi.fn();
    launchStakeChipToss(null, null, { onArrive: onArriveMissing });
    expect(onArriveMissing).toHaveBeenCalledTimes(1);

    const created: Array<{ removed: boolean; anim: { onfinish: (() => void) | null } }> = [];
    const appendChild = vi.fn();
    vi.stubGlobal("window", {});
    vi.stubGlobal("document", {
      body: { appendChild },
      createElement: () => {
        const record = { removed: false, anim: { onfinish: null as (() => void) | null, oncancel: null as (() => void) | null } };
        created.push(record);
        return {
          style: {} as Record<string, string>,
          textContent: "",
          setAttribute: vi.fn(),
          animate: vi.fn(() => record.anim),
          remove: () => {
            record.removed = true;
          },
        };
      },
    });

    const fromEl = { getBoundingClientRect: () => ({ left: 240, top: 420, width: 78, height: 78 }) } as unknown as Element;
    const toEl = { getBoundingClientRect: () => ({ left: 160, top: 200, width: 120, height: 42 }) } as unknown as Element;
    const onArrive = vi.fn();

    // count=15 doit être plafonné à 5 pour protéger les frames
    launchStakeChipToss(fromEl, toEl, { tier: 2, count: 15, onArrive });
    expect(created).toHaveLength(5);
    expect(appendChild).toHaveBeenCalledTimes(5);
    expect(onArrive).not.toHaveBeenCalled();

    created.forEach((entry) => entry.anim.onfinish?.());
    expect(created.every((entry) => entry.removed)).toBe(true);
    expect(onArrive).toHaveBeenCalledTimes(1);
  });

  it("PlayArenaScreen met en pause sous les modales, borne la parallaxe 2.5D et garde le Pot roulant sans setState par frame", () => {
    const src = readSrc("components/scenes/PlayArenaScreen.tsx");

    expect(src).toContain("const stageActive = pageActive && !authModalOpen && !inviteModalOpen;");
    expect(src).toContain('if (motionMode !== "full" || !stageActive || !loopsReady)');
    expect(src).toContain('active && motionMode === "full" && loopsReady');
    expect(src).toContain("node.textContent = `${next.toLocaleString(\"fr-FR\")} Nkap`;");
    expect(src).toContain("useOnlinePlayers(\n    !isGuest && (inviteModalOpen || selectedFriends.size > 0),");
    expect(src).toContain("sfx.playChime(COIN_SOUND)");
    expect(src).toContain("sfx.playChime(DEAL_SWEEP_SOUND)");
  });

  it("PlayArenaScreen.module.css garde toutes les boucles vivantes en GPU pur, préserve la rotation 4J et coupe sous reduced-motion", () => {
    const css = readSrc("components/scenes/PlayArenaScreen.module.css");

    // Tapisserie verticale animée par translate3d, jamais background-position
    expect(css).toContain(".motionFull.loopsReady:not(.pagePaused) .suitTapestry::before");
    expect(css).toMatch(/@keyframes\s+playTapestryRise[\s\S]*?translate3d\(/);
    expect(css).not.toMatch(/@keyframes\s+playTapestryRise[\s\S]*?background-position/);

    // Préserve la rotation des éventails Ouest/Est en 4J en animant `translate` indépendamment de `transform`
    expect(css).toMatch(/@keyframes\s+playFanBreath[\s\S]*?translate:/);

    // Toutes les animations de la console sont strictement conditionnées à .loopsReady:not(.pagePaused)
    for (const rule of [
      ".motionFull.loopsReady:not(.pagePaused) .tableShapeActive .miniOvalIcon span",
      ".motionFull.loopsReady:not(.pagePaused) .casinoChipActive .chipInnerRing",
      ".motionFull.loopsReady:not(.pagePaused) .chipSheenMask::after",
      ".motionFull.loopsReady:not(.pagePaused) .diffCrestActive .crestStars span",
      ".motionFull.loopsReady:not(.pagePaused) .modeTabActive .modeTabIcon > *",
      ".motionFull.loopsReady:not(.pagePaused) .feltLightSweep",
      ".motionLite:not(.pagePaused) .ctaSheen",
    ]) {
      expect(css).toContain(rule);
    }

    // Désactivation complète sous prefers-reduced-motion et .nj-animations-disabled
    const reduceIdx = css.indexOf("@media (prefers-reduced-motion: reduce)");
    expect(reduceIdx).toBeGreaterThan(-1);
    const reduceBlock = css.slice(reduceIdx);
    for (const selector of [
      ".suitTapestry::before",
      ".tableShapeActive .miniOvalIcon span",
      ".casinoChip",
      ".chipInnerRing",
      ".chipSpark",
      ".crestStars span",
      ".diffCrestActive",
      ".feltLightSweep",
      ".heroCta",
    ]) {
      expect(reduceBlock).toContain(selector);
    }
  });
});
