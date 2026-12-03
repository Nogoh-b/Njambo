import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const readSrc = (rel: string) => readFileSync(resolve(root, rel), "utf8").replace(/\r\n/g, "\n");

describe("ouverture page Jouer (PlayArenaScreen) — fluidité et absence de cascade bloquante", () => {
  it("retire play de SCENE_GATES et précharge le chunk play + les scènes protégées en parallèle", () => {
    const appSrc = readSrc("components/NjamboApp.tsx");
    const gatesBlock = appSrc.match(/const SCENE_GATES: Record<string, string> = \{[\s\S]*?\};/)?.[0] ?? "";
    expect(gatesBlock).not.toContain("play:");
    expect(appSrc).toContain('if (scene === "menu") preloadSceneChunk("play");');
    expect(appSrc).toContain("if (SCENE_GATES[scene]) preloadSceneChunk(scene);");
  });

  it("priorise preloadScene(\"play\") dans idlePreload avant l'audio MP3 et les libs, sans alourdir MENU_CRITICAL", () => {
    const idleSrc = readSrc("lib/idlePreload.ts");
    const tasksBlock = idleSrc.match(/const tasks: IdleTask\[\] = \[[\s\S]*?\n\];/)?.[0] ?? "";
    const imgIdx = tasksBlock.indexOf('ref.kind === "image"');
    const playIdx = tasksBlock.indexOf('preloadScene("play")');
    const audioIdx = tasksBlock.indexOf('ref.kind === "audio"');
    const particlesIdx = tasksBlock.indexOf("loadPowerParticles");
    expect(imgIdx).toBeGreaterThan(-1);
    expect(playIdx).toBeGreaterThan(imgIdx);
    expect(audioIdx).toBeGreaterThan(playIdx);
    expect(particlesIdx).toBeGreaterThan(playIdx);

    const manifestsSrc = readSrc("lib/assets/manifests.ts");
    const bgBlock = manifestsSrc.match(/const MENU_BACKGROUND = \[[\s\S]*?\] as const;/)?.[0] ?? "";
    const critBlock = manifestsSrc.match(/const MENU_CRITICAL = \[[\s\S]*?\] as const;/)?.[0] ?? "";
    expect(bgBlock).toContain('"/assets/njambo/economy/nkap-stack-64.webp"');
    expect(critBlock).not.toContain("nkap-stack-64.webp");
  });

  it("déclenche preloadScene dès onPointerDown sur le bouton JOUER et les modes rapides de MenuScreen", () => {
    const menuSrc = readSrc("components/scenes/MenuScreen.tsx");
    expect(menuSrc).toContain('onPointerDown={() => preloadScene("play")}');
    expect(menuSrc).toContain("onPointerDown={onPrefetch ? () => onPrefetch(mode.scene) : undefined}");
    expect(menuSrc).toContain("preloadScene(scene);\n    navigateTo(scene);");
  });

  it("évite les listeners temps réel inutiles et les fuites au montage de PlayArenaScreen", () => {
    const hookSrc = readSrc("hooks/useOnlinePlayers.ts");
    expect(hookSrc).toContain("export function useOnlinePlayers(enabled = true)");
    expect(hookSrc).toContain("if (!enabled) {");

    const playSrc = readSrc("components/scenes/PlayArenaScreen.tsx");
    expect(playSrc).toContain("useOnlinePlayers(\n    !isGuest && (inviteModalOpen || selectedFriends.size > 0),");
    expect(playSrc).toContain("if (mode !== \"online\" || isGuest) return;");
    expect(playSrc).toContain("const stopSearch = searchRooms();");
    expect(playSrc).toContain("stopSearch();");
    expect(playSrc).toContain("disableParticles");
    expect(playSrc).toContain("showMiniHand");
    expect(playSrc).toContain("loopsReady");
  });

  it("conserve toutes les animations de PlayArenaScreen en GPU pur sans doubles drop-shadow ni transitions de layout", () => {
    const css = readSrc("components/scenes/PlayArenaScreen.module.css");
    expect(css).toContain(".scene :global(.njambo-asset-icon)");
    expect(css).not.toMatch(/\.trickCardSlot\s*\{[^}]*filter:\s*drop-shadow/);
    expect(css).toContain(".trickCardSlot > :global(.nj-playcard)");
    expect(css).not.toMatch(/\.powerMiniMotif\s*\{[^}]*filter:\s*drop-shadow/);
    expect(css).not.toMatch(/\.compassArena\s*\{[^}]*transition:\s*padding/);
    expect(css).toContain(".loopsReady:not(.pagePaused) .seatRadar .radarPulse");
    expect(css).toContain(".loopsReady:not(.pagePaused) .ctaSheen");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
  });
});
