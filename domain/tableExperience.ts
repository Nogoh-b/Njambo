/* ═══════════════ Expérience de table (configuration modulaire) ═══════════════
   Document public `runtime_config/table_experience`, piloté depuis l'admin
   « Régie du Ter » → Expérience de table et lu en temps réel par les clients.

   Toutes les fonctionnalités des 10 itérations sont désactivées par défaut
   (`masterEnabled: false`) afin que la table existante reste strictement
   identique tant que l'admin n'active rien. */

export const TABLE_EXPERIENCE_DOC = "table_experience";

export const TABLE_EXPERIENCE_MODES = ["bot", "friends", "online", "event"] as const;
export type TableExperienceMode = typeof TABLE_EXPERIENCE_MODES[number];

export const TABLE_EXPERIENCE_MOTIONS = ["lite", "balanced", "full"] as const;
export type TableExperienceMotion = typeof TABLE_EXPERIENCE_MOTIONS[number];
export type TableExperienceMotionInput = "off" | TableExperienceMotion;

export const TABLE_FEATURE_IDS = [
  "skinTextures",
  "emoteThrow",
  "tableChat",
  "chatTicker",
  "riposte",
  "dragThrow",
  "focusMode",
  "potTarget",
  "midAirCollision",
  "moodStates",
  "parallax25D",
  "chipStack",
  "chargedThrow",
  "feltDecals",
  "ricochet",
  "parry",
  "signatureFx",
  "hypeMeter",
  "bubbleLikes",
  "ngataZoom",
] as const;

export type TableFeatureId = typeof TABLE_FEATURE_IDS[number];

export type TableFeatureGroup = "visual" | "emotes" | "chat" | "ambiance";

export interface TableFeatureMeta {
  id: TableFeatureId;
  iteration: number;
  group: TableFeatureGroup;
  label: string;
  description: string;
  defaultModes: readonly TableExperienceMode[];
  defaultMinMotion: TableExperienceMotion;
  /** Dépend de la préférence joueur « Chat & émojis à la table ». */
  social?: boolean;
  /** Reste fonctionnel même si les animations sont coupées (`motionLevel === "off"`). */
  allowWhenMotionOff?: boolean;
}

const ALL_MODES: readonly TableExperienceMode[] = ["bot", "friends", "online", "event"];
const MULTI_MODES: readonly TableExperienceMode[] = ["friends", "online", "event"];

