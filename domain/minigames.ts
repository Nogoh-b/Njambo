/* ═══════════════════════ Mini-jeux : catalogue & tirages ═══════════════════════
   Logique PURE partagée serveur / client :
   - le serveur s'en sert pour vérifier le coût, tirer le résultat et produire le
     « script » que l'appli se contente d'animer (aucune triche possible côté client) ;
   - l'appli s'en sert pour afficher coûts, parties gratuites et probabilités.
   Le hasard est injecté (`roll` ∈ [0, 1[) : le serveur passe son tirage
   cryptographique, les tests un générateur déterministe. */

import { WHEEL_REWARDS, type Reward } from "./catalog";
import { pickWeighted, type TicketTier, type WeightedValue } from "./economy";

export type MiniGameId = "wheel" | "scratch" | "cauris" | "dice" | "hilo" | "pick" | "chests" | "memory" | "coinrain" | "pli" | "tamtam";
export type MiniGameKind = "instant" | "hilo" | "skill";
export type MiniGameTone = "gold" | "teal" | "pink" | "cobalt";

export type MiniGameCost =
  | { type: "nkap"; amount: number }
  | { type: "cauris"; amount: number }
  | { type: "ticket"; tier: TicketTier; amount: number }
  | { type: "free" };

export interface MiniGameDef {
  id: MiniGameId;
  title: string;
  tagline: string;
  kind: MiniGameKind;
  tone: MiniGameTone;
  /** Coût d'une partie payante. */
  cost: MiniGameCost;
  /** Parties offertes chaque jour (heure de Douala) avant de payer. */
  freePerDay: number;
  /** Plafond de parties par jour (gratuites + payantes). */
  maxPerDay: number;
  /** Lots possibles (jeux « instant » à table pondérée). */
  rewards?: Array<WeightedValue<Reward>>;
  /** Jeux d'adresse : durée de la manche. */
  durationMs?: number;
}

const nkap = (amount: number): Reward => ({ type: "nkap", amount });
const cauris = (amount: number): Reward => ({ type: "cauris", amount });
const bronze: Reward = { type: "ticket", tier: "bronze", amount: 1 };
const energyHour: Reward = { type: "energy_pass", durationMinutes: 60 };
const normalBook: Reward = { type: "booster_book", boosterId: "normal", amount: 1 };

/* ── Roue des retrouvailles en jeu payant : mêmes 6 cases que le lancer offert
   (7 connexions = 1 lancer gratuit). Au prix boutique (20 cauris = 1 000 Nkap,
   ticket Bronze 20, pass 1 h 25, Livre Normal 20), un tour vaut ≈ 7,3 cauris :
   8 cauris rend ≈ 91 % en moyenne, comme les autres jeux payants. ── */
export const WHEEL_SPIN_CAURIS = 8;

/* ── Ticket à gratter : 6 cases, 3 symboles identiques = le lot de ce symbole ── */
export const SCRATCH_REWARDS: Array<WeightedValue<Reward>> = [
  { value: nkap(60), weight: 34 },
  { value: nkap(150), weight: 26 },
  { value: cauris(4), weight: 18 },
  { value: nkap(300), weight: 12 },
  { value: energyHour, weight: 7 },
  { value: cauris(15), weight: 3 },
];

/* ── Lancer de cauris : nombre de cauris tombés « bouche ouverte » sur 6 ── */
export const CAURIS_TIERS: Array<{ counts: number[]; reward: Reward; label: string }> = [
  { counts: [3], reward: nkap(40), label: "3 ouverts" },
  { counts: [2, 4], reward: nkap(80), label: "2 ou 4 ouverts" },
  { counts: [1, 5], reward: cauris(5), label: "1 ou 5 ouverts" },
  { counts: [0, 6], reward: cauris(20), label: "Tous pareils" },
];

/* ── Dés du quartier : somme de 2 dés, double = gain ×2 ── */
export function dicePayout(sum: number): number {
  if (sum <= 6) return 25;
  if (sum === 7) return 60;
  if (sum <= 11) return 100;
  return 400;
}

/* ── Plus haut ou plus bas : multiplicateur après k bonnes réponses (k = 1..5) ── */
export const HILO_MULTIPLIERS = [0, 1.2, 1.55, 2.1, 3, 5] as const;
export const HILO_MAX_STEPS = HILO_MULTIPLIERS.length - 1;
export const HILO_RANK_MIN = 3;
export const HILO_RANK_MAX = 10;
export const HILO_STAKE = 100;

