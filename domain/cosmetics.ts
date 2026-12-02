/* ═══════════════ Cosmétiques (phase 5) ═══════════════
   Catalogue géré dans l'admin (cosmetics/{id}), gagné via la récompense
   { type: "cosmetic" }, possédé dans inventories/{uid}.cosmetics, équipé
   dans players/{uid}.equippedCosmetics (public, copie dénormalisée pour
   l'affichage à la table, au classement et sur le profil).

   Un « Style d'animation » (atelier, phase G5) porte ses réglages dans
   `style` : ils sont copiés avec lui pour que tous les joueurs voient les
   mouvements de son propriétaire à ses couleurs. */

import { readAnimStyle, validateAnimStyle, type AnimStyle } from "../engine/anim/style";
import type { AssetPackId, AssetPackScope } from "./assetPacks";
import { isCardFaceId, readCardFaceConfig, type CardFaceConfig } from "./cardFaces";
import {
  isPowerBorderId,
  isPowerBorderParticlesMode,
  isPowerCardTextLayout,
  readPowerBorderConfig,
  type PowerBorderConfig,
} from "./powerBorders";
import { isAllowedReactionEmoji } from "./tableExperience";

export type CosmeticItemType =
  | "card_back"
  | "card_face"
  | "hand_arc"
  | "table_skin"
  | "power_border"
  | "power_pack"
  | "ui_pack"
  | "system_pack"
  | "emote_pack"
  | "avatar_frame"
  | "badge"
  | "title"
  | "anim_style";

export type CosmeticType = CosmeticItemType | "bundle";
export type CosmeticRarity = "commun" | "rare" | "epique" | "legendaire";
export type CosmeticSlot =
  | "cardBack"
  | "cardFace"
  | "handArc"
  | "tableSkin"
  | "powerBorder"
  | "powerPack"
  | "uiPack"
  | "systemPack"
  | "emotePack"
  | "avatarFrame"
  | "badge"
  | "title"
  | "animStyle";

export const COSMETIC_ITEM_TYPES: CosmeticItemType[] = [
  "card_back",
  "card_face",
  "hand_arc",
  "table_skin",
  "power_border",
  "power_pack",
  "ui_pack",
  "system_pack",
  "emote_pack",
  "avatar_frame",
  "badge",
  "title",
  "anim_style",
];

export const COSMETIC_TYPES: CosmeticType[] = [
  ...COSMETIC_ITEM_TYPES,
  "bundle",
];
export const COSMETIC_RARITIES: CosmeticRarity[] = ["commun", "rare", "epique", "legendaire"];

export const COSMETIC_BUNDLE_MIN_ITEMS = 2;
export const COSMETIC_BUNDLE_MAX_ITEMS = COSMETIC_ITEM_TYPES.length;

export const COSMETIC_SLOT: Record<CosmeticItemType, CosmeticSlot> = {
  card_back: "cardBack",
  card_face: "cardFace",
  hand_arc: "handArc",
  table_skin: "tableSkin",
  power_border: "powerBorder",
  power_pack: "powerPack",
  ui_pack: "uiPack",
  system_pack: "systemPack",
  emote_pack: "emotePack",
  avatar_frame: "avatarFrame",
  badge: "badge",
  title: "title",
  anim_style: "animStyle",
};

export const COSMETIC_TYPE_FOR_SLOT: Record<CosmeticSlot, CosmeticItemType> = {
  cardBack: "card_back",
  cardFace: "card_face",
  handArc: "hand_arc",
  tableSkin: "table_skin",
  powerBorder: "power_border",
  powerPack: "power_pack",
  uiPack: "ui_pack",
  systemPack: "system_pack",
  emotePack: "emote_pack",
  avatarFrame: "avatar_frame",
  badge: "badge",
  title: "title",
  animStyle: "anim_style",
};

export const COSMETIC_TYPE_LABELS: Record<CosmeticType, string> = {
  card_back: "Dos de carte",
  card_face: "Face de carte",
  hand_arc: "Arche de main",
  table_skin: "Plateau de table",
  power_border: "Bordure Pouvoir",
  power_pack: "Pack cartes Pouvoir",
  ui_pack: "Thème d’interface",
  system_pack: "Pack système",
  emote_pack: "Pack d’émojis",
  avatar_frame: "Cadre d’avatar",
  badge: "Badge",
  title: "Titre",
  anim_style: "Style d’animation",
  bundle: "Ensemble cosmétique",
};

