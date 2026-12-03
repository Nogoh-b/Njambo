/* ═══════════════ Types partagés du jeu Njambo ═══════════════ */

// Import type-only (aucun cycle à l'exécution) : le modèle de script générique
// des cartes pouvoir vit dans engine/power/types.ts.
import type { PlayerCosmetics } from "../domain";
import type { Reward } from "../domain/catalog";
import type { PowerBorderId, PowerBorderParticlesMode } from "../domain/powerBorders";
import type {
  PowerChoices,
  PowerFxPreset,
  PowerFxTone,
  PowerResolved,
  PowerScriptTag,
} from "../engine/power/types";


export interface Card {
  rank: string;
  value: number;
  suit: string;
  color: string;
  id: string;
  effectiveValue?: number;
  effectiveSuit?: string;
  powerTag?: PowerCardId;
}

/** Carte déposée sur le tapis : carte + métadonnées de positionnement aléatoire. */
export interface DepositedCard extends Card {
  dropRot?: number;
  dx?: number;
  dy?: number;
}

export interface Player {
  name: string;
  emoji: string;
  isYou: boolean;
  balance: number;
  hand: Card[];
  deposit: DepositedCard[];
  /** Cartes pouvoir équipées pour cette partie */
  equippedPowers?: PowerCardId[];
  /** Nombre public de cartes pouvoir équipées par un adversaire (en ligne / IA serveur). */
  equippedPowerCount?: number;
  /** Pouvoirs tirés pour la manche en cours. */
  temporaryPowers?: PowerCardId[];
  /** État d'activation des cartes pouvoir en jeu */
  powerActivations?: PowerCardActivation[];
  /** Cosmétiques équipés (phase 5) : cadre, badge, titre, dos de carte. */
  cosmetics?: PlayerCosmetics;
}

export interface TrickPlay {
  playerIdx: number;
  card: Card;
}

export type Screen = "menu" | "setup" | "table";
export type SceneName =
  | "menu" | "setup" | "table" | "result"
  | "bot_setup" | "online_setup" | "friends_invite" | "lobby"
  | "profile" | "leaderboard" | "friends" | "options" | "history"
  | "players" | "friend_requests" | "notifications" | "messages" | "chat" | "public_profile"
  | "power_shop" | "power_collection"
  | "play" | "events" | "event_detail" | "season" | "shop" | "wallet" | "admin"
  | "minigames"
  | "rules";
export type Phase = "idle" | "dealing" | "turns" | "trickEnd" | "result";
export type BotDifficulty = "easy" | "normal" | "hard";
export type Panel = "leaderboard" | "friends" | "options" | "rules" | null;
export type GameMode = "online" | "friends" | "bot" | "event";

export type InstantReason = "flush" | "under21" | "exact21";
export type ResultType = "instant" | "lastTrick";

export interface Suit {
  s: string;
  color: string;
}

export interface Profile {
  name: string;
  emoji: string;
  balance: number;
  /** Monnaie premium (cauris) pour acheter des cartes pouvoir */
  cauris?: number;
  /** Inventaire des cartes pouvoir (cardId → quantité) */
  powerInventory?: PowerCardInventory;
  /** Cartes pouvoir équipées pour la prochaine partie (limite définie en régie). */
  equippedPowers?: PowerCardId[];
}

/* ───── Cartes Pouvoir ───── */

/** Identifiant de carte pouvoir. Les cartes sont désormais un catalogue
 *  dynamique (base de données, éditable dans l'admin) : n'importe quel
 *  identifiant a-z0-9_ est possible. Voir config/powers/registry.ts. */
export type PowerCardId = string;

/** Palier de livre (booster) dans lequel une carte peut tomber. */
export type PowerBoosterTier = "village" | "notable" | "chef" | "ancetre";

export type PowerCategory = "offensive" | "defense" | "score" | "tactical" | "perturbation" | "economy";
export type PowerRarity = "common" | "rare" | "epic" | "legendary";
export type PowerTargetMode = "none" | "self" | "opponent";

