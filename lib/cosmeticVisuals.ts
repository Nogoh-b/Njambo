/* ═══════════════ Helpers visuels & catalogue d'assets cosmétiques ═══════════════
   Permet à la console admin (`/admin/cosmetiques` & `/admin/boutique`) et aux
   écrans joueur (`ShopScreen` & `CosmeticCollection`) d'exposer, prévisualiser
   et importer en 1 clic TOUS les assets présents dans Cosmétiques comme
   cosmétiques d'identité personnelle joueur :
   - Dos de cartes, Arches de main, Plateaux de table
   - Faces des cartes à jouer (3→10)
   - Bordures & particules des cartes Pouvoir
   - Packs d'illustrations Pouvoir, Thèmes d'interface, Packs d'assets système */

import { BUILTIN_TABLE_COSMETICS } from "@/config/tableCosmeticAssets";
import {
  CARD_FACES,
  COSMETIC_TYPE_LABELS,
  POWER_BORDERS,
  assetPackUrl,
  assetPacksForScope,
  powerPackThumbUrl,
  type AssetPackId,
  type CosmeticDefinition,
  type CosmeticRarity,
  type CosmeticType,
  type Price,
} from "@/domain";

export type CosmeticFamilyKey = "table" | "card_face" | "power_border" | "packs" | "profile";

export const COSMETIC_IDENTITY_GROUPS: ReadonlyArray<{
  key: CosmeticFamilyKey;
  label: string;
  description: string;
  types: readonly CosmeticType[];
}> = [
  {
    key: "table",
    label: "Table & Cartes à jouer",
    description: "Dos de cartes, faces 3→10, arches de main et plateaux de table.",
    types: ["card_face", "card_back", "hand_arc", "table_skin"],
  },
  {
    key: "power_border",
    label: "Cartes Pouvoir",
    description: "Bordures animées/particules et packs d’illustrations des cartes Pouvoir.",
    types: ["power_border", "power_pack"],
  },
  {
    key: "packs",
    label: "Thèmes & Interface",
    description: "Thèmes d’interface (icônes, boutons) et packs système (monnaies, livres, rangs).",
    types: ["ui_pack", "system_pack"],
  },
  {
    key: "profile",
    label: "Profil & Ambiance",
    description: "Cadres d’avatar, badges, titres, packs d’émojis et styles d’animation.",
    types: ["avatar_frame", "badge", "title", "emote_pack", "anim_style"],
  },
];

function slugToId(prefix: string, raw: string): string {
  const safe = raw.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return `${prefix}_${safe}`.slice(0, 64);
}

const FACE_RARITY_BY_INDEX: CosmeticRarity[] = [
  "commun", "epique", "rare", "epique", "legendaire",
  "legendaire", "rare", "epique", "rare", "legendaire", "epique",
];

const BORDER_RARITY_BY_INDEX: CosmeticRarity[] = [
  "commun", "epique", "epique", "legendaire", "rare",
  "rare", "epique", "epique", "legendaire", "legendaire", "legendaire",
];

/** Génère la liste de TOUS les assets intégrés/importés de `/admin/cosmetiques`
 *  prêts à être importés au catalogue cosmétique joueur en 1 clic. */