export const TABLE_FEATURE_META: Record<TableFeatureId, TableFeatureMeta> = {
  skinTextures: {
    id: "skinTextures",
    iteration: 1,
    group: "visual",
    label: "Plateaux texturés (WebP)",
    description: "Utilise les plateaux bois sculpté et cosmétiques `table_skin` au lieu de l’ovale CSS.",
    defaultModes: ALL_MODES,
    defaultMinMotion: "lite",
    allowWhenMotionOff: true,
  },
  emoteThrow: {
    id: "emoteThrow",
    iteration: 1,
    group: "emotes",
    label: "Lancer d’émojis ciblé",
    description: "Envoi d’émojis en arc parabolique vers un adversaire (roue radiale ou sélection directe).",
    defaultModes: MULTI_MODES,
    defaultMinMotion: "lite",
    social: true,
  },
  tableChat: {
    id: "tableChat",
    iteration: 1,
    group: "chat",
    label: "Chat de table & bulles",
    description: "Tiroir discret en bas à gauche, phrases rapides Njambo et bulles ancrées près des sièges.",
    defaultModes: MULTI_MODES,
    defaultMinMotion: "lite",
    social: true,
    allowWhenMotionOff: true,
  },
  chatTicker: {
    id: "chatTicker",
    iteration: 2,
    group: "chat",
    label: "Flux ticker translucide",
    description: "Bandeau 2 lignes transparent (sans bloquer les clics) pour lire le chat en direct.",
    defaultModes: MULTI_MODES,
    defaultMinMotion: "lite",
    social: true,
    allowWhenMotionOff: true,
  },
  riposte: {
    id: "riposte",
    iteration: 2,
    group: "emotes",
    label: "Riposte express & combos",
    description: "Bouton « Riposter ! » 2,5 s après un tir reçu + compteur de combo (×2, ×3).",
    defaultModes: MULTI_MODES,
    defaultMinMotion: "lite",
    social: true,
  },
  dragThrow: {
    id: "dragThrow",
    iteration: 3,
    group: "emotes",
    label: "Glisser-lancer tactile",
    description: "Glisse directement un émoji de la barre vers un adversaire pour ajuster l’arc.",
    defaultModes: MULTI_MODES,
    defaultMinMotion: "balanced",
    social: true,
  },
  focusMode: {
    id: "focusMode",
    iteration: 4,
    group: "chat",
    label: "Mode Focus & filigrane tendance",
    description: "Bouton sourdine 1 clic coupant le social et enseigne de tendance agrandie au centre.",
    defaultModes: ALL_MODES,
    defaultMinMotion: "lite",
    allowWhenMotionOff: true,
  },
  potTarget: {
    id: "potTarget",
    iteration: 5,
    group: "emotes",
    label: "Cibler le pot central",
    description: "Permet de lancer des pièces ou flammes sur le pot pour faire réagir la table.",
    defaultModes: ALL_MODES,
    defaultMinMotion: "lite",
    social: true,
  },
  midAirCollision: {
    id: "midAirCollision",
    iteration: 5,
    group: "emotes",
    label: "Collisions en plein vol",
    description: "Deux émojis qui se croisent au centre éclatent en gerbe d’étincelles.",
    defaultModes: MULTI_MODES,
    defaultMinMotion: "balanced",
    social: true,
  },
  moodStates: {
    id: "moodStates",
    iteration: 5,
    group: "ambiance",
    label: "Humeurs de table & pouvoirs",
    description: "Évolution visuelle Calme → Tension → Ngata rubis/or et teinte de 1,2 s sur carte Pouvoir.",
    defaultModes: ALL_MODES,
    defaultMinMotion: "balanced",
  },
  parallax25D: {
    id: "parallax25D",
    iteration: 6,
    group: "visual",
    label: "Inclinaison 2.5D & parallaxe",
    description: "Perspective douce du plateau et reflet de lampe réactif sans WebGL.",
    defaultModes: ALL_MODES,
    defaultMinMotion: "full",
  },
  chipStack: {
    id: "chipStack",
    iteration: 6,
    group: "visual",
    label: "Pile physique de jetons Nkap",
    description: "Jetons empilés au centre qui grandissent et tintent au fil des plis.",
    defaultModes: ALL_MODES,
    defaultMinMotion: "balanced",
  },
  chargedThrow: {
    id: "chargedThrow",
    iteration: 6,
    group: "emotes",
    label: "Tir chargé (Méga-Tir)",
    description: "Appui long (0,6 s) pour charger un projectile amplifié avec micro-secousse.",
    defaultModes: MULTI_MODES,
    defaultMinMotion: "balanced",
    social: true,
  },
  feltDecals: {
    id: "feltDecals",
    iteration: 6,
    group: "emotes",
    label: "Traces sur le feutre",
    description: "Effets éphémères dans le canvas (tomate qui coule, givre, fumée de piment).",
    defaultModes: MULTI_MODES,
    defaultMinMotion: "balanced",
    social: true,
  },
  ricochet: {
    id: "ricochet",
    iteration: 7,
    group: "emotes",
    label: "Ricochet sur les bandes",
    description: "Rebond lumineux contre le rebord en laiton avant de toucher la cible.",
    defaultModes: MULTI_MODES,
    defaultMinMotion: "balanced",
    social: true,
  },
  parry: {
    id: "parry",
    iteration: 7,
    group: "emotes",
    label: "Parade réflexe en plein vol",
    description: "Tape un projectile entrant avant l’impact pour le renvoyer à l’envoyeur.",
    defaultModes: MULTI_MODES,
    defaultMinMotion: "balanced",
    social: true,
  },
  signatureFx: {
    id: "signatureFx",
    iteration: 8,
    group: "ambiance",
    label: "Chorégraphies signatures",
    description: "Ondes de tam-tam, pluie de Koris rebondissants et sacre de couronne.",
    defaultModes: ALL_MODES,
    defaultMinMotion: "balanced",
    social: true,
  },
  hypeMeter: {
    id: "hypeMeter",
    iteration: 9,
    group: "ambiance",
    label: "Thermomètre de Hype & Rafale ×3",
    description: "Jauge d’ambiance (0–100 %) qui passe en Overdrive et débloque la salve ×3.",
    defaultModes: MULTI_MODES,
    defaultMinMotion: "balanced",
  },
  bubbleLikes: {
    id: "bubbleLikes",
    iteration: 9,
    group: "chat",
    label: "Likes sur bulles de chat",
    description: "Tapoter une bulle adverse lui ajoute un badge 🔥 et fait monter la Hype.",
    defaultModes: MULTI_MODES,
    defaultMinMotion: "lite",
    social: true,
    allowWhenMotionOff: true,
  },
  ngataZoom: {
    id: "ngataZoom",
    iteration: 10,
    group: "visual",
    label: "Micro-zoom caméra Ngata",
    description: "Léger zoom 1,035× sur le centre au 5e pli décisif.",
    defaultModes: ALL_MODES,
    defaultMinMotion: "balanced",
  },
};

export interface TableFeatureRule {
  enabled: boolean;
  modes: TableExperienceMode[];
  /** Déploiement progressif : 0 à 100 % des joueurs (hash stable uid + feature). */
  rolloutPct: number;
  /** Niveau minimal d’animation (sinon désactivé automatiquement par motionPolicy). */
  minMotion: TableExperienceMotion;
}

export interface TableChatConfig {
  allowFreeText: boolean;
  maxLength: number;
  cooldownMs: number;
  quickPhrases: string[];
}

export interface TableEmotesConfig {
  cooldownMs: number;
  maxPerMinute: number;
  defaultPackId: string;
}

export interface TableHypeConfig {
  overdriveAt: number;
  decayPerSec: number;
}