/* ── Tire ta carte / Coffres : 3 choix cachés, on en retourne un ── */
export const PICK_REWARDS: Array<WeightedValue<Reward>> = [
  { value: nkap(150), weight: 34 },
  { value: cauris(8), weight: 24 },
  { value: bronze, weight: 16 },
  { value: energyHour, weight: 12 },
  { value: nkap(500), weight: 9 },
  { value: normalBook, weight: 5 },
];

export const CHEST_REWARDS: Array<WeightedValue<Reward>> = [
  { value: nkap(80), weight: 38 },
  { value: nkap(150), weight: 30 },
  { value: cauris(5), weight: 20 },
  { value: bronze, weight: 9 },
  { value: cauris(12), weight: 3 },
];

/* ── Jeux d'adresse : gains plafonnés (le score vient du téléphone) ── */
export const MEMORY_PAIRS = 6;
export const MEMORY_DURATION_MS = 25_000;
export const COINRAIN_DURATION_MS = 10_000;
export const COINRAIN_MAX_COINS = 36;

export function memoryReward(pairsFound: number, timeLeftMs: number): Reward {
  const pairs = Math.max(0, Math.min(MEMORY_PAIRS, Math.floor(pairsFound)));
  const bonus = pairs === MEMORY_PAIRS ? 30 + Math.floor(Math.max(0, Math.min(MEMORY_DURATION_MS, timeLeftMs)) / 1000) * 2 : 0;
  return nkap(Math.min(100, Math.max(10, pairs * 8 + bonus)));
}

export function coinRainReward(coins: number): Reward {
  const caught = Math.max(0, Math.min(COINRAIN_MAX_COINS, Math.floor(coins)));
  return nkap(Math.min(150, Math.max(10, caught * 4)));
}

/* ── Pli éclair : une carte est demandée, tape celle de ta main qui remporte le pli ── */
export const PLI_DURATION_MS = 20_000;
export const PLI_HAND_SIZE = 4;
/** Mauvaise carte : secondes retirées au chrono (côté téléphone). */
export const PLI_PENALTY_MS = 2_000;
/** Lire 4 cartes et choisir la bonne prend au moins ce temps : au-delà, le score est ramené. */
export const PLI_MIN_MS_PER_TRICK = 450;
export const PLI_MAX_TRICKS = 40;

export function pliReward(tricks: number): Reward {
  const won = Math.max(0, Math.min(PLI_MAX_TRICKS, Math.floor(tricks)));
  return nkap(Math.min(100, Math.max(10, won * 5)));
}

/* ── Tam-tam du griot : répète le rythme, qui s'allonge d'un coup à chaque manche ── */
export const TAMTAM_DRUMS = 4;
export const TAMTAM_MAX_LEVEL = 20;
/** Durée minimale d'un coup (écoute + reprise) : borne le niveau atteignable en un temps donné. */
export const TAMTAM_MIN_MS_PER_BEAT = 420;

export function tamtamReward(level: number): Reward {
  const reached = Math.max(0, Math.min(TAMTAM_MAX_LEVEL, Math.floor(level)));
  return nkap(Math.min(100, Math.max(10, reached * 7)));
}

/** Niveau le plus haut atteignable en `elapsedMs` : la manche k fait écouter puis rejouer k coups. */
export function tamtamMaxLevelFor(elapsedMs: number): number {
  let level = 0;
  let needed = 0;
  while (level < TAMTAM_MAX_LEVEL) {
    needed += (level + 1) * TAMTAM_MIN_MS_PER_BEAT;
    if (needed > elapsedMs) break;
    level += 1;
  }
  return level;
}