export function isCosmeticBundle(cosmetic: Pick<CosmeticDefinition, "type">): boolean {
  return cosmetic.type === "bundle";
}

export function cosmeticSlotFor(type: CosmeticType): CosmeticSlot | null {
  return type === "bundle" ? null : COSMETIC_SLOT[type];
}

export const COSMETIC_PACK_SCOPE: Partial<Record<CosmeticType, AssetPackScope>> = {
  power_pack: "powers",
  ui_pack: "interface",
  system_pack: "system",
};

/** Types sans image obligatoire : titre, style, pack d'émojis, face, bordure, pack d'assets ou ensemble (aperçu composite auto). */
const IMAGE_OPTIONAL: CosmeticType[] = [
  "title",
  "anim_style",
  "emote_pack",
  "card_face",
  "power_border",
  "power_pack",
  "ui_pack",
  "system_pack",
  "bundle",
];

/** Doublon gagné : converti en cauris selon la rareté. */
export const COSMETIC_DUPLICATE_CAURIS: Record<CosmeticRarity, number> = {
  commun: 10, rare: 25, epique: 60, legendaire: 150,
};

export interface CosmeticDefinition {
  id: string;
  type: CosmeticType;
  name: string;
  description?: string;
  /** Image (facultative pour titre, style, pack d'émojis, face, bordure, pack d'assets ou ensemble). */
  imageUrl?: string;
  rarity: CosmeticRarity;
  /** Actif : visible dans le catalogue et attribuable. */
  published: boolean;
  /** Réglages d'un style d'animation (type « anim_style » seulement). */
  style?: AnimStyle;
  /** Liste d'émojis du pack (type « emote_pack » seulement, 3 à 8 émojis autorisés). */
  emotes?: string[];
  /** Réglage de face des cartes à jouer 3→10 (type « card_face » seulement). */
  cardFace?: CardFaceConfig;
  /** Réglage de bordure/particules des cartes Pouvoir (type « power_border » seulement). */
  powerBorder?: PowerBorderConfig;
  /** Identifiant du pack d'assets (types « power_pack », « ui_pack » ou « system_pack » seulement). */
  assetPackId?: AssetPackId;
  /** Pièces incluses dans un ensemble cosmétique (type « bundle » seulement, 2 à 13 pièces de types distincts). */
  bundleItems?: string[];
}

/** Copie affichable d'un cosmétique équipé (identité personnelle du joueur). */
export interface EquippedCosmetic {
  id: string;
  name: string;
  rarity: CosmeticRarity;
  imageUrl?: string;
  style?: AnimStyle;
  emotes?: string[];
  cardFace?: CardFaceConfig;
  powerBorder?: PowerBorderConfig;
  assetPackId?: AssetPackId;
}

export type PlayerCosmetics = Partial<Record<CosmeticSlot, EquippedCosmetic>>;

export const COSMETIC_DEFAULTS_DOC = "cosmetics_defaults";
export const COSMETIC_IDENTITY_DOC = "cosmetics_identity";

export interface CosmeticIdentityConfig {
  /** Active l'identité cosmétique personnelle (un joueur qui possède & active un asset le voit comme son identité). */
  enabled: boolean;
  /** Types cosmétiques que les joueurs sont autorisés à équiper comme identité personnelle. */
  enabledTypes: CosmeticType[];
  /** Affiche la carte récapitulative « Mon identité » dans le profil et la collection. */
  showIdentityCard: boolean;
  /** Si actif, un joueur équipé d'un plateau de table le voit toujours en partie même sans l'option globale Plateaux texturés. */
  allowPersonalTableSkinAlways: boolean;
}

export const DEFAULT_COSMETIC_IDENTITY_CONFIG: CosmeticIdentityConfig = {
  enabled: true,
  enabledTypes: [...COSMETIC_ITEM_TYPES],
  showIdentityCard: true,
  allowPersonalTableSkinAlways: true,
};

