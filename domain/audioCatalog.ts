/* ═══════════════ Catalogue audio global du jeu (Régie du Ter → Sons & Audio) ═══════════════
   Source unique partagée par l'application joueur, la console admin et le serveur
   (document `runtime_config/audio_catalog`).

   Recense TOUS les moments sonores du jeu par catégorie (musiques, interface,
   boutique/tirages, chargement, table/cartes, cartes pouvoir & leurs effets,
   résultats).
   Pour les cartes pouvoir : le son commun de lancement (`power_play`) et tous
   les effets visuels/réactifs des cartes (tonnerre/foudre, Œil du Sorcier,
   bouclier, masque, sceau, sablier, feu de camp…) vivent ici ; les surcharges
   d'activation par carte et pistes multi-sons de chorégraphie restent aussi
   éditables dans « Cartes de pouvoir ». */

export const AUDIO_CATALOG_DOC = "audio_catalog";

export type AudioCategoryId =
  | "music"
  | "ui"
  | "shop"
  | "loading"
  | "table"
  | "powers"
  | "results";

export type AudioSlotKind = "music" | "sfx";

export interface GameSoundSlot {
  id: GameSoundId;
  category: AudioCategoryId;
  kind: AudioSlotKind;
  label: string;
  description: string;
  /** URL du fichier par défaut (null = silencieux tant que l'admin n'en assigne pas). */
  defaultUrl: string | null;
  /** Variantes par défaut (rotation anti-répétition tant qu'aucun fichier perso n'est choisi). */
  defaultPool?: readonly string[];
  defaultVolume: number;
  pitchJitter?: number;
  minGapMs?: number;
  maxPolyphony?: number;
  duckMusicMs?: number;
  duckDepth?: number;
  crossfadeMs?: number;
}

export const AUDIO_CATEGORIES: ReadonlyArray<{ id: AudioCategoryId; label: string; description: string }> = [
  { id: "music", label: "Musiques & ambiances", description: "Boucles musicales diffusées en fond (salon/menus et table de jeu)." },
  { id: "ui", label: "Interface & navigation", description: "Boutons, onglets, interrupteurs, ouverture et fermeture des fenêtres/modales, erreurs." },
  { id: "shop", label: "Boutique, packs & tirages", description: "Clic sur un article, achats, ouverture de packs/livres, révélation de cartes et roue." },
  { id: "loading", label: "Chargement de partie", description: "Entrée sur l'écran de chargement et ouverture des portes vers la table." },
  { id: "table", label: "Table de jeu & cartes", description: "Mélange, distribution, sortie du deck, sélection, dépôt, tour, chrono et plis." },
  { id: "powers", label: "Cartes pouvoir & effets", description: "Son commun de lancement et tous les effets des cartes pouvoir (tonnerre, Œil du Sorcier, bouclier, masque, sceau, sablier, feu de camp…)." },
  { id: "results", label: "Gains, résultats & mini-jeux", description: "Pièces Nkap, couronnes, victoires, défaites, événements et mini-jeux." },
];

const B = "/assets/njambo/audio";

