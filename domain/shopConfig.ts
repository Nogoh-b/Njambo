/* ═══════════════ Configuration Boutique (« Sélection » & offres admin) ═══════════════
   Document public `runtime_config/shop_config`, édité depuis la console admin
   « Régie du Ter » → Boutique et lu en temps réel par ShopScreen. */

import type { CardRarity, TicketTier } from "./economy";
import type { CosmeticRarity } from "./cosmetics";
import type { OfferDefinition, OfferType, Price, Reward, ShopCurrency } from "./catalog";

export const SHOP_CONFIG_DOC = "shop_config";

export const SHOP_CURRENCIES: readonly ShopCurrency[] = ["cauris", "nkap", "xaf"] as const;

export const SHOP_OFFER_TYPES: readonly OfferType[] = [
  "power_card",
  "cosmetic",
  "element_pack",
  "cauris_pack",
  "nkap_conversion",
  "energy_pass",
  "ticket",
] as const;

export const DEFAULT_FEATURED_OFFER_IDS: readonly string[] = [
  "pack_mboa",
  "cauris_110",
  "nkap_3000",
  "energy_120",
  "ticket_bronze",
] as const;

export interface ShopConfig {
  /** Identifiants d'offres exposés dans « Sélection », dans l'ordre d'affichage. */
  featuredOfferIds: string[];
  /** Libellé du bandeau sur la première carte de la Sélection (ex. « ★ Vedette »). */
  heroLabel: string;
}

export const DEFAULT_SHOP_CONFIG: ShopConfig = {
  featuredOfferIds: [...DEFAULT_FEATURED_OFFER_IDS],
  heroLabel: "★ Vedette",
};

export const SHOP_LIMITS = {
  maxFeatured: 24,
  maxPricesPerOffer: 3,
  maxRewardsPerOffer: 12,
  minAmount: 1,
  maxAmount: 10_000_000,
  titleMaxLen: 64,
  descriptionMaxLen: 220,
  badgeMaxLen: 24,
  heroLabelMaxLen: 28,
} as const;

const OFFER_ID_RE = /^[a-z0-9_-]{2,64}$/;
const CARD_RARITIES: readonly CardRarity[] = ["village", "notable", "chef", "ancetre"];
const COSMETIC_RARITIES_LIST: readonly CosmeticRarity[] = ["commun", "rare", "epique", "legendaire"];
const TICKET_TIERS: readonly TicketTier[] = ["bronze", "argent", "or"];

const isIntIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

export function isShopCurrency(value: unknown): value is ShopCurrency {
  return typeof value === "string" && (SHOP_CURRENCIES as readonly string[]).includes(value);
}

export function isOfferType(value: unknown): value is OfferType {
  return typeof value === "string" && (SHOP_OFFER_TYPES as readonly string[]).includes(value);
}

export function normalizeShopConfig(raw: unknown): ShopConfig {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  let featuredOfferIds: string[] = [...DEFAULT_FEATURED_OFFER_IDS];
  if (Array.isArray(source.featuredOfferIds)) {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const entry of source.featuredOfferIds) {
      if (typeof entry !== "string") continue;
      const trimmed = entry.trim();
      if (!OFFER_ID_RE.test(trimmed) || seen.has(trimmed)) continue;
      seen.add(trimmed);
      out.push(trimmed);
      if (out.length >= SHOP_LIMITS.maxFeatured) break;
    }
    featuredOfferIds = out;
  }
  const rawHero = typeof source.heroLabel === "string" ? source.heroLabel.trim() : "";
  const heroLabel = rawHero ? rawHero.slice(0, SHOP_LIMITS.heroLabelMaxLen) : DEFAULT_SHOP_CONFIG.heroLabel;
  return { featuredOfferIds, heroLabel };
}

