import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_HUD_CANVAS_DPR,
  launchHudCoinArc,
  resolveHudParticleCap,
} from "../components/scenes/MenuHudParticles";

const root = process.cwd();
const readSrc = (rel: string) => readFileSync(resolve(root, rel), "utf8").replace(/\r\n/g, "\n");

describe("accueil Hybride 4 — garde-fous de fluidité 60 FPS", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("plafonne strictement le budget particules HUD et le DPR selon le profil d'animation", () => {
    expect(MAX_HUD_CANVAS_DPR).toBe(1.5);
    expect(resolveHudParticleCap("full")).toBe(34);
    expect(resolveHudParticleCap("balanced")).toBe(18);
    expect(resolveHudParticleCap("lite")).toBe(0);
    expect(resolveHudParticleCap("off")).toBe(0);
  });

  it("launchHudCoinArc appelle onArrive sans toucher au DOM si une ancre est absente ou de taille nulle", () => {
    const onArriveMissing = vi.fn();
    launchHudCoinArc(null, null, { onArrive: onArriveMissing });
    expect(onArriveMissing).toHaveBeenCalledTimes(1);

    const zeroEl = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }) } as unknown as Element;
    vi.stubGlobal("window", {});
    vi.stubGlobal("document", { body: { appendChild: vi.fn() }, createElement: vi.fn() });

    const onArriveZero = vi.fn();
    launchHudCoinArc(zeroEl, zeroEl, { onArrive: onArriveZero });
    expect(onArriveZero).toHaveBeenCalledTimes(1);
    expect(document.createElement).not.toHaveBeenCalled();
  });

  it("launchHudCoinArc anime via WAAPI (transform/opacity), nettoie chaque nœud et déclenche onArrive une seule fois", () => {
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

    const fromEl = { getBoundingClientRect: () => ({ left: 40, top: 420, width: 56, height: 56 }) } as unknown as Element;
    const toEl = { getBoundingClientRect: () => ({ left: 260, top: 18, width: 92, height: 34 }) } as unknown as Element;
    const onArrive = vi.fn();

    // count=20 doit être borné à 8 pour protéger la fluidité
    launchHudCoinArc(fromEl, toEl, { tone: "gold", count: 20, onArrive });
    expect(created).toHaveLength(8);
    expect(appendChild).toHaveBeenCalledTimes(8);
    expect(onArrive).not.toHaveBeenCalled();

    created.forEach((entry) => entry.anim.onfinish?.());
    expect(created.every((entry) => entry.removed)).toBe(true);
    expect(onArrive).toHaveBeenCalledTimes(1);
  });

  it("MenuHudParticles ne lit jamais le layout dans tick, plafonne le DPR et se met en pause sous les modales", () => {
    const src = readSrc("components/scenes/MenuHudParticles.tsx");

    expect(src).toContain("subscribeOpenModalStack");
    expect(src).toContain("MAX_HUD_CANVAS_DPR");
    expect(src).toContain("rawDtMs < 31");
    expect(src).toContain("if (resolveHudParticleCap(motionMode) <= 0) return null;");

    // Vérifie que la boucle chaude `tick` n'appelle jamais getBoundingClientRect ni querySelector
    const tickStart = src.indexOf("const tick = (now: number) => {");
    const tickEnd = src.indexOf("const syncRunning = () => {");
    expect(tickStart).toBeGreaterThan(-1);
    expect(tickEnd).toBeGreaterThan(tickStart);
    const tickBody = src.slice(tickStart, tickEnd);
    expect(tickBody).not.toContain("getBoundingClientRect");
    expect(tickBody).not.toContain("querySelector");
  });

  it("MenuScreen garde 0 listener Firestore supplémentaire, isole NeighborhoodPulse et borne les effets 2.5D", () => {
    const src = readSrc("components/scenes/MenuScreen.tsx");

    expect(src).not.toContain("useOnlinePlayers");
    expect(src).toContain("const NeighborhoodPulse = memo(");
    expect(src).toContain("active={pageActive && loopsReady}");
    expect(src).toContain("styles.suitTapestry");
    expect(src).toContain('if (motionMode !== "full" || !pageActive || !loopsReady)');
    expect(src).toContain('card.featured && motionMode === "full" && loopsReady && pageActive');
    expect(src).toContain("sfx.playChime(DEAL_SWEEP_SOUND)");
    expect(src).toContain("sfx.playChime(COIN_SOUND)");
  });

  it("MenuScreen.module.css garde les motifs et animations HUD strictement GPU et respecte prefers-reduced-motion", () => {
    const css = readSrc("components/scenes/MenuScreen.module.css");

    // Motifs de cartes animés par transform: translate3d, jamais par background-position
    expect(css).toContain(".suitTapestry");
    expect(css).toContain(".motionFull.loopsReady:not(.pagePaused) .suitTapestry::before");
    expect(css).toMatch(/@keyframes\s+suitTapestryDrift[\s\S]*?translate3d\(/);
    expect(css).not.toMatch(/@keyframes\s+suitTapestryDrift[\s\S]*?background-position/);
    expect(css).toMatch(/@keyframes\s+watermarkDrift[\s\S]*?translate3d\(/);

    // Boucles continues strictement conditionnées au mode actif (non en pause)
    expect(css).toContain(".motionFull.loopsReady:not(.pagePaused) .cardOrbitSpark");
    expect(css).toContain(".motionFull.loopsReady:not(.pagePaused) .deckGem");
    expect(css).toContain(".motionFull.loopsReady:not(.pagePaused) .eventTickerTrack");
    expect(css).toMatch(/@keyframes\s+eventTickerScroll[\s\S]*?translate3d\(/);
    expect(css).toContain(".motionFull.loopsReady:not(.pagePaused) .settingsGearIcon");
    expect(css).toContain(".motionFull.loopsReady:not(.pagePaused) .notifBellIcon");
    expect(css).toContain(".motionFull.loopsReady:not(.pagePaused) .sigShop > *");
    expect(css).toContain(".motionLite:not(.pagePaused) .heroPlaySheen");
    expect(css).toContain(".hudParticles");
    expect(css).toContain(".resourceGain");

    // Tous les nouveaux éléments sont désactivés sous prefers-reduced-motion: reduce
    const reduceIdx = css.indexOf("@media (prefers-reduced-motion: reduce)");
    expect(reduceIdx).toBeGreaterThan(-1);
    const reduceBlock = css.slice(reduceIdx);
    for (const selector of [
      ".suitTapestry",
      ".suitTapestry::before",
      ".crestSheen",
      ".pillSheen",
      ".energyTrack span::after",
      ".korisGlint",
      ".resourceIcon",
      ".resourceGain",
      ".deckGem",
      ".cardOrbitSpark",
      ".cardWink",
      ".propFlipping",
      ".eventTickerTrack",
      ".notifBellIcon",
      ".settingsGearIcon",
      ".sigShop > *",
    ]) {
      expect(reduceBlock).toContain(selector);
    }
  });
});