export const TABLE_LAYOUT_VARIANTS = [
  "classic",
  "squircle_rail",
  "diamond_sabot",
  "thumb_console",
  "octo_pro",
  "perspective_25d",
] as const;

export type TableLayoutVariant = typeof TABLE_LAYOUT_VARIANTS[number];

export interface TableLayoutMeta {
  id: TableLayoutVariant;
  iteration: number;
  name: string;
  tag: string;
  summary: string;
  surfaceHint: string;
}

export const TABLE_LAYOUT_META: Record<TableLayoutVariant, TableLayoutMeta> = {
  classic: {
    id: "classic",
    iteration: 0,
    name: "Actuelle (Salon Royal ovale)",
    tag: "Référence",
    summary: "Disposition d’origine conservée à l’identique : table ovale 999 px et ancrages historiques.",
    surfaceHint: "Référence",
  },
  squircle_rail: {
    id: "squircle_rail",
    iteration: 1,
    name: "Plateau Squircle & Rail Bas Unifié",
    tag: "Itération 1",
    summary: "Table plein-cadre à coins doux (+24 % feutre), diagonales 10h/2h à 3J, mains adverses entières et cockpit bas sur 1 ligne.",
    surfaceHint: "84 % utile",
  },
  diamond_sabot: {
    id: "diamond_sabot",
    iteration: 2,
    name: "Arène Losange & Sabot Déporté",
    tag: "Itération 2",
    summary: "La pioche glisse en sabot latéral après la donne pour agrandir les 4 dépôts au centre ; mains adverses posées sur le rebord.",
    surfaceHint: "89 % utile",
  },
  thumb_console: {
    id: "thumb_console",
    iteration: 3,
    name: "Pupitre Pouce-Bas & 3 Zones",
    tag: "Itération 3",
    summary: "Architecture 3 bandes sans superposition : tribune adverse avec éventails visibles, tapis pur, pupitre acajou ergonomique.",
    surfaceHint: "91 % utile",
  },
  octo_pro: {
    id: "octo_pro",
    iteration: 4,
    name: "Octogone & Rail Pro Adaptatif",
    tag: "Itération 4",
    summary: "Plateau octogonal à pans coupés en portrait et split 74/26 sur grand écran avec panneau tactile Pouvoirs & Chat direct.",
    surfaceHint: "94 % utile",
  },
  perspective_25d: {
    id: "perspective_25d",
    iteration: 5,
    name: "Perspective 2.5D & Orbite Arche",
    tag: "Itération 5 · 2.5D",
    summary: "Table 2.5D fuyante, capsules adverses avec mains réduites toujours visibles et contrôles en orbite sur l’Arche Soleil.",
    surfaceHint: "92 % utile",
  },
};

export interface TableLayoutConfig {
  /** Disposition active de la table (changée en temps réel depuis l'admin). */
  variant: TableLayoutVariant;
  /** Taille des mains adverses (55 à 100 %) sur les 5 nouvelles dispositions. */
  opponentHandScalePct: number;
}

export const DEFAULT_TABLE_LAYOUT_CONFIG: TableLayoutConfig = {
  variant: "classic",
  opponentHandScalePct: 75,
};

export const TABLE_EXPERIENCE_PRESET_IDS = [
  "iter_1",
  "iter_2",
  "iter_3",
  "iter_4",
  "iter_5",
  "iter_6",
  "iter_7",
  "iter_8",
  "iter_9",
  "iter_10",
] as const;

export type TableExperiencePresetId = typeof TABLE_EXPERIENCE_PRESET_IDS[number];
export type TableExperienceSelection = "none" | "custom" | TableExperiencePresetId;

export interface TableExperienceConfig {
  /** Interrupteur général d’urgence : false = table actuelle intacte pour 100 % des joueurs. */
  masterEnabled: boolean;
  /** Préréglage actif (indicatif pour l’admin). */
  activePresetId: TableExperienceSelection;
  /** Disposition géométrique temps réel de la table (indépendante des 10 briques FX). */
  layout: TableLayoutConfig;
  /** Liste d’UIDs testeurs qui voient les fonctions cochées même à rolloutPct = 0 %. */
  testerUids: string[];
  features: Record<TableFeatureId, TableFeatureRule>;
  chat: TableChatConfig;
  emotes: TableEmotesConfig;
  hype: TableHypeConfig;
}

export interface TableExperiencePreset {
  id: TableExperiencePresetId;
  iteration: number;
  name: string;
  tag: string;
  summary: string;
  enabledFeatures: readonly TableFeatureId[];
}

export const TABLE_EXPERIENCE_LIMITS = {
  maxTesterUids: 40,
  uidMaxLen: 128,
  opponentHandScalePct: { min: 55, max: 100 },
  chatMaxLength: { min: 20, max: 120 },
  chatCooldownMs: { min: 500, max: 10_000 },
  quickPhrasesMax: 12,
  quickPhraseMaxLen: 48,
  emoteCooldownMs: { min: 300, max: 10_000 },
  emoteMaxPerMinute: { min: 2, max: 60 },
  hypeOverdriveAt: { min: 40, max: 100 },
  hypeDecayPerSec: { min: 0, max: 10 },
} as const;