/**
 * Taxonomie des ÉLÉMENTS ANIMÉS qu'une carte pouvoir influence — MÉTADONNÉE
 * descriptive (boutique, filtres) uniquement. Le comportement réel (logique
 * ET animations) est désormais porté par le PowerScript de chaque carte
 * (config/powers/<id>.ts), interprété par engine/power (mutations) et
 * PowerFxOrchestrator (cues d'animation). Plus aucun code runtime ne lit ces
 * tags.
 *
 * Axes couverts (main ↔ dépôt ↔ pioche, cible précise ou non, timer, pot,
 * blocage futur, économie de fin de manche) :
 *
 *  - hand_self_mutate    : une carte de TA main est remplacée (par la pioche).
 *  - hand_self_recommend : une carte de TA main est mise en évidence (suggestion).
 *  - hand_self_boost     : ta PROCHAINE carte jouée sera transformée (valeur/couleur)
 *                          — se voit sur le DÉPÔT une fois jouée (badge « boosté »).
 *  - hand_target_reveal  : révèle la main d'un adversaire PRÉCIS (overlay).
 *  - hand_target_restrict: force un adversaire PRÉCIS à jouer une carte précise
 *                          (sa plus faible légale) à son prochain tour.
 *  - deposit_from_hand   : (RÉSERVÉ, aucune carte encore) une carte de main part
 *                          directement au dépôt sans passer par le tour normal.
 *  - hand_from_deposit   : (RÉSERVÉ, aucune carte encore) une carte du dépôt
 *                          revient dans une main — ex. futures cartes de rappel.
 *  - hand_swap_players   : (RÉSERVÉ, aucune carte encore) échange de cartes
 *                          ENTRE deux joueurs (pas via la pioche).
 *  - timer_self          : modifie TON timer.
 *  - timer_target        : modifie le timer d'un adversaire PRÉCIS.
 *  - timer_all_opponents : modifie le timer de TOUS les adversaires.
 *  - pot_bonus           : bonus/multiplicateur au pot (visible à la résolution du pli).
 *  - future_block        : intercepte la PROCHAINE activation ciblée/révélation
 *                          contre toi (bouclier, masque).
 *  - result_economy      : affecte le règlement de fin de manche (remboursement,
 *                          pénalité annulée) — visible sur l'écran de résultat.
 */
export type PowerAnimTag =
  | "hand_self_mutate"
  | "hand_self_recommend"
  | "hand_self_boost"
  | "hand_target_reveal"
  | "hand_target_restrict"
  | "deposit_from_hand"
  | "hand_from_deposit"
  | "hand_swap_players"
  | "timer_self"
  | "timer_target"
  | "timer_all_opponents"
  | "pot_bonus"
  | "future_block"
  | "result_economy";

export interface PowerCardDef {
  id: PowerCardId;
  name: string;
  category: PowerCategory;
  /** Nom de l'icône dans NjamboIcon */
  icon: string;
  tone: "gold" | "teal" | "pink" | "cobalt";
  rarity: PowerRarity;
  targetMode: PowerTargetMode;
  art: string;
  activationTitle: string;
  activationText: string;
  /** Texte d'activation montré aux AUTRES joueurs ({activator} = nom du lanceur). Absent : `activationText` pour tous. */
  activationTextOthers?: string;
  description: string;
  /** Coût d'achat en cauris */
  costCauris: number;
  /** Coût d'achat alternatif en NKAP */
  costNkap: number;
  /** Éléments animés influencés — voir PowerAnimTag pour la taxonomie complète. */
  animTags: PowerAnimTag[];
  /* ── Catalogue dynamique (cartes de pouvoir pilotées par l'admin) ── */
  /** Palier de livre où la carte peut tomber (absent = dérivé de la rareté). */
  boosterTier?: PowerBoosterTier;
  /** Vendue en boutique (défaut : oui). */
  inShop?: boolean;
  /** Peut tomber dans les livres (défaut : oui). */
  inBoosters?: boolean;
  /** Retirée de la boutique et des livres ; ses possesseurs peuvent encore la jouer. */
  archived?: boolean;
  /** Interrupteur d'urgence : activation refusée pour tous. */
  disabled?: boolean;
  /** Son d'activation : « preset:<nom> » (synthèse) ou URL d'un son uploadé ; volume 0-1. Absent = son par défaut. */
  sound?: { ref: string; volume?: number };
  /** Bordure visuelle propre à cette carte (surcharge le réglage global des bordures). */
  border?: PowerBorderId;
  /** Intensité / coupure des particules propre à cette carte (`off` pour désactiver sur cette carte). */
  borderParticles?: PowerBorderParticlesMode;
  /** Animation V2 (zones intelligentes) : identifiant du modèle qui anime les vols de cartes de la carte
   *  (cues « flyCards » des étapes sans chorégraphie). Absent ou inconnu = vols habituels. */
  animV2?: string;
  /** Traductions futures (non éditées pour l'instant). */
  translations?: Partial<Record<"en" | "dua", Partial<Pick<PowerCardDef, "name" | "description" | "activationTitle" | "activationText">>>>;
}

