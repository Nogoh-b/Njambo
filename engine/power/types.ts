/**
 * ═══════════════ Modèle déclaratif des cartes pouvoir ═══════════════
 *
 * Une carte pouvoir = un module `config/powers/<id>.ts` exportant un
 * `PowerModule` : sa définition boutique (`PowerCardDef`) + son `PowerScript`.
 * Le script est de la DONNÉE pure, interprétée par deux runtimes communs :
 *
 *  - engine/power/interpret.ts + apply.ts : mutations d'état (côté syncs,
 *    local et host Firestore) ;
 *  - components/power/PowerFxOrchestrator : séquence d'animation (chaque client).
 *
 * Ajouter une carte demain = créer son module + 1 littéral `PowerCardId`
 * + 1 ligne dans `config/powers/index.ts`. Zéro modification du moteur,
 * des syncs ou de TableScreen.
 *
 * Le schéma d'une activation suit toujours les 5 étapes :
 *  1. ciblage (`TargetSpec`) — 1 joueur, plusieurs, tous, au hasard, ou aucun ;
 *  2. mouvement de cartes (`moveCards` = vrai déplacement / `revealHand`,
 *     `highlightCard` = affichage seul) ;
 *  3. blocage de cartes d'un joueur (`restrictNextPlay`) ;
 *  4. timer gelé / temps ajouté ou retiré (`timerFreeze`, `timerDelta`) ;
 *  5. boost virtuel d'une carte (`boostNextCard`).
 */

import type { ComponentType } from "react";
import type { Card, GameState, PowerCardDef, PowerCardId, PowerRarity, TurnDirection } from "../../types/game";
import type { Choreography } from "./choreography";

/**
 * Référence de joueur ABSTRAITE — résolue en « seat » (index dans l'ordre du
 * jeu) au moment de l'activation. Les syncs convertissent seat↔idx (local)
 * et seat↔uid (Firestore) ; le script n'en sait rien.
 */
export type PlayerRef = "self" | "target" | "each_target" | "all_opponents" | "all";

/** Étape 1 du schéma : le ciblage (qui choisit, combien). */
export interface TargetSpec {
  count: "none" | "one" | "many" | "all_opponents" | "random_opponent";
  /** "activator" → modale de choix ; "engine" → résolu par le moteur (ex. random). */
  chooser?: "activator" | "engine";
  /** Pour count: "many" — nombre maximum de cibles. */
  max?: number;
  /** Autorise à se cibler soi-même (défaut false). */
  allowSelf?: boolean;
}

/** Sélecteur de cartes dans une collection (main, dépôt, pioche, révélation). */
export type CardSelector =
  | { kind: "weakest" }
  | { kind: "strongest" }
  | { kind: "all" }
  | { kind: "bySuit"; suit: "led" | string }
  | { kind: "byValue"; min?: number; max?: number }
  | { kind: "topOfDeck" }
  | { kind: "random" }
  | { kind: "byId"; cardId: string }
  /** Marché de Nuit : 1re carte de la pioche STRICTEMENT meilleure que la plus faible. */
  | { kind: "firstBetterThanWeakest" }
  /** Main du Griot : meilleure carte légale (gagnante si possible, sinon plus basse légale). */
  | { kind: "bestLegal" }
  /** Carte désignée par clic — voir ChoiceRequest, résolue via PowerChoices. */
  | { kind: "chosen"; choiceId: string };

/** Une zone physique de la table, du point de vue d'un script. */
export type ZoneRef =
  | { zone: "hand"; player: PlayerRef }
  | { zone: "deposit"; player: PlayerRef }
  | { zone: "deck" }
  | { zone: "reveal" };

/** Conditions d'activation déclaratives (remplacent les branches en dur de canActivatePowerCard). */
export type PowerCondition =
  | { kind: "deckNotEmpty" }
  | { kind: "isTrickLeader"; beforeAnyPlay: true }
  | { kind: "ledSuitKnown" }
  | { kind: "activatorLacksLedSuit" }
  /** Il reste au moins 2 plis : interdit au dernier pli, quand l'issue de la manche est déjà connue (Cauris Chanceux). */
  | { kind: "notLastTrick" }
  | { kind: "atLeastThreePlayers" }
  | { kind: "noTemporaryPowers" };

