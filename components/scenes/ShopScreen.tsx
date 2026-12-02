"use client";

import Image from "@/components/ui/GameImage";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useSfx } from "@gxe/react";
import { AnimatePresence, motion } from "motion/react";
import {
  COSMETIC_TYPE_LABELS,
  DEFAULT_FEATURED_OFFER_IDS,
  WHEEL_SPIN_CAURIS,
  allCosmeticIdsInOffer,
  caurisToPivotXaf,
  cosmeticRewardsOf,
  countStoredCollectionItems,
  doualaDayKey,
  formatEnergyDuration,
  isStoredPackOffer,
  playsLeft,
  primaryCosmeticReward,
  primaryPowerCardReward,
  quoteFiatFromXaf,
  resolveBundleComponents,
  resolveOfferPrices,
  type BoosterDefinition,
  type CosmeticDefinition,
  type OfferDefinition,
  type Reward,
  type ShopCurrency,
  type TicketTier,
} from "@/domain";
import { useAuth } from "@/hooks/useAuth";
import { useEconomy } from "@/contexts/EconomyContext";
import { useGame } from "@/contexts/GameContext";
import { usePublicCosmetics } from "@/hooks/useCosmeticCatalog";
import { useDailyGrid, useLiveOpsContent } from "@/hooks/useLiveOpsContent";
import { usePlayerCurrency } from "@/hooks/usePlayerCurrency";
import { useMotionProfile } from "@/lib/motion";
import { t } from "@/lib/i18n";
import { AuthGate } from "@/components/ui/AuthGate";
import { GameShell } from "@/components/ui/GameShell";
import { GameModal } from "@/components/ui/GameModal";
import { NjamboIcon, type NjamboIconName } from "@/components/ui/Art";
import { POWER_CARDS_BY_ID } from "@/config/powerCards";
import { CATEGORY_MOTIF_PALETTE, RARITY_METAL_PALETTE } from "@/components/power/PowerCardMotif";
import { PowerCardFrame } from "@/components/power/PowerCardFrame";
import { PowerCardTextOverlay } from "@/components/power/PowerCardTextOverlay";
import { PowerCardView } from "@/components/power/PowerCardView";
import { PlayCard } from "@/components/cards/PlayCard";
import { CosmeticBundlePreview, CosmeticPieceThumb } from "@/components/cosmetics/CosmeticBundlePreview";
import { cosmeticPreviewUrl } from "@/lib/cosmeticVisuals";
import { usePowerBorderConfig } from "@/lib/powerBorderStore";
import {
  BOOSTER_RARITY_LABELS as RARITY_LABELS,
  OFFER_KIND_LABELS as OFFER_KIND_LABEL,
  boosterBookArt,
  formatShopPrice,
  offerArt,
  offerDeliverySummary,
  rewardDeliveryNote,
  rewardIconSrc,
  rewardLabel,
} from "@/lib/shopVisuals";
import type { PowerCardDef, PowerCardId } from "@/types/game";
import { FortuneWheel, type FortuneWheelHandle } from "@/components/shop/FortuneWheel";
import { BisoPayCheckoutModal, type BisoPayCheckoutItem } from "@/components/shop/BisoPayCheckoutModal";
import { WHEEL_TICK_SOUND, WHEEL_WIN_SOUND } from "@/lib/gxeSfx";
import { playGameSound } from "@/lib/audio/audioCatalogStore";
import { consumeShopTab } from "@/lib/shopDeepLink";
import styles from "./ShopScreen.module.css";
import { sysAsset } from "@/lib/assetPack";

type ShopTab = "offers" | "boosters" | "grid" | "wheel";
type OfferCategory = "featured" | OfferDefinition["type"];
type CardReveal = {
  source: "booster" | "daily-grid" | "shop";
  cardId: string;
  rarity: string;
  duplicateCompensation: number;
};

type DailyGridResult = {
  reward: Reward;
  duplicateCompensation: number;
};

type OddsModalData = {
  title: string;
  kicker: string;
  rows: Array<{ label: string; weight: number }>;
  note?: string;
};

const SHOP_TABS: Array<{ id: ShopTab; label: string; icon: NjamboIconName; toneClass: string }> = [
  { id: "offers", label: t("shop.offers"), icon: "coin", toneClass: "tabGold" },
  { id: "boosters", label: t("shop.boosters"), icon: "cards", toneClass: "tabPurple" },
  { id: "grid", label: t("shop.dailyGrid"), icon: "sparkle", toneClass: "tabTeal" },
  { id: "wheel", label: t("shop.wheel"), icon: "trophy", toneClass: "tabPink" },
];

const OFFER_CATEGORIES: Array<{ id: OfferCategory; label: string }> = [
  { id: "featured", label: t("shop.category.featured") },
  { id: "power_card", label: t("shop.category.cards") },
  { id: "cosmetic", label: t("shop.category.cosmetics") },
  { id: "cauris_pack", label: t("shop.category.cauris") },
  { id: "nkap_conversion", label: t("shop.category.nkap") },
  { id: "energy_pass", label: t("shop.category.energy") },
  { id: "ticket", label: t("shop.category.tickets") },
  { id: "element_pack", label: t("shop.category.packs") },
];

const OFFER_TONE_CLASS: Record<OfferDefinition["type"], string> = {
  power_card: "cardCobalt",
  cosmetic: "cardPurple",
  cauris_pack: "cardPink",
  nkap_conversion: "cardGold",
  energy_pass: "cardTeal",
  ticket: "cardOrange",
  element_pack: "cardPurple",
};

function priceBtnToneClass(currency: ShopCurrency): string {
  if (currency === "xaf") return styles.priceBtnGold;
  if (currency === "nkap") return styles.priceBtnNkap;
  return styles.priceBtnTeal;
}

const WHEEL_ODDS = [
  { label: "100 Nkap", weight: 35 },
  { label: "250 Nkap", weight: 25 },
  { label: "5 Koris", weight: 20 },
  { label: "Ticket Bronze", weight: 10 },
  { label: "Énergie 1 h", weight: 7 },
  { label: "Livre Normal", weight: 3 },
];

const GRID_ODDS = [
  { label: "Village", weight: 55 },
  { label: "Notable", weight: 32 },
  { label: "Chef", weight: 11 },
  { label: "Ancêtre", weight: 2 },
];

