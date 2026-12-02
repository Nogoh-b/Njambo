"use client";

/* Section admin « Boutique & Sélection » (`/admin/boutique`) :
   - Choisir et ordonner les offres (y compris des Cartes Pouvoir) exposées dans
     l'onglet « Sélection » de la boutique en temps réel (`runtime_config/shop_config`).
   - Créer / modifier / publier / masquer / supprimer des offres (Cartes Pouvoir,
     Packs, Cauris, Nkap, Pass Énergie, Tickets) avec prix multi-devises :
     Cauris, Nkap et/ou Argent réel (XAF). */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  COSMETIC_TYPE_LABELS,
  DEFAULT_ECONOMY_PRICING,
  DEFAULT_SHOP_CONFIG,
  ECONOMY_PRICING_DOC,
  SHOP_OFFER_TYPES,
  caurisToNkap,
  caurisToPivotXaf,
  normalizeEconomyPricing,
  primaryCosmeticReward,
  primaryPowerCardReward,
  quoteFiatFromXaf,
  resolveBundleComponents,
  resolveOfferPrices,
  validateShopConfig,
  validateShopOffer,
  type CardRarity,
  type CosmeticDefinition,
  type EconomyPricingConfig,
  type OfferDefinition,
  type OfferType,
  type Price,
  type Reward,
  type ShopConfig,
  type ShopCurrency,
  type TicketTier,
} from "@/domain";
import { db } from "@/lib/firebase";
import { doc, onSnapshot } from "@/lib/firestoreClient";
import { sysAsset } from "@/lib/assetPack";
import { POWER_CARDS, POWER_CARDS_BY_ID } from "@/config/powerCards";
import { usePowerCatalogLoader, usePowerCatalogRevision } from "@/hooks/usePowerCatalog";
import { PlayCard } from "@/components/cards/PlayCard";
import { CosmeticBundlePreview } from "@/components/cosmetics/CosmeticBundlePreview";
import { PowerCardView } from "@/components/power/PowerCardView";
import { cosmeticIdentitySummary, cosmeticPreviewUrl, suggestedCosmeticPrices } from "@/lib/cosmeticVisuals";
import { BOOSTER_RARITY_LABELS, OFFER_KIND_LABELS, formatShopPrice, offerArt, rewardLabel } from "@/lib/shopVisuals";
import type { PowerCardDef, PowerCardId } from "@/types/game";
import { adminApi, adminErrorText } from "./adminApi";
import { adminHref } from "./adminRoutes";
import { AdminModal, AdminPanel } from "./adminUi";
import styles from "./AdminConsole.module.css";

type FilterType = "all" | OfferType;

interface PriceDraft {
  caurisOn: boolean;
  caurisAmount: number;
  nkapOn: boolean;
  nkapAmount: number;
  xafOn: boolean;
  xafAmount: number;
}

interface EditingOffer {
  isNew: boolean;
  offer: OfferDefinition;
  prices: PriceDraft;
  featured: boolean;
}

const DEFAULT_RARITY_PRICES: Record<CardRarity, { cauris: number; nkap: number; xaf: number }> = {
  village: { cauris: 25, nkap: 1_500, xaf: 300 },
  notable: { cauris: 60, nkap: 4_000, xaf: 600 },
  chef: { cauris: 140, nkap: 10_000, xaf: 1_500 },
  ancetre: { cauris: 280, nkap: 25_000, xaf: 3_000 },
};

function cardRarityOf(card?: PowerCardDef): CardRarity {
  if (!card) return "village";
  if (card.boosterTier) return card.boosterTier;
  if (card.rarity === "legendary") return "ancetre";
  if (card.rarity === "epic") return "chef";
  if (card.rarity === "rare") return "notable";
  return "village";
}

function priceDraftFrom(prices: Price[]): PriceDraft {
  const find = (currency: ShopCurrency) => prices.find((p) => p.currency === currency);
  const cauris = find("cauris");
  const nkap = find("nkap");
  const xaf = find("xaf");
  return {
    caurisOn: Boolean(cauris),
    caurisAmount: cauris?.amount ?? 40,
    nkapOn: Boolean(nkap),
    nkapAmount: nkap?.amount ?? 2_500,
    xafOn: Boolean(xaf),
    xafAmount: xaf?.amount ?? 500,
  };
}

function pricesFromDraft(draft: PriceDraft): Price[] {
  const out: Price[] = [];
  if (draft.caurisOn) out.push({ currency: "cauris", amount: Math.round(Number(draft.caurisAmount) || 0) });
  if (draft.nkapOn) out.push({ currency: "nkap", amount: Math.round(Number(draft.nkapAmount) || 0) });
  if (draft.xafOn) out.push({ currency: "xaf", amount: Math.round(Number(draft.xafAmount) || 0) });
  return out;
}

function buildNewPowerCardOffer(card: PowerCardDef, pricing: EconomyPricingConfig): EditingOffer {
  const rarity = cardRarityOf(card);
  const suggested = DEFAULT_RARITY_PRICES[rarity];
  const caurisAmount = card.costCauris && card.costCauris > 0 ? card.costCauris : suggested.cauris;
  const nkapAmount = caurisToNkap(caurisAmount, pricing);
  const xafAmount = caurisToPivotXaf(caurisAmount, pricing);
  const prices: PriceDraft = {
    caurisOn: true,
    caurisAmount,
    nkapOn: true,
    nkapAmount,
    xafOn: false,
    xafAmount,
  };
  return {
    isNew: true,
    featured: true,
    prices,
    offer: {
      id: `card_${card.id}`.slice(0, 64),
      type: "power_card",
      title: card.name,
      description: card.description,
      badge: BOOSTER_RARITY_LABELS[rarity] ?? "Carte",
      pricingMode: "auto",
      caurisReference: caurisAmount,
      prices: pricesFromDraft(prices),
      rewards: [{ type: "card", cardId: card.id, rarity }],
      published: true,
      revision: 1,
    },
  };
}

const SAMPLE_FACE_CARD = { id: "shop-admin-10H", rank: "10", value: 10, suit: "♥", color: "#c1292e" } as const;