/**
 * Tags DÉRIVÉS automatiquement d'un script (jamais écrits à la main) :
 *  - "targeted"     ⇐ target.count ≠ "none"
 *  - "reveal"       ⇐ contient un op revealHand
 *  - "restrict"     ⇐ contient un op restrictNextPlay
 *  - "timer_attack" ⇐ timerFreeze/timerDelta négatif sur un autre joueur
 * Un `grantShield` déclare quels tags il intercepte via `blocks`.
 */
export type PowerScriptTag = "targeted" | "reveal" | "restrict" | "timer_attack";

export type PowerDrawTier = "common" | "notable" | "chief";
export interface PowerDrawCandidate { id: PowerCardId; rarity: PowerRarity }

/** Volet MOTEUR d'une étape — mutations appliquées atomiquement (host/local). */
export type PowerOp =
  /** Étape 2 : VRAI déplacement de cartes (mutation d'état).
   *  `swap` décrit l'échange bidirectionnel (ex. Vent du Nord : la plus
   *  faible part à la pioche, une carte de pioche arrive en main). */
  | {
      op: "moveCards";
      from: ZoneRef;
      select: CardSelector;
      to: ZoneRef;
      swap?: { incoming: CardSelector };
    }
  /** Étape 2 bis : AFFICHAGE seul, aucune mutation. */
  | { op: "revealHand"; player: PlayerRef; durationMs: number }
  | { op: "highlightCard"; player: PlayerRef; select: CardSelector; durationMs: number }
  /** Échange le même nombre de cartes entre deux mains. */
  | {
      op: "exchangeCards";
      left: PlayerRef;
      leftSelect: CardSelector;
      right: PlayerRef;
      rightSelect: CardSelector;
    }
  /** Bloque une carte légale au prochain tour seulement si assez d'alternatives existent. */
  | {
      op: "blockNextLegalCard";
      player: PlayerRef;
      select: CardSelector;
      minLegalChoices?: number;
    }
  /** Étape 3 : blocage — force ("forceSelector") ou verrouille ("lockSelector")
   *  les cartes matchées par `select` au prochain tour du joueur. */
  | {
      op: "restrictNextPlay";
      player: PlayerRef;
      mode: "forceSelector" | "lockSelector";
      select: CardSelector;
    }
  /** Étape 4 : timers. */
  | { op: "timerFreeze"; player: PlayerRef; durationMs: number }
  | { op: "timerDelta"; player: PlayerRef; seconds: number }
  /** Étape 5 : boost virtuel de la PROCHAINE carte jouée. */
  | { op: "boostNextCard"; player: PlayerRef; valueBonus?: number; suitOverride?: "led" }
  /** Effets persistants / économie. */
  /** `winRound` : le bonus ne compte que si l'activateur gagne la MANCHE (c'est lui qui rafle le pot) ;
   *  `winTrick` (historique) : appliqué au pot si l'activateur gagne le pli en cours, même si un autre rafle le pot. */
  | { op: "potBonus"; amount: number; when: "now" | "winTrick" | "winRound" }
  | { op: "potMultiplier"; factor: number; when: "winTrick" | "winRound" }
  /** `reflect` (Miroir du Marabout) : au lieu de seulement bloquer une attaque ciblée, la renvoie à son lanceur
   *  quand elle s'y prête (temps retiré, carte imposée ou scellée) ; sinon simple blocage. */
  | { op: "grantShield"; player: PlayerRef; blocks: PowerScriptTag[]; reflect?: boolean }
  | { op: "refundOnLoss"; player: PlayerRef; ratio: number }
  | { op: "preventDoublePenalty"; player: PlayerRef }
  /** Silence du Sorcier : le prochain pouvoir joué par un AUTRE joueur pendant la manche est annulé (consommé sans effet). */
  | { op: "counterNextPower" }
  /** Écho du Tam-tam : rejoue le dernier pouvoir joué par un adversaire pendant la manche, au profit du lanceur ;
   *  s'il visait quelqu'un, il vise son lanceur d'origine. Résolu par `runPowerActivation` (le script copié remplace
   *  celui de l'écho) ; les cartes à clic et les activations secrètes ne se copient pas. */
  | { op: "echoLastPower" }
  /** Oracle des Cauris : le lanceur voit les `count` cartes du dessus de la pioche (affichage seul). */
  | { op: "peekDeck"; count: number; durationMs: number }
  | { op: "reverseTurnOrder" }
  | { op: "drawPowerCards"; tier: PowerDrawTier };

/**
 * Étape interactive : la table passe en « mode sélection » et attend un clic
 * sur une carte de la surface indiquée. Le choix voyage dans PowerChoices
 * (validé par le host contre `filter` — anti-triche).
 */