export function ShopScreen() {
  const { navigateTo, goBack, backLabelFor, setCollectionTab } = useGame();
  const { user } = useAuth();
  const { economy, inventory, loading: economyLoading, command, pendingBoosterOpening } = useEconomy();
  const { offers: publishedOffers, boosters, shopConfig, economyPricing, error: contentError } = useLiveOpsContent();
  const { byId: cosmeticsById, bundleItemsById } = usePublicCosmetics();
  const {
    countryCode,
    displayCurrency,
    enabledCurrencies,
    setCountryCode,
    setDisplayCurrency,
  } = usePlayerCurrency(economyPricing);
  const isSandboxMode = economyPricing.payment.mode === "sandbox";
  const motionProfile = useMotionProfile();
  const { textLayout } = usePowerBorderConfig();
  const useCustomTextLayout = textLayout !== "classique";
  const {
    day: gridDay,
    purchased: gridRewards,
    duplicateCompensations: gridDuplicateCompensations,
    loading: gridLoading,
  } = useDailyGrid(user && !user.isAnonymous ? user.uid : undefined);

  const [tab, setTab] = useState<ShopTab>("offers");
  // Ouverture directe sur un onglet (ex. bouton « Tourner la roue » du Rituel quotidien).
  useEffect(() => {
    const requested = consumeShopTab();
    if (requested) setTab(requested);
  }, []);
  const [offerCategory, setOfferCategory] = useState<OfferCategory>("featured");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ severity: "success" | "warning" | "error"; text: string; openCollection?: boolean; openCosmetics?: boolean } | null>(null);
  const [opening, setOpening] = useState<{ openingId: string; positions: number[] } | null>(null);
  const [cardReveal, setCardReveal] = useState<CardReveal | null>(null);
  const [wheelReward, setWheelReward] = useState<Reward | null>(null);
  const wheelRef = useRef<FortuneWheelHandle>(null);
  const sfx = useSfx();
  const lastWheelTickRef = useRef(0);
  const [gridSelectingPosition, setGridSelectingPosition] = useState<number | null>(null);
  const [gridPayment, setGridPayment] = useState<"cauris" | "xaf">("cauris");
  const [oddsModal, setOddsModal] = useState<OddsModalData | null>(null);
  const [selectedOffer, setSelectedOffer] = useState<OfferDefinition | null>(null);
  const [selectedBooster, setSelectedBooster] = useState<BoosterDefinition | null>(null);
  const [selectedGridCard, setSelectedGridCard] = useState<PowerCardDef | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [walletPulse, setWalletPulse] = useState(false);
  const [checkoutTarget, setCheckoutTarget] = useState<
    | { kind: "offer"; offer: OfferDefinition; item: BisoPayCheckoutItem }
    | { kind: "grid"; position: number; item: BisoPayCheckoutItem }
    | null
  >(null);

  const guestBlocked = !user || user.isAnonymous;
  const blocked = guestBlocked || economyLoading || Boolean(economy?.spendingBlocked);
  const cascadeOn = motionProfile.allowEntranceCascade;
  const loopsOn = motionProfile.allowDecorativeLoop;

  const openCollectionItems = () => {
    setCollectionTab("items");
    navigateTo("power_collection");
  };

  const openCollectionCosmetics = () => {
    setCollectionTab("cosmetics");
    navigateTo("power_collection");
  };

  useEffect(() => {
    if (!guestBlocked && authModalOpen) setAuthModalOpen(false);
  }, [guestBlocked, authModalOpen]);

  useEffect(() => {
    setOpening(
      pendingBoosterOpening
        ? { openingId: pendingBoosterOpening.openingId, positions: pendingBoosterOpening.positions }
        : null,
    );
  }, [pendingBoosterOpening]);

  const triggerWalletPulse = () => {
    setWalletPulse(true);
    window.setTimeout(() => setWalletPulse(false), 680);
  };

  const offers = useMemo(
    () => publishedOffers.filter((offer) => offer.published && offer.id !== "daily_grid_slot_xaf"),
    [publishedOffers],
  );

  const visibleOffers = useMemo(() => {
    if (offerCategory !== "featured") return offers.filter((offer) => offer.type === offerCategory);
    const featuredIds =
      shopConfig.featuredOfferIds.length > 0 ? shopConfig.featuredOfferIds : DEFAULT_FEATURED_OFFER_IDS;
    const configuredSelection = featuredIds
      .map((id) => offers.find((offer) => offer.id === id))
      .filter((offer): offer is OfferDefinition => Boolean(offer));
    if (configuredSelection.length > 0) return configuredSelection;
    return OFFER_CATEGORIES
      .filter((category) => category.id !== "featured")
      .map((category) => offers.find((offer) => offer.type === category.id))
      .filter((offer): offer is OfferDefinition => Boolean(offer));
  }, [offerCategory, offers, shopConfig.featuredOfferIds]);

  const storedObjects = useMemo(() => countStoredCollectionItems(inventory), [inventory]);
  const totalOwnedBooks = storedObjects.books;

  const availableSpins = economy?.daily.availableSpins ?? 0;
  const loyaltyPoints = economy?.daily.loyaltyPoints ?? 0;
  // Roue payante en Koris (mini-jeu « wheel » : 15 tours par jour), en plus du lancer offert.
  const paidWheelLeft = playsLeft(economy?.minigames, "wheel", doualaDayKey());
  const canPayWheel = !blocked && paidWheelLeft > 0 && (economy?.cauris ?? 0) >= WHEEL_SPIN_CAURIS;
  const gridPivotXaf = caurisToPivotXaf(15, economyPricing);
  const gridFiatFormatted = quoteFiatFromXaf(gridPivotXaf, displayCurrency, economyPricing).formatted;

  const korisIcon = (size = 16) => (
    <Image src={sysAsset("/assets/njambo/economy/cauri-64.webp")} alt="Koris" width={size} height={size} />
  );
  const nkapIcon = (size = 16) => (
    <Image src={sysAsset("/assets/njambo/economy/nkap-64.webp")} alt="Nkap" width={size} height={size} />
  );

  const renderPriceContent = (
    price: OfferDefinition["prices"][number],
    fiatOverrides?: Record<string, number>,
    prefix?: string,
    suffix?: string,
  ) => {
    if (price.currency === "cauris") {
      return (
        <span className={styles.currencyInline}>
          {prefix && <span>{prefix}</span>}
          {korisIcon(16)}
          <span>{price.amount.toLocaleString("fr-FR")}</span>
          {suffix && <span>{suffix}</span>}
        </span>
      );
    }
    if (price.currency === "nkap") {
      return (
        <span className={styles.currencyInline}>
          {prefix && <span>{prefix}</span>}
          {nkapIcon(16)}
          <span>{price.amount.toLocaleString("fr-FR")}</span>
          {suffix && <span>{suffix}</span>}
        </span>
      );
    }
    const formatted = formatShopPrice(price, economyPricing, displayCurrency, fiatOverrides);
    return (
      <span className={styles.currencyInline}>
        {prefix && <span>{prefix}</span>}
        <span>{formatted}</span>
        {suffix && <span>{suffix}</span>}
      </span>
    );
  };

  const formatOfferTitle = (offer: Pick<OfferDefinition, "title">) =>
    offer.title.replace(/\bcauris\b/gi, "Koris");

  const paidWheelContent = paidWheelLeft < 1 ? (
    <span>Plus de tour payant aujourd’hui</span>
  ) : (economy?.cauris ?? 0) < WHEEL_SPIN_CAURIS ? (
    <span className={styles.currencyInline}>
      <span>Il te faut</span>
      {korisIcon(16)}
      <span>{WHEEL_SPIN_CAURIS}</span>
    </span>
  ) : (
    <span className={styles.currencyInline}>
      <span>TOURNER ·</span>
      {korisIcon(16)}
      <span>{WHEEL_SPIN_CAURIS}</span>
    </span>
  );

  const isPowerCardOfferOwned = (offer: OfferDefinition): boolean => {
    if (guestBlocked || offer.type !== "power_card") return false;
    const cardReward = primaryPowerCardReward(offer);
    return Boolean(cardReward && inventory.cards?.[cardReward.cardId]);
  };

  const resolveOfferCosmetics = (offer: OfferDefinition): {
    isBundle: boolean;
    items: CosmeticDefinition[];
    singleCosmetic: CosmeticDefinition | null;
    customImageUrl: string | null;
    rarity: CosmeticDefinition["rarity"];
  } => {
    const cosRewards = cosmeticRewardsOf(offer);
    if (cosRewards.length === 0) {
      return { isBundle: false, items: [], singleCosmetic: null, customImageUrl: null, rarity: "rare" };
    }
    const primary = cosRewards[0];
    const primaryDef = cosmeticsById.get(primary.cosmeticId) ?? null;
    if (primaryDef?.type === "bundle") {
      const pieces = resolveBundleComponents(primaryDef, cosmeticsById);
      return {
        isBundle: true,
        items: pieces,
        singleCosmetic: primaryDef,
        customImageUrl: primaryDef.imageUrl ?? primary.imageUrl ?? null,
        rarity: primaryDef.rarity,
      };
    }
    if (primary.bundleItems && primary.bundleItems.length >= 2) {
      const pieces = primary.bundleItems
        .map((id) => cosmeticsById.get(id))
        .filter((item): item is CosmeticDefinition => Boolean(item && item.type !== "bundle"));
      return {
        isBundle: true,
        items: pieces,
        singleCosmetic: primaryDef,
        customImageUrl: primary.imageUrl ?? null,
        rarity: primary.rarity,
      };
    }
    if (cosRewards.length >= 2) {
      const pieces: CosmeticDefinition[] = [];
      for (const reward of cosRewards) {
        const def = cosmeticsById.get(reward.cosmeticId);
        if (def && def.type === "bundle") {
          pieces.push(...resolveBundleComponents(def, cosmeticsById));
        } else if (def) {
          pieces.push(def);
        }
      }
      return {
        isBundle: true,
        items: pieces,
        singleCosmetic: primaryDef,
        customImageUrl: null,
        rarity: primary.rarity,
      };
    }
    return {
      isBundle: false,
      items: primaryDef ? [primaryDef] : [],
      singleCosmetic: primaryDef,
      customImageUrl: (primaryDef ? cosmeticPreviewUrl(primaryDef) : null) ?? primary.imageUrl ?? null,
      rarity: primaryDef?.rarity ?? primary.rarity,
    };
  };

  const isCosmeticOfferOwned = (offer: OfferDefinition): boolean => {
    if (guestBlocked || offer.type !== "cosmetic") return false;
    const ids = allCosmeticIdsInOffer(offer, bundleItemsById);
    if (ids.length === 0) return false;
    const owned = inventory.cosmetics ?? [];
    return ids.every((id) => owned.includes(id));
  };

  const ownedStockForOffer = (offer: OfferDefinition): string | null => {
    if (guestBlocked) return null;
    if (offer.type === "power_card") {
      return isPowerCardOfferOwned(offer) ? "Déjà dans tes Cartes Pouvoir" : "Non possédée · déblocage permanent";
    }
    if (offer.type === "cosmetic") {
      const resolved = resolveOfferCosmetics(offer);
      const owned = inventory.cosmetics ?? [];
      if (isCosmeticOfferOwned(offer)) {
        return resolved.isBundle ? "Ensemble complet déjà dans Mon identité" : "Déjà dans Mon identité (Cosmétiques)";
      }
      if (resolved.isBundle) {
        const pieceIds = resolved.items.length > 0
          ? resolved.items.map((item) => item.id)
          : (primaryCosmeticReward(offer)?.bundleItems ?? []);
        const alreadyCount = pieceIds.filter((id) => owned.includes(id)).length;
        if (alreadyCount > 0 && pieceIds.length > 0) {
          return `${alreadyCount}/${pieceIds.length} pièces déjà possédées · débloque les manquantes`;
        }
        return `Ensemble (${Math.max(pieceIds.length, 2)} pièces) · équipable en 1 clic`;
      }
      return "Non possédé · identité permanente";
    }
    if (offer.type === "cauris_pack") return `Solde actuel : ${(economy?.cauris ?? 0).toLocaleString("fr-FR")} Koris`;
    if (offer.type === "nkap_conversion") return `Solde actuel : ${(economy?.nkap ?? 0).toLocaleString("fr-FR")} Nkap`;
    if (offer.type === "ticket") {
      const tier = offer.id.replace("ticket_", "") as TicketTier;
      const count = Number(inventory.tickets?.[tier] ?? 0);
      return `En stock dans Ma collection : ${count}`;
    }
    if (offer.type === "energy_pass") {
      const minutes = offer.rewards.find((r) => r.type === "energy_pass")?.durationMinutes;
      if (minutes) {
        const count = Number(inventory.energyPasses?.[String(minutes)] ?? 0);
        return `En stock (${formatEnergyDuration(minutes)}) : ${count}`;
      }
      return `Pass énergie en stock : ${storedObjects.energy}`;
    }
    if (offer.id.startsWith("booster_")) {
      const bId = offer.id.replace("booster_", "").replace("_xaf", "");
      const count = Number(inventory.boosterBooks?.[bId] ?? 0);
      return `En stock dans Ma collection : ${count}`;
    }
    if (isStoredPackOffer(offer)) {
      const count = (inventory.packs ?? []).filter((p) => p.offerId === offer.id).length;
      return `Packs scellés en stock : ${count}`;
    }
    return null;
  };

  const run = async (key: string, action: () => Promise<{ text: string; openCollection?: boolean; openCosmetics?: boolean } | string | void>) => {
    if (guestBlocked) {
      setAuthModalOpen(true);
      return;
    }
    setBusy(key);
    setMessage(null);
    try {
      const confirmation = await action();
      triggerWalletPulse();
      if (typeof confirmation === "string" && confirmation) {
        setMessage({ severity: "success", text: confirmation });
      } else if (confirmation && typeof confirmation === "object" && confirmation.text) {
        setMessage({
          severity: "success",
          text: confirmation.text,
          openCollection: confirmation.openCollection,
          openCosmetics: confirmation.openCosmetics,
        });
      }
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "";
      const insufficient = /insufficient|solde|balance/i.test(reason);
      const adultConfirmation = /CHECKOUT_REQUIRES_ADULT_CONFIRMATION/i.test(reason);
      const cardOwned = /CARD_ALREADY_OWNED/i.test(reason);
      const cosmeticOwned = /COSMETIC_ALREADY_OWNED/i.test(reason);
      setMessage({
        severity: insufficient || adultConfirmation || cardOwned || cosmeticOwned ? "warning" : "error",
        text: cardOwned
          ? "Tu possèdes déjà cette Carte Pouvoir."
          : cosmeticOwned
            ? "Tu possèdes déjà ce cosmétique dans Mon identité."
            : insufficient
              ? "Ton solde est insuffisant pour cet achat."
              : adultConfirmation
                ? "Confirme d’abord que tu as 18 ans ou plus dans ton profil pour payer en XAF."
                : /unavailable|not-found/i.test(reason)
                  ? "Cette offre n’est plus disponible."
                  : "L’opération a été refusée. Réessaie dans un instant.",
      });
    } finally {
      setBusy(null);
    }
  };

  const purchase = async (
    offerId: string,
    currency?: ShopCurrency,
  ): Promise<{ text: string; openCollection?: boolean; openCosmetics?: boolean } | void> => {
    const offer = offers.find((candidate) => candidate.id === offerId);
    if (!offer) return;
    const delivery = offerDeliverySummary(offer);
    const cardReward = offer.type === "power_card" ? primaryPowerCardReward(offer) : null;
    const cosmeticReward = offer.type === "cosmetic" ? primaryCosmeticReward(offer) : null;
    const effectivePrices = resolveOfferPrices(offer, economyPricing);
    const chosenPrice =
      (currency ? effectivePrices.find((p) => p.currency === currency) : undefined) ??
      effectivePrices.find((p) => p.currency === "cauris") ??
      effectivePrices.find((p) => p.currency === "nkap") ??
      effectivePrices[0];
    if (!chosenPrice) return;

    if (chosenPrice.currency === "cauris" || chosenPrice.currency === "nkap") {
      await command("purchaseOffer", { offerId, currency: chosenPrice.currency });
      playGameSound(cardReward ? "card_reveal" : "shop_purchase");
      setSelectedOffer(null);
      if (cardReward) {
        setCardReveal({
          source: "shop",
          cardId: cardReward.cardId,
          rarity: cardReward.rarity,
          duplicateCompensation: 0,
        });
        return { text: `${offer.title} ajoutée à tes Cartes Pouvoir !` };
      }
      if (cosmeticReward) {
        return {
          text: `${offer.title} débloqué ! Active-le maintenant comme ton identité personnelle.`,
          openCosmetics: true,
        };
      }
      return {
        text: delivery.storedInCollection
          ? `${offer.title} ajouté à Ma collection ! Clique dessus pour l’utiliser.`
          : `${offer.title} crédité sur ton portefeuille !`,
        openCollection: delivery.storedInCollection,
      };
    }

    // Paiement en argent réel : ouvre la modale BisoPay (Mobile Money, Carte, PayPal, Virement).
    setSelectedOffer(null);
    setSelectedBooster(null);
    setCheckoutTarget({
      kind: "offer",
      offer,
      item: {
        offerId: offer.id,
        title: offer.title,
        subtitle: offer.description,
        pivotXafAmount: chosenPrice.amount,
        fiatOverrides: offer.fiatOverrides,
      },
    });
  };

  const handleCheckoutPaid = async ({ orderId }: { orderId: string; simulated: boolean }) => {
    const target = checkoutTarget;
    setCheckoutTarget(null);
    if (!target) return;
    if (target.kind === "grid") {
      setBusy(`grid-xaf-${target.position}`);
      setGridSelectingPosition(target.position);
      try {
        const result = await command<DailyGridResult>("buyDailyGridSlot", {
          position: target.position,
          orderId,
        });
        if (result.reward.type === "card") {
          setCardReveal({
            source: "daily-grid",
            cardId: result.reward.cardId,
            rarity: result.reward.rarity,
            duplicateCompensation: Number(result.duplicateCompensation ?? 0),
          });
        }
        triggerWalletPulse();
      } catch {
        setMessage({ severity: "error", text: "Paiement confirmé, mais l’ouverture de la case a échoué. Réessaie." });
      } finally {
        setBusy(null);
        setGridSelectingPosition(null);
      }
      return;
    }

    const offer = target.offer;
    const delivery = offerDeliverySummary(offer);
    const cardReward = offer.type === "power_card" ? primaryPowerCardReward(offer) : null;
    const cosmeticReward = offer.type === "cosmetic" ? primaryCosmeticReward(offer) : null;
    playGameSound(cardReward ? "card_reveal" : "shop_purchase");
    triggerWalletPulse();
    if (cardReward) {
      setCardReveal({
        source: "shop",
        cardId: cardReward.cardId,
        rarity: cardReward.rarity,
        duplicateCompensation: 0,
      });
      setMessage({ severity: "success", text: `Achat confirmé : ${offer.title} ajoutée à tes Cartes Pouvoir !` });
      return;
    }
    if (cosmeticReward) {
      setMessage({
        severity: "success",
        text: `Achat confirmé : ${offer.title} débloqué dans Mon identité !`,
        openCosmetics: true,
      });
      return;
    }
    setMessage({
      severity: "success",
      text: delivery.storedInCollection
        ? `Achat confirmé : ${offer.title} t’attend dans Ma collection !`
        : `Paiement confirmé : ${offer.title} crédité sur ton compte !`,
      openCollection: delivery.storedInCollection,
    });
  };

  const buyBookWithCauris = async (booster: BoosterDefinition): Promise<{ text: string; openCollection?: boolean }> => {
    await command("buyBoosterBook", { boosterId: booster.id });
    playGameSound("shop_purchase");
    setSelectedBooster(null);
    return {
      text: `${booster.title} ajouté à Ma collection ! Ouvre-le quand tu veux.`,
      openCollection: true,
    };
  };

  const revealBoosterCard = async (position: number) => {
    if (!opening) return;
    setBusy(`slot-${position}`);
    setMessage(null);
    try {
      const result = await command<{ reward: { cardId: string; rarity: string }; duplicateCompensation: number }>("chooseBoosterCard", {
        openingId: opening.openingId,
        position,
      });
      playGameSound("card_reveal");
      setCardReveal({
        source: "booster",
        cardId: result.reward.cardId,
        rarity: result.reward.rarity,
        duplicateCompensation: result.duplicateCompensation,
      });
      setOpening(null);
      triggerWalletPulse();
    } catch (cause) {
      playGameSound("ui_error");
      const reason = cause instanceof Error ? cause.message : "";
      setMessage({ severity: "error", text: reason || "Impossible de révéler cette carte." });
    } finally {
      setBusy(null);
    }
  };

  const purchaseDailyGridCard = async (position: number, payment: "cauris" | "xaf") => {
    if (guestBlocked) {
      setAuthModalOpen(true);
      return;
    }
    if (payment === "xaf") {
      setMessage(null);
      setCheckoutTarget({
        kind: "grid",
        position,
        item: {
          offerId: "daily_grid_slot_xaf",
          title: `Case #${position + 1} · Grille quotidienne`,
          subtitle: "Révèle une Carte Pouvoir permanente",
          pivotXafAmount: gridPivotXaf,
        },
      });
      return;
    }
    const key = `grid-${position}`;
    setBusy(key);
    setGridSelectingPosition(position);
    setMessage(null);
    try {
      const result = await command<DailyGridResult>("buyDailyGridSlot", { position });
      if (result.reward.type !== "card") throw new Error("INVALID_DAILY_GRID_REWARD");
      setCardReveal({
        source: "daily-grid",
        cardId: result.reward.cardId,
        rarity: result.reward.rarity,
        duplicateCompensation: Number(result.duplicateCompensation ?? 0),
      });
      triggerWalletPulse();
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "";
      const insufficient = /insufficient|solde|balance/i.test(reason);
      const adultConfirmation = /CHECKOUT_REQUIRES_ADULT_CONFIRMATION/i.test(reason);
      setMessage({
        severity: insufficient || adultConfirmation ? "warning" : "error",
        text: insufficient
          ? "Tu n’as pas assez de Koris pour révéler cette case."
          : adultConfirmation
            ? "Confirme d’abord que tu as 18 ans ou plus dans ton profil pour payer en XAF."
            : "La carte n’a pas pu être révélée.",
      });
    } finally {
      setBusy(null);
      setGridSelectingPosition(null);
    }
  };

  const spinWheel = async (mode: "loyalty" | "paid" = "loyalty") => {
    if (guestBlocked) {
      setAuthModalOpen(true);
      return;
    }
    // La roue part tout de suite ; le serveur tire le lot pendant qu'elle tourne,
    // puis elle ralentit et s'arrête exactement sur la case gagnée.
    playGameSound("wheel_spin");
    wheelRef.current?.start();
    let landed = false;
    await run("wheel", async () => {
      const result = mode === "loyalty"
        ? await command<{ reward: Reward }>("spinLoyaltyWheel")
        : await command<{ reward: Reward }>("playMiniGame", { gameId: "wheel" });
      await wheelRef.current?.landOn(result.reward);
      landed = true;
      sfx.playChime(WHEEL_WIN_SOUND);
      setWheelReward(result.reward);
      const stored = result.reward.type !== "nkap" && result.reward.type !== "cauris";
      return {
        text: stored
          ? `La roue t’offre ${rewardLabel(result.reward)} (ajouté à Ma collection) !`
          : `La roue t’offre ${rewardLabel(result.reward)} !`,
        openCollection: stored,
      };
    });
    if (!landed) wheelRef.current?.abort();
  };

  const playWheelTick = () => {
    // Au plus un cliquet toutes les 55 ms : à pleine vitesse, ça « crépite » sans saturer.
    const now = performance.now();
    if (now - lastWheelTickRef.current < 55) return;
    lastWheelTickRef.current = now;
    sfx.play(WHEEL_TICK_SOUND);
  };

  const openOfferOdds = (offer: OfferDefinition) => {
    const rows: Array<{ label: string; weight: number }> = [];
    offer.randomRewards?.forEach((entry) => rows.push({ label: rewardLabel(entry.value), weight: entry.weight }));
    offer.rewardGroups?.forEach((group, idx) => {
      group.forEach((entry) => rows.push({ label: `Lot ${idx + 1} · ${rewardLabel(entry.value)}`, weight: entry.weight }));
    });
    setOddsModal({ title: offer.title, kicker: "Probabilités du tirage", rows });
  };

  const openBoosterOdds = (booster: BoosterDefinition) => {
    setOddsModal({
      title: booster.title,
      kicker: "Chances par rareté",
      rows: booster.rarityWeights.map((entry) => ({ label: RARITY_LABELS[entry.value] ?? entry.value, weight: entry.weight })),
      note: `Garantie : ${RARITY_LABELS[booster.pity.minimumRarity]} ou mieux au ${booster.pity.threshold}e livre sans obtention.`,
    });
  };

  const gridRevealedCount = Object.keys(gridRewards).length;
  const revealedCard = cardReveal ? POWER_CARDS_BY_ID[cardReveal.cardId as PowerCardId] : undefined;

  return (
    <GameShell
      active="shop"
      dock={false}
      scroll={false}
      className={`${styles.scene}${!loopsOn ? ` ${styles.motionReduced}` : ""}`}
      contentClassName={styles.frame}
    >
      {/* ═══ HUD HAUT COMPACT & PORTEFEUILLE ANIMÉ ═══ */}
      <header className={styles.hudBar}>
        <div className={styles.hudLeft}>
          <button
            data-nj-skin="none"
            type="button"
            className={styles.backBtn}
            onClick={() => goBack("menu")}
            aria-label={`Retour à ${backLabelFor("menu")}`}
          >
            <span aria-hidden="true">←</span>
            <span className={styles.backLabel}>{backLabelFor("menu")}</span>
          </button>
          <div className={styles.hudCopy}>
            <span className={styles.hudKicker}>{t("shop.kicker")}</span>
            <h1>{t("shop.title")}</h1>
          </div>
        </div>

        <div className={styles.hudWallet}>
          {guestBlocked && (
            <button
              data-nj-skin="none"
              type="button"
              className={styles.guestHudBtn}
              onClick={() => setAuthModalOpen(true)}
            >
              <NjamboIcon name="profile" tone="teal" size={15} />
              <span>Connexion</span>
            </button>
          )}
          <button
            data-nj-skin="none"
            type="button"
            className={`${styles.walletPill} ${styles.pillCollection}`}
            onClick={openCollectionItems}
            aria-label={`Ouvrir Ma collection (${storedObjects.total} objet${storedObjects.total > 1 ? "s" : ""})`}
          >
            <NjamboIcon name="cards" tone="teal" size={16} />
            <span className={styles.collectionLabel}>Collection</span>
            {storedObjects.total > 0 && (
              <span className={styles.collectionBadge}>{storedObjects.total}</span>
            )}
          </button>
          <button
            data-nj-skin="none"
            type="button"
            className={`${styles.walletPill} ${styles.pillGold}${walletPulse ? ` ${styles.walletPop}` : ""}`}
            onClick={() => navigateTo("wallet")}
          >
            <Image src={sysAsset("/assets/njambo/economy/nkap-64.webp")} alt="" width={19} height={19} />
            <strong>{economy?.nkap.toLocaleString("fr-FR") ?? "—"}</strong>
          </button>
          <button
            data-nj-skin="none"
            type="button"
            className={`${styles.walletPill} ${styles.pillPink}${walletPulse ? ` ${styles.walletPop}` : ""}`}
            onClick={() => navigateTo("wallet")}
          >
            <Image src={sysAsset("/assets/njambo/economy/cauri-64.webp")} alt="" width={19} height={19} />
            <strong>{economy?.cauris ?? "—"}</strong>
          </button>
          {enabledCurrencies.length > 1 && (
            <select
              aria-label="Devise d’affichage"
              className={styles.currencySelect}
              value={displayCurrency}
              onChange={(e) => setDisplayCurrency(e.target.value)}
            >
              {enabledCurrencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}
                </option>
              ))}
            </select>
          )}
        </div>
      </header>

      {/* ═══ 4 ONGLETS ÉMAILLÉS 3D AVEC PASTILLES LIVE ═══ */}
      <nav className={styles.shopTabs} role="tablist" aria-label="Rayons de la boutique">
        {SHOP_TABS.map((entry) => {
          const active = tab === entry.id;
          const badge =
            entry.id === "boosters" && totalOwnedBooks > 0
              ? String(totalOwnedBooks)
              : entry.id === "wheel" && availableSpins > 0
              ? String(availableSpins)
              : null;
          return (
            <button
              key={entry.id}
              data-nj-skin="none"
              type="button"
              role="tab"
              aria-selected={active}
              className={`${styles.shopTab} ${styles[entry.toneClass]}${active ? ` ${styles.shopTabActive}` : ""}`}
              onClick={() => setTab(entry.id)}
            >
              <NjamboIcon
                name={entry.icon}
                tone={entry.id === "offers" ? "gold" : entry.id === "grid" ? "teal" : entry.id === "wheel" ? "pink" : "cobalt"}
                size={18}
              />
              <span>{entry.label}</span>
              {badge && <span className={styles.tabLiveBadge}>{badge}</span>}
            </button>
          );
        })}
      </nav>

      {/* Notifications flottantes */}
      {contentError && <div className={styles.toastWarn} role="alert">{contentError}</div>}
      <AnimatePresence>
        {message && (
          <motion.div
            key={message.text}
            initial={cascadeOn ? { opacity: 0, y: -8, scale: 0.96 } : false}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96 }}
            transition={{ duration: 0.22 }}
            className={`${styles.toastMsg} ${styles[`toast_${message.severity}`]}`}
            role="status"
          >
            <span>{message.text}</span>
            <div className={styles.toastActions}>
              {message.openCollection && (
                <button
                  data-nj-skin="none"
                  type="button"
                  className={styles.toastCollectionBtn}
                  onClick={openCollectionItems}
                >
                  Ma collection →
                </button>
              )}
              {message.openCosmetics && (
                <button
                  data-nj-skin="none"
                  type="button"
                  className={styles.toastCollectionBtn}
                  onClick={openCollectionCosmetics}
                >
                  Activer mon identité →
                </button>
              )}
              <button data-nj-skin="none" type="button" onClick={() => setMessage(null)} aria-label="Fermer">✕</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ═══ ZONE PRINCIPALE ANIMÉE DES 4 RAYONS ═══ */}
      <div className={styles.stageViewport}>
        <AnimatePresence mode="wait" initial={false}>
          {/* ─── RAYON 1 : À LA UNE & VITRINE D'OFFRES ─── */}
          {tab === "offers" && (
            <motion.section
              key="tab-offers"
              className={styles.tabStage}
              aria-label="Offres de la boutique"
              initial={cascadeOn ? { opacity: 0, y: 12 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={cascadeOn ? { opacity: 0, y: -10 } : undefined}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              <nav className={styles.catStrip} role="tablist" aria-label="Catégories d’offres">
                {OFFER_CATEGORIES.filter((c) => c.id === "featured" || offers.some((o) => o.type === c.id)).map((cat) => {
                  const active = offerCategory === cat.id;
                  const isKorisCat = cat.id === "cauris_pack";
                  const isNkapCat = cat.id === "nkap_conversion";
                  return (
                    <button
                      key={cat.id}
                      data-nj-skin="none"
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-label={isKorisCat ? "Koris" : isNkapCat ? "Nkap" : cat.label}
                      title={isKorisCat ? "Koris" : isNkapCat ? "Nkap" : cat.label}
                      className={`${styles.catPill}${active ? ` ${styles.catPillActive}` : ""}`}
                      onClick={() => setOfferCategory(cat.id)}
                    >
                      {isKorisCat ? (
                        <span className={styles.currencyInline}>{korisIcon(18)}</span>
                      ) : isNkapCat ? (
                        <span className={styles.currencyInline}>{nkapIcon(18)}</span>
                      ) : (
                        cat.label
                      )}
                    </button>
                  );
                })}
              </nav>

              <div className={styles.scrollStage}>
                <div className={styles.shelfGrid}>
                  {visibleOffers.map((offer, idx) => {
                    const effectivePrices = resolveOfferPrices(offer, economyPricing);
                    const xaf = effectivePrices.some((price) => price.currency === "xaf");
                    const formatPrice = (p: OfferDefinition["prices"][number]) =>
                      formatShopPrice(p, economyPricing, displayCurrency, offer.fiatOverrides);
                    const hasOdds = Boolean(offer.rewardGroups?.length || offer.randomRewards?.length);
                    const toneClass = OFFER_TONE_CLASS[offer.type] ?? "cardGold";
                    const isHeroFeatured = offerCategory === "featured" && idx === 0;
                    const cardReward = primaryPowerCardReward(offer);
                    const cosmeticReward = primaryCosmeticReward(offer);
                    const resolvedCos = resolveOfferCosmetics(offer);
                    const powerCardDef = cardReward ? POWER_CARDS_BY_ID[cardReward.cardId as PowerCardId] : undefined;
                    const alreadyOwnedCard = isPowerCardOfferOwned(offer);
                    const alreadyOwnedCosmetic = isCosmeticOfferOwned(offer);
                    const alreadyOwned = alreadyOwnedCard || alreadyOwnedCosmetic;
                    const resolvedArtSrc =
                      offer.type === "cosmetic" && (resolvedCos.customImageUrl || cosmeticReward?.imageUrl)
                        ? (resolvedCos.customImageUrl ?? cosmeticReward!.imageUrl!)
                        : offerArt(offer);
                    const topTagContent = offer.badge ? (
                      offer.badge
                    ) : isHeroFeatured ? (
                      shopConfig.heroLabel || "★ Vedette"
                    ) : offer.type === "cauris_pack" ? (
                      <span className={styles.currencyInline}>{korisIcon(14)}</span>
                    ) : offer.type === "nkap_conversion" ? (
                      <span className={styles.currencyInline}>{nkapIcon(14)}</span>
                    ) : (
                      OFFER_KIND_LABEL[offer.type]
                    );

                    return (
                      <motion.article
                        key={`${offerCategory}-${offer.id}`}
                        role="button"
                        data-sound="shop_item_click"
                        tabIndex={0}
                        onClick={() => setSelectedOffer(offer)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedOffer(offer);
                          }
                        }}
                        aria-label={`Voir les détails de ${offer.title}`}
                        initial={cascadeOn ? { opacity: 0, y: 16, scale: 0.96 } : false}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{
                          type: "spring",
                          stiffness: 340,
                          damping: 26,
                          delay: cascadeOn ? Math.min(idx * 0.045, 0.24) : 0,
                        }}
                        className={`${styles.shelfCard} ${styles.clickableCard} ${styles[toneClass]}${isHeroFeatured ? ` ${styles.shelfCardHero}` : ""}`}
                        style={{ "--float-delay": `${idx * 0.38}s` } as CSSProperties}
                      >
                        <span className={styles.shelfTrim} aria-hidden="true" />
                        <span className={styles.holoSheen} aria-hidden="true" />

                        {/* Piédestal lumineux 3D avec rayons & objet ou Carte Pouvoir en lévitation */}
                        <div className={styles.pedestal}>
                          <span className={styles.sunburstRays} aria-hidden="true" />
                          <span className={styles.pedestalDisc} aria-hidden="true" />

                          <div className={styles.pedestalTop}>
                            <span className={styles.kindTag}>{topTagContent}</span>
                            <div className={styles.pedestalBadges}>
                              {xaf && isSandboxMode && <span className={styles.simTag}>Sandbox</span>}
                              {hasOdds && (
                                <button
                                  data-nj-skin="none"
                                  type="button"
                                  className={styles.oddsBtn}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openOfferOdds(offer);
                                  }}
                                  aria-label={`Voir les probabilités de ${offer.title}`}
                                >
                                  ?
                                </button>
                              )}
                            </div>
                          </div>

                          <div className={styles.itemFloat}>
                            {powerCardDef && offer.type === "power_card" ? (
                              <div className={`${styles.shopPowerCard}${isHeroFeatured ? ` ${styles.shopPowerCardHero}` : ""}`}>
                                <PowerCardView card={powerCardDef} showMeta />
                              </div>
                            ) : resolvedCos.isBundle ? (
                              <CosmeticBundlePreview
                                items={resolvedCos.items}
                                customImageUrl={resolvedCos.customImageUrl}
                                title={offer.title}
                                rarity={resolvedCos.rarity}
                                size={isHeroFeatured ? "lg" : "md"}
                              />
                            ) : offer.type === "cosmetic" && resolvedCos.singleCosmetic?.type === "card_face" && resolvedCos.singleCosmetic.cardFace ? (
                              <PlayCard
                                card={{ id: `shop-${offer.id}`, rank: "10", value: 10, suit: "♥", color: "#c1292e" }}
                                faceOverride={resolvedCos.singleCosmetic.cardFace.face}
                                fourColorOverride={resolvedCos.singleCosmetic.cardFace.fourColor}
                                w={isHeroFeatured ? 72 : 60}
                              />
                            ) : (
                              <Image
                                src={resolvedArtSrc}
                                alt={offer.title}
                                width={isHeroFeatured ? 124 : 104}
                                height={isHeroFeatured ? 124 : 104}
                                className={styles.itemImg}
                              />
                            )}
                            <span className={styles.itemShadow} aria-hidden="true" />
                          </div>
                        </div>

                        {/* Bas de carte : titre + récompenses 2,5D + bouton(s) prix multi-devises */}
                        <div className={styles.shelfBody}>
                          <div className={styles.shelfTitleRow}>
                            <h2>
                              {offer.type === "cauris_pack" && offer.rewards.length === 1 && offer.rewards[0].type === "cauris" ? (
                                <span className={styles.currencyInline}>
                                  {korisIcon(17)}
                                  <span>{offer.rewards[0].amount.toLocaleString("fr-FR")}</span>
                                </span>
                              ) : offer.type === "nkap_conversion" && offer.rewards.length === 1 && offer.rewards[0].type === "nkap" ? (
                                <span className={styles.currencyInline}>
                                  {nkapIcon(17)}
                                  <span>{offer.rewards[0].amount.toLocaleString("fr-FR")}</span>
                                </span>
                              ) : (
                                formatOfferTitle(offer)
                              )}
                            </h2>
                            <span className={styles.detailHint}>Détails</span>
                          </div>
                          {offer.type === "power_card" && powerCardDef ? (
                            <p className={styles.shelfDesc}>{offer.description || powerCardDef.description}</p>
                          ) : offer.type === "cosmetic" ? (
                            <p className={styles.shelfDesc}>{offer.description || "Active ce cosmétique comme ton identité personnelle."}</p>
                          ) : offer.rewards.length > 0 ? (
                            <div className={styles.rewardChips}>
                              {offer.rewards.slice(0, isHeroFeatured ? 3 : 2).map((r, i) => (
                                <span key={i} className={styles.rewardChip}>
                                  <Image src={rewardIconSrc(r)} alt="" width={16} height={16} />
                                  <span>
                                    {r.type === "nkap" || r.type === "cauris"
                                      ? `+${r.amount.toLocaleString("fr-FR")}`
                                      : rewardLabel(r)}
                                  </span>
                                </span>
                              ))}
                            </div>
                          ) : (
                            <p className={styles.shelfDesc}>{offer.description.replace(/\bcauris\b/gi, "Koris")}</p>
                          )}

                          {alreadyOwned ? (
                            <span className={styles.ownedCardPill}>
                              {alreadyOwnedCosmetic ? "Déjà dans Mon identité ✓" : "Déjà possédée ✓"}
                            </span>
                          ) : effectivePrices.length > 1 ? (
                            <div className={styles.multiPriceRow}>
                              {effectivePrices.map((price) => {
                                const key = `${offer.id}:${price.currency}`;
                                return (
                                  <button
                                    key={price.currency}
                                    data-nj-skin="none"
                                    type="button"
                                    disabled={(!guestBlocked && blocked) || busy !== null}
                                    className={`${styles.priceBtn} ${priceBtnToneClass(price.currency)}`}
                                    aria-label={formatPrice(price)}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void run(key, () => purchase(offer.id, price.currency));
                                    }}
                                  >
                                    <span className={styles.btnSheen} aria-hidden="true" />
                                    {busy === key ? <span>…</span> : renderPriceContent(price, offer.fiatOverrides)}
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <button
                              data-nj-skin="none"
                              type="button"
                              disabled={(!guestBlocked && blocked) || busy !== null}
                              className={`${styles.priceBtn} ${priceBtnToneClass(effectivePrices[0]?.currency ?? "cauris")}`}
                              aria-label={effectivePrices.map(formatPrice).join(" / ")}
                              onClick={(e) => {
                                e.stopPropagation();
                                void run(offer.id, () => purchase(offer.id, effectivePrices[0]?.currency));
                              }}
                            >
                              <span className={styles.btnSheen} aria-hidden="true" />
                              {busy === offer.id ? (
                                <span>Validation…</span>
                              ) : effectivePrices[0] ? (
                                renderPriceContent(
                                  effectivePrices[0],
                                  offer.fiatOverrides,
                                  guestBlocked ? "Se connecter ·" : undefined,
                                )
                              ) : (
                                <span>Indisponible</span>
                              )}
                            </button>
                          )}
                        </div>
                      </motion.article>
                    );
                  })}
                </div>
              </div>
            </motion.section>
          )}

          {/* ─── RAYON 2 : LIVRES DE BOOSTERS (GRIMOIRES EN LÉVITATION) ─── */}
          {tab === "boosters" && (
            <motion.section
              key="tab-boosters"
              className={styles.tabStage}
              aria-label="Livres de boosters"
              initial={cascadeOn ? { opacity: 0, y: 12 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={cascadeOn ? { opacity: 0, y: -10 } : undefined}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className={styles.scrollStage}>
                {!opening ? (
                  <div className={styles.bookGrid}>
                    {boosters.map((booster, idx) => {
                      const ownedBooks = Number(inventory.boosterBooks?.[booster.id] ?? 0);
                      const caurisPrice = booster.prices.find((p) => p.currency === "cauris");
                      const tierClass =
                        booster.id === "exceptionnel"
                          ? styles.bookGold
                          : booster.id === "rare"
                          ? styles.bookBlue
                          : styles.bookTeal;

                      return (
                        <motion.article
                          key={booster.id}
                          role="button"
                          data-sound="shop_item_click"
                          tabIndex={0}
                          onClick={() => setSelectedBooster(booster)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setSelectedBooster(booster);
                            }
                          }}
                          aria-label={`Voir les détails de ${booster.title}`}
                          initial={cascadeOn ? { opacity: 0, y: 20, scale: 0.95 } : false}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          transition={{
                            type: "spring",
                            stiffness: 320,
                            damping: 25,
                            delay: cascadeOn ? idx * 0.07 : 0,
                          }}
                          className={`${styles.bookCard} ${styles.clickableCard} ${tierClass}`}
                          style={{ "--float-delay": `${idx * 0.45}s` } as CSSProperties}
                        >
                          <span className={styles.shelfTrim} aria-hidden="true" />
                          <span className={styles.holoSheen} aria-hidden="true" />

                          <div className={styles.bookPedestal}>
                            <span className={styles.runeHalo} aria-hidden="true" />
                            <div className={styles.pedestalTop}>
                              {ownedBooks > 0 ? (
                                <button
                                  data-nj-skin="none"
                                  type="button"
                                  className={`${styles.kindTag} ${styles.kindTagClickable}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openCollectionItems();
                                  }}
                                >
                                  ×{ownedBooks} dans Ma collection →
                                </button>
                              ) : (
                                <span className={styles.kindTag}>9 cartes cachées</span>
                              )}
                              <button
                                data-nj-skin="none"
                                type="button"
                                className={styles.oddsBtn}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openBoosterOdds(booster);
                                }}
                                aria-label={`Probabilités du ${booster.title}`}
                              >
                                ?
                              </button>
                            </div>

                            {/* Grimoire en lévitation + 3 cartes éventail derrière */}
                            <div className={styles.bookFloat}>
                              <span className={`${styles.bookBackCard} ${styles.bbcLeft}`} aria-hidden="true" />
                              <span className={`${styles.bookBackCard} ${styles.bbcRight}`} aria-hidden="true" />
                              <Image
                                src={boosterBookArt(booster.id, 256)}
                                alt={booster.title}
                                width={136}
                                height={136}
                                className={styles.itemImg}
                              />
                              <span className={styles.itemShadow} aria-hidden="true" />
                            </div>
                          </div>

                          <div className={styles.bookBody}>
                            <div className={styles.shelfTitleRow}>
                              <h2>{booster.title}</h2>
                              <span className={styles.detailHint}>Détails</span>
                            </div>
                            <p>Ajouté à Ma collection après achat — ouvre-le quand tu veux pour choisir 1 carte parmi 9.</p>

                            {/* Barre visuelle + légende compacte des raretés */}
                            <div className={styles.rarityBlock}>
                              <div className={styles.rarityBar} aria-hidden="true">
                                {booster.rarityWeights.map((entry) => (
                                  <span
                                    key={entry.value}
                                    className={styles[`bar_${entry.value}`]}
                                    style={{ width: `${entry.weight}%` }}
                                    title={`${RARITY_LABELS[entry.value]} : ${entry.weight}%`}
                                  />
                                ))}
                              </div>
                              <div className={styles.rarityLegend}>
                                {booster.rarityWeights
                                  .filter((e) => e.weight > 0)
                                  .map((entry) => (
                                    <span key={entry.value} className={styles[`leg_${entry.value}`]}>
                                      {RARITY_LABELS[entry.value]} <b>{entry.weight}%</b>
                                    </span>
                                  ))}
                              </div>
                            </div>

                            <button
                              data-nj-skin="none"
                              type="button"
                              disabled={(!guestBlocked && blocked) || busy !== null || !caurisPrice}
                              className={styles.bookBuyBtn}
                              onClick={(e) => {
                                e.stopPropagation();
                                void run(booster.id, () => buyBookWithCauris(booster));
                              }}
                            >
                              <span className={styles.btnSheen} aria-hidden="true" />
                              <span>
                                {busy === booster.id
                                  ? "Achat…"
                                  : caurisPrice
                                    ? renderPriceContent(
                                        caurisPrice,
                                        undefined,
                                        guestBlocked ? "Se connecter ·" : "Acheter ·",
                                      )
                                    : "Indisponible"}
                              </span>
                            </button>
                          </div>
                        </motion.article>
                      );
                    })}
                  </div>
                ) : (
                  /* ── ARÈNE DE TIRAGE 3×3 SUR TAPIS ÉMERAUDE ── */
                  <div className={styles.openingArena}>
                    <div className={styles.openingHead}>
                      <span className={styles.gridKicker}>Tirage du Grimoire</span>
                      <h2>Choisis 1 carte parmi les 9 !</h2>
                      <p>Touche la carte de ton destin pour révéler son pouvoir.</p>
                    </div>
                    <div className={styles.pickGrid}>
                      {opening.positions.map((pos, i) => (
                        <motion.button
                          key={pos}
                          data-nj-skin="none"
                          type="button"
                          disabled={busy !== null}
                          initial={cascadeOn ? { opacity: 0, rotateY: 90, scale: 0.75 } : false}
                          animate={{ opacity: 1, rotateY: 0, scale: 1 }}
                          whileHover={cascadeOn ? { y: -6, scale: 1.05 } : undefined}
                          whileTap={{ scale: 0.94 }}
                          transition={{
                            type: "spring",
                            stiffness: 340,
                            damping: 22,
                            delay: cascadeOn ? i * 0.04 : 0,
                          }}
                          className={`${styles.pickCardBtn}${busy === `slot-${pos}` ? ` ${styles.cardCharging}` : ""}`}
                          onClick={() => void revealBoosterCard(pos)}
                        >
                          <Image src={sysAsset("/assets/njambo/books/card-back-256.webp")} alt="Carte cachée" fill sizes="120px" />
                          <span className={styles.cardGlint} aria-hidden="true" />
                          <span className={styles.pickOrb}>{busy === `slot-${pos}` ? "✦" : "?"}</span>
                        </motion.button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </motion.section>
          )}

          {/* ─── RAYON 3 : LA GRILLE DU JOUR 3×3 SUR TAPIS DE CARTES ─── */}
          {tab === "grid" && (
            <motion.section
              key="tab-grid"
              className={styles.gridArena}
              aria-label="La Grille des Pouvoirs"
              initial={cascadeOn ? { opacity: 0, y: 12 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={cascadeOn ? { opacity: 0, y: -10 } : undefined}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className={styles.gridTopBar}>
                <div className={styles.gridTitleMeta}>
                  <span className={styles.gridKicker}>Rotation · {gridDay}</span>
                  <div className={styles.gridProgressRow}>
                    <h2>Grille 3×3</h2>
                    <div className={styles.gridDots} aria-label={`${gridRevealedCount} sur 9 révélées`}>
                      {Array.from({ length: 9 }, (_, i) => (
                        <span key={i} className={`${styles.gridDot}${i < gridRevealedCount ? ` ${styles.gridDotLit}` : ""}`} />
                      ))}
                    </div>
                  </div>
                </div>

                <div className={styles.gridControls}>
                  <div className={styles.payToggle} role="group" aria-label="Moyen de paiement">
                    <button
                      data-nj-skin="none"
                      type="button"
                      aria-pressed={gridPayment === "cauris"}
                      aria-label="15 Koris"
                      className={gridPayment === "cauris" ? styles.payActive : ""}
                      onClick={() => setGridPayment("cauris")}
                    >
                      {korisIcon(15)}
                      <span>15</span>
                    </button>
                    <button
                      data-nj-skin="none"
                      type="button"
                      aria-pressed={gridPayment === "xaf"}
                      className={gridPayment === "xaf" ? styles.payActive : ""}
                      onClick={() => setGridPayment("xaf")}
                    >
                      <span>{gridFiatFormatted}</span>
                    </button>
                  </div>
                  <button
                    data-nj-skin="none"
                    type="button"
                    className={styles.oddsBtn}
                    onClick={() =>
                      setOddsModal({
                        title: "Grille des Pouvoirs",
                        kicker: "Chances par case",
                        rows: GRID_ODDS,
                        note: "Chaque case cache une carte Pouvoir permanente (1 fois par jour).",
                      })
                    }
                    aria-label="Chances par case"
                  >
                    ?
                  </button>
                </div>
              </div>

              {/* Tapis de table en bois acajou & feutre émeraude portant les 9 cartes */}
              <div className={styles.mysteryGridStage}>
                <div className={styles.feltMatFrame}>
                  <span className={styles.feltMatStitch} aria-hidden="true" />
                  <div className={styles.mysteryGrid} aria-busy={gridLoading || gridSelectingPosition !== null}>
                    {Array.from({ length: 9 }, (_, position) => {
                      const reward = gridRewards[String(position)];
                      const cardReward = reward?.type === "card" ? reward : null;
                      const powerCard = cardReward ? POWER_CARDS_BY_ID[cardReward.cardId as PowerCardId] : undefined;
                      const dup = Number(gridDuplicateCompensations[String(position)] ?? 0);
                      const selecting = gridSelectingPosition === position;

                      if (cardReward && powerCard) {
                        const pal = CATEGORY_MOTIF_PALETTE[powerCard.category];
                        return (
                          <motion.div
                            key={`rev-${position}`}
                            role="button"
                            data-sound="shop_item_click"
                            tabIndex={0}
                            onClick={() => setSelectedGridCard(powerCard)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setSelectedGridCard(powerCard);
                              }
                            }}
                            aria-label={`Voir les détails de ${powerCard.name}`}
                            initial={cascadeOn ? { rotateY: 180, scale: 0.84 } : false}
                            animate={{ rotateY: 0, scale: 1 }}
                            transition={{ type: "spring", stiffness: 280, damping: 22 }}
                            className={`${styles.gridRevealedCell} nj-card-hover-host ${styles.clickableCard}${useCustomTextLayout ? ` ${styles.gridFullBleed}` : ""}`}
                            style={
                              {
                                "--c-primary": pal.primary,
                                "--c-secondary": pal.secondary,
                                "--c-glow": pal.glow,
                                "--c-top": pal.clothTop,
                                "--c-bot": pal.clothBot,
                                "--r-metal": RARITY_METAL_PALETTE[powerCard.rarity].metal,
                              } as CSSProperties
                            }
                          >
                            <div className={styles.gridArtMask} aria-hidden="true">
                              <Image src={powerCard.art} alt={powerCard.name} fill sizes="120px" className={styles.gridCardImg} />
                            </div>
                            <PowerCardFrame
                              category={powerCard.category}
                              rarity={powerCard.rarity}
                              art={powerCard.art}
                              cardBorder={powerCard.border}
                              cardParticles={powerCard.borderParticles}
                              className={styles.gridMotifSvg}
                            />
                            {useCustomTextLayout ? (
                              <PowerCardTextOverlay
                                layout={textLayout}
                                card={powerCard}
                                size="compact"
                                reserveTopRight={dup > 0}
                                fallbackInlineWhenCompact
                              />
                            ) : (
                              <>
                                <span className={styles.gridCellShade} aria-hidden="true" />
                                <strong className={styles.gridCellName}>{powerCard.name}</strong>
                              </>
                            )}
                            {dup > 0 && (
                              <span className={styles.gridDupPill} aria-label={`+${dup} Koris`}>
                                <span className={styles.currencyInline}>
                                  <span>+{dup}</span>
                                  {korisIcon(13)}
                                </span>
                              </span>
                            )}
                          </motion.div>
                        );
                      }

                      return (
                        <motion.button
                          key={`hid-${position}`}
                          data-nj-skin="none"
                          type="button"
                          disabled={(!guestBlocked && blocked) || gridLoading || busy !== null || Boolean(reward)}
                          initial={cascadeOn ? { opacity: 0, y: 14, scale: 0.9 } : false}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          whileHover={cascadeOn ? { y: -5, rotateY: -8, scale: 1.04 } : undefined}
                          whileTap={{ scale: 0.95 }}
                          transition={{
                            type: "spring",
                            stiffness: 340,
                            damping: 24,
                            delay: cascadeOn ? position * 0.032 : 0,
                          }}
                          className={`${styles.gridHiddenCell}${selecting ? ` ${styles.cardCharging}` : ""}`}
                          onClick={() => void purchaseDailyGridCard(position, gridPayment)}
                          aria-label={`Révéler la case ${position + 1}`}
                        >
                          <Image src={sysAsset("/assets/njambo/books/card-back-256.webp")} alt="" fill sizes="120px" className={styles.gridBackImg} />
                          <span className={styles.cardGlint} aria-hidden="true" />
                          <span className={styles.gridQuestion}>{selecting ? "✦" : "?"}</span>
                          <span className={styles.gridPriceBadge}>
                            {gridPayment === "cauris" ? (
                              <span className={styles.currencyInline}>
                                {korisIcon(13)}
                                <span>15</span>
                              </span>
                            ) : (
                              gridFiatFormatted
                            )}
                          </span>
                        </motion.button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </motion.section>
          )}

          {/* ─── RAYON 4 : ROUE DES RETROUVAILLES ─── */}
          {tab === "wheel" && (
            <motion.section
              key="tab-wheel"
              className={styles.wheelArena}
              aria-label="Roulette de fidélité"
              initial={cascadeOn ? { opacity: 0, y: 12 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={cascadeOn ? { opacity: 0, y: -10 } : undefined}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className={styles.wheelHead}>
                <h2>La roue des retrouvailles</h2>
                <button
                  data-nj-skin="none"
                  type="button"
                  className={styles.oddsLink}
                  onClick={() =>
                    setOddsModal({
                      title: "Roue des retrouvailles",
                      kicker: "Lots et probabilités",
                      rows: WHEEL_ODDS.map(({ label, weight }) => ({ label, weight })),
                      note: `Lancer offert tous les 7 jours de connexion, ou ${WHEEL_SPIN_CAURIS} Koris le tour (15 par jour). Les tickets, pass énergie et livres gagnés rejoignent Ma collection sans s’activer automatiquement.`,
                    })
                  }
                >
                  Lots &amp; chances
                </button>
              </div>

              {/* Seul le disque tourne : cadre, ampoules et aiguille restent fixes */}
              <FortuneWheel
                ref={wheelRef}
                animated={motionProfile.enabled}
                ready={!guestBlocked && (availableSpins > 0 || canPayWheel) && busy === null}
                onTick={playWheelTick}
              />

              {/* Fidélité : 7 connexions = 1 lancer */}
              <div className={styles.wheelLoyalty}>
                <div className={styles.loyaltyTrack} aria-label={`${loyaltyPoints} jours sur 7`}>
                  {Array.from({ length: 7 }, (_, dIdx) => (
                    <span
                      key={dIdx}
                      className={`${styles.dayToken}${dIdx < loyaltyPoints ? ` ${styles.dayTokenOn}` : ""}${dIdx === 6 ? ` ${styles.dayTokenGift}` : ""}`}
                    >
                      {dIdx === 6 ? "★" : dIdx + 1}
                    </span>
                  ))}
                </div>
                <small>
                  <span className={styles.currencyInline}>
                    <span>7 connexions = 1 lancer offert · sinon</span>
                    {korisIcon(14)}
                    <span>{WHEEL_SPIN_CAURIS} le tour</span>
                  </span>
                </small>
              </div>

              {/* Lancer offert s'il y en a un ; sinon (ou en plus) un tour payé en Koris. */}
              <div className={styles.wheelCtas}>
                {(guestBlocked || availableSpins > 0) && (
                  <button
                    data-nj-skin="none"
                    type="button"
                    disabled={(!guestBlocked && blocked) || busy !== null}
                    className={styles.spinCta}
                    onClick={() => void spinWheel("loyalty")}
                  >
                    <span className={styles.btnSheen} aria-hidden="true" />
                    <span>
                      {busy === "wheel"
                        ? "La roue tourne…"
                        : guestBlocked
                        ? "SE CONNECTER"
                        : `LANCER OFFERT${availableSpins > 1 ? ` · ${availableSpins}` : ""}`}
                    </span>
                  </button>
                )}
                {!guestBlocked && (
                  <button
                    data-nj-skin="none"
                    type="button"
                    disabled={!canPayWheel || busy !== null}
                    className={`${styles.spinCta}${availableSpins > 0 ? ` ${styles.spinCtaAlt}` : ""}`}
                    onClick={() => void spinWheel("paid")}
                  >
                    {availableSpins < 1 && <span className={styles.btnSheen} aria-hidden="true" />}
                    {busy === "wheel" && availableSpins < 1 ? <span>La roue tourne…</span> : paidWheelContent}
                  </button>
                )}
              </div>
            </motion.section>
          )}
        </AnimatePresence>
      </div>

      {/* ═══ MODALE DÉTAILS D'UNE OFFRE (AU CLIC EN BOUTIQUE) ═══ */}
      <GameModal
        open={selectedOffer !== null}
        onClose={() => setSelectedOffer(null)}
        size="md"
        kicker={selectedOffer ? OFFER_KIND_LABEL[selectedOffer.type] : ""}
        title={selectedOffer?.title ?? ""}
        tone={selectedOffer?.type === "energy_pass" ? "teal" : "gold"}
        footer={
          selectedOffer ? (
            <div className={styles.detailFooter}>
              {isPowerCardOfferOwned(selectedOffer) ? (
                <span className={styles.ownedCardPill}>Tu possèdes déjà cette Carte Pouvoir ✓</span>
              ) : isCosmeticOfferOwned(selectedOffer) ? (
                <>
                  <span className={styles.ownedCardPill}>Déjà dans Mon identité ✓</span>
                  <button
                    data-nj-skin="none"
                    type="button"
                    className={styles.detailSecondaryBtn}
                    onClick={() => {
                      setSelectedOffer(null);
                      openCollectionCosmetics();
                    }}
                  >
                    Activer mon identité →
                  </button>
                </>
              ) : (
                resolveOfferPrices(selectedOffer, economyPricing).map((price) => {
                  const key = `${selectedOffer.id}:${price.currency}`;
                  const label = formatShopPrice(price, economyPricing, displayCurrency, selectedOffer.fiatOverrides);
                  return (
                    <button
                      key={price.currency}
                      data-nj-skin="none"
                      type="button"
                      disabled={(!guestBlocked && blocked) || busy !== null}
                      aria-label={label}
                      className={`${styles.priceBtn} ${priceBtnToneClass(price.currency)}`}
                      onClick={() => void run(key, () => purchase(selectedOffer.id, price.currency))}
                    >
                      <span className={styles.btnSheen} aria-hidden="true" />
                      {busy === key ? (
                        <span>Validation…</span>
                      ) : (
                        renderPriceContent(
                          price,
                          selectedOffer.fiatOverrides,
                          guestBlocked ? "Se connecter ·" : "Acheter ·",
                          price.currency === "xaf" && isSandboxMode ? "(Sandbox)" : undefined,
                        )
                      )}
                    </button>
                  );
                })
              )}
              {!guestBlocked && offerDeliverySummary(selectedOffer).storedInCollection && (
                <button
                  data-nj-skin="none"
                  type="button"
                  className={styles.detailSecondaryBtn}
                  onClick={() => {
                    setSelectedOffer(null);
                    openCollectionItems();
                  }}
                >
                  Ouvrir Ma collection →
                </button>
              )}
            </div>
          ) : undefined
        }
      >
        {selectedOffer && (() => {
          const delivery = offerDeliverySummary(selectedOffer);
          const stockLine = ownedStockForOffer(selectedOffer);
          const xaf = selectedOffer.prices.some((p) => p.currency === "xaf");
          const toneClass = OFFER_TONE_CLASS[selectedOffer.type] ?? "cardGold";
          const detailCardReward = selectedOffer.type === "power_card" ? primaryPowerCardReward(selectedOffer) : null;
          const detailCosmeticReward = selectedOffer.type === "cosmetic" ? primaryCosmeticReward(selectedOffer) : null;
          const detailCos = resolveOfferCosmetics(selectedOffer);
          const detailPowerCard = detailCardReward ? POWER_CARDS_BY_ID[detailCardReward.cardId as PowerCardId] : undefined;
          const detailArtSrc =
            selectedOffer.type === "cosmetic" && (detailCos.customImageUrl || detailCosmeticReward?.imageUrl)
              ? (detailCos.customImageUrl ?? detailCosmeticReward!.imageUrl!)
              : offerArt(selectedOffer, 256);
          const ownedCosmeticIds = inventory.cosmetics ?? [];
          return (
            <div className={`${styles.detailModalBody}${!loopsOn ? ` ${styles.motionReduced}` : ""}`}>
              <div className={`${styles.detailHeroStage} ${styles[toneClass]}`}>
                {selectedOffer.type === "energy_pass" ? (
                  <>
                    <span className={styles.detailEnergyWave} aria-hidden="true" />
                    <span className={`${styles.detailEnergyWave} ${styles.detailEnergyWave2}`} aria-hidden="true" />
                  </>
                ) : (
                  <span className={styles.detailSunburst} aria-hidden="true" />
                )}
                <span className={`${styles.detailSpark} ${styles.sp1}`} aria-hidden="true" />
                <span className={`${styles.detailSpark} ${styles.sp2}`} aria-hidden="true" />
                <span className={`${styles.detailSpark} ${styles.sp3}`} aria-hidden="true" />
                <span className={`${styles.detailSpark} ${styles.sp4}`} aria-hidden="true" />

                <motion.div
                  key={selectedOffer.id}
                  initial={cascadeOn ? { scale: 0.44, y: 20, rotate: -10, opacity: 0 } : false}
                  animate={{ scale: 1, y: 0, rotate: 0, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 280, damping: 18 }}
                  className={styles.detailVisualWrap}
                >
                  {detailPowerCard ? (
                    <div className={styles.shopPowerCardDetail}>
                      <PowerCardView card={detailPowerCard} showMeta />
                    </div>
                  ) : detailCos.isBundle ? (
                    <CosmeticBundlePreview
                      items={detailCos.items}
                      customImageUrl={detailCos.customImageUrl}
                      preferComposite
                      title={selectedOffer.title}
                      rarity={detailCos.rarity}
                      size="lg"
                    />
                  ) : selectedOffer.type === "cosmetic" && detailCos.singleCosmetic?.type === "card_face" && detailCos.singleCosmetic.cardFace ? (
                    <PlayCard
                      card={{ id: `detail-${selectedOffer.id}`, rank: "10", value: 10, suit: "♥", color: "#c1292e" }}
                      faceOverride={detailCos.singleCosmetic.cardFace.face}
                      fourColorOverride={detailCos.singleCosmetic.cardFace.fourColor}
                      w={80}
                    />
                  ) : (
                    <Image
                      src={detailArtSrc}
                      alt={selectedOffer.title}
                      width={116}
                      height={116}
                      className={`${styles.detailHeroImg} ${styles.detailHeroFloat}`}
                    />
                  )}
                  <span className={styles.detailPedestalDisc} aria-hidden="true" />
                </motion.div>

                <div className={styles.detailHeroText}>
                  <div className={styles.detailTagsRow}>
                    <span className={styles.kindTag}>{OFFER_KIND_LABEL[selectedOffer.type]}</span>
                    {xaf && isSandboxMode && <span className={styles.simTag}>Mode Sandbox</span>}
                    {stockLine && <span className={styles.detailStockLine}>{stockLine}</span>}
                  </div>
                  <p className={styles.detailFullDesc}>{selectedOffer.description}</p>
                </div>
              </div>

              <motion.div
                initial={cascadeOn ? { opacity: 0, y: 10 } : false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: 0.07 }}
                className={styles.detailDeliveryNote}
              >
                <strong>{delivery.storedInCollection ? "Conservation dans Ma collection" : "Livraison immédiate"}</strong>
                <p>{delivery.label}</p>
              </motion.div>

              {selectedOffer.rewards.length > 0 && (
                <motion.div
                  initial={cascadeOn ? { opacity: 0, y: 10 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24, delay: 0.11 }}
                  className={styles.detailBlock}
                >
                  <h3>Contenu garanti</h3>
                  <div className={styles.detailRewardsList}>
                    {detailCos.isBundle && detailCos.items.length > 0 && selectedOffer.type === "cosmetic" ? (
                      detailCos.items.map((piece, idx) => {
                        const alreadyHavePiece = ownedCosmeticIds.includes(piece.id);
                        return (
                          <motion.div
                            key={piece.id}
                            initial={cascadeOn ? { opacity: 0, x: -10 } : false}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ duration: 0.22, delay: 0.13 + idx * 0.05 }}
                            className={styles.detailRewardRow}
                          >
                            <CosmeticPieceThumb item={piece} size={34} />
                            <div>
                              <strong>
                                {piece.name}
                                {alreadyHavePiece ? " · déjà possédé" : ""}
                              </strong>
                              <small>{COSMETIC_TYPE_LABELS[piece.type]} · équipable individuellement ou avec l’ensemble</small>
                            </div>
                          </motion.div>
                        );
                      })
                    ) : (
                      selectedOffer.rewards.map((reward, idx) => {
                        const cosDef = reward.type === "cosmetic" ? cosmeticsById.get(reward.cosmeticId) : undefined;
                        return (
                          <motion.div
                            key={idx}
                            initial={cascadeOn ? { opacity: 0, x: -10 } : false}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ duration: 0.22, delay: 0.13 + idx * 0.05 }}
                            className={styles.detailRewardRow}
                          >
                            {cosDef && cosDef.type !== "bundle" ? (
                              <CosmeticPieceThumb item={cosDef} size={34} />
                            ) : (
                              <Image src={rewardIconSrc(reward)} alt="" width={30} height={30} />
                            )}
                            <div>
                              <strong>
                                {reward.type === "nkap" || reward.type === "cauris"
                                  ? `+${reward.amount.toLocaleString("fr-FR")}`
                                  : rewardLabel(reward)}
                              </strong>
                              <small>{rewardDeliveryNote(reward)}</small>
                            </div>
                          </motion.div>
                        );
                      })
                    )}
                  </div>
                </motion.div>
              )}

              {(selectedOffer.randomRewards?.length || selectedOffer.rewardGroups?.length) && (
                <motion.div
                  initial={cascadeOn ? { opacity: 0, y: 10 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24, delay: 0.16 }}
                  className={styles.detailBlock}
                >
                  <h3>Lots aléatoires & probabilités</h3>
                  <div className={styles.oddsList}>
                    {selectedOffer.randomRewards?.map((entry, idx) => (
                      <motion.div
                        key={`rand-${idx}`}
                        initial={cascadeOn ? { opacity: 0, x: -8 } : false}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ duration: 0.2, delay: 0.18 + idx * 0.04 }}
                        className={styles.oddsRow}
                      >
                        <span>{rewardLabel(entry.value)}</span>
                        <strong>{entry.weight} %</strong>
                      </motion.div>
                    ))}
                    {selectedOffer.rewardGroups?.map((group, gIdx) =>
                      group.map((entry, eIdx) => (
                        <motion.div
                          key={`grp-${gIdx}-${eIdx}`}
                          initial={cascadeOn ? { opacity: 0, x: -8 } : false}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ duration: 0.2, delay: 0.18 + (gIdx * 3 + eIdx) * 0.035 }}
                          className={styles.oddsRow}
                        >
                          <span>Lot {gIdx + 1} · {rewardLabel(entry.value)}</span>
                          <strong>{entry.weight} %</strong>
                        </motion.div>
                      )),
                    )}
                  </div>
                </motion.div>
              )}

              {selectedOffer.ageRestrictedXaf && (
                <p className={styles.oddsNote}>
                  Les achats en argent réel nécessitent la confirmation « 18 ans + » dans ton profil (paiement sécurisé BisoPay).
                </p>
              )}
            </div>
          );
        })()}
      </GameModal>

      {/* ═══ MODALE DÉTAILS D'UN LIVRE DE BOOSTER ═══ */}
      <GameModal
        open={selectedBooster !== null}
        onClose={() => setSelectedBooster(null)}
        size="md"
        kicker="Livre de Pouvoirs"
        title={selectedBooster?.title ?? ""}
        tone="gold"
        footer={
          selectedBooster ? (() => {
            const caurisPrice = selectedBooster.prices.find((p) => p.currency === "cauris");
            const xafOffer = offers.find((o) => o.id === `booster_${selectedBooster.id}_xaf`);
            const ownedCount = Number(inventory.boosterBooks?.[selectedBooster.id] ?? 0);
            return (
              <div className={styles.detailFooter}>
                {caurisPrice && (
                  <button
                    data-nj-skin="none"
                    type="button"
                    disabled={(!guestBlocked && blocked) || busy !== null}
                    className={`${styles.priceBtn} ${styles.priceBtnTeal}`}
                    onClick={() => void run(selectedBooster.id, () => buyBookWithCauris(selectedBooster))}
                  >
                    <span className={styles.btnSheen} aria-hidden="true" />
                    <span>
                      {busy === selectedBooster.id
                        ? "Achat…"
                        : renderPriceContent(
                            caurisPrice,
                            undefined,
                            guestBlocked ? "Se connecter ·" : "Acheter ·",
                          )}
                    </span>
                  </button>
                )}
                {xafOffer && (
                  <button
                    data-nj-skin="none"
                    type="button"
                    disabled={(!guestBlocked && blocked) || busy !== null}
                    className={`${styles.priceBtn} ${styles.priceBtnGold}`}
                    onClick={() => void run(xafOffer.id, async () => {
                      const res = await purchase(xafOffer.id);
                      setSelectedBooster(null);
                      return res;
                    })}
                  >
                    <span className={styles.btnSheen} aria-hidden="true" />
                    <span>
                      {busy === xafOffer.id
                        ? "Validation…"
                        : `Acheter · ${resolveOfferPrices(xafOffer, economyPricing)
                            .map((p) => formatShopPrice(p, economyPricing, displayCurrency, xafOffer.fiatOverrides))
                            .join(" / ")}${isSandboxMode ? " (Sandbox)" : ""}`}
                    </span>
                  </button>
                )}
                {!guestBlocked && ownedCount > 0 && (
                  <button
                    data-nj-skin="none"
                    type="button"
                    className={styles.detailSecondaryBtn}
                    onClick={() => {
                      setSelectedBooster(null);
                      openCollectionItems();
                    }}
                  >
                    Ouvrir dans Ma collection ({ownedCount} en stock) →
                  </button>
                )}
              </div>
            );
          })() : undefined
        }
      >
        {selectedBooster && (
          <div className={`${styles.detailModalBody}${!loopsOn ? ` ${styles.motionReduced}` : ""}`}>
            <div
              className={`${styles.detailHeroStage} ${
                selectedBooster.id === "exceptionnel"
                  ? styles.bookGold
                  : selectedBooster.id === "rare"
                  ? styles.bookBlue
                  : styles.bookTeal
              }`}
            >
              <span className={styles.detailRuneRing} aria-hidden="true" />
              <span className={styles.detailSunburst} aria-hidden="true" />
              <span className={`${styles.detailSpark} ${styles.sp1}`} aria-hidden="true" />
              <span className={`${styles.detailSpark} ${styles.sp2}`} aria-hidden="true" />
              <span className={`${styles.detailSpark} ${styles.sp3}`} aria-hidden="true" />
              <span className={`${styles.detailSpark} ${styles.sp4}`} aria-hidden="true" />

              <motion.div
                key={selectedBooster.id}
                initial={cascadeOn ? { scale: 0.44, y: 20, rotate: -8, opacity: 0 } : false}
                animate={{ scale: 1, y: 0, rotate: 0, opacity: 1 }}
                transition={{ type: "spring", stiffness: 270, damping: 18 }}
                className={styles.detailVisualWrap}
              >
                <span className={`${styles.bookBackCard} ${styles.detailBbcLeft}`} aria-hidden="true" />
                <span className={`${styles.bookBackCard} ${styles.detailBbcRight}`} aria-hidden="true" />
                <Image
                  src={boosterBookArt(selectedBooster.id, 256)}
                  alt={selectedBooster.title}
                  width={120}
                  height={120}
                  className={`${styles.detailHeroImg} ${styles.detailHeroFloat}`}
                />
                <span className={styles.detailPedestalDisc} aria-hidden="true" />
              </motion.div>

              <div className={styles.detailHeroText}>
                <div className={styles.detailTagsRow}>
                  <span className={styles.kindTag}>9 cartes face cachée</span>
                  {!guestBlocked && (
                    <span className={styles.detailStockLine}>
                      En stock dans Ma collection : {Number(inventory.boosterBooks?.[selectedBooster.id] ?? 0)}
                    </span>
                  )}
                </div>
                <p className={styles.detailFullDesc}>
                  Un grimoire renfermant 9 cartes Pouvoir secrètes. Une fois acheté, ouvre-le depuis Ma collection pour en révéler et garder 1 carte.
                </p>
              </div>
            </div>

            <motion.div
              initial={cascadeOn ? { opacity: 0, y: 10 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, delay: 0.07 }}
              className={styles.detailDeliveryNote}
            >
              <strong>Ouverture différée dans Ma collection</strong>
              <p>L’achat range ce livre dans Ma collection sans l’ouvrir immédiatement.</p>
            </motion.div>

            <motion.div
              initial={cascadeOn ? { opacity: 0, y: 10 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, delay: 0.11 }}
              className={styles.detailBlock}
            >
              <h3>Probabilités par rareté</h3>
              <div className={styles.rarityBar} aria-hidden="true">
                {selectedBooster.rarityWeights.map((entry, idx) => (
                  <motion.span
                    key={entry.value}
                    initial={cascadeOn ? { width: "0%" } : false}
                    animate={{ width: `${entry.weight}%` }}
                    transition={{ duration: 0.46, delay: 0.12 + idx * 0.06, ease: [0.22, 1, 0.36, 1] }}
                    className={styles[`bar_${entry.value}`]}
                  />
                ))}
              </div>
              <div className={styles.oddsList}>
                {selectedBooster.rarityWeights.map((entry, idx) => (
                  <motion.div
                    key={entry.value}
                    initial={cascadeOn ? { opacity: 0, x: -8 } : false}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.2, delay: 0.14 + idx * 0.04 }}
                    className={styles.oddsRow}
                  >
                    <span>{RARITY_LABELS[entry.value] ?? entry.value}</span>
                    <strong>{entry.weight} %</strong>
                  </motion.div>
                ))}
              </div>
              <p className={styles.oddsNote}>
                Garantie : {RARITY_LABELS[selectedBooster.pity.minimumRarity]} ou mieux au {selectedBooster.pity.threshold}e livre sans obtention.
                Les doublons sont automatiquement convertis en cauris.
              </p>
            </motion.div>
          </div>
        )}
      </GameModal>

      {/* ═══ MODALE DÉTAILS D'UNE CARTE RÉVÉLÉE DE LA GRILLE ═══ */}
      <GameModal
        open={selectedGridCard !== null}
        onClose={() => setSelectedGridCard(null)}
        size="md"
        kicker={selectedGridCard ? CATEGORY_MOTIF_PALETTE[selectedGridCard.category].label : ""}
        title={selectedGridCard?.name ?? ""}
        tone="gold"
        footer={
          <button
            data-nj-skin="none"
            type="button"
            className={styles.spinCta}
            onClick={() => {
              setSelectedGridCard(null);
              setCollectionTab("powers");
              navigateTo("power_collection");
            }}
          >
            <span className={styles.btnSheen} aria-hidden="true" />
            <span>Voir dans Ma collection →</span>
          </button>
        }
      >
        {selectedGridCard && (
          <div className={styles.revealBox}>
            <div
              className={styles.revealStage}
              style={{ "--rev-tone": CATEGORY_MOTIF_PALETTE[selectedGridCard.category].primary } as CSSProperties}
            >
              <span className={styles.revealBurstRays} aria-hidden="true" />
              <motion.div
                key={selectedGridCard.id}
                initial={cascadeOn ? { rotateY: 160, scale: 0.52, opacity: 0 } : false}
                animate={{ rotateY: 0, scale: 1, opacity: 1 }}
                transition={{ type: "spring", stiffness: 230, damping: 18 }}
                className={styles.revealCardFrame}
              >
                <PowerCardView card={selectedGridCard} showMeta className={styles.revealCardArtifact} />
              </motion.div>
            </div>
            <strong>{selectedGridCard.name}</strong>
            <p>{selectedGridCard.description}</p>
          </div>
        )}
      </GameModal>

      {/* ═══ MODALE PROBABILITÉS ═══ */}
      <GameModal open={oddsModal !== null} onClose={() => setOddsModal(null)} size="md" kicker={oddsModal?.kicker} title={oddsModal?.title ?? ""} tone="gold">
        {oddsModal && (
          <div className={styles.oddsList}>
            {oddsModal.rows.map((row, idx) => (
              <motion.div
                key={idx}
                initial={cascadeOn ? { opacity: 0, x: -8 } : false}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.2, delay: idx * 0.035 }}
                className={styles.oddsRow}
              >
                <span>{row.label}</span>
                <strong>{row.weight} %</strong>
              </motion.div>
            ))}
            {oddsModal.note && <p className={styles.oddsNote}>{oddsModal.note}</p>}
          </div>
        )}
      </GameModal>

      {/* ═══ MODALE CONNEXION EN PLACE ═══ */}
      <GameModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} kicker="Boutique du quartier" title="Connecte ton compte" tone="gold">
        <AuthGate tone="gold" accountBar="none">
          <div className={styles.authDone}>Compte connecté ! Tes achats sont maintenant débloqués.</div>
        </AuthGate>
      </GameModal>

      {/* ═══ MODALE RÉVÉLATION DE CARTE (FLIP 3D + EXPLOSION SOLAIRE) ═══ */}
      <GameModal
        open={cardReveal !== null}
        onClose={() => setCardReveal(null)}
        size="md"
        className={!loopsOn ? styles.motionReduced : undefined}
        kicker={cardReveal ? (RARITY_LABELS[cardReveal.rarity] ?? cardReveal.rarity) : ""}
        title={cardReveal?.duplicateCompensation ? "Doublon converti !" : "Nouvelle Carte Pouvoir !"}
        tone="gold"
        footer={
          <button data-nj-skin="none" type="button" className={styles.spinCta} onClick={() => setCardReveal(null)}>
            <span className={styles.btnSheen} aria-hidden="true" />
            <span>
              {cardReveal?.duplicateCompensation ? (
                <span className={styles.currencyInline}>
                  <span>Récupérer +{cardReveal.duplicateCompensation}</span>
                  {korisIcon(16)}
                </span>
              ) : (
                "Ajouter à ma collection"
              )}
            </span>
          </button>
        }
      >
        {cardReveal && (
          <div className={styles.revealBox}>
            <div
              className={`${styles.revealStage} ${styles[`rev_${cardReveal.rarity}`] ?? ""}`}
              style={
                revealedCard
                  ? ({ "--rev-tone": CATEGORY_MOTIF_PALETTE[revealedCard.category].primary } as CSSProperties)
                  : undefined
              }
            >
              <span className={styles.revealBurstRays} aria-hidden="true" />
              {revealedCard && (
                <motion.div
                  initial={{ rotateY: 180, scale: 0.55, opacity: 0 }}
                  animate={{ rotateY: 0, scale: 1, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 220, damping: 18 }}
                  className={styles.revealCardFrame}
                >
                  <PowerCardView card={revealedCard} showMeta className={styles.revealCardArtifact} />
                </motion.div>
              )}
            </div>
            <strong>{revealedCard?.name ?? cardReveal.cardId}</strong>
            <p>{revealedCard?.description ?? "Cette carte rejoint ta collection permanente."}</p>
          </div>
        )}
      </GameModal>

      {/* ═══ MODALE GAIN DE LA ROUE ═══ */}
      <GameModal
        open={wheelReward !== null}
        onClose={() => setWheelReward(null)}
        size="md"
        className={!loopsOn ? styles.motionReduced : undefined}
        kicker="La roue des retrouvailles"
        title="Récompense remportée !"
        tone="gold"
        footer={
          wheelReward && wheelReward.type !== "nkap" && wheelReward.type !== "cauris" ? (
            <div className={styles.detailFooter}>
              <button
                data-nj-skin="none"
                type="button"
                className={styles.spinCta}
                onClick={() => {
                  setWheelReward(null);
                  openCollectionItems();
                }}
              >
                <span>Voir dans Ma collection →</span>
              </button>
              <button data-nj-skin="none" type="button" className={styles.detailSecondaryBtn} onClick={() => setWheelReward(null)}>
                Fermer
              </button>
            </div>
          ) : (
            <button data-nj-skin="none" type="button" className={styles.spinCta} onClick={() => setWheelReward(null)}>
              <span>Super, merci !</span>
            </button>
          )
        }
      >
        {wheelReward && (
          <div className={styles.revealBox}>
            <div className={styles.revealStage}>
              <span className={styles.revealBurstRays} aria-hidden="true" />
              <motion.div
                initial={{ scale: 0.4, rotate: -14, opacity: 0 }}
                animate={{ scale: 1, rotate: 0, opacity: 1 }}
                transition={{ type: "spring", stiffness: 260, damping: 16 }}
                className={styles.wheelWinOrb}
              >
                <Image src={rewardIconSrc(wheelReward)} alt="" width={104} height={104} />
              </motion.div>
            </div>
            <strong>{rewardLabel(wheelReward)}</strong>
            <p>
              {wheelReward.type === "nkap" || wheelReward.type === "cauris"
                ? "Ton lot vient d’être crédité directement sur ton portefeuille."
                : "Ton objet a été ajouté à Ma collection — clique dessus quand tu veux l’utiliser ou l’ouvrir !"}
            </p>
          </div>
        )}
      </GameModal>

      <BisoPayCheckoutModal
        open={checkoutTarget !== null}
        item={checkoutTarget?.item ?? null}
        pricing={economyPricing}
        countryCode={countryCode}
        displayCurrency={displayCurrency}
        onCountryChange={setCountryCode}
        onClose={() => setCheckoutTarget(null)}
        onPaid={(info) => void handleCheckoutPaid(info)}
      />
    </GameShell>
  );
}