/** Carte pouvoir possédée par un joueur (cardId → quantité) */
export interface PowerCardInventory {
  [cardId: string]: number;
}

/** Cartes pouvoir équipées pour une partie (max 3) */
export type EquippedPowers = PowerCardId[];

/** Effet de pouvoir actif pendant une partie */
export interface ActivePowerEffect {
  cardId: PowerCardId;
  /** playerIdx (UI) de l'activateur */
  activatedBy: number;
  /** Pli concerné par l'effet */
  scopeTrickNo: number;
  targetIdx?: number;
  scoreMultiplier?: number;
  potBonus?: number;
  conditionalPotBonus?: boolean;
  /** Bonus de pot gardé jusqu'à la fin de la manche : compté seulement si l'activateur gagne le dernier pli (rafle le pot). */
  untilRoundEnd?: boolean;
  refundOnLoss?: number;
  shield?: boolean;
  preventDoublePenalty?: boolean;
  cancelReveal?: boolean;
  valueBonus?: number;
  suitOverride?: boolean;
  /** Tags de script interceptés par cet effet (moteur générique). Les champs
   *  legacy `shield`/`cancelReveal` restent renseignés pour compatibilité. */
  blocks?: PowerScriptTag[];
  /** Miroir du Marabout : l'attaque interceptée est renvoyée à son lanceur quand elle s'y prête. */
  reflect?: boolean;
  /** Silence du Sorcier : annule le prochain pouvoir joué par un autre joueur. */
  counterNext?: boolean;
}

/** Activation d'une carte pouvoir en cours de partie */
export interface PowerCardActivation {
  cardId: PowerCardId;
  /** UID du joueur qui active */
  activatedByUid: string;
  /** UID du joueur ciblé (ex: Œil du Sorcier) */
  targetUid?: string;
  /** Pli au moment de l'activation */
  trickNo: number;
  /** La carte a-t-elle été consommée ? */
  used: boolean;
  /** Identifiant anti-replay (crypto UUID) */
  playId: string;
  blockedByCardId?: PowerCardId;
  /** Propriétaire de la protection qui a contré la carte, quand ce n'est pas la cible (Silence du Sorcier). */
  blockedByUid?: string;
  /** Contrée par un Silence du Sorcier (et non par une protection de la cible). */
  counteredByCardId?: PowerCardId;
  /** Renvoyée par un Miroir du Marabout : `resolved` décrit alors l'effet subi par le lanceur. */
  reflectedByCardId?: PowerCardId;
  /** Écho du Tam-tam : la carte rejouée (son script anime l'activation). */
  echoOfCardId?: PowerCardId;
  /** Révélation trompée par un masque (Masque du Bluffeur) : l'attaquant a vu une fausse main. Jamais envoyé à
   *  l'attaquant lui-même ; la cible et les autres l'apprennent. */
  bluffedByCardId?: PowerCardId;
  consumedCardIds?: PowerCardId[];
  /** Main révélée de la cible (Œil du Sorcier) — attachée LOCALEMENT à
   *  l'activateur uniquement (jamais écrite au doc partagé). */
  revealedHand?: Card[];
  /** Mains révélées par siège moteur (révélation de plusieurs joueurs, Ngam) — même règle que `revealedHand`. */
  revealedHandsBySeat?: Record<string, Card[]>;
  /** Résultat résolu par le moteur générique (engine/power) — permet à tous
   *  les clients d'animer sans recalculer. Optionnel → rétrocompatible. */
  resolved?: PowerResolved;
  /** Choix de cartes faits par l'activateur (étapes interactives du script). */
  choices?: PowerChoices;
  /** Version du format script (absent = format legacy). */
  scriptVersion?: 1;
}

export interface LeaderEntry {
  name: string;
  pts: number;
  emoji: string;
  you?: boolean;
}

export interface FriendEntry {
  name: string;
  emoji: string;
  online: boolean;
}

export interface PlayerStats {
  played: number;
  won: number;
  bestWin: number;
}