export interface ChoiceRequest {
  /** Clé du choix dans PowerChoices. */
  id: string;
  surface: "hand-self" | "reveal" | "deposit";
  /** Pour deposit/reveal : à qui appartient la collection. */
  player?: PlayerRef;
  /** Cartes cliquables (les autres sont grisées). Absent = toutes. */
  filter?: CardSelector;
  /** Défaut : 2 × TABLE_READABILITY_MS. */
  timeoutMs?: number;
  /** "cancel" = activation annulée ; "auto" = le moteur choisit via filter. */
  onTimeout: "cancel" | "auto";
  /** Nombre de cartes sélectionnables. Absent = exactement une. */
  count?: { min: number; max: number };
}

/** Choix de cartes faits par l'activateur (choiceId → carte désignée). */
export interface PowerCardChoice {
  cardId: string;
  cardIdx: number;
}
export type PowerChoices = Record<string, PowerCardChoice | PowerCardChoice[]>;

/**
 * Pointeur vers les cartes CALCULÉES par le moteur dans PowerResolved
 * ("resolved:outgoing", "resolved:incoming", "resolved:highlight"…) —
 * sinon un CardSelector réévalué à l'affichage.
 */
export type ResolvedCardsRef = `resolved:${string}` | CardSelector;

/** Volet ANIMATION d'une étape — rejoué par l'orchestrateur sur chaque client. */
export type PowerFxTone = "gold" | "pink" | "teal" | "cobalt";
export type PowerFxIntensity = "subtle" | "standard" | "spectacular";
export type PowerFxPreset =
  | "mystic"
  | "wind"
  | "frost"
  | "time"
  | "goldRain"
  | "shield"
  | "revealMist"
  | "lock"
  | "boost";

export interface AnimFxSpec {
  /** Surcharge facultative ; absent = preset dérivé automatiquement du cue. */
  preset?: PowerFxPreset;
  tone?: PowerFxTone;
  intensity?: PowerFxIntensity;
}

type AnimCueCore =
  /** Vol de carte(s) origine→destination. mode "move" = accompagne une vraie
   *  mutation (l'état est retardé le temps du vol) ; "display" = purement visuel. */
  | {
      cue: "flyCards";
      from: ZoneRef;
      to: ZoneRef;
      cards: ResolvedCardsRef;
      mode: "move" | "display";
      hidden?: boolean;
    }
  /** Overlay de révélation (type Œil du Sorcier). `pick` le rend cliquable. */
  | { cue: "revealOverlay"; player: PlayerRef; durationMs?: number; pick?: ChoiceRequest }
  | {
      cue: "highlightHandCard";
      player: PlayerRef;
      cards: ResolvedCardsRef;
      style: "recommend" | "swapped" | "locked" | "boosted";
      durationMs?: number;
      /** Étape chorégraphiée, animations actives : la surbrillance attend ce délai (la mise en scène l'amène). */
      delayMs?: number;
    }
  | {
      cue: "timerFx";
      player: PlayerRef;
      kind: "freeze" | "gain" | "loss";
      seconds?: number;
      durationMs?: number;
    }
  | { cue: "deckPulse" }
  | { cue: "potFlash"; amountLabel?: string }
  /** Aura persistante sur l'avatar (bouclier, masque, totem, chance…). */
  | { cue: "avatarAura"; player: PlayerRef; style: "shield" | "mask" | "totem" | "lucky" }
  /** Réaction de table. Placeholders : "{activator}" et "{target}" → noms des joueurs. */
  | { cue: "toast"; text: string; tone?: "gold" | "teal" | "pink" }
  /** Cartes du dessus de la pioche (`resolved.peek`, Oracle des Cauris) : de face pour le lanceur, de dos pour les autres. */
  | { cue: "deckPeek"; durationMs?: number };

export type AnimCue = AnimCueCore & {
  fx?: AnimFxSpec;
  /** Pause de lisibilité après ce cue, sans bloquer les particules décoratives. */
  afterMs?: number;
};

export interface PowerStep {
  /** Étape interactive — bloque jusqu'au clic ou au timeout. */
  choice?: ChoiceRequest;
  /** Mutations moteur de l'étape. */
  ops?: PowerOp[];
  /** Cues d'animation de l'étape. */
  anim?: AnimCue[];
  /** Chorégraphie spatiale (facultative) : remplace la mise en scène VISUELLE
   *  des cues ; les cues fonctionnels (révélation, conseil, aura) restent joués. */
  choreo?: Choreography;
}

