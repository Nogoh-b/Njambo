import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DragStateStore,
  SpotlightStore,
  TableSocialStore,
  TimerBag,
} from "../components/scenes/table/tableStores";
import { seatEdgeFor, seatPanFor } from "../components/scenes/table/useTableLayout";
import { FxEngine } from "../components/table/fx/fxEngine";
import { MAX_FX_CANVAS_DPR, resolveFxCanvasDpr } from "../components/table/fx/TableFxCanvas";
import { DepositZone } from "../components/table/DepositZone";
import { Avatar } from "../components/table/Avatar";
import { CardFaceArt } from "../components/cards/CardFaceArt";
import { TableAmbiance } from "../components/table/social/TableAmbiance";
import { buildAnimV2Keyframes } from "../components/power/choreo/playAnimV2";
import { buildMotifKeyframes } from "../components/power/choreo/playMotif";
import { DEFAULT_ANIMS_V2 } from "../engine/anim/v2/defaults";
import { DEFAULT_MOTIFS_BY_ID } from "../engine/anim/defaults";
import { SQUASH_MS } from "../engine/anim/motif";
import {
  MAX_CARD_FACE_BITMAPS,
  cardFaceBitmapCacheSize,
  cardFaceBitmapKey,
  clearCardFaceBitmapCache,
  getCardFaceBitmap,
  resolveCardFaceFontFamily,
  setCardFaceBitmap,
} from "../lib/cardFaceBitmapCache";
import { getHapticsEnabled, setHapticsEnabled, triggerHaptic } from "../lib/haptics";

afterEach(() => {
  clearCardFaceBitmapCache();
});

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

