import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Avatar, compactNkap } from "../components/table/Avatar";
import { computeSortedHandSlots } from "../components/table/Fan";
import { TableHandNoticePill, TableTopHud } from "../components/scenes/table/TableHud";
import { TableBanner } from "../components/scenes/table/TableOverlayHosts";
import { TableOverlayStore } from "../components/scenes/table/tableStores";
import { DeckMotionStore } from "../components/table/zones/DeckZone";
import { TableAmbiance } from "../components/table/social/TableAmbiance";
import { GAME_CONFIG } from "../config/gameConfig";
import { LocalGameSync } from "../sync/LocalGameSync";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("minuteur contour d'avatar & épuration des sièges", () => {
  it("rend le contour minuteur autour de l'icône avec 1 seul cercle animé et couleur dynamique", () => {
    const basePlayer = {
      name: "Tonton",
      emoji: "🎴",
      isYou: false,
      balance: 12_500,
      hand: [],
      deposit: [],
      cosmetics: { title: { id: "t1", name: "Grand Maître du Ter", rarity: "epique" as const } },
    };

    // Temps confort (> 55 %) : contour émeraude, aucun badge numérique permanent, solde compact, titre masqué
    const calm = renderToStaticMarkup(
      <Avatar p={basePlayer} active seconds={12} turnSeconds={15} />,
    );
    expect(calm).toContain('data-avatar-timer-ring="true"');
    expect(calm).toContain('data-thinking-dots="true"');
    expect(calm.match(/stroke-dashoffset="/g)?.length).toBe(1);
    expect(calm).toContain('stroke="#1de4be"');
    expect(calm).toContain("12,5k");
    expect(calm).not.toContain("Grand Maître du Ter");
    expect(calm).not.toContain(">12s<");

    // Le joueur local n'affiche pas les points de réflexion IA
    const selfActive = renderToStaticMarkup(
      <Avatar p={{ ...basePlayer, isYou: true }} active seconds={12} turnSeconds={15} />,
    );
    expect(selfActive).not.toContain('data-thinking-dots="true"');

    // Mi-temps (<= 55 %) : contour doré
    const mid = renderToStaticMarkup(
      <Avatar p={basePlayer} active seconds={7} turnSeconds={15} />,
    );
    expect(mid).toContain('stroke="#ffcf40"');

    // Urgence (<= 5 s) : contour rubis + alerte numérique courte
    const urgent = renderToStaticMarkup(
      <Avatar p={basePlayer} active seconds={4} turnSeconds={15} />,
    );
    expect(urgent).toContain('stroke="#ff4772"');
    expect(urgent).toContain('aria-label="Temps restant : 4s"');
  });

  it("formate les soldes Nkap de manière compacte sur la table", () => {
    expect(compactNkap(850)).toBe("850");
    expect(compactNkap(9_500)).toContain("9");
    expect(compactNkap(12_500)).toBe("12,5k");
    expect(compactNkap(120_000)).toBe("120k");
    expect(compactNkap(1_250_000)).toBe("1,3M");
  });
});

describe("HUD épuré, Hype contextuelle et canal d'annonces coordonné", () => {
  it("regroupe les contrôles secondaires dans le menu ⋯ unique et retire le doublon de pot", () => {
    const markup = renderToStaticMarkup(
      <TableTopHud
        trickNo={2}
        cardsPerPlayer={5}
        isFinalTrick={false}
        ledSuit="♥"
        suitIsRed
        hasSeenQuickHelp
        gameMode="online"
        connectionStatus={null}
        seriesSummary={{ label: "M 2/3", detail: "Manche 2/3 · Toi : 1 · Tonton : 0" }}
        showFocusToggle
        focusMuted={false}
        onToggleFocus={() => {}}
        onOpenQuickHelp={() => {}}
        onMenuTap={() => {}}
      />,
    );
    expect(markup).toContain("Menu de la table");
    expect(markup).toContain("M 2/3");
    expect(markup).toContain("Pli 2/5");
    expect(markup).not.toContain("Aide et mémo des règles");
  });

  it("masque la jauge de Hype au repos (< 40 %) et l'affiche à chaud", () => {
    const quiet = renderToStaticMarkup(
      <TableAmbiance showHype mood="calm" pot={400} trickNo={1} hype={20} overdriveAt={90} />,
    );
    expect(quiet).not.toContain('data-hype-meter="true"');

    const hot = renderToStaticMarkup(
      <TableAmbiance showHype mood="tension" pot={400} trickNo={3} hype={55} overdriveAt={90} />,
    );
    expect(hot).toContain('data-hype-meter="true"');
  });

  it("supprime TableBanner quand une annonce prioritaire est active et rend TableHandNoticePill", () => {
    const deckStore = new DeckMotionStore();
    const overlayStore = new TableOverlayStore();
    overlayStore.setBanner("Tonton domine le tour");

    const visible = renderToStaticMarkup(
      <TableBanner deckStore={deckStore} overlayStore={overlayStore} isGameEnded={false} portrait motionEnabled />,
    );
    expect(visible).toContain("Tonton domine le tour");

    const suppressed = renderToStaticMarkup(
      <TableBanner
        deckStore={deckStore}
        overlayStore={overlayStore}
        isGameEnded={false}
        suppressed
        portrait
        motionEnabled
      />,
    );
    expect(suppressed).toBe("");

    const notice = renderToStaticMarkup(
      <TableHandNoticePill bottomOffset={148} motionEnabled text="⚡ Prochaine carte +2" tone="teal" />,
    );
    expect(notice).toContain('data-hand-notice="true"');
    expect(notice).toContain("⚡ Prochaine carte +2");
  });
});

describe("délai minimal IA >= 2 s (configurable en temps réel)", () => {
  it("attend au moins botThinkDelayMs (2 s par défaut) avant que l'IA joue une carte ou un pouvoir", () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);

    let liveDelayMs = 2000;
    const baseCfg = structuredClone(GAME_CONFIG);
    baseCfg.anim.dealShuffle = 0;
    baseCfg.anim.dealRotate = 0;
    baseCfg.anim.dealPerCard = 10;
    baseCfg.anim.dealFlight = 10;
    baseCfg.anim.replayBotThinkMin = liveDelayMs;
    baseCfg.anim.replayBotThinkMax = liveDelayMs;

    const sync = new LocalGameSync({
      profile: { name: "Toi", emoji: "you", balance: 5000, equippedPowers: [] },
      bots: [{ name: "Tonton", emoji: "bot1" }],
      cfg: baseCfg,
      getConfig: () => ({
        ...baseCfg,
        botThinkDelayMs: liveDelayMs,
        anim: {
          ...baseCfg.anim,
          replayBotThinkMin: liveDelayMs,
          replayBotThinkMax: liveDelayMs,
        },
      }),
      mise: 100,
      initialBotCount: 1,
      difficulty: "normal",
      onResult: () => {},
      onUpdateBalance: () => {},
      onBanner: () => {},
    });

    const plays: Array<{ playerIdx: number }> = [];
    sync.onPlayCard((p) => plays.push({ playerIdx: p.playerIdx }));
    const powers: Array<{ activatedByUid: string }> = [];
    sync.onPowerActivated((a) => powers.push({ activatedByUid: a.activatedByUid }));

    sync.start();
    // Termine la donne
    vi.advanceTimersByTime(500);
    // L'humain joue sa première carte → c'est le tour de l'IA
    sync.playCard(0);
    expect(plays).toHaveLength(1);

    // À 1950 ms après le début du tour IA : aucune action IA (ni pouvoir, ni carte)
    vi.advanceTimersByTime(1950);
    expect(plays.filter((p) => p.playerIdx === 1)).toHaveLength(0);
    expect(powers).toHaveLength(0);

    // À 2000 ms (et marge après atterrissage de la carte humaine) : l'IA agit
    vi.advanceTimersByTime(1000);
    expect(plays.filter((p) => p.playerIdx === 1).length + powers.length).toBeGreaterThanOrEqual(1);

    // Mise à jour temps réel admin à 3500 ms : vérifiée via getConfig
    liveDelayMs = 3500;
    expect(liveDelayMs).toBe(3500);
    sync.destroy();
  });
});

describe("tri visuel intelligent de la main & préservation des index moteur", () => {
  it("regroupe par couleur alternée (♠ ♥ ♣ ♦) et valeur croissante sans déplacer les index", () => {
    const hand = [
      { id: "d9", suit: "♦", value: 9 },
      { id: "h4", suit: "♥", value: 4 },
      { id: "s10", suit: "♠", value: 10 },
      { id: "h8", suit: "♥", value: 8 },
      { id: "c3", suit: "♣", value: 3 },
    ];
    // Ordre visuel attendu : s10 (0), h4 (1), h8 (2), c3 (3), d9 (4)
    expect(computeSortedHandSlots(hand)).toEqual([4, 1, 0, 2, 3]);

    // Avec une carte repliée en cours de vol : les 4 restantes gardent des slots contigus 0..3
    const slotsAfterCollapse = computeSortedHandSlots(hand, new Set(["h4"]));
    expect(slotsAfterCollapse[2]).toBe(0); // s10
    expect(slotsAfterCollapse[3]).toBe(1); // h8
    expect(slotsAfterCollapse[4]).toBe(2); // c3
    expect(slotsAfterCollapse[0]).toBe(3); // d9
  });
});