export function validateShopConfig(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "Configuration boutique invalide.";
  const source = raw as Record<string, unknown>;
  if (!Array.isArray(source.featuredOfferIds) || source.featuredOfferIds.length > SHOP_LIMITS.maxFeatured) {
    return `La sélection accepte au maximum ${SHOP_LIMITS.maxFeatured} offres.`;
  }
  for (const id of source.featuredOfferIds) {
    if (typeof id !== "string" || !OFFER_ID_RE.test(id.trim())) {
      return `Identifiant d’offre invalide dans la sélection : « ${String(id).slice(0, 24)} ».`;
    }
  }
  if (source.heroLabel !== undefined) {
    if (typeof source.heroLabel !== "string" || source.heroLabel.trim().length > SHOP_LIMITS.heroLabelMaxLen) {
      return `Le bandeau vedette ne doit pas dépasser ${SHOP_LIMITS.heroLabelMaxLen} caractères.`;
    }
  }
  return null;
}

function validateReward(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "Récompense invalide.";
  const r = raw as Record<string, unknown>;
  switch (r.type) {
    case "nkap":
    case "cauris":
      return isIntIn(r.amount, 1, SHOP_LIMITS.maxAmount) ? null : `Montant ${r.type} invalide.`;
    case "ticket":
      if (typeof r.tier !== "string" || !(TICKET_TIERS as readonly string[]).includes(r.tier)) return "Palier de ticket invalide.";
      return isIntIn(r.amount, 1, 100) ? null : "Quantité de tickets invalide (1–100).";
    case "energy_pass":
      return isIntIn(r.durationMinutes, 1, 60 * 24 * 30) ? null : "Durée du pass énergie invalide.";
    case "booster_book":
      if (typeof r.boosterId !== "string" || !OFFER_ID_RE.test(r.boosterId)) return "Livre de booster invalide.";
      return isIntIn(r.amount, 1, 50) ? null : "Quantité de livres invalide (1–50).";
    case "card":
      if (typeof r.cardId !== "string" || !OFFER_ID_RE.test(r.cardId)) return "Identifiant de Carte Pouvoir invalide.";
      if (typeof r.rarity !== "string" || !(CARD_RARITIES as readonly string[]).includes(r.rarity)) return "Rareté de carte invalide.";
      return null;
    case "cosmetic":
      if (typeof r.cosmeticId !== "string" || !OFFER_ID_RE.test(r.cosmeticId)) return "Identifiant cosmétique invalide.";
      if (typeof r.rarity !== "string" || !(COSMETIC_RARITIES_LIST as readonly string[]).includes(r.rarity)) return "Rareté cosmétique invalide.";
      if (r.bundleItems !== undefined) {
        if (!Array.isArray(r.bundleItems) || r.bundleItems.length < 2 || r.bundleItems.length > 13) {
          return "Un ensemble cosmétique doit inclure entre 2 et 13 pièces.";
        }
        for (const itemId of r.bundleItems) {
          if (typeof itemId !== "string" || !OFFER_ID_RE.test(itemId)) return "Pièce d’ensemble cosmétique invalide.";
        }
      }
      return null;
    default:
      return "Type de récompense inconnu.";
  }
}