export function buildAllImportableCosmetics(): CosmeticDefinition[] {
  const out: CosmeticDefinition[] = [];
  const seen = new Set<string>();
  const push = (item: CosmeticDefinition) => {
    if (seen.has(item.id)) return;
    seen.add(item.id);
    out.push(item);
  };

  // 1. Dos de cartes, arches de main & plateaux de table intégrés (hors défauts cœur)
  for (const asset of BUILTIN_TABLE_COSMETICS) {
    if (asset.isCoreDefault) continue;
    push({
      id: asset.id,
      type: asset.type,
      name: asset.name.slice(0, 40),
      description: asset.description.slice(0, 160),
      imageUrl: asset.imageUrl,
      rarity: asset.rarity,
      published: true,
    });
  }

  // 2. Faces des cartes à jouer (10 styles au-delà de Classique)
  CARD_FACES.forEach((face, idx) => {
    if (face.id === "classique") return;
    push({
      id: slugToId("face", face.id),
      type: "card_face",
      name: face.name.slice(0, 40),
      description: face.subtitle.slice(0, 160),
      rarity: FACE_RARITY_BY_INDEX[idx] ?? "rare",
      published: true,
      cardFace: { face: face.id, fourColor: false },
    });
  });

  // 3. Bordures & particules des cartes Pouvoir (10 styles au-delà de Classique)
  POWER_BORDERS.forEach((border, idx) => {
    if (border.id === "classique") return;
    push({
      id: slugToId("bordure", border.id),
      type: "power_border",
      name: border.name.slice(0, 40),
      description: border.description.slice(0, 160),
      rarity: BORDER_RARITY_BY_INDEX[idx] ?? "epique",
      published: true,
      powerBorder: {
        border: border.id,
        particles: border.hasParticles ? "normal" : "off",
        onPortrait: true,
        textLayout: "classique",
      },
    });
  });

  // 4. Packs d'illustrations de cartes Pouvoir (intégrés + importés)
  for (const pack of assetPacksForScope("powers")) {
    if (pack.id === "classique") continue;
    push({
      id: slugToId("pack_pouvoir", pack.id),
      type: "power_pack",
      name: `Cartes · ${pack.name}`.slice(0, 40),
      description: (pack.description || "Style complet d’illustrations pour tes cartes Pouvoir.").slice(0, 160),
      imageUrl: powerPackThumbUrl("/assets/power-cards/v2/eclair_mfoundi.webp", pack.id),
      rarity: pack.portrait ? "legendaire" : "epique",
      published: true,
      assetPackId: pack.id,
    });
  }

  // 5. Thèmes d'interface (icônes, cadres de boutons, navigation)
  for (const pack of assetPacksForScope("interface")) {
    if (pack.id === "classique") continue;
    push({
      id: slugToId("theme_ui", pack.id),
      type: "ui_pack",
      name: `Interface · ${pack.name}`.slice(0, 40),
      description: (pack.description || "Habillage complet des icônes et boutons de ton jeu.").slice(0, 160),
      imageUrl: assetPackUrl("/assets/njambo/ui/icons/trophy-128.webp", pack.id, "interface"),
      rarity: "epique",
      published: true,
      assetPackId: pack.id,
    });
  }

  // 6. Packs d'assets système (monnaies, livres, tickets, rangs)
  for (const pack of assetPacksForScope("system")) {
    if (pack.id === "classique") continue;
    push({
      id: slugToId("pack_sys", pack.id),
      type: "system_pack",
      name: `Système · ${pack.name}`.slice(0, 40),
      description: (pack.description || "Style visuel de tes pièces, Koris, livres et rangs.").slice(0, 160),
      imageUrl: assetPackUrl("/assets/njambo/economy/pack-chefferie-256.webp", pack.id, "system"),
      rarity: "rare",
      published: true,
      assetPackId: pack.id,
    });
  }

  return out;
}

/** URL d'aperçu fiable pour tout cosmétique (y compris les packs d'assets natifs).
 *  Pour un ensemble (`bundle`), retourne uniquement l'illustration personnalisée si définie
 *  (sinon `null` pour laisser `CosmeticBundlePreview` composer la vignette automatiquement). */
export function cosmeticPreviewUrl(cosmetic: Pick<CosmeticDefinition, "type" | "imageUrl" | "assetPackId">): string | null {
  if (cosmetic.imageUrl) return cosmetic.imageUrl;
  if (cosmetic.type === "power_pack" && cosmetic.assetPackId) {
    return powerPackThumbUrl("/assets/power-cards/v2/eclair_mfoundi.webp", cosmetic.assetPackId as AssetPackId);
  }
  if (cosmetic.type === "ui_pack" && cosmetic.assetPackId) {
    return assetPackUrl("/assets/njambo/ui/icons/trophy-128.webp", cosmetic.assetPackId as AssetPackId, "interface");
  }
  if (cosmetic.type === "system_pack" && cosmetic.assetPackId) {
    return assetPackUrl("/assets/njambo/economy/pack-chefferie-256.webp", cosmetic.assetPackId as AssetPackId, "system");
  }
  return null;
}