function buildNewCosmeticOffer(cosmetic: CosmeticDefinition, pricing: EconomyPricingConfig): EditingOffer {
  const bundleCount = cosmetic.type === "bundle" ? (cosmetic.bundleItems?.length ?? 2) : 1;
  const suggested = suggestedCosmeticPrices(cosmetic.rarity, bundleCount);
  const baseCauris = suggested.find((p) => p.currency === "cauris")?.amount ?? 45;
  const draft = priceDraftFrom(suggested);
  const prices: PriceDraft = {
    ...draft,
    caurisAmount: baseCauris,
    nkapAmount: caurisToNkap(baseCauris, pricing),
    xafAmount: caurisToPivotXaf(baseCauris, pricing),
  };
  const preview = cosmeticPreviewUrl(cosmetic);
  const badgeText = cosmetic.type === "bundle"
    ? `Ensemble · ${bundleCount} pièces`
    : COSMETIC_TYPE_LABELS[cosmetic.type];
  return {
    isNew: true,
    featured: true,
    prices,
    offer: {
      id: `cos_${cosmetic.id}`.slice(0, 64),
      type: "cosmetic",
      title: cosmetic.name,
      description: (
        cosmetic.description
        || (cosmetic.type === "bundle"
          ? `Ensemble de ${bundleCount} cosmétiques coordonnés — équipable en 1 clic dans Mon identité.`
          : `${COSMETIC_TYPE_LABELS[cosmetic.type]} — active-le comme ton identité personnelle.`)
      ).slice(0, 220),
      badge: badgeText.slice(0, 24),
      pricingMode: "auto",
      caurisReference: baseCauris,
      prices: pricesFromDraft(prices),
      rewards: [
        {
          type: "cosmetic",
          cosmeticId: cosmetic.id,
          rarity: cosmetic.rarity,
          name: cosmetic.name,
          ...(preview ? { imageUrl: preview } : {}),
          ...(cosmetic.type === "bundle" && cosmetic.bundleItems?.length ? { bundleItems: cosmetic.bundleItems } : {}),
        },
      ],
      published: true,
      revision: 1,
    },
  };
}

function buildBlankOffer(pricing: EconomyPricingConfig): EditingOffer {
  const baseCauris = 50;
  const prices: PriceDraft = {
    caurisOn: true,
    caurisAmount: baseCauris,
    nkapOn: false,
    nkapAmount: caurisToNkap(baseCauris, pricing),
    xafOn: false,
    xafAmount: caurisToPivotXaf(baseCauris, pricing),
  };
  return {
    isNew: true,
    featured: false,
    prices,
    offer: {
      id: `offre_${Date.now().toString(36)}`,
      type: "element_pack",
      title: "Nouveau Pack",
      description: "Récompenses exclusives de la boutique du quartier.",
      pricingMode: "auto",
      caurisReference: baseCauris,
      prices: pricesFromDraft(prices),
      rewards: [{ type: "nkap", amount: caurisToNkap(baseCauris, pricing) }],
      published: true,
      revision: 1,
    },
  };
}

function defaultRewardFor(type: Reward["type"], firstCard?: PowerCardDef): Reward {
  switch (type) {
    case "nkap":
      return { type: "nkap", amount: 2_000 };
    case "cauris":
      return { type: "cauris", amount: 30 };
    case "energy_pass":
      return { type: "energy_pass", durationMinutes: 60 };
    case "ticket":
      return { type: "ticket", tier: "bronze", amount: 1 };
    case "booster_book":
      return { type: "booster_book", boosterId: "normal", amount: 1 };
    case "card":
      return {
        type: "card",
        cardId: firstCard?.id ?? "voleur_de_tour",
        rarity: cardRarityOf(firstCard),
      };
    case "cosmetic":
      return { type: "cosmetic", cosmeticId: "table_maquis_neon", rarity: "rare" };
  }
}