export interface OnlinePlayerProfile {
  uid: string;
  name: string;
  emoji: string;
  balance: number;
  crowns?: number;
  online: boolean;
  lastSeen: number;
  stats: PlayerStats;
  /** Timestamp (ms) de la dernière réclamation du bonus quotidien */
  lastBonusAt?: number;
}

export type PublicPlayerProfile = OnlinePlayerProfile;

export interface SocialUserLite {
  uid: string;
  name: string;
  emoji: string;
}

export interface SocialTarget {
  playerUid?: string;
  conversationId?: string;
  peerUid?: string;
  peerName?: string;
  peerEmoji?: string;
}

export interface SocialFriendEntry extends SocialUserLite {
  online: boolean;
  lastSeen: number;
  createdAt: number;
}

export interface FriendRequest {
  id: string;
  fromUid: string;
  fromName: string;
  fromEmoji: string;
  toUid: string;
  toName: string;
  toEmoji: string;
  status: "pending" | "accepted" | "rejected" | "cancelled";
  createdAt: number;
  updatedAt: number;
}

export interface NotificationEntry {
  id: string;
  type: "friend_request" | "friend_accept" | "room_invite" | "message" | "event";
  actorUid: string;
  actorName: string;
  actorEmoji: string;
  title: string;
  body: string;
  read: boolean;
  roomId?: string;
  conversationId?: string;
  /** Notification d'événement (fin, classement) : ouvre son détail. */
  eventId?: string;
  createdAt: number;
}

export interface ConversationEntry {
  id: string;
  participants: string[];
  participantMeta: Record<string, { name: string; emoji: string }>;
  lastMessage: string;
  lastMessageAt: number;
  unreadBy?: Record<string, boolean>;
}

export interface ChatMessage {
  id: string;
  fromUid: string;
  text: string;
  createdAt: number;
}

export interface MatchHistoryEntry {
  id: string;
  mode: GameMode;
  stake: number;
  gain: number;
  won: boolean;
  winnerName: string;
  playersCount: number;
  resultType: ResultType;
  doubles: boolean;
  roomId?: string;
  eventTitle?: string;
  stageTitle?: string;
  eventWonPrize?: boolean;
  eventGrandPrize?: boolean;
  eventRewards?: Reward[];
  createdAt: number;
}

/** Carte en vol (main → dépôt). */
export interface Flight {
  key: string;
  card: Card;
  from: DOMRect;
  to: DOMRect;
  w: number;
  angle: number;
  dropRot: number;
  isYou: boolean;
  /** Face visible pendant le vol (défaut : isYou). Permet les vols génériques
   *  des pouvoirs (pioche→main révélée, main→pioche cachée…). */
  faceUp?: boolean;
  /** Habillage mystique du vol, sans influence sur la logique de jeu. */
  fxPreset?: PowerFxPreset;
  fxTone?: PowerFxTone;
  /** Durée du vol (ms). Défaut : anim.dropFlight (carte posée). */
  durationMs?: number;
  /** Callback appelé sur l'image exacte de fin d'animation WAAPI (relais sans décalage setTimeout). */
  onFinished?: () => void;
}

/* ───── Résultat de partie (union discriminée par `type`) ───── */

export interface InstantWinCore {
  type: "instant";
  winnerIdx: number;
  reason: InstantReason;
  total: number;
  doubles: boolean;
}

export interface LastTrickWinCore {
  type: "lastTrick";
  winnerIdx: number;
  doubles: boolean;
  lastCard: Card;
}

/** Infos brutes produites par le moteur / resolveWin. */
export type WinInfo = InstantWinCore | LastTrickWinCore;

/** Mouvement de compte d'un joueur sur la manche, tel qu'affiché à l'écran de
 *  résultat. Le lien avec `Result.players` se fait par `playerIdx` (siège
 *  local) et non par uid : l'entraînement local n'en a pas. */