export interface DefaultCosmeticChoice {
  /** Identifiant d'un cosmétique du catalogue (si choisi dans le catalogue). */
  cosmeticId?: string;
  /** Nom lisible affiché dans l'admin et la collection. */
  name?: string;
  /** Asset image configuré comme valeur par défaut globale. */
  imageUrl: string;
}

export interface DefaultCosmeticsConfig {
  cardBack?: DefaultCosmeticChoice;
  handArc?: DefaultCosmeticChoice;
  tableSkin?: DefaultCosmeticChoice;
}

export type DefaultCosmeticSlot = keyof DefaultCosmeticsConfig;

const ID = /^[a-z0-9_]{3,64}$/;
const IMAGE = /^(\/[\w\-./]+|https?:\/\/[\w\-.]+(:\d+)?\/[\w\-./%]*)$/;
const PACK_ID = /^[a-z0-9][a-z0-9-]{1,62}$/;

export function isValidCosmeticImageUrl(value: unknown): value is string {
  return typeof value === "string" && IMAGE.test(value);
}

export function isValidCosmeticAssetPackId(value: unknown): value is AssetPackId {
  return typeof value === "string" && PACK_ID.test(value);
}

export function validateCosmetic(cosmetic: CosmeticDefinition): Array<{ path: string; message: string }> {
  const issues: Array<{ path: string; message: string }> = [];
  if (!ID.test(cosmetic.id)) issues.push({ path: "id", message: "Identifiant : 3 à 64 caractères a-z, 0-9 ou _." });
  if (!COSMETIC_TYPES.includes(cosmetic.type)) issues.push({ path: "type", message: "Type inconnu." });
  if (!COSMETIC_RARITIES.includes(cosmetic.rarity)) issues.push({ path: "rarity", message: "Rareté inconnue." });
  if (cosmetic.name.trim().length < 2 || cosmetic.name.length > 40) issues.push({ path: "name", message: "Nom : 2 à 40 caractères." });
  if ((cosmetic.description ?? "").length > 160) issues.push({ path: "description", message: "Description : 160 caractères maximum." });
  if (!IMAGE_OPTIONAL.includes(cosmetic.type) && !cosmetic.imageUrl) issues.push({ path: "imageUrl", message: "Image requise pour ce type de cosmétique." });
  if (cosmetic.imageUrl && !IMAGE.test(cosmetic.imageUrl)) issues.push({ path: "imageUrl", message: "Image : chemin /… ou URL http(s)." });
  if (cosmetic.type === "anim_style") {
    if (cosmetic.style === undefined) issues.push({ path: "style", message: "Réglages du style requis." });
    else issues.push(...validateAnimStyle(cosmetic.style, "style"));
  } else if (cosmetic.style !== undefined) {
    issues.push({ path: "style", message: "Seul un style d'animation a des réglages d'animation." });
  }
  if (cosmetic.type === "emote_pack") {
    if (!Array.isArray(cosmetic.emotes) || cosmetic.emotes.length < 3 || cosmetic.emotes.length > 8) {
      issues.push({ path: "emotes", message: "Un pack d'émojis doit contenir entre 3 et 8 émojis." });
    } else if (!cosmetic.emotes.every(isAllowedReactionEmoji)) {
      issues.push({ path: "emotes", message: "Un ou plusieurs émojis ne font pas partie de la liste autorisée." });
    }
  } else if (cosmetic.emotes !== undefined) {
    issues.push({ path: "emotes", message: "Seul un pack d'émojis possède une liste d'émojis." });
  }
  if (cosmetic.type === "card_face") {
    if (!cosmetic.cardFace || !isCardFaceId(cosmetic.cardFace.face)) {
      issues.push({ path: "cardFace", message: "Style de face de carte requis et valide." });
    }
  } else if (cosmetic.cardFace !== undefined) {
    issues.push({ path: "cardFace", message: "Seule une face de carte porte un réglage de face." });
  }
  if (cosmetic.type === "power_border") {
    if (!cosmetic.powerBorder || !isPowerBorderId(cosmetic.powerBorder.border)) {
      issues.push({ path: "powerBorder", message: "Style de bordure Pouvoir requis et valide." });
    } else {
      if (!isPowerBorderParticlesMode(cosmetic.powerBorder.particles)) {
        issues.push({ path: "powerBorder", message: "Mode de particules invalide." });
      }
      if (!isPowerCardTextLayout(cosmetic.powerBorder.textLayout)) {
        issues.push({ path: "powerBorder", message: "Style de texte de carte invalide." });
      }
    }
  } else if (cosmetic.powerBorder !== undefined) {
    issues.push({ path: "powerBorder", message: "Seule une bordure Pouvoir porte un réglage de bordure." });
  }
  if (COSMETIC_PACK_SCOPE[cosmetic.type]) {
    if (!isValidCosmeticAssetPackId(cosmetic.assetPackId)) {
      issues.push({ path: "assetPackId", message: "Identifiant de pack d'assets requis." });
    }
  } else if (cosmetic.assetPackId !== undefined) {
    issues.push({ path: "assetPackId", message: "Seul un pack d'assets (Pouvoir, Interface ou Système) porte un assetPackId." });
  }
  if (cosmetic.type === "bundle") {
    if (
      !Array.isArray(cosmetic.bundleItems)
      || cosmetic.bundleItems.length < COSMETIC_BUNDLE_MIN_ITEMS
      || cosmetic.bundleItems.length > COSMETIC_BUNDLE_MAX_ITEMS
    ) {
      issues.push({
        path: "bundleItems",
        message: `Un ensemble cosmétique doit contenir entre ${COSMETIC_BUNDLE_MIN_ITEMS} et ${COSMETIC_BUNDLE_MAX_ITEMS} éléments.`,
      });
    } else {
      const seen = new Set<string>();
      for (const itemId of cosmetic.bundleItems) {
        if (typeof itemId !== "string" || !ID.test(itemId)) {
          issues.push({ path: "bundleItems", message: `Identifiant de pièce invalide : « ${String(itemId).slice(0, 32)} ».` });
          break;
        }
        if (itemId === cosmetic.id) {
          issues.push({ path: "bundleItems", message: "Un ensemble ne peut pas s'inclure lui-même." });
          break;
        }
        if (seen.has(itemId)) {
          issues.push({ path: "bundleItems", message: "Chaque pièce d'un ensemble doit être unique." });
          break;
        }
        seen.add(itemId);
      }
    }
  } else if (cosmetic.bundleItems !== undefined) {
    issues.push({ path: "bundleItems", message: "Seul un ensemble cosmétique porte une liste d'éléments (bundleItems)." });
  }
  return issues;
}