export function validateShopOffer(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "Offre invalide.";
  const source = raw as Record<string, unknown>;
  if (typeof source.id !== "string" || !OFFER_ID_RE.test(source.id.trim())) {
    return "Identifiant invalide (2 à 64 caractères : minuscules, chiffres, _ ou -).";
  }
  if (!isOfferType(source.type)) return "Catégorie d’offre invalide.";
  const title = typeof source.title === "string" ? source.title.trim() : "";
  if (title.length < 2 || title.length > SHOP_LIMITS.titleMaxLen) {
    return `Le titre doit contenir entre 2 et ${SHOP_LIMITS.titleMaxLen} caractères.`;
  }
  const description = typeof source.description === "string" ? source.description.trim() : "";
  if (description.length > SHOP_LIMITS.descriptionMaxLen) {
    return `La description ne doit pas dépasser ${SHOP_LIMITS.descriptionMaxLen} caractères.`;
  }
  if (source.badge !== undefined && source.badge !== null && source.badge !== "") {
    if (typeof source.badge !== "string" || source.badge.trim().length > SHOP_LIMITS.badgeMaxLen) {
      return `Le badge ne doit pas dépasser ${SHOP_LIMITS.badgeMaxLen} caractères.`;
    }
  }
  if (!Array.isArray(source.prices) || source.prices.length === 0 || source.prices.length > SHOP_LIMITS.maxPricesPerOffer) {
    return "Définis au moins 1 prix (Koris, Nkap ou XAF).";
  }
  const seenCurrencies = new Set<string>();
  for (const p of source.prices) {
    if (!p || typeof p !== "object" || Array.isArray(p)) return "Prix invalide.";
    const price = p as Record<string, unknown>;
    if (!isShopCurrency(price.currency)) return "Devise inconnue (Koris, Nkap ou XAF).";
    if (seenCurrencies.has(price.currency)) return `Devise « ${price.currency} » en double.`;
    seenCurrencies.add(price.currency);
    if (!isIntIn(price.amount, SHOP_LIMITS.minAmount, SHOP_LIMITS.maxAmount)) {
      return `Montant invalide pour ${price.currency} (entier >= 1).`;
    }
  }
  if (!Array.isArray(source.rewards) || source.rewards.length > SHOP_LIMITS.maxRewardsPerOffer) {
    return "Liste de récompenses invalide.";
  }
  if (
    source.rewards.length === 0 &&
    !(Array.isArray(source.randomRewards) && source.randomRewards.length > 0) &&
    !(Array.isArray(source.rewardGroups) && source.rewardGroups.length > 0) &&
    source.id !== "daily_grid_slot_xaf"
  ) {
    return "Ajoute au moins une récompense à cette offre.";
  }
  for (const reward of source.rewards) {
    const err = validateReward(reward);
    if (err) return err;
  }
  if (source.type === "power_card") {
    const cardReward = source.rewards.find((r) => r && typeof r === "object" && (r as Record<string, unknown>).type === "card");
    if (!cardReward) return "Une offre Carte Pouvoir doit inclure une Carte Pouvoir en récompense.";
  }
  if (source.type === "cosmetic") {
    const cosmeticReward = source.rewards.find((r) => r && typeof r === "object" && (r as Record<string, unknown>).type === "cosmetic");
    if (!cosmeticReward) return "Une offre Cosmétique doit inclure un Cosmétique en récompense.";
  }
  if (source.pricingMode !== undefined && source.pricingMode !== "manual" && source.pricingMode !== "auto") {
    return "Mode de tarification invalide (manual ou auto).";
  }
  if (source.caurisReference !== undefined && source.caurisReference !== null) {
    if (!isIntIn(source.caurisReference, 1, SHOP_LIMITS.maxAmount)) {
      return "La référence en Koris doit être un entier positif.";
    }
  }
  if (source.fiatOverrides !== undefined && source.fiatOverrides !== null) {
    if (typeof source.fiatOverrides !== "object" || Array.isArray(source.fiatOverrides)) {
      return "Surcharges de devises invalides.";
    }
    for (const [code, val] of Object.entries(source.fiatOverrides as Record<string, unknown>)) {
      if (!/^[A-Z]{3,5}$/.test(code)) return `Code devise invalide dans les surcharges : « ${code} ».`;
      if (typeof val !== "number" || !Number.isFinite(val) || val <= 0 || val > SHOP_LIMITS.maxAmount) {
        return `Montant de surcharge invalide pour ${code}.`;
      }
    }
  }
  return null;
}