export const MINI_GAMES: MiniGameDef[] = [
  { id: "wheel", title: "Roue des retrouvailles", tagline: "Tourne la roue : jusqu'au Livre Normal", kind: "instant", tone: "pink", cost: { type: "cauris", amount: WHEEL_SPIN_CAURIS }, freePerDay: 0, maxPerDay: 15, rewards: WHEEL_REWARDS },
  { id: "scratch", title: "Ticket à gratter", tagline: "Gratte 6 cases : 3 pareilles, c'est gagné", kind: "instant", tone: "gold", cost: { type: "ticket", tier: "bronze", amount: 1 }, freePerDay: 1, maxPerDay: 30, rewards: SCRATCH_REWARDS },
  { id: "cauris", title: "Lancer de cauris", tagline: "Lance 6 cauris et lis ta chance", kind: "instant", tone: "teal", cost: { type: "cauris", amount: 3 }, freePerDay: 1, maxPerDay: 30 },
  { id: "dice", title: "Les dés du quartier", tagline: "Deux dés, un double paie double", kind: "instant", tone: "pink", cost: { type: "nkap", amount: 100 }, freePerDay: 1, maxPerDay: 40 },
  { id: "hilo", title: "Plus haut ou plus bas", tagline: "Devine la carte suivante, jusqu'à ×5", kind: "hilo", tone: "cobalt", cost: { type: "nkap", amount: HILO_STAKE }, freePerDay: 0, maxPerDay: 40 },
  { id: "pick", title: "Tire ta carte", tagline: "3 cartes cachées, une seule pour toi", kind: "instant", tone: "gold", cost: { type: "cauris", amount: 10 }, freePerDay: 0, maxPerDay: 20, rewards: PICK_REWARDS },
  { id: "chests", title: "Coffres du marché", tagline: "Choisis ton coffre au marché", kind: "instant", tone: "teal", cost: { type: "cauris", amount: 5 }, freePerDay: 0, maxPerDay: 20, rewards: CHEST_REWARDS },
  { id: "memory", title: "Paires du marché", tagline: "Retrouve les 6 paires en 25 s", kind: "skill", tone: "pink", cost: { type: "free" }, freePerDay: 3, maxPerDay: 3, durationMs: MEMORY_DURATION_MS },
  { id: "coinrain", title: "Pluie de Nkap", tagline: "Attrape les pièces pendant 10 s", kind: "skill", tone: "gold", cost: { type: "free" }, freePerDay: 1, maxPerDay: 1, durationMs: COINRAIN_DURATION_MS },
  { id: "pli", title: "Pli éclair", tagline: "Tape la carte qui gagne le pli, vite !", kind: "skill", tone: "cobalt", cost: { type: "free" }, freePerDay: 2, maxPerDay: 2, durationMs: PLI_DURATION_MS },
  { id: "tamtam", title: "Tam-tam du griot", tagline: "Écoute le rythme et rejoue-le", kind: "skill", tone: "teal", cost: { type: "free" }, freePerDay: 2, maxPerDay: 2 },
];

export const MINI_GAMES_BY_ID: Record<MiniGameId, MiniGameDef> = Object.fromEntries(
  MINI_GAMES.map((game) => [game.id, game]),
) as Record<MiniGameId, MiniGameDef>;

export function isMiniGameId(value: unknown): value is MiniGameId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(MINI_GAMES_BY_ID, value);
}

/** Jeux d'adresse : gratuits, comptés au départ, gain calculé par `skillGameReward`. */
export const SKILL_GAME_IDS: readonly MiniGameId[] = MINI_GAMES.filter((game) => game.kind === "skill").map((game) => game.id);

export function isSkillGameId(value: unknown): value is MiniGameId {
  return isMiniGameId(value) && MINI_GAMES_BY_ID[value].kind === "skill";
}

/* ═══ Compteurs quotidiens (stockés dans economies/{uid}.minigames) ═══ */

export interface MiniGameDailyState {
  day: string | null;
  plays: Partial<Record<MiniGameId, number>>;
}

export function playsToday(state: MiniGameDailyState | undefined, id: MiniGameId, day: string): number {
  if (!state || state.day !== day) return 0;
  return Math.max(0, Number(state.plays?.[id] ?? 0));
}

export function freePlaysLeft(state: MiniGameDailyState | undefined, id: MiniGameId, day: string): number {
  return Math.max(0, MINI_GAMES_BY_ID[id].freePerDay - playsToday(state, id, day));
}

export function playsLeft(state: MiniGameDailyState | undefined, id: MiniGameId, day: string): number {
  return Math.max(0, MINI_GAMES_BY_ID[id].maxPerDay - playsToday(state, id, day));
}

export function recordPlay(state: MiniGameDailyState | undefined, id: MiniGameId, day: string): MiniGameDailyState {
  const base = state && state.day === day ? state.plays : {};
  return { day, plays: { ...base, [id]: playsToday(state, id, day) + 1 } };
}