/** Valide les références d'un ensemble cosmétique contre le catalogue : existence, pas d'imbrication, 1 pièce max par emplacement. */
export function validateCosmeticBundleItems(
  bundle: Pick<CosmeticDefinition, "id" | "type" | "bundleItems">,
  catalogById: ReadonlyMap<string, CosmeticDefinition>,
): Array<{ path: string; message: string }> {
  if (bundle.type !== "bundle" || !Array.isArray(bundle.bundleItems)) return [];
  const issues: Array<{ path: string; message: string }> = [];
  const seenTypes = new Set<CosmeticType>();
  for (const itemId of bundle.bundleItems) {
    const item = catalogById.get(itemId);
    if (!item) {
      issues.push({ path: "bundleItems", message: `Pièce introuvable dans le catalogue : ${itemId}.` });
      continue;
    }
    if (item.type === "bundle") {
      issues.push({ path: "bundleItems", message: `Impossible d'imbriquer un ensemble dans un autre (« ${item.name} »).` });
      continue;
    }
    if (seenTypes.has(item.type)) {
      issues.push({
        path: "bundleItems",
        message: `Un ensemble ne peut contenir qu'une seule pièce par type (doublon : ${COSMETIC_TYPE_LABELS[item.type]}).`,
      });
    }
    seenTypes.add(item.type);
  }
  return issues;
}

/** Résout les pièces unitaires d'un ensemble cosmétique depuis un catalogue indexé. */
export function resolveBundleComponents(
  bundle: Pick<CosmeticDefinition, "type" | "bundleItems">,
  catalogById: ReadonlyMap<string, CosmeticDefinition>,
): CosmeticDefinition[] {
  if (bundle.type !== "bundle" || !Array.isArray(bundle.bundleItems)) return [];
  const out: CosmeticDefinition[] = [];
  for (const id of bundle.bundleItems) {
    const item = catalogById.get(id);
    if (item && item.type !== "bundle") out.push(item);
  }
  return out;
}