export interface ResultSettlementEntry {
  playerIdx: number;
  /** Identifiant du joueur, requis pour les actions sociales (ajout en ami).
   *  Absent en entraînement local, qui n'a pas de comptes. */
  uid?: string;
  /** Un bot n'est pas ajoutable : l'UI masque l'action correspondante. */
  bot?: boolean;
  /** Mise engagée dans le pot par ce joueur (0 s'il n'a pas contribué). */
  contributed: number;
  /** Solde net de la manche : part du pot moins la mise, remboursements inclus. */
  nkapDelta: number;
  /** Mise double payée (dernier pli gagné avec un 3), comprise dans nkapDelta. */
  doublePenalty?: number;
  /** Mise double évitée grâce au Totem des Ancêtres. */
  doubleBlocked?: boolean;
  /** Vainqueur : total des mises doubles reçues, compris dans nkapDelta. */
  doubleGain?: number;
  /** Renseignés uniquement en match classé — absents en mode bot et amis,
   *  où les couronnes ne bougent pas. Leur présence pilote l'affichage. */
  crownsBefore?: number;
  crownsDelta?: number;
}

/** Bilan d'événement d'un joueur à l'issue d'une manche d'événement (calculé côté serveur). */
export interface MatchEventOutcome {
  eventId: string;
  eventTitle: string;
  runId: string;
  mode: "pve" | "pvp";
  won: boolean;
  kind: "advance" | "completed" | "life_lost" | "eliminated";
  stageIndex: number;
  stageOrder: number;
  stageTitle: string;
  totalStages: number;
  losses: number;
  allowedLosses: number;
  /** Récompenses effectivement créditées au joueur sur cette manche (vide si défaite ou déjà réclamées). */
  rewards: Reward[];
  /** Récompenses prévues sur cette table (montre le prix manqué en cas de défaite). */
  stageRewards: Reward[];
  /** Grand Prix final remporté sur cette manche. */
  grandPrizeWon: boolean;
  /** Parcours parfait (0 vie perdue, 0 rachat). */
  perfect?: boolean;
  /** Points de classement gagnés sur cette manche (si classement actif). */
  pointsGained?: number;
  /** Points de saison gagnés sur cette manche. */
  seasonPoints?: number;
}

/** Résultat complet exposé à l'UI (gagnant + gain + infos de la victoire). */
export type Result = (InstantWinCore | LastTrickWinCore) & {
  series?: { total: number; scores: number[] };
  winner: Player;
  gain: number;
  playersCount: number;
  /** Remboursement crédité au joueur local s'il perd avec Cauris Chanceux (F). */
  refund?: number;
  /** Tous les joueurs de la manche, dans l'ordre des sièges locaux. */
  players?: Player[];
  /** Règlement par joueur, aligné sur `players` via `playerIdx`. */
  settlement?: ResultSettlementEntry[];
  /** Bilan et récompenses d'événement pour le joueur local (mode événement). */
  eventOutcome?: MatchEventOutcome;
};

/* ───── Config du jeu (règles, vitesses d'animation) ───── */

/* ───── En ligne (Firebase — architecture préparatoire) ───── */

export interface AuthUser {
  uid: string;
  name: string;
  emoji: string;
  email?: string;
  phoneNumber?: string;
  ageBand?: "unknown" | "13_17" | "18_plus";
  isAnonymous?: boolean;
}

/** Joueur dans une salle (Firestore rooms/{roomId}) */
export interface RoomPlayer {
  uid: string;
  name: string;
  emoji: string;
  ready: boolean;
  balance: number;
  joinedAt: number;
}

/** Document salle Firestore rooms/{roomId} */
export interface RoomDoc {
  id: string;
  code: string;
  hostId: string;
  stake: number;
  status: "waiting" | "playing";
  roomType?: "online" | "friends";
  maxPlayers: number;
  players: RoomPlayer[];
  playerUids?: string[];
  createdAt: number;
}