/** Résumé concis de l'effet visuel d'un cosmétique lorsqu'il est activé comme identité. */
export function cosmeticIdentitySummary(
  cosmetic: Pick<CosmeticDefinition, "type" | "cardFace" | "powerBorder" | "assetPackId" | "emotes" | "bundleItems">,
  catalogById?: ReadonlyMap<string, CosmeticDefinition>,
): string {
  if (cosmetic.type === "bundle") {
    const ids = cosmetic.bundleItems ?? [];
    if (catalogById && ids.length > 0) {
      const labels = ids
        .map((id) => catalogById.get(id))
        .filter((item): item is CosmeticDefinition => Boolean(item))
        .map((item) => COSMETIC_TYPE_LABELS[item.type]);
      if (labels.length > 0) {
        return `${labels.length} pièces : ${labels.slice(0, 3).join(" + ")}${labels.length > 3 ? ` +${labels.length - 3}` : ""}`;
      }
    }
    return ids.length > 0 ? `Ensemble · ${ids.length} pièces` : COSMETIC_TYPE_LABELS.bundle;
  }
  if (cosmetic.type === "card_face" && cosmetic.cardFace) {
    const face = CARD_FACES.find((f) => f.id === cosmetic.cardFace?.face);
    return `Face 3→10 : ${face?.name ?? cosmetic.cardFace.face}${cosmetic.cardFace.fourColor ? " (4 couleurs)" : ""}`;
  }
  if (cosmetic.type === "power_border" && cosmetic.powerBorder) {
    const border = POWER_BORDERS.find((b) => b.id === cosmetic.powerBorder?.border);
    return `Bordure : ${border?.name ?? cosmetic.powerBorder.border}`;
  }
  if (cosmetic.type === "power_pack" && cosmetic.assetPackId) {
    const pack = assetPacksForScope("powers").find((p) => p.id === cosmetic.assetPackId);
    return `Pack Pouvoir : ${pack?.name ?? cosmetic.assetPackId}`;
  }
  if (cosmetic.type === "ui_pack" && cosmetic.assetPackId) {
    const pack = assetPacksForScope("interface").find((p) => p.id === cosmetic.assetPackId);
    return `Interface : ${pack?.name ?? cosmetic.assetPackId}`;
  }
  if (cosmetic.type === "system_pack" && cosmetic.assetPackId) {
    const pack = assetPacksForScope("system").find((p) => p.id === cosmetic.assetPackId);
    return `Système : ${pack?.name ?? cosmetic.assetPackId}`;
  }
  if (cosmetic.type === "emote_pack" && cosmetic.emotes?.length) {
    return cosmetic.emotes.join(" ");
  }
  return COSMETIC_TYPE_LABELS[cosmetic.type];
}

/** Prix boutique suggérés selon la rareté (avec légère remise d'ensemble si `bundleCount >= 2`). */
export function suggestedCosmeticPrices(rarity: CosmeticRarity, bundleCount = 1): Price[] {
  const base: Price[] =
    rarity === "legendaire"
      ? [
          { currency: "cauris", amount: 350 },
          { currency: "nkap", amount: 18_000 },
          { currency: "xaf", amount: 2_500 },
        ]
      : rarity === "epique"
        ? [
            { currency: "cauris", amount: 180 },
            { currency: "nkap", amount: 9_000 },
            { currency: "xaf", amount: 1_500 },
          ]
        : rarity === "rare"
          ? [
              { currency: "cauris", amount: 90 },
              { currency: "nkap", amount: 4_500 },
            ]
          : [
              { currency: "cauris", amount: 45 },
              { currency: "nkap", amount: 2_000 },
            ];
  if (bundleCount < 2) return base;
  // Remise d'ensemble progressive : ex. 2 pièces ×1.6, 3 pièces ×2.1, 4 pièces ×2.5…
  const factor = Math.min(4, 1 + (bundleCount - 1) * 0.55);
  return base.map((p) => ({
    currency: p.currency,
    amount:
      p.currency === "nkap"
        ? Math.max(500, Math.round((p.amount * factor) / 500) * 500)
        : p.currency === "xaf"
          ? Math.max(500, Math.round((p.amount * factor) / 100) * 100)
          : Math.max(10, Math.round((p.amount * factor) / 5) * 5),
  }));
}