export const GAME_SOUND_SLOTS = [
  /* ── 1. MUSIQUES & AMBIANCES ── */
  {
    id: "music_salon",
    category: "music",
    kind: "music",
    label: "Musique du Salon & Menus",
    description: "Boucle jouée sur l'accueil, la boutique, la collection, les événements et le profil.",
    defaultUrl: `${B}/music/salon-royal.mp3`,
    defaultVolume: 0.82,
    crossfadeMs: 1300,
  },
  {
    id: "music_table",
    category: "music",
    kind: "music",
    label: "Musique de la Table de jeu",
    description: "Boucle jouée pendant les parties (fondu enchaîné automatique avec le Salon).",
    defaultUrl: `${B}/music/table-mboa.mp3`,
    defaultVolume: 0.72,
    crossfadeMs: 1300,
  },

  /* ── 2. INTERFACE & NAVIGATION ── */
  {
    id: "ui_button",
    category: "ui",
    kind: "sfx",
    label: "Appui sur un bouton",
    description: "Clic sur un bouton standard de l'interface.",
    defaultUrl: `${B}/sfx/ui-click.mp3`,
    defaultVolume: 0.6,
    pitchJitter: 0.04,
    minGapMs: 45,
    maxPolyphony: 3,
  },
  {
    id: "ui_tab",
    category: "ui",
    kind: "sfx",
    label: "Changement d'onglet / navigation",
    description: "Clic sur un onglet ou un élément de barre de navigation.",
    defaultUrl: `${B}/sfx/ui-click.mp3`,
    defaultVolume: 0.52,
    pitchJitter: 0.03,
    minGapMs: 45,
    maxPolyphony: 3,
  },
  {
    id: "ui_toggle",
    category: "ui",
    kind: "sfx",
    label: "Interrupteur (Options)",
    description: "Bascule d'un interrupteur ON/OFF dans les réglages.",
    defaultUrl: `${B}/sfx/ui-click.mp3`,
    defaultVolume: 0.65,
    pitchJitter: 0.03,
    minGapMs: 40,
    maxPolyphony: 2,
  },
  {
    id: "ui_modal_open",
    category: "ui",
    kind: "sfx",
    label: "Ouverture d'une modale / fenêtre",
    description: "Apparition d'une fenêtre modale (détails, règles, récompense, confirmation).",
    defaultUrl: `${B}/sfx/card-play-2.mp3`,
    defaultVolume: 0.55,
    pitchJitter: 0.02,
    minGapMs: 80,
    maxPolyphony: 2,
  },
  {
    id: "ui_modal_close",
    category: "ui",
    kind: "sfx",
    label: "Fermeture d'une modale / fenêtre",
    description: "Fermeture d'une fenêtre modale (bouton ✕, retour ou clic à l'extérieur).",
    defaultUrl: `${B}/sfx/wheel-tick.mp3`,
    defaultVolume: 0.48,
    minGapMs: 80,
    maxPolyphony: 2,
  },
  {
    id: "ui_error",
    category: "ui",
    kind: "sfx",
    label: "Erreur / action impossible",
    description: "Fonds insuffisants, carte non jouable ou échec d'une action.",
    defaultUrl: `${B}/sfx/timer-tick.mp3`,
    defaultVolume: 0.75,
    minGapMs: 120,
    maxPolyphony: 2,
  },

  /* ── 3. BOUTIQUE, PACKS & TIRAGES ── */
  {
    id: "shop_item_click",
    category: "shop",
    kind: "sfx",
    label: "Clic sur un élément de la boutique",
    description: "Clic sur une offre, un livre ou une carte en boutique qui ouvre sa fiche détaillée.",
    defaultUrl: `${B}/sfx/ui-click.mp3`,
    defaultVolume: 0.72,
    pitchJitter: 0.03,
    minGapMs: 60,
    maxPolyphony: 2,
  },
  {
    id: "shop_purchase",
    category: "shop",
    kind: "sfx",
    label: "Achat confirmé (boutique)",
    description: "Validation d'un achat d'offre, de livre ou de carte en boutique.",
    defaultUrl: `${B}/sfx/coin.mp3`,
    defaultVolume: 0.95,
    duckMusicMs: 700,
    duckDepth: 0.5,
  },
  {
    id: "pack_open",
    category: "shop",
    kind: "sfx",
    label: "Ouverture d'un pack / coffre",
    description: "Ouverture d'un pack scellé dans Ma collection et révélation des lots.",
    defaultUrl: `${B}/sfx/wheel-win.mp3`,
    defaultVolume: 0.92,
    duckMusicMs: 1500,
    duckDepth: 0.35,
  },
  {
    id: "booster_open",
    category: "shop",
    kind: "sfx",
    label: "Ouverture d'un livre de cartes",
    description: "Ouverture d'un livre de cartes pouvoir (apparition de la grille de tirage 3×3).",
    defaultUrl: `${B}/sfx/deal-sweep.mp3`,
    defaultVolume: 0.9,
    duckMusicMs: 800,
    duckDepth: 0.45,
  },
  {
    id: "card_reveal",
    category: "shop",
    kind: "sfx",
    label: "Tirage & affichage d'une carte",
    description: "Révélation et affichage d'une carte tirée dans un livre ou la grille quotidienne.",
    defaultUrl: `${B}/sfx/dominance.mp3`,
    defaultVolume: 0.95,
    duckMusicMs: 1100,
    duckDepth: 0.38,
  },
  {
    id: "energy_use",
    category: "shop",
    kind: "sfx",
    label: "Activation d'un pass Énergie",
    description: "Activation d'une fiole / pass d'énergie illimitée depuis Ma collection.",
    defaultUrl: `${B}/sfx/turn-start.mp3`,
    defaultVolume: 0.9,
  },
  {
    id: "wheel_spin",
    category: "shop",
    kind: "sfx",
    label: "Lancement de la roue",
    description: "Départ de la roue des retrouvailles quand le joueur lance un tour.",
    defaultUrl: `${B}/sfx/deal-sweep.mp3`,
    defaultVolume: 0.8,
  },
  {
    id: "wheel_tick",
    category: "shop",
    kind: "sfx",
    label: "Cliquet de la roue",
    description: "Chaque passage de l'aiguille sur une cheville pendant la rotation.",
    defaultUrl: `${B}/sfx/wheel-tick.mp3`,
    defaultVolume: 0.8,
    pitchJitter: 0.04,
    minGapMs: 45,
    maxPolyphony: 3,
  },
  {
    id: "wheel_win",
    category: "shop",
    kind: "sfx",
    label: "Lot gagné à la roue",
    description: "Arrêt de la roue sur la récompense remportée.",
    defaultUrl: `${B}/sfx/wheel-win.mp3`,
    defaultVolume: 1.0,
    duckMusicMs: 2100,
    duckDepth: 0.28,
  },

  /* ── 4. CHARGEMENT DE PARTIE ── */
  {
    id: "match_loading",
    category: "loading",
    kind: "sfx",
    label: "Début du chargement de partie",
    description: "Apparition de l'écran de préparation avant d'entrer à la table.",
    defaultUrl: `${B}/sfx/round-start.mp3`,
    defaultVolume: 0.72,
    minGapMs: 500,
  },
  {
    id: "match_ready",
    category: "loading",
    kind: "sfx",
    label: "Ouverture des portes (table prête)",
    description: "Fin du chargement : les portes s'ouvrent sur la table de jeu.",
    defaultUrl: `${B}/sfx/dominance.mp3`,
    defaultVolume: 0.85,
    duckMusicMs: 900,
    duckDepth: 0.45,
  },

  /* ── 5. TABLE DE JEU & CARTES ── */
  {
    id: "round_start",
    category: "table",
    kind: "sfx",
    label: "Début de manche / mélange",
    description: "Annonce « À la table ! » et mélange du paquet en début de manche.",
    defaultUrl: `${B}/sfx/round-start.mp3`,
    defaultVolume: 0.95,
    duckMusicMs: 1100,
    duckDepth: 0.42,
  },
  {
    id: "deal_sweep",
    category: "table",
    kind: "sfx",
    label: "Distribution globale des cartes",
    description: "Balayage sonore au lancement de la distribution de la donne.",
    defaultUrl: `${B}/sfx/deal-sweep.mp3`,
    defaultVolume: 0.9,
    pitchJitter: 0.03,
    minGapMs: 180,
  },
  {
    id: "card_draw",
    category: "table",
    kind: "sfx",
    label: "Sortie d'une carte du deck",
    description: "Chaque carte qui quitte la pioche (distribution carte par carte ou pioche en partie).",
    defaultUrl: `${B}/sfx/card-play-2.mp3`,
    defaultVolume: 0.75,
    pitchJitter: 0.06,
    minGapMs: 55,
    maxPolyphony: 4,
  },
  {
    id: "card_select",
    category: "table",
    kind: "sfx",
    label: "Sélection d'une carte en main",
    description: "Instant où tu cliques sur une carte dans ta main.",
    defaultUrl: `${B}/sfx/card-play-3.mp3`,
    defaultVolume: 0.62,
    pitchJitter: 0.04,
    minGapMs: 40,
    maxPolyphony: 3,
  },
  {
    id: "card_play",
    category: "table",
    kind: "sfx",
    label: "Dépôt d'une carte sur le tapis",
    description: "Pose d'une carte sur la zone de dépôt pendant un pli.",
    defaultUrl: `${B}/sfx/card-play.mp3`,
    defaultPool: [
      `${B}/sfx/card-play.mp3`,
      `${B}/sfx/card-play-2.mp3`,
      `${B}/sfx/card-play-3.mp3`,
    ],
    defaultVolume: 0.95,
    pitchJitter: 0.035,
    minGapMs: 35,
    maxPolyphony: 4,
  },
  {
    id: "turn_start",
    category: "table",
    kind: "sfx",
    label: "« À toi de jouer ! »",
    description: "Signal sonore au début de ton tour.",
    defaultUrl: `${B}/sfx/turn-start.mp3`,
    defaultVolume: 0.85,
    minGapMs: 250,
  },
  {
    id: "timer_tick",
    category: "table",
    kind: "sfx",
    label: "Chrono (5 dernières secondes)",
    description: "Tic-tac joué pendant les 5 dernières secondes de ton tour.",
    defaultUrl: `${B}/sfx/timer-tick.mp3`,
    defaultVolume: 0.85,
    pitchJitter: 0.02,
    minGapMs: 120,
    maxPolyphony: 2,
  },
  {
    id: "dominance",
    category: "table",
    kind: "sfx",
    label: "Prise de dominance sur le pli",
    description: "Annonce du joueur qui remporte le pli en cours.",
    defaultUrl: `${B}/sfx/dominance.mp3`,
    defaultVolume: 0.95,
    duckMusicMs: 700,
    duckDepth: 0.48,
  },
  {
    id: "trick_collect",
    category: "table",
    kind: "sfx",
    label: "Fin de pli / ramassage",
    description: "Transition de fin de pli avant la main suivante.",
    defaultUrl: `${B}/sfx/card-play-2.mp3`,
    defaultVolume: 0.65,
    pitchJitter: 0.04,
    minGapMs: 150,
  },

  /* ── 6. CARTES POUVOIR & EFFETS DES CARTES ── */
  {
    id: "power_play",
    category: "powers",
    kind: "sfx",
    label: "Lancement d'une carte pouvoir (commun)",
    description: "Son commun quand un joueur lance une carte pouvoir (utilisé par défaut si la carte n'a pas de son d'activation propre).",
    defaultUrl: `${B}/powers/pouvoir.mp3`,
    defaultVolume: 0.95,
    duckMusicMs: 1350,
    duckDepth: 0.35,
  },
  {
    id: "power_fx_lightning_strike",
    category: "powers",
    kind: "sfx",
    label: "Tonnerre & foudre sur la main (Éclair du Mfoundi)",
    description: "Coup de tonnerre et éclair qui tombe du ciel sur la main pour charger la prochaine carte (+2).",
    defaultUrl: `${B}/powers/eclair.mp3`,
    defaultVolume: 0.98,
    minGapMs: 120,
    maxPolyphony: 2,
    duckMusicMs: 1450,
    duckDepth: 0.34,
  },
  {
    id: "power_fx_lightning_impact",
    category: "powers",
    kind: "sfx",
    label: "Impact foudre à la pose (Éclair du Mfoundi)",
    description: "Éclair et coup de tonnerre quand la carte renforcée (+2) frappe le tapis.",
    defaultUrl: `${B}/powers/eclair.mp3`,
    defaultVolume: 0.95,
    minGapMs: 120,
    maxPolyphony: 2,
    duckMusicMs: 1200,
    duckDepth: 0.38,
  },
  {
    id: "power_fx_sorcerer_eye",
    category: "powers",
    kind: "sfx",
    label: "Œil du Sorcier — ouverture & balayage",
    description: "Ouverture de l'Œil du Sorcier au-dessus de la main adverse et balayage du rayon mystique.",
    defaultUrl: `${B}/powers/magie.mp3`,
    defaultVolume: 0.95,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1400,
    duckDepth: 0.36,
  },
  {
    id: "power_fx_sorcerer_reveal",
    category: "powers",
    kind: "sfx",
    label: "Œil du Sorcier — révélation des cartes",
    description: "Envol et retournement des cartes de la main adverse révélées au centre de la table.",
    defaultUrl: `${B}/sfx/card-play-2.mp3`,
    defaultVolume: 0.85,
    pitchJitter: 0.04,
    minGapMs: 80,
    maxPolyphony: 4,
  },
  {
    id: "power_fx_circuit_cut",
    category: "powers",
    kind: "sfx",
    label: "Arc électrique (Coupe-Circuit)",
    description: "Arc électrique crépitant du lanceur vers la main adverse pour imposer sa plus faible carte.",
    defaultUrl: `${B}/powers/eclair.mp3`,
    defaultVolume: 0.94,
    minGapMs: 120,
    maxPolyphony: 2,
    duckMusicMs: 1250,
    duckDepth: 0.38,
  },
  {
    id: "power_fx_net_cast",
    category: "powers",
    kind: "sfx",
    label: "Capture au filet (Filet du Pêcheur)",
    description: "Lancer et capture sur la main adverse pour lui imposer sa plus forte carte.",
    defaultUrl: `${B}/powers/alarme.mp3`,
    defaultVolume: 0.9,
    minGapMs: 120,
    maxPolyphony: 2,
    duckMusicMs: 1200,
    duckDepth: 0.4,
  },
  {
    id: "power_fx_forced_spotlight",
    category: "powers",
    kind: "sfx",
    label: "Projecteur carte imposée (Coupe-Circuit / Filet)",
    description: "Faisceau lumineux qui descend et désigne la carte imposée dans la main de la cible.",
    defaultUrl: `${B}/sfx/turn-start.mp3`,
    defaultVolume: 0.85,
    minGapMs: 120,
    maxPolyphony: 2,
  },
  {
    id: "power_fx_forced_spark",
    category: "powers",
    kind: "sfx",
    label: "Étincelle carte imposée / scellée à la pose",
    description: "Étincelle à la pose d'une carte contrainte (Coupe-Circuit, Filet du Pêcheur, Sceau d'Entrave).",
    defaultUrl: `${B}/sfx/card-play-3.mp3`,
    defaultVolume: 0.85,
    pitchJitter: 0.04,
    minGapMs: 80,
    maxPolyphony: 3,
  },
  {
    id: "power_fx_seal_stamp",
    category: "powers",
    kind: "sfx",
    label: "Sceau & cadenas (Sceau d'Entrave)",
    description: "Impact du sceau runique, déploiement des chaînes et claquement du cadenas sur la carte scellée.",
    defaultUrl: `${B}/powers/sceau.mp3`,
    defaultVolume: 0.95,
    minGapMs: 120,
    maxPolyphony: 2,
    duckMusicMs: 1200,
    duckDepth: 0.38,
  },
  {
    id: "power_fx_shield_raise",
    category: "powers",
    kind: "sfx",
    label: "Déploiement du Bouclier du Village",
    description: "Le bouclier se dresse devant l'avatar et s'ouvre en dôme protecteur.",
    defaultUrl: `${B}/powers/gong.mp3`,
    defaultVolume: 0.92,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1450,
    duckDepth: 0.36,
  },
  {
    id: "power_fx_shield_block",
    category: "powers",
    kind: "sfx",
    label: "Blocage & éclatement du Bouclier",
    description: "Une attaque adverse s'écrase sur le dôme du Bouclier du Village qui se fissure et éclate.",
    defaultUrl: `${B}/powers/gong.mp3`,
    defaultVolume: 1.0,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1600,
    duckDepth: 0.3,
  },
  {
    id: "power_fx_mask_equip",
    category: "powers",
    kind: "sfx",
    label: "Pose du Masque du Bluffeur (secret)",
    description: "Le masque sculpté descend sur l'avatar et ses yeux s'allument en secret.",
    defaultUrl: `${B}/powers/magie.mp3`,
    defaultVolume: 0.88,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1100,
    duckDepth: 0.42,
  },
  {
    id: "power_fx_mask_bluff",
    category: "powers",
    kind: "sfx",
    label: "Rire du Masque — bluff réussi",
    description: "Le Masque du Bluffeur réapparaît et rit (« Ha ! Ha ! Ha ! ») en trompant l'Œil du Sorcier.",
    defaultUrl: `${B}/powers/magie.mp3`,
    defaultVolume: 0.96,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1500,
    duckDepth: 0.34,
  },
  {
    id: "power_fx_totem",
    category: "powers",
    kind: "sfx",
    label: "Invocation du Totem des Ancêtres",
    description: "Le totem sculpté sort de terre entouré du cercle de pierres levées (anti mise double).",
    defaultUrl: `${B}/powers/gong.mp3`,
    defaultVolume: 0.94,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1500,
    duckDepth: 0.35,
  },
  {
    id: "power_fx_drum",
    category: "powers",
    kind: "sfx",
    label: "Coups de djembé (Tambour d'Appel)",
    description: "Les trois frappes de djembé à côté de l'avatar qui rechargent le minuteur (+8 s).",
    defaultUrl: `${B}/powers/tambour.mp3`,
    defaultVolume: 0.96,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1400,
    duckDepth: 0.36,
  },
  {
    id: "power_fx_chief_shout",
    category: "powers",
    kind: "sfx",
    label: "Ondes du Cri du Chef",
    description: "Ondes sonores lancées depuis l'avatar qui frappent les minuteurs adverses (−3 s).",
    defaultUrl: `${B}/powers/alarme.mp3`,
    defaultVolume: 0.96,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1400,
    duckDepth: 0.35,
  },
  {
    id: "power_fx_sand_drain",
    category: "powers",
    kind: "sfx",
    label: "Sablier qui se vide (Sable du Temps)",
    description: "Retournement du sablier et écoulement du sable dans le minuteur cible (−6 s).",
    defaultUrl: `${B}/powers/souffle.mp3`,
    defaultVolume: 0.92,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1400,
    duckDepth: 0.38,
  },
  {
    id: "power_fx_wind_swap",
    category: "powers",
    kind: "sfx",
    label: "Rafale de vent (Vent du Nord)",
    description: "Souffle et rafale de vent qui emportent ta carte faible vers la pioche et tirent sa remplaçante.",
    defaultUrl: `${B}/powers/vent.mp3`,
    defaultVolume: 0.92,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1300,
    duckDepth: 0.38,
  },
  {
    id: "power_fx_pagne_dye",
    category: "powers",
    kind: "sfx",
    label: "Drapé du Pagne Changeant",
    description: "Glissement du pagne aux motifs colorés sur la main pour adopter la couleur demandée.",
    defaultUrl: `${B}/powers/vent.mp3`,
    defaultVolume: 0.9,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1200,
    duckDepth: 0.4,
  },
  {
    id: "power_fx_pagne_impact",
    category: "powers",
    kind: "sfx",
    label: "Vague de pagne à la pose (Pagne Changeant)",
    description: "Vague colorée quand la carte transformée par le Pagne Changeant frappe le tapis.",
    defaultUrl: `${B}/powers/vent.mp3`,
    defaultVolume: 0.88,
    minGapMs: 120,
    maxPolyphony: 2,
    duckMusicMs: 900,
    duckDepth: 0.45,
  },
  {
    id: "power_fx_griot_read",
    category: "powers",
    kind: "sfx",
    label: "Lecture & conseil (Main du Griot)",
    description: "Balayage lumineux sur la main et révélation de la meilleure carte conseillée (✦ Conseil).",
    defaultUrl: `${B}/powers/magie.mp3`,
    defaultVolume: 0.9,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1300,
    duckDepth: 0.4,
  },
  {
    id: "power_fx_night_market",
    category: "powers",
    kind: "sfx",
    label: "Étal du Marché de Nuit",
    description: "Ouverture de l'éventail mystique au-dessus de la pioche et éclat sur la meilleure carte tirée.",
    defaultUrl: `${B}/powers/magie.mp3`,
    defaultVolume: 0.92,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1400,
    duckDepth: 0.38,
  },
  {
    id: "power_fx_pact_swap",
    category: "powers",
    kind: "sfx",
    label: "Croisement mystique (Pacte des Mains)",
    description: "Sceau et croisement des cartes échangées au centre de la table entre deux joueurs.",
    defaultUrl: `${B}/powers/magie.mp3`,
    defaultVolume: 0.94,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1450,
    duckDepth: 0.36,
  },
  {
    id: "power_fx_campfire",
    category: "powers",
    kind: "sfx",
    label: "Flammes du Feu de Camp",
    description: "Pose des bûches et embrasement crépitant du feu de camp devant le pot (+100 Nkap).",
    defaultUrl: `${B}/powers/pouvoir.mp3`,
    defaultVolume: 0.92,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1300,
    duckDepth: 0.38,
  },
  {
    id: "power_fx_pot_bless",
    category: "powers",
    kind: "sfx",
    label: "Halo doré (Bénédiction du Chef)",
    description: "Envol du halo doré jusqu'au pot qui enfle et rayonne (×2 si manche gagnée).",
    defaultUrl: `${B}/powers/pieces.mp3`,
    defaultVolume: 0.94,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1350,
    duckDepth: 0.36,
  },
  {
    id: "power_fx_star_rain",
    category: "powers",
    kind: "sfx",
    label: "Pluie d'Étoiles sur le pot",
    description: "Pluie scintillante d'étoiles dorées qui tombe sur le pot (+200 Nkap).",
    defaultUrl: `${B}/powers/givre.mp3`,
    defaultVolume: 0.94,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1350,
    duckDepth: 0.36,
  },
  {
    id: "power_fx_cowrie",
    category: "powers",
    kind: "sfx",
    label: "Chute du Cauris Chanceux",
    description: "Chute tournoyante du cauris porte-bonheur et bulle d'assurance dorée (50 % si défaite).",
    defaultUrl: `${B}/powers/pieces.mp3`,
    defaultVolume: 0.92,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1250,
    duckDepth: 0.38,
  },
  {
    id: "power_fx_pot_bonus_win",
    category: "powers",
    kind: "sfx",
    label: "Bonus de pot remporté (fin de manche)",
    description: "Éclat doré quand ton bonus de pot (Bénédiction, Pluie d'Étoiles, Feu de Camp) est validé.",
    defaultUrl: `${B}/sfx/wheel-win.mp3`,
    defaultVolume: 0.96,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1600,
    duckDepth: 0.32,
  },
  {
    id: "power_fx_pot_bonus_lost",
    category: "powers",
    kind: "sfx",
    label: "Bonus de pot perdu (fin de manche)",
    description: "Extinction discrète du bonus de pot quand un adversaire remporte la manche.",
    defaultUrl: `${B}/sfx/lose.mp3`,
    defaultVolume: 0.72,
    minGapMs: 150,
    maxPolyphony: 2,
    duckMusicMs: 1000,
    duckDepth: 0.45,
  },

  /* ── 7. GAINS, RÉSULTATS & MINI-JEUX ── */
  {
    id: "settlement_coin",
    category: "results",
    kind: "sfx",
    label: "Pièces Nkap (pot & règlement)",
    description: "Atterrissage des pièces Nkap lors du règlement du pot.",
    defaultUrl: `${B}/sfx/coin.mp3`,
    defaultPool: [
      `${B}/sfx/coin.mp3`,
      `${B}/sfx/coin-single.mp3`,
    ],
    defaultVolume: 0.9,
    pitchJitter: 0.04,
    minGapMs: 45,
    maxPolyphony: 5,
  },
  {
    id: "settlement_crown",
    category: "results",
    kind: "sfx",
    label: "Couronne gagnée / perdue",
    description: "Éclat de couronne lors du règlement de manche.",
    defaultUrl: `${B}/sfx/crown.mp3`,
    defaultVolume: 0.95,
    pitchJitter: 0.02,
    duckMusicMs: 900,
    duckDepth: 0.45,
  },
  {
    id: "round_win",
    category: "results",
    kind: "sfx",
    label: "Manche / partie gagnée",
    description: "Fanfare jouée sur l'écran de victoire.",
    defaultUrl: `${B}/sfx/win.mp3`,
    defaultVolume: 1.0,
    duckMusicMs: 2600,
    duckDepth: 0.25,
  },
  {
    id: "round_lose",
    category: "results",
    kind: "sfx",
    label: "Manche / partie perdue",
    description: "Cadence jouée sur l'écran de défaite.",
    defaultUrl: `${B}/sfx/lose.mp3`,
    defaultVolume: 0.92,
    duckMusicMs: 1900,
    duckDepth: 0.3,
  },
  {
    id: "event_advance",
    category: "results",
    kind: "sfx",
    label: "Étape d'événement réussie",
    description: "Retour sur le parcours d'événement après une victoire d'étape.",
    defaultUrl: `${B}/sfx/win.mp3`,
    defaultVolume: 0.95,
    duckMusicMs: 2200,
    duckDepth: 0.3,
  },
  {
    id: "event_fail",
    category: "results",
    kind: "sfx",
    label: "Vie perdue / élimination (événement)",
    description: "Retour sur le parcours d'événement après une défaite.",
    defaultUrl: `${B}/sfx/lose.mp3`,
    defaultVolume: 0.9,
    duckMusicMs: 1800,
    duckDepth: 0.32,
  },
  {
    id: "minigame_action",
    category: "results",
    kind: "sfx",
    label: "Action dans un mini-jeu",
    description: "Retournement de carte, choix de coffre ou lancer dans le coin des mini-jeux.",
    defaultUrl: `${B}/sfx/card-play-3.mp3`,
    defaultVolume: 0.78,
    pitchJitter: 0.05,
    minGapMs: 50,
    maxPolyphony: 4,
  },
  {
    id: "minigame_win",
    category: "results",
    kind: "sfx",
    label: "Récompense gagnée (mini-jeu)",
    description: "Affichage du lot remporté à l'issue d'un mini-jeu.",
    defaultUrl: `${B}/sfx/wheel-win.mp3`,
    defaultVolume: 0.95,
    duckMusicMs: 1900,
    duckDepth: 0.3,
  },
  {
    id: "minigame_big_win",
    category: "results",
    kind: "sfx",
    label: "Gros lot ou record (mini-jeu)",
    description: "Remplace le son de récompense pour un gros lot (≥ 300 Nkap, livre, pass…) ou un record battu.",
    defaultUrl: `${B}/sfx/win.mp3`,
    defaultVolume: 1,
    duckMusicMs: 2600,
    duckDepth: 0.26,
  },
  {
    id: "minigame_coin",
    category: "results",
    kind: "sfx",
    label: "Pièce (mini-jeux)",
    description: "Pièce attrapée, bonne réponse, pièce qui rejoint le portefeuille. Monte d'un cran à chaque coup d'une série.",
    defaultUrl: `${B}/sfx/coin-single.mp3`,
    defaultVolume: 0.72,
    pitchJitter: 0.025,
    minGapMs: 28,
    maxPolyphony: 6,
  },
  {
    id: "minigame_throw",
    category: "results",
    kind: "sfx",
    label: "Lancer / distribution (mini-jeux)",
    description: "Dés et cauris lancés, ticket imprimé, nouvelle main du Pli éclair.",
    defaultUrl: `${B}/sfx/deal-sweep.mp3`,
    defaultVolume: 0.7,
    pitchJitter: 0.05,
    minGapMs: 120,
    maxPolyphony: 2,
  },
  {
    id: "minigame_reveal",
    category: "results",
    kind: "sfx",
    label: "Révélation (mini-jeux)",
    description: "Dé qui se pose, cauri qui retombe, carte retournée, coffre ouvert, ticket dévoilé.",
    defaultUrl: `${B}/sfx/card-play-2.mp3`,
    defaultVolume: 0.85,
    pitchJitter: 0.06,
    minGapMs: 35,
    maxPolyphony: 6,
  },
  {
    id: "minigame_tick",
    category: "results",
    kind: "sfx",
    label: "Cliquetis (mini-jeux)",
    description: "Dés qui ralentissent, marche de l'échelle franchie, petit retour discret.",
    defaultUrl: `${B}/sfx/wheel-tick.mp3`,
    defaultVolume: 0.6,
    minGapMs: 24,
    maxPolyphony: 8,
  },
  {
    id: "minigame_countdown",
    category: "results",
    kind: "sfx",
    label: "Dernières secondes (mini-jeux)",
    description: "Tic des 3 dernières secondes d'un jeu chronométré (paires, pluie, pli éclair).",
    defaultUrl: `${B}/sfx/timer-tick.mp3`,
    defaultVolume: 0.85,
    minGapMs: 200,
  },
  {
    id: "minigame_lose",
    category: "results",
    kind: "sfx",
    label: "Partie perdue (mini-jeux)",
    description: "Plus haut ou plus bas raté, coup de travers au tam-tam.",
    defaultUrl: `${B}/sfx/lose.mp3`,
    defaultVolume: 0.75,
    duckMusicMs: 1500,
    duckDepth: 0.4,
  },
] as const;