export const DEFAULT_QUICK_PHRASES: readonly string[] = [
  "Chô devant ! 🔥",
  "On gère ! 💪",
  "Bien joué 👌",
  "Attention au 3 !",
  "Ngata est à moi 👑",
  "Wandaful ! ✨",
];

export type ReactionKind = "bubble" | "throw" | "riposte" | "parry" | "rafale";

export const BUILTIN_EMOTE_PACKS: Record<string, readonly string[]> = {
  pack_classique: ["👍", "😂", "🔥", "😮", "🙏", "👑"],
  pack_quartier: ["🌶️", "🍅", "🥁", "🐓", "🔥", "😂"],
  pack_chefferie: ["👑", "🪙", "🥁", "💨", "🔥", "👀"],
  pack_elements: ["🧊", "⚡", "💣", "🔥", "🎯", "👏"],
};

/** Liste blanche serveur : seuls ces émojis peuvent être envoyés sur une table. */
export const ALLOWED_REACTION_EMOJIS: readonly string[] = Array.from(
  new Set([
    "👍", "😂", "🔥", "😮", "🙏",
    "🌶️", "🍅", "🪙", "👑", "🥁", "🐓",
    "🧊", "⚡", "💣", "🎯", "👏", "💨", "🥂", "😎", "👀", "💀",
  ]),
);

const ALLOWED_REACTION_SET = new Set<string>(ALLOWED_REACTION_EMOJIS);

export function isAllowedReactionEmoji(emoji: unknown): emoji is string {
  return typeof emoji === "string" && ALLOWED_REACTION_SET.has(emoji);
}

export function getEmotesForPack(packId?: string | null): readonly string[] {
  if (packId && packId in BUILTIN_EMOTE_PACKS) {
    return BUILTIN_EMOTE_PACKS[packId];
  }
  return BUILTIN_EMOTE_PACKS.pack_quartier;
}

function buildDefaultFeatureRules(): Record<TableFeatureId, TableFeatureRule> {
  const out = {} as Record<TableFeatureId, TableFeatureRule>;
  for (const id of TABLE_FEATURE_IDS) {
    const meta = TABLE_FEATURE_META[id];
    out[id] = {
      enabled: false,
      modes: [...meta.defaultModes],
      rolloutPct: 100,
      minMotion: meta.defaultMinMotion,
    };
  }
  return out;
}

export const DEFAULT_TABLE_EXPERIENCE_CONFIG: TableExperienceConfig = {
  masterEnabled: false,
  activePresetId: "none",
  layout: { ...DEFAULT_TABLE_LAYOUT_CONFIG },
  testerUids: [],
  features: buildDefaultFeatureRules(),
  chat: {
    allowFreeText: false,
    maxLength: 60,
    cooldownMs: 1500,
    quickPhrases: [...DEFAULT_QUICK_PHRASES],
  },
  emotes: {
    cooldownMs: 900,
    maxPerMinute: 20,
    defaultPackId: "pack_quartier",
  },
  hype: {
    overdriveAt: 75,
    decayPerSec: 2,
  },
};