/** Indique si toutes les pièces actives d'un ensemble sont actuellement équipées par le joueur. */
export function isBundleFullyEquipped(
  bundle: Pick<CosmeticDefinition, "type" | "bundleItems">,
  equipped: PlayerCosmetics,
  catalogById: ReadonlyMap<string, CosmeticDefinition>,
  identityConfig?: CosmeticIdentityConfig,
): boolean {
  const pieces = resolveBundleComponents(bundle, catalogById).filter((piece) =>
    identityConfig ? isCosmeticTypeEnabled(identityConfig, piece.type) : true,
  );
  if (pieces.length === 0) return false;
  return pieces.every((piece) => {
    const slot = cosmeticSlotFor(piece.type);
    return Boolean(slot && equipped[slot]?.id === piece.id);
  });
}

export function equippedCopy(cosmetic: CosmeticDefinition): EquippedCosmetic {
  return {
    id: cosmetic.id, name: cosmetic.name, rarity: cosmetic.rarity,
    ...(cosmetic.imageUrl ? { imageUrl: cosmetic.imageUrl } : {}),
    ...(cosmetic.type === "anim_style" && cosmetic.style ? { style: cosmetic.style } : {}),
    ...(cosmetic.type === "emote_pack" && cosmetic.emotes?.length ? { emotes: cosmetic.emotes } : {}),
    ...(cosmetic.type === "card_face" && cosmetic.cardFace ? { cardFace: readCardFaceConfig(cosmetic.cardFace) } : {}),
    ...(cosmetic.type === "power_border" && cosmetic.powerBorder ? { powerBorder: readPowerBorderConfig(cosmetic.powerBorder) } : {}),
    ...(COSMETIC_PACK_SCOPE[cosmetic.type] && isValidCosmeticAssetPackId(cosmetic.assetPackId) ? { assetPackId: cosmetic.assetPackId } : {}),
  };
}

/** Lecture tolérante de players/{uid}.equippedCosmetics. */
export function readPlayerCosmetics(raw: unknown): PlayerCosmetics {
  const source = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const out: PlayerCosmetics = {};
  for (const slot of Object.values(COSMETIC_SLOT)) {
    const item = source[slot] as Partial<EquippedCosmetic> | null | undefined;
    if (item && typeof item.id === "string" && typeof item.name === "string") {
      const style = slot === "animStyle" ? readAnimStyle(item.style) : null;
      const emotes =
        slot === "emotePack" && Array.isArray(item.emotes)
          ? item.emotes.filter(isAllowedReactionEmoji).slice(0, 8)
          : undefined;
      const cardFace = slot === "cardFace" && item.cardFace ? readCardFaceConfig(item.cardFace) : undefined;
      const powerBorder = slot === "powerBorder" && item.powerBorder ? readPowerBorderConfig(item.powerBorder) : undefined;
      const assetPackId =
        (slot === "powerPack" || slot === "uiPack" || slot === "systemPack") && isValidCosmeticAssetPackId(item.assetPackId)
          ? item.assetPackId
          : undefined;
      out[slot] = {
        id: item.id, name: item.name, rarity: (COSMETIC_RARITIES.includes(item.rarity as CosmeticRarity) ? item.rarity : "commun") as CosmeticRarity,
        ...(typeof item.imageUrl === "string" ? { imageUrl: item.imageUrl } : {}),
        ...(style ? { style } : {}),
        ...(emotes && emotes.length >= 3 ? { emotes } : {}),
        ...(cardFace ? { cardFace } : {}),
        ...(powerBorder ? { powerBorder } : {}),
        ...(assetPackId ? { assetPackId } : {}),
      };
    }
  }
  return out;
}

/** Cosmétiques montrés aux autres (classement) : cadre, badge, titre. */
export function displayCosmetics(cosmetics: PlayerCosmetics): PlayerCosmetics {
  const { avatarFrame, badge, title } = cosmetics;
  return { ...(avatarFrame ? { avatarFrame } : {}), ...(badge ? { badge } : {}), ...(title ? { title } : {}) };
}

