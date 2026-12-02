import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_EVENTS } from "../domain";
import type { MatchEventOutcome, Result } from "../types/game";

vi.mock("@gxe/react", () => ({
  useSfx: () => ({ play: vi.fn() }),
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { uid: "u1", name: "Amina", emoji: "👑" } }),
}));
vi.mock("@/contexts/LobbyContext", () => ({
  useLobby: () => ({ currentRoom: null, activeRematch: null }),
}));
vi.mock("@/contexts/EconomyContext", () => ({
  useOptionalEconomy: () => ({ economy: { nkap: 1_500, cauris: 20 }, rank: { crowns: 1_000 } }),
}));
vi.mock("@/lib/socialData", () => ({
  listenFriends: () => () => undefined,
  sendFriendRequest: vi.fn(),
}));
vi.mock("@/lib/motion", () => ({
  useMotionProfile: () => ({
    enabled: false,
    mode: "off",
    level: "off",
    allowScriptedTimeline: false,
    allowDecorativeLoop: false,
    allowEntranceCascade: false,
    allowFilterFx: false,
    allowLongCascade: false,
  }),
  useGsapTimeline: vi.fn(),
}));
vi.mock("@/lib/firestoreClient", () => ({
  doc: vi.fn(),
  onSnapshot: vi.fn(() => () => undefined),
}));
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/backendCallable", () => ({
  backendCallable: vi.fn(() => vi.fn().mockResolvedValue({ data: { waiting: true, playersFound: 1, playersRequired: 4 } })),
}));

import { EventOutcomeOverlay } from "../components/scenes/EventOutcomeOverlay";
import { EventMatchmakingOverlay } from "../components/scenes/EventMatchmakingOverlay";
import { ResultScreen } from "../components/scenes/ResultScreen";

const mboa = DEFAULT_EVENTS.find((event) => event.eventId === "defi_du_mboa")!;

function makeEventResult(outcome: MatchEventOutcome): Result {
  const players = [
    { name: "Amina", emoji: "👑", isYou: true, balance: 1_500, hand: [], deposit: [] },
    { name: "Brice", emoji: "🔥", isYou: false, balance: 1_200, hand: [], deposit: [] },
  ];
  return {
    type: "lastTrick",
    winnerIdx: outcome.won ? 0 : 1,
    winner: outcome.won ? players[0] : players[1],
    doubles: false,
    lastCard: { id: "7♥", suit: "♥", rank: "7", value: 7, color: "#c22" },
    gain: 0,
    playersCount: 2,
    players,
    eventOutcome: outcome,
  };
}

describe("distinction claire des prix d'événement et retour vers l'événement", () => {
  it("affiche clairement Grand Prix remporté + récompenses et Retour à l'événement sur ResultScreen", () => {
    const outcome: MatchEventOutcome = {
      eventId: mboa.eventId,
      eventTitle: mboa.title,
      runId: "run_win",
      mode: "pve",
      won: true,
      kind: "completed",
      stageIndex: mboa.stages.length - 1,
      stageOrder: mboa.stages.length,
      stageTitle: mboa.stages[mboa.stages.length - 1].title,
      totalStages: mboa.stages.length,
      losses: 0,
      allowedLosses: mboa.allowedLosses,
      rewards: [{ type: "nkap", amount: 1500 }, { type: "cauris", amount: 25 }],
      stageRewards: mboa.stages[mboa.stages.length - 1].reward,
      grandPrizeWon: true,
      perfect: true,
      pointsGained: 250,
    };

    const markup = renderToStaticMarkup(
      <ResultScreen
        result={makeEventResult(outcome)}
        gameMode="event"
        mise={0}
        onNext={vi.fn()}
        onMenu={vi.fn()}
        onReturnToEvent={vi.fn()}
        canNext={false}
      />,
    );

    expect(markup).toContain("Grand Prix remporté");
    expect(markup).toContain("Retour à l&#x27;événement");
    expect(markup).toContain("+250 pts");
    expect(markup).not.toContain("Partie amicale");
  });

  it("affiche clairement Prix non remporté et le prix manqué en cas de défaite sur ResultScreen", () => {
    const outcome: MatchEventOutcome = {
      eventId: mboa.eventId,
      eventTitle: mboa.title,
      runId: "run_loss",
      mode: "pvp",
      won: false,
      kind: "life_lost",
      stageIndex: 0,
      stageOrder: 1,
      stageTitle: mboa.stages[0].title,
      totalStages: mboa.stages.length,
      losses: 1,
      allowedLosses: mboa.allowedLosses,
      rewards: [],
      stageRewards: [{ type: "nkap", amount: 400 }],
      grandPrizeWon: false,
    };

    const markup = renderToStaticMarkup(
      <ResultScreen
        result={makeEventResult(outcome)}
        gameMode="event"
        mise={0}
        onNext={vi.fn()}
        onMenu={vi.fn()}
        onReturnToEvent={vi.fn()}
        canNext={false}
      />,
    );

    expect(markup).toContain("Prix non remporté");
    expect(markup).toContain("Aucun prix gagné sur cette manche");
    expect(markup).toContain("Prix en jeu manqué");
    expect(markup).toContain("Revenir à l&#x27;événement");
    expect(markup).not.toContain("Partie amicale");
  });

  it("affiche un verdict de prix explicite dans EventOutcomeOverlay (gagné vs non remporté)", () => {
    const wonMarkup = renderToStaticMarkup(
      <EventOutcomeOverlay
        outcome={{ kind: "completed", stageIndex: mboa.stages.length - 1, losses: 0, rewards: mboa.finalReward, perfect: false }}
        event={mboa}
        tone="gold"
        onClose={vi.fn()}
      />,
    );
    expect(wonMarkup).toContain("Grand Prix remporté");

    const lostMarkup = renderToStaticMarkup(
      <EventOutcomeOverlay
        outcome={{ kind: "eliminated", stageIndex: 1, losses: mboa.allowedLosses }}
        event={mboa}
        tone="teal"
        onClose={vi.fn()}
      />,
    );
    expect(lostMarkup).toContain("Grand Prix non remporté");
  });

  it("affiche l'interface d'attente PvP avec le compteur de joueurs et le bouton retour avant d'entrer dans la table", () => {
    const markup = renderToStaticMarkup(
      <EventMatchmakingOverlay
        runId="run_pvp_1"
        eventId={mboa.eventId}
        stageTitle="Table 1 · Le Marché"
        requiredPlayers={4}
        onMatchStart={vi.fn()}
        onAbort={vi.fn()}
      />,
    );

    expect(markup).toContain("En attente de joueurs");
    expect(markup).toContain("1 / 4 joueurs");
    expect(markup).toContain("3 places restantes");
    expect(markup).toContain("La table ouvrira dès que les");
    expect(markup).toContain("Retour à l&#x27;événement");
  });
});