export const TABLE_EXPERIENCE_PRESETS: readonly TableExperiencePreset[] = [
  {
    id: "iter_1",
    iteration: 1,
    name: "Salon Royal Sculpté",
    tag: "Fondation · Prestige",
    summary: "Plateau WebP sculpté, lancer d’émojis ciblé (roue radiale) et chat de table discret.",
    enabledFeatures: ["skinTextures", "emoteThrow", "tableChat"],
  },
  {
    id: "iter_2",
    iteration: 2,
    name: "Maquis Nocturne Neon-Mboa",
    tag: "Fondation · Festif",
    summary: "Ticker chat translucide sans gêner les cartes + Riposte express et combos d’émojis.",
    enabledFeatures: ["skinTextures", "emoteThrow", "tableChat", "chatTicker", "riposte"],
  },
  {
    id: "iter_3",
    iteration: 3,
    name: "Cour de Chefferie Solaire",
    tag: "Fondation · Solaire",
    summary: "Geste glisser-lancer tactile vers les sièges, plateau chaleureux et mode Focus.",
    enabledFeatures: ["skinTextures", "emoteThrow", "tableChat", "dragThrow", "focusMode"],
  },
  {
    id: "iter_4",
    iteration: 4,
    name: "Arène Esport 120 Hz",
    tag: "Fondation · Compétition",
    summary: "Lisibilité maximale, enseigne de tendance agrandie et mode Focus anti-distraction.",
    enabledFeatures: ["skinTextures", "emoteThrow", "tableChat", "focusMode"],
  },
  {
    id: "iter_5",
    iteration: 5,
    name: "Table Vivante Dynamique",
    tag: "Fondation · Réactive",
    summary: "Humeurs Calme/Tension/Ngata, teintes de pouvoir, tirs sur le pot et collisions en vol.",
    enabledFeatures: ["skinTextures", "emoteThrow", "tableChat", "potTarget", "midAirCollision", "moodStates"],
  },
  {
    id: "iter_6",
    iteration: 6,
    name: "Cinéma 2.5D & Tir Chargé",
    tag: "Légende · Cinéma",
    summary: "Parallaxe 2.5D, pile physique de jetons Nkap, appui long Méga-Tir et traces sur feutre.",
    enabledFeatures: [
      "skinTextures",
      "emoteThrow",
      "tableChat",
      "potTarget",
      "moodStates",
      "parallax25D",
      "chipStack",
      "chargedThrow",
      "feltDecals",
    ],
  },
  {
    id: "iter_7",
    iteration: 7,
    name: "Arène Pinball & Parade",
    tag: "Légende · Arcade",
    summary: "Ricochets sur les bandes en laiton, parade réflexe en plein vol et mode Focus.",
    enabledFeatures: [
      "skinTextures",
      "emoteThrow",
      "tableChat",
      "riposte",
      "dragThrow",
      "focusMode",
      "ricochet",
      "parry",
    ],
  },
  {
    id: "iter_8",
    iteration: 8,
    name: "Nuit des Griots & Tambours",
    tag: "Légende · Culture",
    summary: "Chorégraphies signatures (tam-tam, pluie de Koris, sacre), jetons Nkap et humeurs.",
    enabledFeatures: [
      "skinTextures",
      "emoteThrow",
      "tableChat",
      "potTarget",
      "moodStates",
      "chipStack",
      "signatureFx",
    ],
  },
  {
    id: "iter_9",
    iteration: 9,
    name: "Thermomètre de Hype & Overdrive",
    tag: "Légende · Électrique",
    summary: "Jauge d’ambiance 0–100 %, Overdrive avec Rafale ×3 et likes sur les bulles de chat.",
    enabledFeatures: [
      "skinTextures",
      "emoteThrow",
      "tableChat",
      "riposte",
      "potTarget",
      "moodStates",
      "hypeMeter",
      "bubbleLikes",
    ],
  },
  {
    id: "iter_10",
    iteration: 10,
    name: "Salon Ultime Modulaire",
    tag: "Édition Finale",
    summary: "Toutes les briques réunies : cosmétiques, Tir Chargé, Parade, Pot, Hype et zoom Ngata.",
    enabledFeatures: [...TABLE_FEATURE_IDS],
  },
];

const PACK_ID_RE = /^[a-z0-9_]{3,64}$/;
const UID_RE = /^[\w\-.:@]{2,128}$/;

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const isIntIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

const isMode = (value: unknown): value is TableExperienceMode =>
  typeof value === "string" && (TABLE_EXPERIENCE_MODES as readonly string[]).includes(value);

const isMotion = (value: unknown): value is TableExperienceMotion =>
  typeof value === "string" && (TABLE_EXPERIENCE_MOTIONS as readonly string[]).includes(value);

const isSelection = (value: unknown): value is TableExperienceSelection =>
  value === "none" || value === "custom" || (typeof value === "string" && (TABLE_EXPERIENCE_PRESET_IDS as readonly string[]).includes(value));

const isLayoutVariant = (value: unknown): value is TableLayoutVariant =>
  typeof value === "string" && (TABLE_LAYOUT_VARIANTS as readonly string[]).includes(value);

function dedupeModes(raw: unknown, fallback: readonly TableExperienceMode[]): TableExperienceMode[] {
  if (!Array.isArray(raw)) return [...fallback];
  const seen = new Set<TableExperienceMode>();
  for (const entry of raw) {
    if (isMode(entry)) seen.add(entry);
  }
  return Array.from(seen);
}

function normalizeTesterUids(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (UID_RE.test(trimmed)) {
      seen.add(trimmed);
      if (seen.size >= TABLE_EXPERIENCE_LIMITS.maxTesterUids) break;
    }
  }
  return Array.from(seen);
}

function normalizeQuickPhrases(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...DEFAULT_QUICK_PHRASES];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    out.push(trimmed.slice(0, TABLE_EXPERIENCE_LIMITS.quickPhraseMaxLen));
    if (out.length >= TABLE_EXPERIENCE_LIMITS.quickPhrasesMax) break;
  }
  return out.length > 0 ? out : [...DEFAULT_QUICK_PHRASES];
}