export type GameSoundId = (typeof GAME_SOUND_SLOTS)[number]["id"];

export const GAME_SOUND_BY_ID: Record<GameSoundId, GameSoundSlot> = Object.fromEntries(
  GAME_SOUND_SLOTS.map((slot) => [slot.id, slot]),
) as Record<GameSoundId, GameSoundSlot>;

export const GAME_SOUND_IDS: readonly GameSoundId[] = GAME_SOUND_SLOTS.map((slot) => slot.id);

/** Sons joués au début des effets qui n'ont pas de piste sonore dédiée. */
export const POWER_CARD_START_EFFECT_SOUND_IDS: Readonly<Record<string, GameSoundId>> = {
  noix_kola: "power_fx_sand_drain",
  liane_fon: "power_fx_seal_stamp",
  vent_harmattan: "power_fx_wind_swap",
  main_leste: "power_fx_pact_swap",
  danse_bikutsi: "power_fx_drum",
  calebasse_vin: "power_fx_campfire",
  rugissement_panthere: "power_fx_chief_shout",
  offrande_ngondo: "power_fx_cowrie",
  njangi_tontine: "power_fx_cowrie",
  baton_lutteur: "power_fx_lightning_impact",
  echo_tamtam: "power_fx_drum",
  oracle_cauris: "power_fx_sorcerer_reveal",
  boussole_carrefour: "power_fx_wind_swap",
  sac_cauris: "power_fx_cowrie",
  coffre_notable: "power_fx_cowrie",
  coffre_chefferie: "power_fx_pot_bless",
  chasse_au_trois: "power_fx_wind_swap",
  troc_des_braves: "power_fx_pact_swap",
  cloche_du_marche: "power_fx_drum",
  pari_du_cauris: "power_fx_cowrie",
  veille_du_village: "power_fx_shield_raise",
  sceau_des_petits_coups: "power_fx_seal_stamp",
};