export interface PowerScript {
  id: PowerCardId;
  /** Étape 1 : ciblage (attente du choix du joueur si chooser: "activator"). */
  target: TargetSpec;
  conditions?: PowerCondition[];
  steps: PowerStep[];
  /** Timings surchargés par carte ; défauts dérivés de TABLE_READABILITY_MS. */
  beats?: { introMs?: number; stepGapMs?: number };
  /** Activation secrète : seul le lanceur la voit (Masque du Bluffeur — l'attaquant ne doit pas savoir qu'il bluffe). */
  secret?: boolean;
}

/** Props d'un overlay custom par carte (rare — la plupart utilisent les visuels génériques). */
export interface PowerOverlayProps {
  def: PowerCardDef;
  targetSeats: number[];
  onDone: () => void;
}

/** Un module de carte pouvoir : définition boutique + script + rendu custom optionnel. */
export interface PowerModule {
  def: PowerCardDef;
  script: PowerScript;
  /** Composant lazy pour un rendu d'activation vraiment exotique (optionnel). */
  renderOverlay?: ComponentType<PowerOverlayProps>;
  /** Carte de DEV : jamais en boutique, équipable seulement via NEXT_PUBLIC_DEV_*. */
  dev?: boolean;
}

/**
 * Payload RÉSOLU par le moteur, transporté dans PowerCardActivation : tous
 * les clients animent depuis cette source de vérité sans recalculer (il
 * remplace la détection par diff type swapDetectRef).
 * NB : `moves` ne doit exposer que des cardIds déjà visibles du client
 * destinataire — pour une main adverse, vol `hidden` sans identités.
 */
export interface PowerResolved {
  turnDirection?: TurnDirection;
  /** Destiné au lanceur seulement. */
  drawnPowerIds?: PowerCardId[];
  /** Cibles résolues (y compris tirage random côté moteur). */
  targetSeats: number[];
  moves?: {
    key: string;
    from: ZoneRef;
    to: ZoneRef;
    cardIds: string[];
    /** Instantanés pris AVANT la mutation. Ils permettent à l'animation de
     *  rendre la vraie carte même lorsqu'elle n'existe pas encore (ou plus)
     *  dans l'état React affiché. */
    cardSnapshots?: Card[];
    /** Indices physiques dans les collections avant/après mutation. */
    fromCardIndexes?: number[];
    toCardIndexes?: number[];
    /** "others" : identités pour le lanceur seulement ; "all" : pour personne (main d'un adversaire vers la pioche,
     *  Vent d'Harmattan — la cible relit sa main, le lanceur ne doit rien apprendre). */
    hiddenFor?: "others" | "all";
  }[];
  /** `reason` : pourquoi cette carte (conseil de la Main du Griot), pour le lanceur seulement. */
  highlight?: { seat: number; cardIdx: number; cardId: string; reason?: string };
  /** Cartes du dessus de la pioche lues par le lanceur (Oracle des Cauris) — expurgées à la diffusion. */
  peek?: Card[];
  /** Nombre de cartes lues dans la pioche (connu de tous, pour les animer de dos). */
  peekCount?: number;
  /** Effet de groupe : joueurs protégés par leur propre protection (exclus de l'effet). */
  protectedSeats?: number[];
  /** false → aucun effet concret : la carte n'est PAS consommée. */
  impact: boolean;
}

/** Cartes du payload résolu, indexées par clé "outgoing"/"incoming"/… */
export type ResolvedCards = Record<string, Card[]>;

/**
 * Contexte d'exécution d'un script — tout est exprimé en SEATS (index dans
 * l'ordre du jeu). Les syncs convertissent seat↔idx (local) et seat↔uid
 * (Firestore) avant d'appeler le moteur.
 */
export interface PowerRunContext {
  activePlayerCount?: number;
  drawPool?: readonly PowerDrawCandidate[];
  randomIndex?: (length: number) => number;
  state: GameState;
  /** Seat de l'activateur. */
  activatedBy: number;
  /** Cibles résolues (seats) — vide si le script ne cible personne. */
  targets: number[];
  deck: Card[];
  maxValue: number;
  choices?: PowerChoices;
  /** Joueurs épargnés par l'effet (protégés, ou trompés par un masque) : retirés de toutes les références
   *  de joueur sauf "self". */
  excludedSeats?: number[];
}