/** Lecture tolérante de `runtime_config/table_experience` (jamais d’exception sur un doc ancien/vide). */
export function normalizeTableExperienceConfig(raw: unknown): TableExperienceConfig {
  const source = asRecord(raw);
  const rawFeatures = asRecord(source.features);
  const features = {} as Record<TableFeatureId, TableFeatureRule>;

  for (const id of TABLE_FEATURE_IDS) {
    const meta = TABLE_FEATURE_META[id];
    const entry = asRecord(rawFeatures[id]);
    features[id] = {
      enabled: entry.enabled === true,
      modes: dedupeModes(entry.modes, meta.defaultModes),
      rolloutPct: isIntIn(entry.rolloutPct, 0, 100) ? entry.rolloutPct : 100,
      minMotion: isMotion(entry.minMotion) ? entry.minMotion : meta.defaultMinMotion,
    };
  }

  const rawLayout = asRecord(source.layout);
  const rawChat = asRecord(source.chat);
  const rawEmotes = asRecord(source.emotes);
  const rawHype = asRecord(source.hype);
  const defaultPackId =
    typeof rawEmotes.defaultPackId === "string" && PACK_ID_RE.test(rawEmotes.defaultPackId)
      ? rawEmotes.defaultPackId
      : DEFAULT_TABLE_EXPERIENCE_CONFIG.emotes.defaultPackId;

  return {
    masterEnabled: source.masterEnabled === true,
    activePresetId: isSelection(source.activePresetId) ? source.activePresetId : "none",
    layout: {
      variant: isLayoutVariant(rawLayout.variant) ? rawLayout.variant : DEFAULT_TABLE_LAYOUT_CONFIG.variant,
      opponentHandScalePct: isIntIn(
        rawLayout.opponentHandScalePct,
        TABLE_EXPERIENCE_LIMITS.opponentHandScalePct.min,
        TABLE_EXPERIENCE_LIMITS.opponentHandScalePct.max,
      )
        ? rawLayout.opponentHandScalePct
        : DEFAULT_TABLE_LAYOUT_CONFIG.opponentHandScalePct,
    },
    testerUids: normalizeTesterUids(source.testerUids),
    features,
    chat: {
      allowFreeText: rawChat.allowFreeText === true,
      maxLength: isIntIn(rawChat.maxLength, TABLE_EXPERIENCE_LIMITS.chatMaxLength.min, TABLE_EXPERIENCE_LIMITS.chatMaxLength.max)
        ? rawChat.maxLength
        : DEFAULT_TABLE_EXPERIENCE_CONFIG.chat.maxLength,
      cooldownMs: isIntIn(rawChat.cooldownMs, TABLE_EXPERIENCE_LIMITS.chatCooldownMs.min, TABLE_EXPERIENCE_LIMITS.chatCooldownMs.max)
        ? rawChat.cooldownMs
        : DEFAULT_TABLE_EXPERIENCE_CONFIG.chat.cooldownMs,
      quickPhrases: normalizeQuickPhrases(rawChat.quickPhrases),
    },
    emotes: {
      cooldownMs: isIntIn(rawEmotes.cooldownMs, TABLE_EXPERIENCE_LIMITS.emoteCooldownMs.min, TABLE_EXPERIENCE_LIMITS.emoteCooldownMs.max)
        ? rawEmotes.cooldownMs
        : DEFAULT_TABLE_EXPERIENCE_CONFIG.emotes.cooldownMs,
      maxPerMinute: isIntIn(rawEmotes.maxPerMinute, TABLE_EXPERIENCE_LIMITS.emoteMaxPerMinute.min, TABLE_EXPERIENCE_LIMITS.emoteMaxPerMinute.max)
        ? rawEmotes.maxPerMinute
        : DEFAULT_TABLE_EXPERIENCE_CONFIG.emotes.maxPerMinute,
      defaultPackId,
    },
    hype: {
      overdriveAt: isIntIn(rawHype.overdriveAt, TABLE_EXPERIENCE_LIMITS.hypeOverdriveAt.min, TABLE_EXPERIENCE_LIMITS.hypeOverdriveAt.max)
        ? rawHype.overdriveAt
        : DEFAULT_TABLE_EXPERIENCE_CONFIG.hype.overdriveAt,
      decayPerSec: isIntIn(rawHype.decayPerSec, TABLE_EXPERIENCE_LIMITS.hypeDecayPerSec.min, TABLE_EXPERIENCE_LIMITS.hypeDecayPerSec.max)
        ? rawHype.decayPerSec
        : DEFAULT_TABLE_EXPERIENCE_CONFIG.hype.decayPerSec,
    },
  };
}