/** Correspondance entre chaque carte pouvoir et les emplacements d'effets sonores
 *  représentés dans « Sons & Audio » (hors son d'activation `power_play` / `def.sound`). */
export const POWER_CARD_EFFECT_SOUND_IDS: Readonly<Record<string, readonly GameSoundId[]>> = {
  eclair_mfoundi: ["power_fx_lightning_strike", "power_fx_lightning_impact"],
  oeil_sorcier: ["power_fx_sorcerer_eye", "power_fx_sorcerer_reveal"],
  coupe_circuit: ["power_fx_circuit_cut", "power_fx_forced_spotlight", "power_fx_forced_spark"],
  filet_pecheur: ["power_fx_net_cast", "power_fx_forced_spotlight", "power_fx_forced_spark"],
  sceau_entrave: ["power_fx_seal_stamp", "power_fx_forced_spark"],
  bouclier_village: ["power_fx_shield_raise", "power_fx_shield_block"],
  masque_bluffeur: ["power_fx_mask_equip", "power_fx_mask_bluff"],
  totem_ancetres: ["power_fx_totem"],
  tambour_appel: ["power_fx_drum"],
  cri_chef: ["power_fx_chief_shout"],
  sable_temps: ["power_fx_sand_drain"],
  vent_nord: ["power_fx_wind_swap"],
  pagne_changeant: ["power_fx_pagne_dye", "power_fx_pagne_impact"],
  main_griot: ["power_fx_griot_read"],
  marche_nuit: ["power_fx_night_market"],
  pacte_mains: ["power_fx_pact_swap"],
  feu_camp: ["power_fx_campfire", "power_fx_pot_bonus_win", "power_fx_pot_bonus_lost"],
  benediction_chef: ["power_fx_pot_bless", "power_fx_pot_bonus_win", "power_fx_pot_bonus_lost"],
  pluie_etoiles: ["power_fx_star_rain", "power_fx_pot_bonus_win", "power_fx_pot_bonus_lost"],
  cauris_chanceux: ["power_fx_cowrie"],
  ...Object.fromEntries(Object.entries(POWER_CARD_START_EFFECT_SOUND_IDS).map(([cardId, soundId]) => [cardId, [soundId]])),
  gris_gris: ["power_fx_shield_block"],
  ngam_araignee: ["power_fx_sorcerer_eye"],
  regard_hibou: ["power_fx_sorcerer_eye"],
  mvet_conteur: ["power_fx_sorcerer_eye"],
  miroir_marabout: ["power_fx_shield_block"],
  silence_sorcier: ["power_fx_shield_block"],
};