/** Total des parties gratuites restantes aujourd'hui (badge de la tuile d'accueil). */
export function totalFreePlaysLeft(state: MiniGameDailyState | undefined, day: string): number {
  return MINI_GAMES.reduce((sum, game) => sum + freePlaysLeft(state, game.id, day), 0);
}

/* ═══ Tirages des jeux « instant » : lot + script à animer ═══ */

export type InstantScript =
  | { game: "wheel" }
  | { game: "scratch"; cells: number[]; winning: number; symbols: Reward[] }
  | { game: "cauris"; faces: boolean[] }
  | { game: "dice"; dice: [number, number]; doubled: boolean }
  | { game: "pick" | "chests"; choice: number; items: Reward[] };

export interface InstantOutcome {
  reward: Reward;
  script: InstantScript;
}

type Roll = () => number;

function rewardKey(reward: Reward): string {
  return JSON.stringify(reward);
}

function shuffleWith<T>(items: T[], roll: Roll): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(roll() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function scratchOutcome(roll: Roll): InstantOutcome {
  const symbols = SCRATCH_REWARDS.map((entry) => entry.value);
  const reward = pickWeighted(SCRATCH_REWARDS, roll());
  const winning = symbols.findIndex((symbol) => rewardKey(symbol) === rewardKey(reward));
  // 3 cases gagnantes + 3 « leurres » pris parmi les autres symboles, jamais 3 fois le même.
  const others = shuffleWith(symbols.map((_, i) => i).filter((i) => i !== winning), roll);
  const decoys = [others[0], others[1], roll() < 0.5 ? others[0] : others[2]];
  const cells = shuffleWith([winning, winning, winning, ...decoys], roll);
  return { reward, script: { game: "scratch", cells, winning, symbols } };
}

function caurisOutcome(roll: Roll): InstantOutcome {
  const faces = Array.from({ length: 6 }, () => roll() < 0.5);
  const open = faces.filter(Boolean).length;
  const tier = CAURIS_TIERS.find((entry) => entry.counts.includes(open)) ?? CAURIS_TIERS[0];
  return { reward: tier.reward, script: { game: "cauris", faces } };
}

function diceOutcome(roll: Roll): InstantOutcome {
  const a = 1 + Math.floor(roll() * 6);
  const b = 1 + Math.floor(roll() * 6);
  const doubled = a === b;
  return { reward: nkap(dicePayout(a + b) * (doubled ? 2 : 1)), script: { game: "dice", dice: [a, b], doubled } };
}

function pickOutcome(game: "pick" | "chests", choice: number, roll: Roll): InstantOutcome {
  const table = game === "pick" ? PICK_REWARDS : CHEST_REWARDS;
  const reward = pickWeighted(table, roll());
  // Les deux autres choix montrent « ce que tu aurais pu avoir » : lots différents du tien.
  const decoyPool = shuffleWith(table.map((entry) => entry.value).filter((value) => rewardKey(value) !== rewardKey(reward)), roll);
  const index = Math.max(0, Math.min(2, Math.floor(choice)));
  const items: Reward[] = [];
  let next = 0;
  for (let i = 0; i < 3; i++) items.push(i === index ? reward : decoyPool[next++]);
  return { reward, script: { game, choice: index, items } };
}

export function playInstantGame(id: MiniGameId, roll: Roll, choice = 0): InstantOutcome {
  switch (id) {
    // La roue s'arrête sur la case du lot : le lot suffit comme script.
    case "wheel": return { reward: pickWeighted(WHEEL_REWARDS, roll()), script: { game: "wheel" } };
    case "scratch": return scratchOutcome(roll);
    case "cauris": return caurisOutcome(roll);
    case "dice": return diceOutcome(roll);
    case "pick":
    case "chests": return pickOutcome(id, choice, roll);
    default: throw new Error("NOT_AN_INSTANT_GAME");
  }
}

/* ═══ Plus haut ou plus bas ═══ */

export type HiLoGuess = "higher" | "lower";

/** Gagné si la carte suivante est strictement plus haute (ou plus basse) : une égalité perd. */
export function hiloGuessWins(current: number, next: number, guess: HiLoGuess): boolean {
  return guess === "higher" ? next > current : next < current;
}

export function hiloPayout(stake: number, wins: number): number {
  const k = Math.max(0, Math.min(HILO_MAX_STEPS, Math.floor(wins)));
  return Math.floor(stake * HILO_MULTIPLIERS[k]);
}

/** Chance (en %) que la carte suivante, tirée uniformément de 3 à 10, gagne la devinette. */
export function hiloWinChance(current: number, guess: HiLoGuess): number {
  const favourable = guess === "higher" ? HILO_RANK_MAX - current : current - HILO_RANK_MIN;
  return Math.round((Math.max(0, favourable) / (HILO_RANK_MAX - HILO_RANK_MIN + 1)) * 100);
}

/** Valeur de carte (3..10) à partir d'un nombre dans [0, 1[. */
export function hiloRankFromRoll(value: number): number {
  return HILO_RANK_MIN + Math.floor(Math.max(0, Math.min(0.999999, value)) * (HILO_RANK_MAX - HILO_RANK_MIN + 1));
}

/* ═══ Jeux d'adresse : gain final, contrôlé par le serveur ═══
   Le score vient du téléphone : il est borné par ce qu'un humain peut faire dans
   le temps réellement écoulé côté serveur, puis plafonné par le barème. */

export interface SkillFinish {
  /** Score annoncé (paires, pièces, plis, niveau). */
  score: number;
  /** Paires du marché : temps restant annoncé. */
  timeLeftMs?: number;
  /** Temps écoulé côté serveur depuis le départ de la partie. */
  elapsedMs: number;
}

export function skillGameReward(id: MiniGameId, { score, timeLeftMs = 0, elapsedMs }: SkillFinish): Reward {
  const elapsed = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const safeScore = Math.max(0, Number.isFinite(score) ? Math.floor(score) : 0);
  switch (id) {
    case "memory": {
      // Le temps restant annoncé ne peut pas dépasser le temps réellement écoulé côté serveur.
      const maxTimeLeft = Math.max(0, MEMORY_DURATION_MS - elapsed + 1_500);
      const pairs = Math.min(MEMORY_PAIRS, safeScore);
      // Retrouver 6 paires demande au moins quelques secondes.
      const plausiblePairs = elapsed < 4_000 ? Math.min(pairs, 2) : pairs;
      return memoryReward(plausiblePairs, Math.min(Math.max(0, Number(timeLeftMs) || 0), maxTimeLeft));
    }
    case "coinrain":
      // La manche dure 10 s ; un score envoyé trop tôt est ramené au minimum.
      return coinRainReward(elapsed < COINRAIN_DURATION_MS - 1_500 ? 0 : safeScore);
    case "pli":
      return pliReward(Math.min(safeScore, Math.floor(elapsed / PLI_MIN_MS_PER_TRICK)));
    case "tamtam":
      return tamtamReward(Math.min(safeScore, tamtamMaxLevelFor(elapsed)));
    default:
      throw new Error("NOT_A_SKILL_GAME");
  }
}

/* ═══ Pli éclair : distribution d'une manche ═══
   Règle du Njambo : seule une carte de la couleur demandée, plus forte, prend le
   pli. La main contient toujours exactement UNE telle carte ; les autres sont des
   pièges (même couleur mais plus faible, ou plus forte mais d'une autre couleur). */

export interface PliCard {
  /** Indice de couleur (0..3, ordre de GAME_CONFIG.suits). */
  suit: number;
  /** Valeur 3..10. */
  value: number;
}

export interface PliRound {
  led: PliCard;
  hand: PliCard[];
  /** Indice, dans `hand`, de la seule carte qui remporte le pli. */
  winner: number;
}

const PLI_SUITS = 4;
const PLI_MIN = 3;
const PLI_MAX = 10;

/** Vrai si `card` remporte le pli ouvert par `led`. */
export function pliWins(led: PliCard, card: PliCard): boolean {
  return card.suit === led.suit && card.value > led.value;
}

export function pliRound(roll: Roll = Math.random): PliRound {
  const int = (min: number, max: number) => min + Math.floor(roll() * (max - min + 1));
  const led: PliCard = { suit: int(0, PLI_SUITS - 1), value: int(PLI_MIN, PLI_MAX - 1) };
  const taken = new Set<string>([`${led.suit}:${led.value}`]);
  const take = (card: PliCard) => { taken.add(`${card.suit}:${card.value}`); return card; };
  const free = (card: PliCard) => !taken.has(`${card.suit}:${card.value}`);
  const hand: PliCard[] = [take({ suit: led.suit, value: int(led.value + 1, PLI_MAX) })];
  // Piège n° 1 (souvent) : même couleur, mais trop faible.
  if (led.value > PLI_MIN && roll() < 0.65) hand.push(take({ suit: led.suit, value: int(PLI_MIN, led.value - 1) }));
  // Les autres : d'autres couleurs, souvent plus fortes que la carte demandée pour tromper l'œil.
  for (let attempt = 0; hand.length < PLI_HAND_SIZE; attempt++) {
    const offset = 1 + Math.floor(roll() * (PLI_SUITS - 1));
    const suit = (led.suit + offset) % PLI_SUITS;
    let card: PliCard = { suit, value: roll() < 0.6 ? int(led.value + 1, PLI_MAX) : int(PLI_MIN, PLI_MAX) };
    // Tirage malchanceux à répétition : on prend la première carte libre de cette couleur.
    if (!free(card) && attempt > 12) {
      for (let value = PLI_MAX; value >= PLI_MIN && !free(card); value--) card = { suit, value };
    }
    if (free(card)) hand.push(take(card));
  }
  const order = shuffleWith(hand.map((_, i) => i), roll);
  const shuffled = order.map((i) => hand[i]);
  return { led, hand: shuffled, winner: order.indexOf(0) };
}

/* ═══ Probabilités affichées (« Lots & chances ») ═══ */

export function miniGameOdds(id: MiniGameId): Array<{ label: string; weight: number }> {
  const label = (reward: Reward) =>
    reward.type === "nkap" ? `${reward.amount} Nkap`
      : reward.type === "cauris" ? `${reward.amount} cauris`
      : reward.type === "ticket" ? "Ticket Bronze"
      : reward.type === "energy_pass" ? "Pass Énergie 1 h"
      : reward.type === "booster_book" ? "Livre Normal"
      : "Lot";
  if (id === "cauris") {
    const binom = [1, 6, 15, 20, 15, 6, 1];
    return CAURIS_TIERS.map((tier) => ({ label: `${tier.label} · ${label(tier.reward)}`, weight: tier.counts.reduce((sum, c) => sum + binom[c], 0) }));
  }
  if (id === "dice") {
    return [
      { label: "Somme 2 à 6 · 25 Nkap", weight: 15 },
      { label: "Somme 7 · 60 Nkap", weight: 6 },
      { label: "Somme 8 à 11 · 100 Nkap", weight: 14 },
      { label: "Double 6 · 800 Nkap", weight: 1 },
      { label: "Tout double paie ×2 (dont 6 + 6)", weight: 0 },
    ];
  }
  if (id === "hilo") {
    return HILO_MULTIPLIERS.slice(1).map((m, i) => ({ label: `${i + 1} bonne${i ? "s" : ""} réponse${i ? "s" : ""} · ×${m}`, weight: 0 }));
  }
  if (id === "memory") {
    return [
      { label: "Chaque paire trouvée · 8 Nkap", weight: 0 },
      { label: "Les 6 paires : +30 Nkap et 2 Nkap par seconde restante", weight: 0 },
      { label: "Gain de 10 à 100 Nkap", weight: 0 },
    ];
  }
  if (id === "coinrain") {
    return [
      { label: "Chaque pièce attrapée · 4 Nkap", weight: 0 },
      { label: `${COINRAIN_MAX_COINS} pièces tombent en 10 s`, weight: 0 },
      { label: "Gain de 10 à 144 Nkap", weight: 0 },
    ];
  }
  if (id === "pli") {
    return [
      { label: "Chaque pli gagné · 5 Nkap", weight: 0 },
      { label: `Mauvaise carte : ${PLI_PENALTY_MS / 1000} s de moins au chrono`, weight: 0 },
      { label: "Gain de 10 à 100 Nkap", weight: 0 },
    ];
  }
  if (id === "tamtam") {
    return [
      { label: "Chaque rythme rejoué · 7 Nkap", weight: 0 },
      { label: "Un coup de travers termine la partie", weight: 0 },
      { label: "Gain de 10 à 100 Nkap", weight: 0 },
    ];
  }
  const table = MINI_GAMES_BY_ID[id].rewards;
  return table ? table.map((entry) => ({ label: label(entry.value), weight: entry.weight })) : [];
}