/** Validation stricte côté serveur et avant enregistrement admin (renvoie la raison précise si invalide). */
export function getTableExperienceValidationError(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "Configuration absente ou mal formée.";
  const source = raw as Record<string, unknown>;
  if (typeof source.masterEnabled !== "boolean") return "L’interrupteur général doit être vrai ou faux.";
  if (source.activePresetId !== undefined && !isSelection(source.activePresetId)) return "Préréglage inconnu.";

  if (source.layout !== undefined) {
    if (!source.layout || typeof source.layout !== "object" || Array.isArray(source.layout)) {
      return "Section disposition de table invalide.";
    }
    const layout = source.layout as Record<string, unknown>;
    if (!isLayoutVariant(layout.variant)) {
      return "Variante de disposition de table inconnue.";
    }
    if (
      layout.opponentHandScalePct !== undefined &&
      !isIntIn(
        layout.opponentHandScalePct,
        TABLE_EXPERIENCE_LIMITS.opponentHandScalePct.min,
        TABLE_EXPERIENCE_LIMITS.opponentHandScalePct.max,
      )
    ) {
      return `Taille des mains adverses : entier entre ${TABLE_EXPERIENCE_LIMITS.opponentHandScalePct.min} et ${TABLE_EXPERIENCE_LIMITS.opponentHandScalePct.max} %.`;
    }
  }

  if (source.testerUids !== undefined) {
    if (!Array.isArray(source.testerUids) || source.testerUids.length > TABLE_EXPERIENCE_LIMITS.maxTesterUids) {
      return `Maximum ${TABLE_EXPERIENCE_LIMITS.maxTesterUids} UIDs testeurs autorisés.`;
    }
    for (const uid of source.testerUids) {
      if (typeof uid !== "string" || !UID_RE.test(uid.trim())) {
        return `UID testeur invalide (« ${String(uid).slice(0, 24)} » : 2 à 128 caractères sans espace).`;
      }
    }
  }

  if (!source.features || typeof source.features !== "object" || Array.isArray(source.features)) {
    return "Table des fonctionnalités manquante.";
  }
  const features = source.features as Record<string, unknown>;
  for (const id of TABLE_FEATURE_IDS) {
    const entry = features[id];
    const label = TABLE_FEATURE_META[id].label;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return `Règle manquante pour « ${label} ».`;
    const rule = entry as Record<string, unknown>;
    if (typeof rule.enabled !== "boolean") return `État invalide pour « ${label} ».`;
    if (!Array.isArray(rule.modes) || !rule.modes.every(isMode)) return `Modes invalides pour « ${label} ».`;
    if (!isIntIn(rule.rolloutPct, 0, 100)) return `Déploiement (%) de « ${label} » doit être un entier entre 0 et 100.`;
    if (!isMotion(rule.minMotion)) return `Niveau d’animation invalide pour « ${label} ».`;
  }

  if (!source.chat || typeof source.chat !== "object" || Array.isArray(source.chat)) return "Section chat manquante.";
  const chat = source.chat as Record<string, unknown>;
  if (typeof chat.allowFreeText !== "boolean") return "Option texte libre du chat invalide.";
  if (!isIntIn(chat.maxLength, TABLE_EXPERIENCE_LIMITS.chatMaxLength.min, TABLE_EXPERIENCE_LIMITS.chatMaxLength.max)) {
    return `Longueur max du chat : entre ${TABLE_EXPERIENCE_LIMITS.chatMaxLength.min} et ${TABLE_EXPERIENCE_LIMITS.chatMaxLength.max} caractères.`;
  }
  if (!isIntIn(chat.cooldownMs, TABLE_EXPERIENCE_LIMITS.chatCooldownMs.min, TABLE_EXPERIENCE_LIMITS.chatCooldownMs.max)) {
    return `Délai du chat : entre ${TABLE_EXPERIENCE_LIMITS.chatCooldownMs.min} et ${TABLE_EXPERIENCE_LIMITS.chatCooldownMs.max} ms.`;
  }
  if (!Array.isArray(chat.quickPhrases) || chat.quickPhrases.length === 0 || chat.quickPhrases.length > TABLE_EXPERIENCE_LIMITS.quickPhrasesMax) {
    return `Phrases rapides : entre 1 et ${TABLE_EXPERIENCE_LIMITS.quickPhrasesMax} lignes requises.`;
  }
  for (const phrase of chat.quickPhrases) {
    if (typeof phrase !== "string") return "Une phrase rapide n’est pas un texte valide.";
    const trimmed = phrase.trim();
    if (trimmed.length === 0 || trimmed.length > TABLE_EXPERIENCE_LIMITS.quickPhraseMaxLen) {
      return `Chaque phrase rapide doit contenir entre 1 et ${TABLE_EXPERIENCE_LIMITS.quickPhraseMaxLen} caractères.`;
    }
  }

  if (!source.emotes || typeof source.emotes !== "object" || Array.isArray(source.emotes)) return "Section émojis manquante.";
  const emotes = source.emotes as Record<string, unknown>;
  if (!isIntIn(emotes.cooldownMs, TABLE_EXPERIENCE_LIMITS.emoteCooldownMs.min, TABLE_EXPERIENCE_LIMITS.emoteCooldownMs.max)) {
    return `Délai entre 2 émojis : entre ${TABLE_EXPERIENCE_LIMITS.emoteCooldownMs.min} et ${TABLE_EXPERIENCE_LIMITS.emoteCooldownMs.max} ms.`;
  }
  if (!isIntIn(emotes.maxPerMinute, TABLE_EXPERIENCE_LIMITS.emoteMaxPerMinute.min, TABLE_EXPERIENCE_LIMITS.emoteMaxPerMinute.max)) {
    return `Plafond émojis/min : entre ${TABLE_EXPERIENCE_LIMITS.emoteMaxPerMinute.min} et ${TABLE_EXPERIENCE_LIMITS.emoteMaxPerMinute.max}.`;
  }
  if (typeof emotes.defaultPackId !== "string" || !PACK_ID_RE.test(emotes.defaultPackId)) {
    return "Pack d’émojis par défaut invalide (3–64 caractères minuscules, chiffres ou « _ », ex. pack_quartier).";
  }

  if (!source.hype || typeof source.hype !== "object" || Array.isArray(source.hype)) return "Section Hype manquante.";
  const hype = source.hype as Record<string, unknown>;
  if (!isIntIn(hype.overdriveAt, TABLE_EXPERIENCE_LIMITS.hypeOverdriveAt.min, TABLE_EXPERIENCE_LIMITS.hypeOverdriveAt.max)) {
    return `Seuil Overdrive Hype : entre ${TABLE_EXPERIENCE_LIMITS.hypeOverdriveAt.min} et ${TABLE_EXPERIENCE_LIMITS.hypeOverdriveAt.max} %.`;
  }
  if (!isIntIn(hype.decayPerSec, TABLE_EXPERIENCE_LIMITS.hypeDecayPerSec.min, TABLE_EXPERIENCE_LIMITS.hypeDecayPerSec.max)) {
    return `Refroidissement Hype : entre ${TABLE_EXPERIENCE_LIMITS.hypeDecayPerSec.min} et ${TABLE_EXPERIENCE_LIMITS.hypeDecayPerSec.max} par seconde.`;
  }

  return null;
}