/** Document de tour Firestore rooms/{roomId}/game/{roundId} */
export interface GameDoc {
  roomId: string;
  roundId: string;
  phase: Phase;
  leaderIdx: number;
  turnIdx: number;
  trickNo: number;
  pot: number;
  balances?: Record<string, number>;
  playerMeta?: Record<string, { name: string; emoji: string }>;
  trickPlays: TrickPlay[];
  players: string[]; // uids dans l'ordre du jeu
  hands: Record<string, Card[]>; // uid → main (deprecated: use hands_private subcollection)
  deck?: Card[];
  deposits: Record<string, DepositedCard[]>;
  result: Result | null;
  dominantIdx?: number | null;
  pendingPlay?: {
    playerIdx: number;
    cardIdx: number;
    uid: string;
    playId: string;
    createdAt: number;
  } | null;
  lastPlay?: {
    playerIdx: number;
    cardIdx: number;
    card: Card;
    playId: string;
  } | null;
  rematch?: {
    readyUids: string[];
    deadlineAt: number;
    requestedAt: number;
  } | null;
  instantWinChecked: boolean;
  updatedAt: unknown; // number or serverTimestamp()
  startedAt: unknown; // number or serverTimestamp()
  /** UID du joueur actuellement autorisé à agir comme hôte (rotation) */
  currentGameHost?: string;
  /** Cartes pouvoir équipées par joueur (uid → max 3 cartes) */
  equippedPowers?: Record<string, PowerCardId[]>;
  /** Activations de pouvoir en cours de partie */
  powerActivations?: PowerCardActivation[];
  /** Activation de pouvoir en attente de validation par l'hôte */
  pendingPowerActivation?: {
    cardId: PowerCardId;
    activatedByUid: string;
    targetUid?: string;
    equippedPowersSnapshot?: PowerCardId[];
    trickNo: number;
    playId: string;
    createdAt: number;
    /** Choix de cartes de l'activateur (étapes interactives) — validés par l'hôte. */
    choices?: PowerChoices;
  } | null;
  /** Dernière activation confirmée (anti-replay) */
  lastPowerActivation?: {
    cardId: PowerCardId;
    activatedByUid: string;
    playId: string;
  } | null;
  /** Budget de secondes au démarrage du tour courant (peut être réduit par le
   *  Cri du Chef). Le timer client se cale dessus au lieu de `cfg.turnSeconds`. */
  turnStartSeconds?: number;
}

/** Événement réseau léger, persistant assez longtemps pour ne pas être
 *  coalescé avec la confirmation du document autoritaire `game/current`. */
export interface PlayEventDoc {
  kind: "play";
  roomId: string;
  roundId: string;
  trickNo: number;
  playId: string;
  uid: string;
  playerIdx: number;
  cardIdx: number;
  cardId: string;
  createdAt: unknown; // serverTimestamp()
}

/** Document de mise à jour de solde (settlement via balance_updates subcollection) */
export interface BalanceUpdateDoc {
  uid: string;
  oldBalance: number;
  newBalance: number;
  gain: number;
  roomId: string;
  roundId: string;
  createdAt: number;
}

/** Document de demande de prise de contrôle d'hôte */
export interface TakeoverRequestDoc {
  uid: string;
  roomId: string;
  timestamp: number;
  agreedBy: string[]; // uids des joueurs qui ont accepté
}

export type TurnDirection = 1 | -1;

/** État synchronisé du jeu (consommé par TableScreen) */
export interface GameState {
  turnDirection?: TurnDirection;
  turnStartSeconds?: number;
  /** Rythme de la donne de cette partie (copié dans ses règles au départ) ; absent = celui de la config. */
  dealTiming?: { perCardMs: number; flightMs: number; shuffleMs?: number; rotateMs?: number };
  /** Pas de limite de temps par tour dans cette partie (table contre l'IA réglée ainsi au départ). */
  unlimitedTurns?: boolean;
  series?: { round: number; total: number; scores: number[]; lastWinnerName?: string };
  phase: Phase;
  trickNo: number;
  trickPlays: TrickPlay[];
  leaderIdx: number;
  turnIdx: number;
  pot: number;
  dominantIdx: number | null;
  banner: string;
  players: Player[];
  /** Effets de pouvoir actifs sur le pli courant */
  activePowerEffects?: ActivePowerEffect[];
  /** Révélation temporaire de main (Œil du Sorcier) : playerIdx → Cartes révélées */
  revealedHands?: Record<number, Card[]>;
}

/** Interface du sync adapter (bot ou en ligne) */
export interface GameSyncActions {
  /** Démarrer la partie */
  start: () => void;
  /** Lancer la manche suivante */
  nextRound: () => void;
  /** Envoyer une action (le TableScreen appelle ça) */
  playCard: (cardIdx: number) => void;
  /** Activer une carte pouvoir (cardId + cible optionnelle + choix de cartes
   *  pour les étapes interactives du script — clic générique). */
  usePowerCard: (cardId: PowerCardId, targetIdx?: number, choices?: PowerChoices) => void;
  /** Abandonner le match en cours et attendre la confirmation serveur. */
  abandon?: () => Promise<void>;
  /** Nettoyer les ressources */
  destroy: () => void;
  /** Animations actives ? Cadence la pause après une activation de pouvoir. */
  setMotionEnabled?: (enabled: boolean) => void;

