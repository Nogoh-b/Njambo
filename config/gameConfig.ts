import type { GameConfig, Suit } from "../types/game";
import { DEFAULT_GAMEPLAY_CONFIG } from "../domain/gameplayConfig";

/* ═══════════════ FILE: config/gameConfig.js ═══════════════
   TOUTES les règles se changent ICI. */
export const GAME_CONFIG: GameConfig = {
  ...DEFAULT_GAMEPLAY_CONFIG,
  ranks: { min: 3, max: 10 }, // 3..10 → 32 cartes (pas d'As)
  suits: [
    { s: "♠", color: "#1e1e1e" },
    { s: "♥", color: "#c1292e" },
    { s: "♦", color: "#c1292e" },
    { s: "♣", color: "#1e1e1e" },
  ] as Suit[],
  cardsPerPlayer: 5,
  turnSeconds: 15,
  startingBalance: 5000,
  stakes: [100, 250, 500],
  instantWin: {
    enabled: true,
    sumBelow: 21, // somme de la donne < 21 → victoire immédiate
    sumExactDoubles: 21, // somme = 21 → victoire doublée
    flushWins: true, // 5 cartes même couleur → victoire immédiate
    flushDoubles: false,
  },
  lastCardThreeDoubles: true, // dominer le dernier tour avec un 3 → doublé
  winnerPlaysLastNextRound: true,
  firstLeaderIndex: 0,
  anim: {
    navigation: 220,
    roundIntro: 750,
    // Mélange visible du paquet au centre du plateau avant la donne (réglable dans l'admin).
    dealShuffle: DEFAULT_GAMEPLAY_CONFIG.dealShuffleMs,
    // Dont les paquets joués après la queue d'aronde (réglable dans l'admin).
    dealShufflePackets: DEFAULT_GAMEPLAY_CONFIG.dealShufflePacketsMs,
    // Rotation animée de la pioche vers chaque main servie (réglable dans l'admin).
    dealRotate: DEFAULT_GAMEPLAY_CONFIG.dealRotateMs,
    // Rythme de la donne par défaut ; réglable dans l'admin (Règles des parties), copié dans les règles de chaque partie.
    dealPerCard: DEFAULT_GAMEPLAY_CONFIG.dealPerCardMs,
    dealFlight: DEFAULT_GAMEPLAY_CONFIG.dealFlightMs,
    dropFlight: 300,
    // Vol d'une carte déplacée par un pouvoir (= POWER_FLIGHT_MS, engine/power/animBudget.ts).
    powerFlight: 700,
    trickPause: 780,
    moment: 950,
    // Annonce d'une carte pouvoir (bandeau compact + texte) avant sa mise en scène (réglable admin).
    powerMax: DEFAULT_GAMEPLAY_CONFIG.powerAnnouncementMs,
    landSettle: 60,
    // Animations coupées : courte pause après un pouvoir. Sinon, la pause suit la durée
    // réelle de l'animation (engine/power/animBudget.ts).
    powerBeat: 420,
    // Cadence de l'IA (table locale ET replay serveur) : un temps de
    // « réflexion » minimal (2 s par défaut, réglable dans l'admin) avant chaque
    // action adverse (pouvoir ou carte), puis une pause après atterrissage.
    // COUPLÉ au budget de deadline serveur (functions/src/matchCommands.ts).
    replayBotThinkMin: DEFAULT_GAMEPLAY_CONFIG.botThinkDelayMs,
    replayBotThinkMax: DEFAULT_GAMEPLAY_CONFIG.botThinkDelayMs + 350,
    botAfterPlay: 280,
  },
  economy: {
    dailyBonus: 500, // jetons offerts par réclamation
    bonusCooldownH: 24, // 1 réclamation / 24 h
    brokeFloor: 200, // plancher anti-faillite (2× mise mini)
  },
};