/** Lecture tolérante de runtime_config/cosmetics_identity (configuration admin de l'identité cosmétique joueur). */
export function readCosmeticIdentityConfig(raw: unknown): CosmeticIdentityConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_COSMETIC_IDENTITY_CONFIG, enabledTypes: [...COSMETIC_ITEM_TYPES] };
  }
  const source = raw as Record<string, unknown>;
  const enabled = typeof source.enabled === "boolean" ? source.enabled : DEFAULT_COSMETIC_IDENTITY_CONFIG.enabled;
  const showIdentityCard =
    typeof source.showIdentityCard === "boolean"
      ? source.showIdentityCard
      : DEFAULT_COSMETIC_IDENTITY_CONFIG.showIdentityCard;
  const allowPersonalTableSkinAlways =
    typeof source.allowPersonalTableSkinAlways === "boolean"
      ? source.allowPersonalTableSkinAlways
      : DEFAULT_COSMETIC_IDENTITY_CONFIG.allowPersonalTableSkinAlways;
  let enabledTypes: CosmeticType[] = [...COSMETIC_ITEM_TYPES];
  if (Array.isArray(source.enabledTypes)) {
    const seen = new Set<CosmeticType>();
    enabledTypes = [];
    for (const entry of source.enabledTypes) {
      if (typeof entry === "string" && (COSMETIC_ITEM_TYPES as readonly string[]).includes(entry)) {
        const t = entry as CosmeticItemType;
        if (!seen.has(t)) {
          seen.add(t);
          enabledTypes.push(t);
        }
      }
    }
  }
  return { enabled, enabledTypes, showIdentityCard, allowPersonalTableSkinAlways };
}

export function validateCosmeticIdentityConfig(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "Configuration d'identité cosmétique invalide.";
  const source = raw as Record<string, unknown>;
  if (typeof source.enabled !== "boolean") return "Le champ enabled doit être un booléen.";
  if (!Array.isArray(source.enabledTypes)) return "enabledTypes doit être une liste de types cosmétiques.";
  for (const entry of source.enabledTypes) {
    if (typeof entry !== "string" || !(COSMETIC_TYPES as readonly string[]).includes(entry)) {
      return `Type cosmétique inconnu : ${String(entry).slice(0, 32)}`;
    }
  }
  if (source.showIdentityCard !== undefined && typeof source.showIdentityCard !== "boolean") {
    return "showIdentityCard doit être un booléen.";
  }
  if (source.allowPersonalTableSkinAlways !== undefined && typeof source.allowPersonalTableSkinAlways !== "boolean") {
    return "allowPersonalTableSkinAlways doit être un booléen.";
  }
  return null;
}

export function isCosmeticTypeEnabled(config: CosmeticIdentityConfig, type: CosmeticType): boolean {
  if (!config.enabled) return false;
  if (type === "bundle") return config.enabledTypes.length > 0;
  return config.enabledTypes.includes(type);
}

/** Filtre les cosmétiques équipés d'un joueur selon les types autorisés par l'admin. */
export function filterPlayerCosmeticsByConfig(
  cosmetics: PlayerCosmetics,
  config: CosmeticIdentityConfig,
): PlayerCosmetics {
  if (!config.enabled) return {};
  const out: PlayerCosmetics = {};
  for (const slot of Object.values(COSMETIC_SLOT)) {
    const item = cosmetics[slot];
    if (!item) continue;
    if (config.enabledTypes.includes(COSMETIC_TYPE_FOR_SLOT[slot])) {
      out[slot] = item;
    }
  }
  return out;
}

/** Lecture tolérante de runtime_config/cosmetics_defaults (visuels par défaut configurés en admin). */
export function readDefaultCosmetics(raw: unknown): DefaultCosmeticsConfig {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: DefaultCosmeticsConfig = {};
  for (const slot of ["cardBack", "handArc", "tableSkin"] as const) {
    const entry = source[slot] as Partial<DefaultCosmeticChoice> | null | undefined;
    if (entry && isValidCosmeticImageUrl(entry.imageUrl)) {
      out[slot] = {
        imageUrl: entry.imageUrl,
        ...(typeof entry.cosmeticId === "string" && ID.test(entry.cosmeticId) ? { cosmeticId: entry.cosmeticId } : {}),
        ...(typeof entry.name === "string" && entry.name.trim() ? { name: entry.name.trim().slice(0, 40) } : {}),
      };
    }
  }
  return out;
}