export function isGameSoundId(value: unknown): value is GameSoundId {
  return typeof value === "string" && value in GAME_SOUND_BY_ID;
}

export interface AudioSlotOverride {
  /** Fichier audio personnalisé (URL `/uploads/...`, `/assets/...` ou `https://...`). */
  url?: string;
  /** Volume relatif (0..1.5 ; omis = volume par défaut du slot). */
  volume?: number;
  /** `false` désactive cet emplacement sonore sans toucher aux autres. */
  enabled?: boolean;
}

export interface AudioCatalogConfig {
  slots: Partial<Record<GameSoundId, AudioSlotOverride>>;
  updatedAt?: number;
  updatedBy?: string;
}

export const EMPTY_AUDIO_CATALOG_CONFIG: AudioCatalogConfig = { slots: {} };

const AUDIO_URL_RE = /^(\/[\w\-./%]+|https?:\/\/[\w\-.]+(:\d+)?\/[\w\-./%]*)\.(mp3|ogg|m4a|wav)$/i;

export function isValidAudioUrl(value: unknown): value is string {
  return typeof value === "string" && value.length <= 512 && AUDIO_URL_RE.test(value);
}

export function validateAudioCatalogConfig(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  const slots = candidate.slots;
  if (!slots || typeof slots !== "object" || Array.isArray(slots)) return false;
  for (const [key, raw] of Object.entries(slots as Record<string, unknown>)) {
    if (!isGameSoundId(key)) return false;
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== "object" || Array.isArray(raw)) return false;
    const entry = raw as Record<string, unknown>;
    if (entry.url !== undefined && entry.url !== null && entry.url !== "" && !isValidAudioUrl(entry.url)) {
      return false;
    }
    if (entry.volume !== undefined && (typeof entry.volume !== "number" || !Number.isFinite(entry.volume) || entry.volume < 0 || entry.volume > 1.5)) {
      return false;
    }
    if (entry.enabled !== undefined && typeof entry.enabled !== "boolean") {
      return false;
    }
  }
  return true;
}