describe("Lot 1 & Lot 2 — fluidité GPU, WAAPI V2 & Canvas FX unifié", () => {
  it("plafonne le DPR du canvas FX à 1,5 en normal et 1 en lite", () => {
    expect(MAX_FX_CANVAS_DPR).toBe(1.5);
    expect(resolveFxCanvasDpr(3, false)).toBe(1.5);
    expect(resolveFxCanvasDpr(2, false)).toBe(1.5);
    expect(resolveFxCanvasDpr(1.25, false)).toBe(1.25);
    expect(resolveFxCanvasDpr(2, true)).toBe(1);
    expect(resolveFxCanvasDpr(undefined, false)).toBe(1);
  });

  it("unifie les salves de pouvoir, éclats localisés et étincelles dans FxEngine puis revient au repos", () => {
    const engine = new FxEngine({ random: () => 0.5 });
    expect(engine.isIdle()).toBe(true);

    engine.spawnPowerLaunch(200, 300, ["#f2bb45", "#fff3cc"], 12, 160);
    expect(engine.particles.length).toBe(12);
    expect(engine.particles.every((pt) => pt.additive)).toBe(true);
    expect(engine.isAmbientOnly()).toBe(false);

    engine.spawnPowerBurst({
      x: 150,
      y: 250,
      preset: "wind",
      color: "#1de4be",
      radius: 64,
      intensity: "standard",
      durationMs: 600,
    });
    expect(engine.halos.length).toBe(2);
    expect(engine.particles.some((pt) => pt.shape === "streak")).toBe(true);

    engine.spawnPowerBurst({
      x: 180,
      y: 220,
      preset: "boost",
      color: "#f2bb45",
      radius: 56,
      intensity: "subtle",
      durationMs: 500,
    });
    expect(engine.particles.some((pt) => pt.shape === "star")).toBe(true);

    engine.spawnSpark(100, 120, "#ff5b82");
    expect(engine.isIdle()).toBe(false);

    // Tous les effets s'éteignent proprement (arrêt complet du rAF)
    for (let i = 0; i < 160; i += 1) engine.step(25);
    expect(engine.halos).toHaveLength(0);
    expect(engine.particles).toHaveLength(0);
    expect(engine.isIdle()).toBe(true);
  });

  it("pré-échantillonne les vols V2 en keyframes WAAPI GPU (transform + flip + swallow)", () => {
    const model = DEFAULT_ANIMS_V2[0]!;
    const from = { x: 200, y: 360, rotate: 0, width: 52, face: 180 as const, z: 0 };
    const to = { x: 200, y: 640, rotate: 8, width: 64, face: 0 as const, z: 1 };

    const { moveKeyframes, flipKeyframes } = buildAnimV2Keyframes(model, from, to, 64, {
      steps: 12,
      singleFace: false,
      swallows: false,
    });
    expect(moveKeyframes).toHaveLength(13);
    expect(moveKeyframes[0]!.offset).toBe(0);
    expect(moveKeyframes.at(-1)!.offset).toBe(1);
    expect(moveKeyframes.every((kf) => typeof kf.transform === "string" && kf.opacity === 1)).toBe(true);
    expect(flipKeyframes).toHaveLength(13);
    expect(flipKeyframes![0]!.transform).toBe("rotateY(180.0deg)");
    expect(flipKeyframes!.at(-1)!.transform).toBe("rotateY(0.0deg)");

    // Carte avalée (pioche/pot) + face unique : pas de flipKeyframes, opacité finale à 0
    const swallowed = buildAnimV2Keyframes(model, from, { ...to, face: 180 }, 64, {
      steps: 10,
      singleFace: true,
      swallows: true,
    });
    expect(swallowed.flipKeyframes).toBeNull();
    expect(swallowed.moveKeyframes.at(-1)!.opacity).toBe(0);
  });

  it("rend la jauge de Hype en transform scaleX GPU et un seul cercle minuteur animé sur Avatar", () => {
    const ambianceMarkup = renderToStaticMarkup(
      <TableAmbiance showMood showHype mood="tension" pot={600} trickNo={3} hype={65} overdriveAt={90} />,
    );
    expect(ambianceMarkup).toContain("scaleX(0.65)");
    expect(ambianceMarkup).toContain('data-table-mood="tension"');

    const avatarMarkup = renderToStaticMarkup(
      <Avatar
        p={{ name: "Toi", emoji: "🎴", isYou: true, balance: 2000, hand: [], deposit: [] }}
        active
        seconds={10}
        turnSeconds={15}
      />,
    );
    // Un seul <circle> animé porte l'attribut stroke-dashoffset="..." (au lieu de 2 auparavant)
    expect(avatarMarkup.match(/stroke-dashoffset="/g)?.length).toBe(1);
  });
});

describe("Lot 3 — cache bitmap CardFaceArt & voie WAAPI playMotif", () => {
  it("gère le cache bitmap LRU des faces SVG custom avec borne mémoire et bascule <img>", () => {
    const key = cardFaceBitmapKey("acajou_ivoire", "9", "♥", false);
    expect(getCardFaceBitmap(key)).toBeNull();

    // Sans entrée en cache : CardFaceArt rend le <svg> natif (compatible SSR)
    const svgMarkup = renderToStaticMarkup(<CardFaceArt face="acajou_ivoire" rank="9" suit="♥" />);
    expect(svgMarkup).toContain("<svg");
    expect(svgMarkup).not.toContain('data-card-face-bitmap="true"');

    // Une fois en cache : CardFaceArt rend une unique texture <img> pré-rasterisée
    setCardFaceBitmap(key, "data:image/png;base64,AAAA");
    expect(getCardFaceBitmap(key)).toBe("data:image/png;base64,AAAA");
    const imgMarkup = renderToStaticMarkup(<CardFaceArt face="acajou_ivoire" rank="9" suit="♥" />);
    expect(imgMarkup).toContain('data-card-face-bitmap="true"');
    expect(imgMarkup).toContain('src="data:image/png;base64,AAAA"');
    expect(imgMarkup).not.toContain("<svg");

    // Borne LRU : conserve la clé la plus récemment lue et évince les plus anciennes
    for (let i = 0; i < MAX_CARD_FACE_BITMAPS + 6; i += 1) {
      setCardFaceBitmap(`test_face_${i}`, `data:image/png;base64,X${i}`);
      if (i === 5) getCardFaceBitmap(key); // rafraîchit sa récence
    }
    expect(cardFaceBitmapCacheSize()).toBe(MAX_CARD_FACE_BITMAPS);
    expect(getCardFaceBitmap("test_face_0")).toBeNull();

    // Résolution des variables CSS de police pour Canvas 2D
    expect(
      resolveCardFaceFontFamily("var(--font-display), Georgia, serif", { display: "'Bricolage Grotesque'" }),
    ).toBe("'Bricolage Grotesque', Georgia, serif");
    expect(
      resolveCardFaceFontFamily("var(--font-sans), sans-serif", {}),
    ).toBe("system-ui, sans-serif");
  });

  it("pré-échantillonne les motifs V1 en keyframes WAAPI (squash, flip, lueur GPU et sink)", () => {
    const play = DEFAULT_MOTIFS_BY_ID.play;
    const geometry = {
      from: { x: 180, y: 680, rotate: -8, scale: 0.9, face: 180 as const },
      to: { x: 180, y: 420, rotate: 4, scale: 1, face: 0 as const },
    };

    const result = buildMotifKeyframes(play, geometry, 60, {
      steps: 12,
      singleFace: false,
      sink: false,
      settles: true,
      inPlace: false,
      hasGlow: true,
    });
    expect(result.totalDurationMs).toBe(play.durationMs + SQUASH_MS);
    expect(result.moveKeyframes[0]!.offset).toBe(0);
    expect(result.moveKeyframes.at(-1)!.offset).toBe(1);
    expect(result.flipKeyframes).toHaveLength(result.moveKeyframes.length);
    expect(result.glowKeyframes).toHaveLength(result.moveKeyframes.length);
    // La lueur ne modifie jamais boxShadow : uniquement opacity sur son calque dédié
    expect(result.glowKeyframes!.every((kf) => "opacity" in kf && !("boxShadow" in kf))).toBe(true);

    // Motif avalé (sink: true) sur face unique sans lueur → opacité finale à 0, flip/glow null
    const sinkResult = buildMotifKeyframes(DEFAULT_MOTIFS_BY_ID.discard, geometry, 60, {
      steps: 10,
      singleFace: true,
      sink: true,
      hasGlow: false,
    });
    expect(sinkResult.flipKeyframes).toBeNull();
    expect(sinkResult.glowKeyframes).toBeNull();
    expect(sinkResult.moveKeyframes.at(-1)!.opacity).toBe(0);
  });
});