/** Validation stricte côté serveur et avant enregistrement admin. */
export function validateTableExperienceConfig(raw: unknown): boolean {
  return getTableExperienceValidationError(raw) === null;
}

/** Applique un des 10 préréglages d’itération en conservant les testeurs, le chat et les bornes. */
export function applyTableExperiencePreset(
  current: TableExperienceConfig,
  presetId: TableExperiencePresetId | "none",
): TableExperienceConfig {
  if (presetId === "none") {
    const features = {} as Record<TableFeatureId, TableFeatureRule>;
    for (const id of TABLE_FEATURE_IDS) {
      features[id] = { ...current.features[id], enabled: false };
    }
    return { ...current, masterEnabled: false, activePresetId: "none", features };
  }

  const preset = TABLE_EXPERIENCE_PRESETS.find((item) => item.id === presetId);
  if (!preset) return current;
  const enabledSet = new Set<TableFeatureId>(preset.enabledFeatures);
  const features = {} as Record<TableFeatureId, TableFeatureRule>;
  for (const id of TABLE_FEATURE_IDS) {
    const prev = current.features[id];
    features[id] = {
      ...prev,
      enabled: enabledSet.has(id),
      modes: prev.modes.length > 0 ? [...prev.modes] : [...TABLE_FEATURE_META[id].defaultModes],
    };
  }
  return {
    ...current,
    masterEnabled: true,
    activePresetId: presetId,
    features,
  };
}

/** Hash FNV-1a déterministe → seau 0..99 pour déploiement progressif par joueur et par fonction. */
export function stableRolloutBucket(uid: string, featureId: TableFeatureId): number {
  const key = `${uid}:${featureId}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 100;
}

const MOTION_RANK: Record<TableExperienceMotionInput, number> = {
  off: -1,
  lite: 0,
  balanced: 1,
  full: 2,
};

export interface TableFeatureContext {
  mode: TableExperienceMode;
  uid?: string | null;
  motionLevel: TableExperienceMotionInput;
  /** Réglage joueur « Chat & émojis à la table » (true par défaut). */
  playerSocialEnabled?: boolean;
}

export type ResolvedTableFeatures = Record<TableFeatureId, boolean> & {
  /** Vrai si au moins une fonctionnalité de l’expérience de table est active. */
  anyEnabled: boolean;
};

/** Seule source de vérité : résout ce qui est actif pour CETTE partie, CE joueur et CET appareil. */
export function resolveTableFeatures(
  config: TableExperienceConfig,
  context: TableFeatureContext,
): ResolvedTableFeatures {
  const result = {} as Record<TableFeatureId, boolean>;
  let anyEnabled = false;

  if (!config.masterEnabled) {
    for (const id of TABLE_FEATURE_IDS) result[id] = false;
    return { ...result, anyEnabled: false };
  }

  const uid = context.uid?.trim() || "";
  const isTester = Boolean(uid && config.testerUids.includes(uid));
  const socialAllowed = context.playerSocialEnabled !== false;
  const currentMotion = MOTION_RANK[context.motionLevel];

  for (const id of TABLE_FEATURE_IDS) {
    const meta = TABLE_FEATURE_META[id];
    const rule = config.features[id];

    if (!rule || !rule.enabled) {
      result[id] = false;
      continue;
    }
    if (meta.social && !socialAllowed) {
      result[id] = false;
      continue;
    }
    if (!rule.modes.includes(context.mode)) {
      result[id] = false;
      continue;
    }
    if (context.motionLevel === "off") {
      if (!meta.allowWhenMotionOff) {
        result[id] = false;
        continue;
      }
    } else if (currentMotion < MOTION_RANK[rule.minMotion]) {
      result[id] = false;
      continue;
    }

    let rolledIn: boolean;
    if (isTester || rule.rolloutPct >= 100) {
      rolledIn = true;
    } else if (rule.rolloutPct <= 0 || !uid) {
      rolledIn = false;
    } else {
      rolledIn = stableRolloutBucket(uid, id) < rule.rolloutPct;
    }

    result[id] = rolledIn;
    if (rolledIn) anyEnabled = true;
  }

  return { ...result, anyEnabled };
}