export function normalizeAudioCatalogConfig(value: unknown): AudioCatalogConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { slots: {} };
  const candidate = value as Record<string, unknown>;
  const rawSlots = candidate.slots && typeof candidate.slots === "object" && !Array.isArray(candidate.slots)
    ? (candidate.slots as Record<string, unknown>)
    : {};
  const slots: Partial<Record<GameSoundId, AudioSlotOverride>> = {};

  for (const [key, raw] of Object.entries(rawSlots)) {
    if (!isGameSoundId(key) || !raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const entry = raw as Record<string, unknown>;
    const clean: AudioSlotOverride = {};
    if (isValidAudioUrl(entry.url)) clean.url = entry.url;
    if (typeof entry.volume === "number" && Number.isFinite(entry.volume)) {
      const clamped = Math.round(Math.max(0, Math.min(1.5, entry.volume)) * 100) / 100;
      const defVol = GAME_SOUND_BY_ID[key].defaultVolume;
      if (Math.abs(clamped - defVol) > 0.005) clean.volume = clamped;
    }
    if (entry.enabled === false) clean.enabled = false;
    if (Object.keys(clean).length > 0) slots[key] = clean;
  }

  return {
    slots,
    ...(typeof candidate.updatedAt === "number" ? { updatedAt: candidate.updatedAt } : {}),
    ...(typeof candidate.updatedBy === "string" ? { updatedBy: candidate.updatedBy } : {}),
  };
}