export function ShopAdmin() {
  usePowerCatalogLoader();
  const powerRevision = usePowerCatalogRevision();

  const [offers, setOffers] = useState<OfferDefinition[] | null>(null);
  const [cosmetics, setCosmetics] = useState<CosmeticDefinition[]>([]);
  const [shopConfig, setShopConfig] = useState<ShopConfig>(DEFAULT_SHOP_CONFIG);
  const [economyPricing, setEconomyPricing] = useState<EconomyPricingConfig>(DEFAULT_ECONOMY_PRICING);
  const [previewCurrency, setPreviewCurrency] = useState<string>("XAF");
  const [configDraft, setConfigDraft] = useState<ShopConfig | null>(null);
  const [filter, setFilter] = useState<FilterType>("all");
  const [addFeaturedId, setAddFeaturedId] = useState<string>("");
  const [editing, setEditing] = useState<EditingOffer | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const allPowerCards = useMemo(() => {
    void powerRevision;
    return [...POWER_CARDS].sort((a, b) => a.name.localeCompare(b.name, "fr"));
  }, [powerRevision]);

  const cosmeticsById = useMemo(() => {
    const map = new Map<string, CosmeticDefinition>();
    for (const c of cosmetics) map.set(c.id, c);
    return map;
  }, [cosmetics]);

  const reload = useCallback(async () => {
    try {
      const [res, cosRes, pricingRes] = await Promise.all([
        adminApi.shopAdmin(),
        adminApi.cosmetics().catch(() => ({ cosmetics: [] as CosmeticDefinition[] })),
        adminApi.economyPricingAdmin().catch(() => null),
      ]);
      setOffers(res.offers);
      setShopConfig(res.shopConfig);
      setCosmetics(cosRes.cosmetics);
      if (pricingRes?.pricing) setEconomyPricing(pricingRes.pricing);
      setConfigDraft(null);
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Synchronisation temps réel avec les taux modifiés dans « Économie & Paiements ».
  useEffect(() => {
    return onSnapshot(
      doc(db, "runtime_config", ECONOMY_PRICING_DOC),
      (snap) => {
        if (snap.exists()) setEconomyPricing(normalizeEconomyPricing(snap.data()));
      },
      () => {
        /* ignore */
      },
    );
  }, []);

  const enabledCurrencies = useMemo(
    () => economyPricing.currencies.filter((c) => c.enabled),
    [economyPricing.currencies],
  );
  const activePreviewCurrency = enabledCurrencies.some((c) => c.code === previewCurrency)
    ? previewCurrency
    : (enabledCurrencies[0]?.code ?? "XAF");

  const renderAdminPriceBadge = (p: Price, offer?: OfferDefinition) => {
    if (p.currency === "cauris") {
      return (
        <span
          key={p.currency}
          className={`${styles.status} ${styles.status_draft}`}
          style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
          title={`${p.amount.toLocaleString("fr-FR")} Koris`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={sysAsset("/assets/njambo/economy/cauri-64.webp")} alt="Koris" width={14} height={14} />
          {p.amount.toLocaleString("fr-FR")}
        </span>
      );
    }
    if (p.currency === "nkap") {
      return (
        <span
          key={p.currency}
          className={`${styles.status} ${styles.status_live}`}
          style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
          title={`${p.amount.toLocaleString("fr-FR")} Nkap`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={sysAsset("/assets/njambo/economy/nkap-64.webp")} alt="Nkap" width={14} height={14} />
          {p.amount.toLocaleString("fr-FR")}
        </span>
      );
    }
    return (
      <span key={p.currency} className={`${styles.status} ${styles.status_scheduled}`}>
        {formatShopPrice(p, economyPricing, activePreviewCurrency, offer?.fiatOverrides)}
      </span>
    );
  };

  const activeConfig = configDraft ?? shopConfig;
  const offersById = useMemo(() => {
    const map = new Map<string, OfferDefinition>();
    for (const offer of offers ?? []) map.set(offer.id, offer);
    return map;
  }, [offers]);

  const featuredSet = useMemo(() => new Set(activeConfig.featuredOfferIds), [activeConfig.featuredOfferIds]);

  const addableToFeatured = useMemo(
    () => (offers ?? []).filter((offer) => !featuredSet.has(offer.id)),
    [offers, featuredSet],
  );

  const filteredOffers = useMemo(() => {
    const list = offers ?? [];
    if (filter === "all") return list;
    return list.filter((offer) => offer.type === filter);
  }, [offers, filter]);

  const configValidationError = useMemo(() => validateShopConfig(activeConfig), [activeConfig]);

  const editingOfferBuilt = useMemo<OfferDefinition | null>(() => {
    if (!editing) return null;
    const prices = pricesFromDraft(editing.prices);
    return {
      ...editing.offer,
      prices,
      ageRestrictedXaf: prices.some((p) => p.currency === "xaf") ? true : undefined,
    };
  }, [editing]);

  const offerValidationError = useMemo(
    () => (editingOfferBuilt ? validateShopOffer(editingOfferBuilt) : null),
    [editingOfferBuilt],
  );

  const updateConfigDraft = (next: ShopConfig) => {
    setConfigDraft(next);
    setNotice(null);
  };

  const moveFeatured = (index: number, delta: -1 | 1) => {
    const nextIds = [...activeConfig.featuredOfferIds];
    const target = index + delta;
    if (target < 0 || target >= nextIds.length) return;
    [nextIds[index], nextIds[target]] = [nextIds[target], nextIds[index]];
    updateConfigDraft({ ...activeConfig, featuredOfferIds: nextIds });
  };

  const removeFeatured = (offerId: string) => {
    updateConfigDraft({
      ...activeConfig,
      featuredOfferIds: activeConfig.featuredOfferIds.filter((id) => id !== offerId),
    });
  };

  const addToFeatured = (offerId: string) => {
    if (!offerId || featuredSet.has(offerId)) return;
    updateConfigDraft({
      ...activeConfig,
      featuredOfferIds: [...activeConfig.featuredOfferIds, offerId],
    });
    setAddFeaturedId("");
  };

  const toggleFeaturedQuick = async (offerId: string) => {
    const nextIds = featuredSet.has(offerId)
      ? activeConfig.featuredOfferIds.filter((id) => id !== offerId)
      : [offerId, ...activeConfig.featuredOfferIds];
    const nextConfig: ShopConfig = { ...activeConfig, featuredOfferIds: nextIds };
    if (configDraft) {
      updateConfigDraft(nextConfig);
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await adminApi.saveShopConfig(nextConfig);
      setShopConfig(res.shopConfig);
      setNotice({
        kind: "ok",
        text: featuredSet.has(offerId)
          ? "Offre retirée de la Sélection en direct."
          : "Offre ajoutée en tête de la Sélection en direct.",
      });
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    } finally {
      setBusy(false);
    }
  };

  const saveSelection = async () => {
    if (configValidationError) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await adminApi.saveShopConfig(activeConfig);
      setShopConfig(res.shopConfig);
      setConfigDraft(null);
      setNotice({
        kind: "ok",
        text: `Sélection enregistrée (${res.shopConfig.featuredOfferIds.length} offre(s) en vitrine, active immédiatement).`,
      });
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    } finally {
      setBusy(false);
    }
  };

  const startExposePowerCard = () => {
    const alreadyExposedCardIds = new Set(
      (offers ?? [])
        .map((o) => primaryPowerCardReward(o)?.cardId)
        .filter((id): id is string => Boolean(id)),
    );
    const candidate =
      allPowerCards.find((card) => !alreadyExposedCardIds.has(card.id)) ?? allPowerCards[0];
    if (!candidate) {
      setNotice({ kind: "error", text: "Aucune Carte Pouvoir disponible dans le catalogue." });
      return;
    }
    setEditing(buildNewPowerCardOffer(candidate, economyPricing));
    setNotice(null);
  };

  const startExposeCosmetic = () => {
    const publishedCosmetics = cosmetics.filter((c) => c.published);
    const pool = publishedCosmetics.length > 0 ? publishedCosmetics : cosmetics;
    if (pool.length === 0) {
      setNotice({
        kind: "error",
        text: "Aucun cosmétique dans le catalogue. Ouvre d’abord Cosmétiques et importe les assets en 1 clic.",
      });
      return;
    }
    const alreadyExposedIds = new Set(
      (offers ?? [])
        .map((o) => primaryCosmeticReward(o)?.cosmeticId)
        .filter((id): id is string => Boolean(id)),
    );
    const candidate = pool.find((c) => !alreadyExposedIds.has(c.id)) ?? pool[0];
    setEditing(buildNewCosmeticOffer(candidate, economyPricing));
    setNotice(null);
  };

  const openEditor = (offer: OfferDefinition) => {
    const effective = resolveOfferPrices(offer, economyPricing);
    setEditing({
      isNew: false,
      offer: {
        ...offer,
        rewards: offer.rewards.map((r) => ({ ...r })),
      },
      prices: priceDraftFrom(effective),
      featured: featuredSet.has(offer.id),
    });
    setNotice(null);
  };

  const patchEditingOffer = (patch: Partial<OfferDefinition>) => {
    setEditing((cur) => (cur ? { ...cur, offer: { ...cur.offer, ...patch } } : cur));
  };

  const patchEditingPrices = (patch: Partial<PriceDraft>) => {
    setEditing((cur) => (cur ? { ...cur, prices: { ...cur.prices, ...patch } } : cur));
  };

  const selectCardForOffer = (cardId: string) => {
    const card = POWER_CARDS_BY_ID[cardId as PowerCardId];
    if (!card || !editing) return;
    const rarity = cardRarityOf(card);
    const suggested = DEFAULT_RARITY_PRICES[rarity];
    const baseCauris = card.costCauris && card.costCauris > 0 ? card.costCauris : suggested.cauris;
    const nextRewards: Reward[] = [
      { type: "card", cardId: card.id, rarity },
      ...editing.offer.rewards.filter((r) => r.type !== "card"),
    ];
    setEditing((cur) => {
      if (!cur) return cur;
      return {
        ...cur,
        offer: {
          ...cur.offer,
          id: cur.isNew ? `card_${card.id}`.slice(0, 64) : cur.offer.id,
          title: cur.isNew ? card.name : cur.offer.title,
          description: cur.isNew ? card.description : cur.offer.description,
          badge: cur.isNew ? BOOSTER_RARITY_LABELS[rarity] ?? "Carte" : cur.offer.badge,
          ...(cur.isNew ? { caurisReference: baseCauris } : {}),
          rewards: nextRewards,
        },
        prices: cur.isNew
          ? {
              ...cur.prices,
              caurisAmount: baseCauris,
              nkapAmount: caurisToNkap(baseCauris, economyPricing),
              xafAmount: caurisToPivotXaf(baseCauris, economyPricing),
            }
          : cur.prices,
      };
    });
  };

  const selectCosmeticForOffer = (cosmeticId: string) => {
    const cosmetic = cosmeticsById.get(cosmeticId);
    if (!cosmetic || !editing) return;
    const bundleCount = cosmetic.type === "bundle" ? (cosmetic.bundleItems?.length ?? 2) : 1;
    const preview = cosmeticPreviewUrl(cosmetic);
    const suggestedList = suggestedCosmeticPrices(cosmetic.rarity, bundleCount);
    const baseCauris = suggestedList.find((p) => p.currency === "cauris")?.amount ?? 45;
    const suggested: PriceDraft = {
      ...priceDraftFrom(suggestedList),
      caurisAmount: baseCauris,
      nkapAmount: caurisToNkap(baseCauris, economyPricing),
      xafAmount: caurisToPivotXaf(baseCauris, economyPricing),
    };
    const nextRewards: Reward[] = [
      {
        type: "cosmetic",
        cosmeticId: cosmetic.id,
        rarity: cosmetic.rarity,
        name: cosmetic.name,
        ...(preview ? { imageUrl: preview } : {}),
        ...(cosmetic.type === "bundle" && cosmetic.bundleItems?.length ? { bundleItems: cosmetic.bundleItems } : {}),
      },
      ...editing.offer.rewards.filter((r) => r.type !== "cosmetic"),
    ];
    const badgeText = cosmetic.type === "bundle"
      ? `Ensemble · ${bundleCount} pièces`
      : COSMETIC_TYPE_LABELS[cosmetic.type];
    setEditing((cur) => {
      if (!cur) return cur;
      return {
        ...cur,
        offer: {
          ...cur.offer,
          id: cur.isNew ? `cos_${cosmetic.id}`.slice(0, 64) : cur.offer.id,
          title: cur.isNew ? cosmetic.name : cur.offer.title,
          description: cur.isNew
            ? (
                cosmetic.description
                || (cosmetic.type === "bundle"
                  ? `Ensemble de ${bundleCount} cosmétiques coordonnés — équipable en 1 clic dans Mon identité.`
                  : `${COSMETIC_TYPE_LABELS[cosmetic.type]} — active-le comme ton identité personnelle.`)
              ).slice(0, 220)
            : cur.offer.description,
          badge: cur.isNew ? badgeText.slice(0, 24) : cur.offer.badge,
          ...(cur.isNew ? { caurisReference: baseCauris } : {}),
          rewards: nextRewards,
        },
        prices: cur.isNew ? suggested : cur.prices,
      };
    });
  };

  const saveOffer = async () => {
    if (!editing || !editingOfferBuilt || offerValidationError) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await adminApi.saveShopOffer(editingOfferBuilt, editing.featured);
      setShopConfig(res.shopConfig);
      setConfigDraft(null);
      setOffers((prev) => {
        const list = prev ?? [];
        const exists = list.some((item) => item.id === res.offer.id);
        return exists
          ? list.map((item) => (item.id === res.offer.id ? res.offer : item))
          : [res.offer, ...list];
      });
      setEditing(null);
      setNotice({
        kind: "ok",
        text: `Offre « ${res.offer.title} » enregistrée et active en boutique !`,
      });
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    } finally {
      setBusy(false);
    }
  };

  const removeOffer = async (offer: OfferDefinition) => {
    if (!window.confirm(`Supprimer l’offre « ${offer.title} » (${offer.id}) de la boutique ?`)) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await adminApi.deleteShopOffer(offer.id);
      setOffers((prev) => (prev ?? []).filter((item) => item.id !== offer.id));
      setShopConfig(res.shopConfig);
      setConfigDraft(null);
      if (editing?.offer.id === offer.id) setEditing(null);
      setNotice({ kind: "ok", text: `Offre « ${offer.title} » supprimée.` });
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    } finally {
      setBusy(false);
    }
  };

  const editingCardReward = editing?.offer.type === "power_card" ? primaryPowerCardReward(editing.offer) : null;
  const editingCardDef = editingCardReward ? POWER_CARDS_BY_ID[editingCardReward.cardId as PowerCardId] : undefined;
  const editingCosmeticReward = editing?.offer.type === "cosmetic" ? primaryCosmeticReward(editing.offer) : null;
  const editingCosmeticDef = editingCosmeticReward ? cosmeticsById.get(editingCosmeticReward.cosmeticId) : undefined;
  const editingCosmeticPreview = editingCosmeticDef ? cosmeticPreviewUrl(editingCosmeticDef) : editingCosmeticReward?.imageUrl ?? null;

  return (
    <div>
      <div className={styles.pageHead}>
        <div>
          <h1>Boutique &amp; Sélection</h1>
          <p>
            Configure les offres, Cartes Pouvoir et Cosmétiques d’identité (faces, dos, plateaux, arches, bordures, packs…) exposés dans la Sélection et leurs prix en Koris, Nkap ou Argent réel.
          </p>
        </div>
        <div className={styles.row} style={{ flexWrap: "wrap", gap: 8 }}>
          <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={startExposePowerCard} disabled={busy}>
            + Exposer une Carte Pouvoir
          </button>
          <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={startExposeCosmetic} disabled={busy}>
            + Exposer un Cosmétique
          </button>
          <button type="button" className={styles.btn} onClick={() => setEditing(buildBlankOffer(economyPricing))} disabled={busy}>
            + Nouvelle offre
          </button>
          <button type="button" className={styles.btn} onClick={() => void reload()} disabled={busy}>
            Actualiser
          </button>
        </div>
      </div>

      {/* Bandeau synchronisé avec Économie & Paiements */}
      <AdminPanel
        title="Étalon actif (Économie & Paiements)"
        badge={
          <span
            className={`${styles.status} ${
              economyPricing.payment.mode === "live" ? styles.status_live : styles.status_scheduled
            }`}
          >
            BisoPay : {economyPricing.payment.mode.toUpperCase()}
          </span>
        }
        actions={
          <Link href={adminHref("payments")} className={`${styles.btn} ${styles.small}`}>
            Configurer les taux →
          </Link>
        }
        style={{ marginBottom: 14 }}
      >
        <div className={styles.row} style={{ justifyContent: "space-between", gap: 12 }}>
          <strong style={{ color: "var(--gold)" }}>
            {economyPricing.caurisBasis.toLocaleString("fr-FR")} Koris ={" "}
            {economyPricing.nkapPerBasis.toLocaleString("fr-FR")} Nkap ={" "}
            {economyPricing.pivotXafPerBasis.toLocaleString("fr-FR")} XAF
          </strong>
          <label className={styles.row} style={{ gap: 6, fontSize: 12, color: "var(--muted)" }}>
            <span>Aperçu devise :</span>
            <select
              className={styles.inlineSelect}
              value={activePreviewCurrency}
              onChange={(e) => setPreviewCurrency(e.target.value)}
            >
              {enabledCurrencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.symbol})
                </option>
              ))}
            </select>
          </label>
        </div>
      </AdminPanel>

      {notice && (
        <div className={`${styles.notice} ${notice.kind === "ok" ? styles.ok : styles.error}`} role="status">
          {notice.text}
        </div>
      )}

      {/* ── 1. MODALE D'ÉDITION / CRÉATION D'OFFRE ── */}
      <AdminModal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        preventClose={busy}
        size="xl"
        title={
          editing
            ? editing.isNew
              ? editing.offer.type === "power_card"
                ? "Exposer une Carte Pouvoir en boutique"
                : editing.offer.type === "cosmetic"
                  ? "Exposer un Cosmétique d’identité en boutique"
                  : "Nouvelle offre boutique"
              : `Modifier « ${editing.offer.title} »`
            : ""
        }
        subtitle={editing && !editing.isNew ? `Identifiant : ${editing.offer.id}` : undefined}
        footer={
          editing ? (
            <>
              {!editing.isNew && (
                <>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.danger}`}
                    disabled={busy}
                    onClick={() => void removeOffer(editing.offer)}
                  >
                    Supprimer
                  </button>
                  <span className={styles.spacer} />
                </>
              )}
              <button type="button" className={styles.btn} onClick={() => setEditing(null)} disabled={busy}>
                Annuler
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.primary}`}
                disabled={busy || Boolean(offerValidationError)}
                onClick={() => void saveOffer()}
              >
                {busy ? "Enregistrement…" : "Enregistrer l’offre"}
              </button>
            </>
          ) : undefined
        }
      >
        {editing && (
          <>

          {/* Sélecteur dédié Cosmétique d'identité avec aperçu réel */}
          {editing.offer.type === "cosmetic" && (
            <div
              className={styles.stageCard}
              style={{ marginTop: 0, marginBottom: 14, display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}
            >
              {editingCosmeticDef?.type === "bundle" ? (
                <CosmeticBundlePreview
                  items={resolveBundleComponents(editingCosmeticDef, cosmeticsById)}
                  customImageUrl={editingCosmeticDef.imageUrl}
                  preferComposite
                  title={editingCosmeticDef.name}
                  rarity={editingCosmeticDef.rarity}
                  size="md"
                />
              ) : editingCosmeticDef?.type === "card_face" && editingCosmeticDef.cardFace ? (
                <div style={{ padding: 8, borderRadius: 10, background: "radial-gradient(circle, #146a4f, #06271d)" }}>
                  <PlayCard
                    card={SAMPLE_FACE_CARD}
                    faceOverride={editingCosmeticDef.cardFace.face}
                    fourColorOverride={editingCosmeticDef.cardFace.fourColor}
                    w={54}
                  />
                </div>
              ) : editingCosmeticPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={editingCosmeticPreview}
                  alt=""
                  style={{ width: 84, height: 84, objectFit: "contain", borderRadius: 10, background: "#0c0906", border: "1px solid #3c2e1f", padding: 4 }}
                />
              ) : null}
              <div style={{ flex: "1 1 260px", display: "grid", gap: 8 }}>
                <label className={styles.field}>
                  <span>Cosmétique ou Ensemble à exposer ({cosmetics.length} disponibles)</span>
                  <select
                    aria-label="Cosmétique à exposer"
                    value={editingCosmeticReward?.cosmeticId ?? ""}
                    onChange={(e) => selectCosmeticForOffer(e.target.value)}
                  >
                    {cosmetics.map((cos) => (
                      <option key={cos.id} value={cos.id}>
                        {COSMETIC_TYPE_LABELS[cos.type]} · {cos.name}
                        {cos.type === "bundle" && cos.bundleItems?.length ? ` (${cos.bundleItems.length} pièces)` : ""}
                        {" "}({cos.rarity}){cos.published ? "" : " [inactif]"}
                      </option>
                    ))}
                  </select>
                </label>
                {editingCosmeticDef && (
                  <small className={styles.hint}>
                    {cosmeticIdentitySummary(editingCosmeticDef, cosmeticsById)} — une fois acheté et activé, devient l’identité personnelle du joueur.
                  </small>
                )}
              </div>
            </div>
          )}

          {/* Sélecteur dédié Carte Pouvoir avec aperçu réel */}
          {editing.offer.type === "power_card" && (
            <div
              className={styles.stageCard}
              style={{ marginTop: 0, marginBottom: 14, display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}
            >
              {editingCardDef && (
                <div style={{ width: 96, flexShrink: 0 }}>
                  <PowerCardView card={editingCardDef} showMeta />
                </div>
              )}
              <div style={{ flex: "1 1 260px", display: "grid", gap: 8 }}>
                <label className={styles.field}>
                  <span>Carte Pouvoir à exposer ({allPowerCards.length} cartes disponibles)</span>
                  <select
                    aria-label="Carte Pouvoir à exposer"
                    value={editingCardReward?.cardId ?? ""}
                    onChange={(e) => selectCardForOffer(e.target.value)}
                  >
                    {allPowerCards.map((card) => (
                      <option key={card.id} value={card.id}>
                        {card.name} · {BOOSTER_RARITY_LABELS[cardRarityOf(card)] ?? card.rarity} ({card.id})
                      </option>
                    ))}
                  </select>
                </label>
                {editingCardDef && (
                  <small className={styles.hint}>{editingCardDef.description}</small>
                )}
              </div>
            </div>
          )}

          <div className={styles.grid3}>
            <label className={styles.field}>
              <span>Identifiant unique</span>
              <input
                value={editing.offer.id}
                disabled={!editing.isNew}
                onChange={(e) =>
                  patchEditingOffer({ id: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "_") })
                }
              />
            </label>
            <label className={styles.field}>
              <span>Catégorie</span>
              <select
                value={editing.offer.type}
                onChange={(e) => {
                  const nextType = e.target.value as OfferType;
                  if (nextType === "power_card" && !primaryPowerCardReward(editing.offer) && allPowerCards[0]) {
                    const card = allPowerCards[0];
                    patchEditingOffer({
                      type: nextType,
                      rewards: [{ type: "card", cardId: card.id, rarity: cardRarityOf(card) }],
                    });
                  } else if (nextType === "cosmetic" && !primaryCosmeticReward(editing.offer) && cosmetics[0]) {
                    const cos = cosmetics[0];
                    const preview = cosmeticPreviewUrl(cos);
                    patchEditingOffer({
                      type: nextType,
                      rewards: [{
                        type: "cosmetic",
                        cosmeticId: cos.id,
                        rarity: cos.rarity,
                        name: cos.name,
                        ...(preview ? { imageUrl: preview } : {}),
                        ...(cos.type === "bundle" && cos.bundleItems?.length ? { bundleItems: cos.bundleItems } : {}),
                      }],
                    });
                  } else {
                    patchEditingOffer({ type: nextType });
                  }
                }}
              >
                {SHOP_OFFER_TYPES.map((t) => (
                  <option key={t} value={t}>{OFFER_KIND_LABELS[t]}</option>
                ))}
              </select>
            </label>
            <label className={styles.field}>
              <span>Badge court (facultatif)</span>
              <input
                value={editing.offer.badge ?? ""}
                maxLength={24}
                placeholder="Ex. Promo, -20 %, Vedette"
                onChange={(e) => patchEditingOffer({ badge: e.target.value })}
              />
            </label>
            <label className={styles.field}>
              <span>Titre affiché</span>
              <input
                value={editing.offer.title}
                maxLength={64}
                onChange={(e) => patchEditingOffer({ title: e.target.value })}
              />
            </label>
            <label className={`${styles.field} ${styles.full}`}>
              <span>Description</span>
              <input
                value={editing.offer.description}
                maxLength={220}
                onChange={(e) => patchEditingOffer({ description: e.target.value })}
              />
            </label>
          </div>

          {/* ── Prix multi-devises (Cauris · Nkap · Argent XAF & Devises mondiales) ── */}
          <div className={styles.row} style={{ justifyContent: "space-between", marginTop: 14, marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Prix de vente (active 1, 2 ou les 3 devises — le joueur choisit)</h3>
            <div className={styles.row}>
              <label className={styles.check} style={{ fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={editing.offer.pricingMode === "auto"}
                  onChange={(e) => {
                    const auto = e.target.checked;
                    const refCauris = Math.max(
                      1,
                      Math.round(editing.offer.caurisReference ?? editing.prices.caurisAmount ?? 50),
                    );
                    patchEditingOffer({
                      pricingMode: auto ? "auto" : "manual",
                      ...(auto ? { caurisReference: refCauris } : {}),
                    });
                    if (auto) {
                      patchEditingPrices({
                        nkapAmount: caurisToNkap(refCauris, economyPricing),
                        xafAmount: caurisToPivotXaf(refCauris, economyPricing),
                      });
                    }
                  }}
                />
                <span>Suivre automatiquement les taux Koris</span>
              </label>
              <button
                type="button"
                className={`${styles.btn} ${styles.small}`}
                onClick={() => {
                  const baseCauris = Math.max(
                    1,
                    Math.round(
                      editing.prices.caurisOn
                        ? editing.prices.caurisAmount
                        : editing.offer.caurisReference ??
                            editing.offer.rewards.find((r) => r.type === "cauris")?.amount ??
                            50,
                    ),
                  );
                  patchEditingOffer({ caurisReference: baseCauris });
                  patchEditingPrices({
                    nkapAmount: caurisToNkap(baseCauris, economyPricing),
                    xafAmount: caurisToPivotXaf(baseCauris, economyPricing),
                  });
                }}
              >
                Calculer depuis {economyPricing.caurisBasis} Koris = {economyPricing.nkapPerBasis} Nkap = {economyPricing.pivotXafPerBasis} XAF
              </button>
            </div>
          </div>
          {editing.offer.pricingMode === "auto" && (
            <p className={styles.hint} style={{ marginTop: 0, marginBottom: 8 }}>
              Mode automatique actif : si tu modifies les équivalences dans <strong>Économie &amp; Paiements</strong>,
              les prix Nkap et fiat de cette offre se recalculent automatiquement à partir de{" "}
              <strong>{editing.offer.caurisReference ?? editing.prices.caurisAmount} Koris</strong>.
            </p>
          )}
          <div className={styles.grid3}>
            <div className={styles.stageCard} style={{ marginTop: 0 }}>
              <label className={styles.check} style={{ marginBottom: 8 }}>
                <input
                  type="checkbox"
                  checked={editing.prices.caurisOn}
                  onChange={(e) => patchEditingPrices({ caurisOn: e.target.checked })}
                />
                <span>Prix en Koris</span>
              </label>
              <label className={styles.field}>
                <span>Montant (Koris)</span>
                <input
                  type="number"
                  min={1}
                  max={10_000_000}
                  disabled={!editing.prices.caurisOn}
                  value={editing.prices.caurisAmount}
                  onChange={(e) => {
                    const nextCauris = Number(e.target.value);
                    patchEditingPrices({
                      caurisAmount: nextCauris,
                      ...(editing.offer.pricingMode === "auto" && nextCauris > 0
                        ? {
                            nkapAmount: caurisToNkap(nextCauris, economyPricing),
                            xafAmount: caurisToPivotXaf(nextCauris, economyPricing),
                          }
                        : {}),
                    });
                    if (editing.offer.pricingMode === "auto" && nextCauris > 0) {
                      patchEditingOffer({ caurisReference: Math.round(nextCauris) });
                    }
                  }}
                />
              </label>
            </div>

            <div className={styles.stageCard} style={{ marginTop: 0 }}>
              <label className={styles.check} style={{ marginBottom: 8 }}>
                <input
                  type="checkbox"
                  checked={editing.prices.nkapOn}
                  onChange={(e) => patchEditingPrices({ nkapOn: e.target.checked })}
                />
                <span>Prix en Nkap</span>
              </label>
              <label className={styles.field}>
                <span>Montant (Nkap)</span>
                <input
                  type="number"
                  min={1}
                  max={10_000_000}
                  step={100}
                  disabled={!editing.prices.nkapOn}
                  value={editing.prices.nkapAmount}
                  onChange={(e) => patchEditingPrices({ nkapAmount: Number(e.target.value) })}
                />
              </label>
            </div>

            <div className={styles.stageCard} style={{ marginTop: 0 }}>
              <label className={styles.check} style={{ marginBottom: 8 }}>
                <input
                  type="checkbox"
                  checked={editing.prices.xafOn}
                  onChange={(e) => patchEditingPrices({ xafOn: e.target.checked })}
                />
                <span>Prix en Argent réel (pivot XAF)</span>
              </label>
              <label className={styles.field}>
                <span>Montant pivot (FCFA / XAF)</span>
                <input
                  type="number"
                  min={1}
                  max={10_000_000}
                  step={50}
                  disabled={!editing.prices.xafOn}
                  value={editing.prices.xafAmount}
                  onChange={(e) => patchEditingPrices({ xafAmount: Number(e.target.value) })}
                />
              </label>
              {editing.prices.xafOn && editing.prices.xafAmount > 0 && (
                <div className={styles.hint} style={{ marginTop: 6 }}>
                  Aperçu international :{" "}
                  {economyPricing.currencies
                    .filter((c) => c.enabled)
                    .map((c) => quoteFiatFromXaf(editing.prices.xafAmount, c.code, economyPricing).formatted)
                    .join(" · ")}
                </div>
              )}
            </div>
          </div>

          {/* ── Contenu / Récompenses (pour packs, ressources, etc.) ── */}
          {editing.offer.type !== "power_card" && editing.offer.type !== "cosmetic" && (
            <>
              <div className={styles.row} style={{ justifyContent: "space-between", marginTop: 14, marginBottom: 6 }}>
                <h3 style={{ margin: 0 }}>Contenu livré ({editing.offer.rewards.length})</h3>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.small}`}
                  onClick={() =>
                    patchEditingOffer({
                      rewards: [...editing.offer.rewards, defaultRewardFor("nkap", allPowerCards[0])],
                    })
                  }
                >
                  + Ajouter un lot
                </button>
              </div>
              <div style={{ display: "grid", gap: 8 }}>
                {editing.offer.rewards.map((reward, idx) => (
                  <div
                    key={idx}
                    className={styles.row}
                    style={{ padding: 8, borderRadius: 10, background: "#120d09", border: "1px solid var(--line)" }}
                  >
                    <select
                      className={styles.inlineSelect}
                      value={reward.type}
                      onChange={(e) => {
                        const next = [...editing.offer.rewards];
                        next[idx] = defaultRewardFor(e.target.value as Reward["type"], allPowerCards[0]);
                        patchEditingOffer({ rewards: next });
                      }}
                    >
                      <option value="nkap">Nkap</option>
                      <option value="cauris">Koris</option>
                      <option value="energy_pass">Pass Énergie</option>
                      <option value="ticket">Ticket Ter</option>
                      <option value="booster_book">Livre de Pouvoirs</option>
                      <option value="card">Carte Pouvoir</option>
                      {cosmetics.length > 0 && <option value="cosmetic">Cosmétique</option>}
                    </select>

                    {(reward.type === "nkap" || reward.type === "cauris") && (
                      <input
                        type="number"
                        min={1}
                        className={styles.inlineSelect}
                        style={{ width: 110 }}
                        value={reward.amount}
                        onChange={(e) => {
                          const next = [...editing.offer.rewards];
                          next[idx] = { ...reward, amount: Math.max(1, Math.round(Number(e.target.value) || 0)) };
                          patchEditingOffer({ rewards: next });
                        }}
                      />
                    )}

                    {reward.type === "energy_pass" && (
                      <input
                        type="number"
                        min={1}
                        className={styles.inlineSelect}
                        style={{ width: 110 }}
                        value={reward.durationMinutes}
                        onChange={(e) => {
                          const next = [...editing.offer.rewards];
                          next[idx] = { type: "energy_pass", durationMinutes: Math.max(1, Math.round(Number(e.target.value) || 60)) };
                          patchEditingOffer({ rewards: next });
                        }}
                      />
                    )}

                    {reward.type === "ticket" && (
                      <>
                        <select
                          className={styles.inlineSelect}
                          value={reward.tier}
                          onChange={(e) => {
                            const next = [...editing.offer.rewards];
                            next[idx] = { ...reward, tier: e.target.value as TicketTier };
                            patchEditingOffer({ rewards: next });
                          }}
                        >
                          <option value="bronze">Bronze</option>
                          <option value="argent">Argent</option>
                          <option value="or">Or</option>
                        </select>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          className={styles.inlineSelect}
                          style={{ width: 70 }}
                          value={reward.amount}
                          onChange={(e) => {
                            const next = [...editing.offer.rewards];
                            next[idx] = { ...reward, amount: Math.max(1, Math.round(Number(e.target.value) || 1)) };
                            patchEditingOffer({ rewards: next });
                          }}
                        />
                      </>
                    )}

                    {reward.type === "booster_book" && (
                      <>
                        <select
                          className={styles.inlineSelect}
                          value={reward.boosterId}
                          onChange={(e) => {
                            const next = [...editing.offer.rewards];
                            next[idx] = { ...reward, boosterId: e.target.value };
                            patchEditingOffer({ rewards: next });
                          }}
                        >
                          <option value="normal">Livre Normal</option>
                          <option value="rare">Livre Rare</option>
                          <option value="exceptionnel">Livre Exceptionnel</option>
                        </select>
                        <input
                          type="number"
                          min={1}
                          max={50}
                          className={styles.inlineSelect}
                          style={{ width: 70 }}
                          value={reward.amount}
                          onChange={(e) => {
                            const next = [...editing.offer.rewards];
                            next[idx] = { ...reward, amount: Math.max(1, Math.round(Number(e.target.value) || 1)) };
                            patchEditingOffer({ rewards: next });
                          }}
                        />
                      </>
                    )}

                    {reward.type === "card" && (
                      <select
                        className={styles.inlineSelect}
                        value={reward.cardId}
                        onChange={(e) => {
                          const picked = POWER_CARDS_BY_ID[e.target.value as PowerCardId];
                          const next = [...editing.offer.rewards];
                          next[idx] = { type: "card", cardId: e.target.value, rarity: cardRarityOf(picked) };
                          patchEditingOffer({ rewards: next });
                        }}
                      >
                        {allPowerCards.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    )}

                    {reward.type === "cosmetic" && (
                      <select
                        className={styles.inlineSelect}
                        value={reward.cosmeticId}
                        onChange={(e) => {
                          const picked = cosmeticsById.get(e.target.value);
                          if (!picked) return;
                          const preview = cosmeticPreviewUrl(picked);
                          const next = [...editing.offer.rewards];
                          next[idx] = {
                            type: "cosmetic",
                            cosmeticId: picked.id,
                            rarity: picked.rarity,
                            name: picked.name,
                            ...(preview ? { imageUrl: preview } : {}),
                            ...(picked.type === "bundle" && picked.bundleItems?.length ? { bundleItems: picked.bundleItems } : {}),
                          };
                          patchEditingOffer({ rewards: next });
                        }}
                      >
                        {cosmetics.map((c) => (
                          <option key={c.id} value={c.id}>{COSMETIC_TYPE_LABELS[c.type]} · {c.name}</option>
                        ))}
                      </select>
                    )}

                    <span className={styles.hint}>{rewardLabel(reward)}</span>
                    <span className={styles.spacer} />
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.small} ${styles.danger}`}
                      onClick={() =>
                        patchEditingOffer({
                          rewards: editing.offer.rewards.filter((_, i) => i !== idx),
                        })
                      }
                    >
                      Retirer
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}

          <div className={styles.row} style={{ marginTop: 14, gap: 16 }}>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={editing.offer.published}
                onChange={(e) => patchEditingOffer({ published: e.target.checked })}
              />
              Publiée en boutique
            </label>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={editing.featured}
                onChange={(e) => setEditing((cur) => (cur ? { ...cur, featured: e.target.checked } : cur))}
              />
              Exposer dans l’onglet « Sélection »
            </label>
          </div>

          {offerValidationError && (
            <p className={styles.fieldError} style={{ marginTop: 8 }}>{offerValidationError}</p>
          )}
          </>
        )}
      </AdminModal>

      {/* ── 2. SÉLECTION À LA UNE (ORDRE & VITRINE) ── */}
      <AdminPanel
        title={`Sélection à la une (${activeConfig.featuredOfferIds.length} offres)`}
        subtitle="Ordre exact des cartes et offres affichées dès l’ouverture de la boutique (onglet « Sélection »). La 1ʳᵉ offre apparaît en grand format vedette."
        actions={
          <>
            {configDraft && (
              <button type="button" className={`${styles.btn} ${styles.small}`} onClick={() => setConfigDraft(null)} disabled={busy}>
                Annuler
              </button>
            )}
            <button
              type="button"
              className={`${styles.btn} ${styles.small} ${styles.primary}`}
              disabled={busy || !configDraft || Boolean(configValidationError)}
              onClick={() => void saveSelection()}
            >
              {busy ? "Enregistrement…" : "Enregistrer la Sélection"}
            </button>
          </>
        }
      >

        <div className={styles.grid2} style={{ marginBottom: 12 }}>
          <label className={styles.field}>
            <span>Bandeau sur la 1ʳᵉ offre vedette</span>
            <input
              value={activeConfig.heroLabel}
              maxLength={28}
              onChange={(e) => updateConfigDraft({ ...activeConfig, heroLabel: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>Ajouter une offre existante à la Sélection</span>
            <div className={styles.row}>
              <select
                style={{ flex: 1 }}
                value={addFeaturedId}
                onChange={(e) => setAddFeaturedId(e.target.value)}
              >
                <option value="">Choisir une offre ou une Carte Pouvoir…</option>
                {addableToFeatured.map((offer) => (
                  <option key={offer.id} value={offer.id}>
                    [{OFFER_KIND_LABELS[offer.type]}] {offer.title} —{" "}
                    {resolveOfferPrices(offer, economyPricing)
                      .map((p) => formatShopPrice(p, economyPricing, activePreviewCurrency, offer.fiatOverrides))
                      .join(" / ")}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={`${styles.btn} ${styles.small}`}
                disabled={!addFeaturedId}
                onClick={() => addToFeatured(addFeaturedId)}
              >
                + Ajouter
              </button>
            </div>
          </label>
        </div>

        {configValidationError && <p className={styles.fieldError}>{configValidationError}</p>}

        {activeConfig.featuredOfferIds.length === 0 ? (
          <p className={styles.hint}>Aucune offre dans la Sélection — ajoute des cartes ou offres ci-dessus.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Ordre</th>
                  <th>Offre / Carte</th>
                  <th>Catégorie</th>
                  <th>Prix actifs</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {activeConfig.featuredOfferIds.map((offerId, index) => {
                  const offer = offersById.get(offerId);
                  const cardReward = offer?.type === "power_card" ? primaryPowerCardReward(offer) : null;
                  const cardDef = cardReward ? POWER_CARDS_BY_ID[cardReward.cardId as PowerCardId] : undefined;
                  return (
                    <tr key={offerId}>
                      <td>
                        <strong>#{index + 1}</strong>
                        {index === 0 && (
                          <div className={styles.hint} style={{ color: "var(--gold)" }}>Vedette</div>
                        )}
                      </td>
                      <td>
                        <div className={styles.eventCell}>
                          {cardDef ? (
                            <div style={{ width: 34, flexShrink: 0 }}>
                              <PowerCardView card={cardDef} />
                            </div>
                          ) : offer ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={offerArt(offer, 64)} alt="" className={styles.thumb} style={{ width: 40, height: 40, objectFit: "contain" }} />
                          ) : null}
                          <div>
                            <strong>{offer?.title ?? offerId}</strong>
                            <code>{offerId}</code>
                            {offer && !offer.published && (
                              <span className={styles.fieldError} style={{ marginLeft: 6 }}>(masquée)</span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>{offer ? OFFER_KIND_LABELS[offer.type] : "Inconnue"}</td>
                      <td>
                        {offer ? (
                          <div className={styles.row} style={{ gap: 5 }}>
                            {resolveOfferPrices(offer, economyPricing).map((p) => renderAdminPriceBadge(p, offer))}
                            {offer.pricingMode === "auto" && <span className={styles.hint}>Auto</span>}
                          </div>
                        ) : "—"}
                      </td>
                      <td>
                        <div className={styles.row} style={{ gap: 4 }}>
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.small}`}
                            disabled={index === 0}
                            onClick={() => moveFeatured(index, -1)}
                            aria-label="Monter"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.small}`}
                            disabled={index === activeConfig.featuredOfferIds.length - 1}
                            onClick={() => moveFeatured(index, 1)}
                            aria-label="Descendre"
                          >
                            ↓
                          </button>
                          {offer && (
                            <button
                              type="button"
                              className={`${styles.btn} ${styles.small}`}
                              onClick={() => openEditor(offer)}
                            >
                              Modifier
                            </button>
                          )}
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.small} ${styles.danger}`}
                            onClick={() => removeFeatured(offerId)}
                          >
                            Retirer
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </AdminPanel>

      {/* ── 3. CATALOGUE COMPLET DES OFFRES ── */}
      <AdminPanel title={`Catalogue de la boutique (${filteredOffers.length})`}>
        <div className={styles.filters} style={{ marginBottom: 12 }}>
          {(["all", ...SHOP_OFFER_TYPES] as FilterType[]).map((type) => (
            <button
              key={type}
              type="button"
              className={styles.chip}
              aria-pressed={filter === type}
              onClick={() => setFilter(type)}
            >
              {type === "all" ? "Tout" : OFFER_KIND_LABELS[type]}
            </button>
          ))}
        </div>

        {offers === null ? (
          <p>Chargement du catalogue…</p>
        ) : filteredOffers.length === 0 ? (
          <p className={styles.hint}>Aucune offre dans cette catégorie. Clique sur « + Exposer une Carte Pouvoir » ou « + Nouvelle offre ».</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Offre / Carte</th>
                  <th>Catégorie</th>
                  <th>Prix (Koris · Nkap · {activePreviewCurrency})</th>
                  <th>Sélection</th>
                  <th>Statut</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredOffers.map((offer) => {
                  const inSelection = featuredSet.has(offer.id);
                  const cardReward = offer.type === "power_card" ? primaryPowerCardReward(offer) : null;
                  const cardDef = cardReward ? POWER_CARDS_BY_ID[cardReward.cardId as PowerCardId] : undefined;
                  const cosReward = offer.type === "cosmetic" ? primaryCosmeticReward(offer) : null;
                  const cosDef = cosReward ? cosmeticsById.get(cosReward.cosmeticId) : undefined;
                  const cosThumb = cosDef ? cosmeticPreviewUrl(cosDef) : cosReward?.imageUrl ?? null;
                  const effectivePrices = resolveOfferPrices(offer, economyPricing);
                  return (
                    <tr key={offer.id}>
                      <td>
                        <div className={styles.eventCell}>
                          {cardDef ? (
                            <div style={{ width: 34, flexShrink: 0 }}>
                              <PowerCardView card={cardDef} />
                            </div>
                          ) : cosDef?.type === "bundle" ? (
                            <div style={{ width: 44, height: 44, flexShrink: 0 }}>
                              <CosmeticBundlePreview
                                items={resolveBundleComponents(cosDef, cosmeticsById)}
                                customImageUrl={cosDef.imageUrl}
                                title={offer.title}
                                rarity={cosDef.rarity}
                                size="sm"
                                showCountBadge={false}
                              />
                            </div>
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={cosThumb ?? offerArt(offer, 64)} alt="" className={styles.thumb} style={{ width: 40, height: 40, objectFit: "contain" }} />
                          )}
                          <div>
                            <strong>
                              {offer.title}
                              {offer.badge ? ` · ${offer.badge}` : ""}
                            </strong>
                            <code>{offer.id}</code>
                          </div>
                        </div>
                      </td>
                      <td>{OFFER_KIND_LABELS[offer.type]}</td>
                      <td>
                        <div className={styles.row} style={{ gap: 5 }}>
                          {effectivePrices.map((p) => renderAdminPriceBadge(p, offer))}
                          {offer.pricingMode === "auto" && (
                            <span className={styles.hint} title="Recalculé automatiquement depuis Économie & Paiements">
                              Auto
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <button
                          type="button"
                          disabled={busy}
                          className={styles.chip}
                          aria-pressed={inSelection}
                          onClick={() => void toggleFeaturedQuick(offer.id)}
                        >
                          {inSelection ? "★ Sélection" : "+ Sélection"}
                        </button>
                      </td>
                      <td>
                        <span className={`${styles.status} ${offer.published ? styles.status_live : styles.status_draft}`}>
                          {offer.published ? "Publiée" : "Masquée"}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.small}`}
                          onClick={() => openEditor(offer)}
                        >
                          Modifier
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </AdminPanel>
    </div>
  );
}