  /** Événements entrants — retourne une fonction de désabonnement */
  onStateUpdate: (cb: (state: GameState) => void) => () => void;
  onPlayCard: (cb: (play: { playerIdx: number; cardIdx: number; card: Card; playId?: string }) => void) => () => void;
  onTrickEnd: (cb: (winnerIdx: number) => void) => () => void;
  onRoundEnd: (cb: (result: Result) => void) => () => void;
  onTimerTick: (cb: (seconds: number) => void) => () => void;
  /** Santé du transport. Le moteur local reste toujours `live`. */
  onSyncStatus: (cb: (status: SyncStatus) => void) => () => void;
  /** Événement : une carte pouvoir a été activée */
  onPowerActivated: (cb: (activation: PowerCardActivation) => void) => () => void;
}

export type SyncStatusState = "connecting" | "live" | "slow" | "offline" | "error";

export interface SyncStatus {
  state: SyncStatusState;
  updatedAt: number;
  message?: string;
  latencyMs?: number;
  playId?: string;
}

export interface GameConfig {
  maxEquippedPowers: number;
  /** Rythme de la donne réglé dans l'admin (repris dans `anim.dealShuffle` / `dealRotate` / `dealPerCard` / `dealFlight`). */
  dealShuffleMs: number;
  dealShufflePacketsMs: number;
  dealRotateMs: number;
  dealPerCardMs: number;
  dealFlightMs: number;
  /** Tables contre l'IA sans limite de temps par tour (admin, Règles des parties). */
  unlimitedTurnsBot: boolean;
  /** Taille des cartes adverses en % de la main du joueur (admin, Règles des parties). */
  opponentCardScale: number;
  /** Taille des cartes du joueur en % de l'échelle de base (admin, Règles des parties). */
  playerCardScale: number;
  /** Durée d'affichage du bandeau d'annonce d'une carte pouvoir (ms, admin). */
  powerAnnouncementMs: number;
  /** Délai minimal de réflexion de l'IA avant toute action (pouvoir ou carte, ms, admin). */
  botThinkDelayMs: number;
  /** Durée d'affichage des cartes révélées sur la table (Œil du Sorcier, Oracle… en ms, admin). */
  revealDurationMs: number;
  matchesByMode: import("../domain/gameplayConfig").GameplayConfig["matchesByMode"];
  ranks: { min: number; max: number };
  suits: Suit[];
  cardsPerPlayer: number;
  turnSeconds: number;
  startingBalance: number;
  stakes: number[];
  instantWin: {
    enabled: boolean;
    sumBelow: number;
    sumExactDoubles: number;
    flushWins: boolean;
    flushDoubles: boolean;
  };
  lastCardThreeDoubles: boolean;
  winnerPlaysLastNextRound: boolean;
  firstLeaderIndex: number;
  anim: {
    navigation: number;
    roundIntro: number;
    /** Animation de mélange du paquet au centre du plateau avant la distribution (ms). */
    dealShuffle: number;
    /** Part du mélange jouée en paquets après la queue d'aronde (ms, visuel local). */
    dealShufflePackets: number;
    /** Rotation animée de la pioche vers chaque joueur servi pendant la distribution (ms). */
    dealRotate: number;
    dealPerCard: number;
    dealFlight: number;
    dropFlight: number;
    /** Vol d'une carte déplacée par un pouvoir (ms), plus lent qu'une carte posée. */
    powerFlight: number;
    trickPause: number;
    moment: number;
    powerMax: number;
    /** Beat de « pose » après l'atterrissage d'une carte, avant l'annonce (ms) */
    landSettle: number;
    /** Pause après un pouvoir quand les animations sont coupées (ms). Avec animations : durée du script (engine/power/animBudget). */
    powerBeat: number;
    /** Replay serveur : « réflexion » simulée avant un coup adverse (ms). */
    replayBotThinkMin: number;
    replayBotThinkMax: number;
    /** Pause après l'atterrissage de la carte d'une IA (ms). */
    botAfterPlay: number;
  };
  economy: {
    /** Montant du bonus quotidien (F) */
    dailyBonus: number;
    /** Délai avant nouvelle réclamation (heures) */
    bonusCooldownH: number;
    /** Plancher anti-faillite : solde minimal garanti pour rejouer */
    brokeFloor: number;
  };
}