export function normalizeShopOffer(raw: OfferDefinition, prevRevision = 0): OfferDefinition {
  const prices: Price[] = [];
  const seen = new Set<ShopCurrency>();
  for (const p of raw.prices) {
    if (!isShopCurrency(p.currency) || seen.has(p.currency)) continue;
    seen.add(p.currency);
    prices.push({ currency: p.currency, amount: Math.max(1, Math.round(p.amount)) });
  }
  const hasXaf = prices.some((p) => p.currency === "xaf");
  const normalized: OfferDefinition = {
    id: raw.id.trim().toLowerCase(),
    type: raw.type,
    title: raw.title.trim(),
    description: raw.description.trim(),
    prices,
    rewards: raw.rewards.map((r) => ({ ...r })) as Reward[],
    published: raw.published !== false,
    revision: Math.max(1, prevRevision + 1),
    ...(hasXaf ? { ageRestrictedXaf: raw.ageRestrictedXaf !== false } : {}),
  };
  if (raw.badge && raw.badge.trim()) normalized.badge = raw.badge.trim();
  if (raw.pricingMode === "auto") {
    normalized.pricingMode = "auto";
    if (typeof raw.caurisReference === "number" && Number.isFinite(raw.caurisReference) && raw.caurisReference > 0) {
      normalized.caurisReference = Math.max(1, Math.round(raw.caurisReference));
    }
  } else if (raw.pricingMode === "manual") {
    normalized.pricingMode = "manual";
  }
  if (raw.fiatOverrides && typeof raw.fiatOverrides === "object") {
    const cleanOverrides: Record<string, number> = {};
    for (const [code, val] of Object.entries(raw.fiatOverrides)) {
      const upper = code.trim().toUpperCase();
      if (/^[A-Z]{3,5}$/.test(upper) && typeof val === "number" && Number.isFinite(val) && val > 0) {
        cleanOverrides[upper] = Math.round(val * 100) / 100;
      }
    }
    if (Object.keys(cleanOverrides).length > 0) normalized.fiatOverrides = cleanOverrides;
  }
  if (raw.randomRewards?.length) normalized.randomRewards = raw.randomRewards;
  if (raw.rewardGroups?.length) normalized.rewardGroups = raw.rewardGroups;
  if (typeof raw.startsAt === "number" && Number.isFinite(raw.startsAt)) normalized.startsAt = raw.startsAt;
  if (typeof raw.endsAt === "number" && Number.isFinite(raw.endsAt)) normalized.endsAt = raw.endsAt;
  return normalized;
}

/** Retourne l'identifiant de Carte Pouvoir principale d'une offre si elle expose une carte. */
export function primaryPowerCardReward(offer: Pick<OfferDefinition, "type" | "rewards">): Extract<Reward, { type: "card" }> | null {
  const found = offer.rewards.find((r): r is Extract<Reward, { type: "card" }> => r.type === "card");
  return found ?? null;
}

/** Retourne le cosmétique principal d'une offre si elle expose un cosmétique. */
export function primaryCosmeticReward(offer: Pick<OfferDefinition, "type" | "rewards">): Extract<Reward, { type: "cosmetic" }> | null {
  const found = offer.rewards.find((r): r is Extract<Reward, { type: "cosmetic" }> => r.type === "cosmetic");
  return found ?? null;
}

/** Retourne toutes les récompenses cosmétiques d'une offre. */
export function cosmeticRewardsOf(offer: Pick<OfferDefinition, "rewards">): Array<Extract<Reward, { type: "cosmetic" }>> {
  return offer.rewards.filter((r): r is Extract<Reward, { type: "cosmetic" }> => r.type === "cosmetic");
}

/** Retourne tous les identifiants cosmétiques octroyés par une offre (y compris les pièces d'un ensemble). */
export function allCosmeticIdsInOffer(
  offer: Pick<OfferDefinition, "rewards">,
  catalogBundleItemsById?: ReadonlyMap<string, readonly string[]>,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (id: string) => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    out.push(id);
  };
  for (const reward of cosmeticRewardsOf(offer)) {
    push(reward.cosmeticId);
    const items = reward.bundleItems ?? catalogBundleItemsById?.get(reward.cosmeticId);
    if (Array.isArray(items)) {
      for (const itemId of items) push(itemId);
    }
  }
  return out;
}
