import { POWER_CARDS_BY_ID } from "@/config/powerCards";
import type { PowerCardId } from "@/types/game";
import {
  formatEnergyDuration,
  isStoredPackOffer,
  quoteFiatFromXaf,
  type BoosterDefinition,
  type EconomyPricingConfig,
  type OfferDefinition,
  type Reward,
  type TicketTier,
} from "@/domain";
import { sysAsset } from "@/lib/assetPack";

export const BOOSTER_RARITY_LABELS: Record<string, string> = {
  village: "Village",
  notable: "Notable",
  chef: "Chef",
  ancetre: "Ancêtre",
};

export const OFFER_KIND_LABELS: Record<OfferDefinition["type"], string> = {
  power_card: "Carte Pouvoir",
  cosmetic: "Cosmétique",
  cauris_pack: "Koris",
  nkap_conversion: "Nkap",
  energy_pass: "Énergie",
  ticket: "Ticket Ter",
  element_pack: "Pack Royal",
};

export const TICKET_TIERS_META: Record<TicketTier, { label: string; shortLabel: string; description: string; art64: string; art256: string }> = {
  bronze: {
    label: "Ticket Bronze",
    shortLabel: "Bronze",
    description: "Donne accès à un événement du Ter compatible au palier Bronze (1 ticket = 1 parcours complet).",
    get art64() { return sysAsset("/assets/njambo/tickets/ticket-bronze-64.webp"); },
    get art256() { return sysAsset("/assets/njambo/tickets/ticket-bronze-256.webp"); },
  },
  argent: {
    label: "Ticket Argent",
    shortLabel: "Argent",
    description: "Donne accès à un événement du Ter compatible au palier Argent avec récompenses relevées.",
    get art64() { return sysAsset("/assets/njambo/tickets/ticket-argent-64.webp"); },
    get art256() { return sysAsset("/assets/njambo/tickets/ticket-argent-256.webp"); },
  },
  or: {
    label: "Ticket Or",
    shortLabel: "Or",
    description: "Donne accès aux grands tournois et événements prestigieux du Ter au palier Or.",
    get art64() { return sysAsset("/assets/njambo/tickets/ticket-or-64.webp"); },
    get art256() { return sysAsset("/assets/njambo/tickets/ticket-or-256.webp"); },
  },
};

export function boosterBookArt(boosterId: string, size: 64 | 128 | 256 = 256): string {
  const safeId = ["normal", "rare", "exceptionnel"].includes(boosterId) ? boosterId : "normal";
  return sysAsset(`/assets/njambo/books/book-${safeId}-${size}.webp`);
}

export function boosterBookTitle(boosterId: string, boosters?: BoosterDefinition[]): string {
  const found = boosters?.find((entry) => entry.id === boosterId);
  if (found) return found.title;
  if (boosterId === "exceptionnel") return "Livre Exceptionnel";
  if (boosterId === "rare") return "Livre Rare";
  if (boosterId === "normal") return "Livre Normal";
  return `Livre ${boosterId}`;
}

export function packArt(offerId: string, size: 64 | 128 | 256 = 256): string {
  if (offerId === "pack_quartier" || offerId === "pack_mboa" || offerId === "pack_chefferie") {
    return sysAsset(`/assets/njambo/economy/${offerId.replaceAll("_", "-")}-${size}.webp`);
  }
  return sysAsset(`/assets/njambo/economy/pack-mboa-${size}.webp`);
}

export function offerArt(offer: Pick<OfferDefinition, "id" | "type">, size: 64 | 128 | 256 = 256): string {
  if (offer.type === "cauris_pack") return sysAsset(`/assets/njambo/economy/cauris-pouch-${size}.webp`);
  if (offer.type === "nkap_conversion") return sysAsset(`/assets/njambo/economy/nkap-stack-${size}.webp`);
  if (offer.type === "energy_pass") return sysAsset(`/assets/njambo/economy/energy-flask-${size}.webp`);
  if (offer.type === "ticket") {
    const tier = offer.id.replace("ticket_", "") as TicketTier;
    const safeTier: TicketTier = tier === "argent" || tier === "or" ? tier : "bronze";
    return sysAsset(`/assets/njambo/tickets/ticket-${safeTier}-${size}.webp`);
  }
  if (offer.id.startsWith("booster_")) {
    const id = offer.id.replace("booster_", "").replace("_xaf", "");
    return boosterBookArt(id, size);
  }
  if (offer.id.startsWith("pack_")) {
    return packArt(offer.id, size);
  }
  return sysAsset(`/assets/njambo/books/card-back-${size}.webp`);
}

export function rewardLabel(reward: Reward): string {
  if (reward.type === "nkap") return `${reward.amount.toLocaleString("fr-FR")} Nkap`;
  if (reward.type === "cauris") return `${reward.amount.toLocaleString("fr-FR")} Koris`;
  if (reward.type === "ticket") {
    const tierLabel = TICKET_TIERS_META[reward.tier]?.shortLabel ?? reward.tier;
    return `${reward.amount} ticket${reward.amount > 1 ? "s" : ""} ${tierLabel}`;
  }
  if (reward.type === "energy_pass") return `Pass Énergie ${formatEnergyDuration(reward.durationMinutes)}`;
  if (reward.type === "booster_book") {
    const label = boosterBookTitle(reward.boosterId);
    return reward.amount > 1 ? `${reward.amount} × ${label}` : label;
  }
  if (reward.type === "cosmetic") {
    if (reward.bundleItems?.length) {
      return `${reward.name ?? "Ensemble cosmétique"} (${reward.bundleItems.length} pièces)`;
    }
    return reward.name ?? "Cosmétique exclusif";
  }
  const cardDef = POWER_CARDS_BY_ID[reward.cardId as PowerCardId];
  return cardDef ? `${cardDef.name} (${BOOSTER_RARITY_LABELS[reward.rarity] ?? reward.rarity})` : `Carte ${BOOSTER_RARITY_LABELS[reward.rarity] ?? reward.rarity}`;
}

export function rewardIconSrc(reward: Reward): string {
  if (reward.type === "nkap") return sysAsset("/assets/njambo/economy/nkap-64.webp");
  if (reward.type === "cauris") return sysAsset("/assets/njambo/economy/cauri-64.webp");
  if (reward.type === "ticket") return TICKET_TIERS_META[reward.tier]?.art64 ?? TICKET_TIERS_META.bronze.art64;
  if (reward.type === "energy_pass") return sysAsset("/assets/njambo/economy/energy-flask-64.webp");
  if (reward.type === "booster_book") return boosterBookArt(reward.boosterId, 128);
  if (reward.type === "cosmetic" && reward.imageUrl) return reward.imageUrl;
  if (reward.type === "cosmetic" && reward.bundleItems?.length) return sysAsset("/assets/njambo/economy/pack-chefferie-256.webp");
  return sysAsset("/assets/njambo/books/card-back-128.webp");
}

export function rewardDeliveryNote(reward: Reward): string {
  if (reward.type === "nkap" || reward.type === "cauris") return "Crédité directement au portefeuille";
  if (reward.type === "ticket") return "Stocké dans Ma collection · utilisable sur un Ter compatible";
  if (reward.type === "energy_pass") return "Stocké dans Ma collection · à activer au moment voulu";
  if (reward.type === "booster_book") return "Stocké dans Ma collection · à ouvrir pour tirer 1 carte parmi 9";
  if (reward.type === "cosmetic" && reward.bundleItems?.length) {
    return `Débloque l’ensemble (${reward.bundleItems.length} pièces) dans Mon identité · équipable en 1 clic`;
  }
  if (reward.type === "cosmetic") return "Ajouté dans Ma collection (Cosmétiques)";
  return "Ajouté à ta collection de Cartes Pouvoir";
}

export function offerDeliverySummary(offer: OfferDefinition): {
  storedInCollection: boolean;
  label: string;
} {
  if (isStoredPackOffer(offer)) {
    return {
      storedInCollection: true,
      label: "Stocké scellé dans Ma collection — clique dessus quand tu veux l’ouvrir.",
    };
  }
  if (offer.type === "energy_pass") {
    return {
      storedInCollection: true,
      label: "Stocké dans Ma collection — le chrono ne démarre que lorsque tu l’actives.",
    };
  }
  if (offer.type === "ticket") {
    return {
      storedInCollection: true,
      label: "Stocké dans Ma collection — utilisable pour entrer dans un événement du Ter.",
    };
  }
  if (offer.type === "power_card") {
    return {
      storedInCollection: false,
      label: "Débloquée immédiatement dans ta collection permanente de Cartes Pouvoir.",
    };
  }
  if (offer.type === "cosmetic") {
    return {
      storedInCollection: false,
      label: "Débloqué immédiatement dans Mon identité (Cosmétiques) — active-le quand tu veux !",
    };
  }
  if (offer.id.startsWith("booster_")) {
    return {
      storedInCollection: true,
      label: "Ajouté dans Ma collection — ouvre ce livre quand tu veux choisir 1 carte parmi 9.",
    };
  }
  return {
    storedInCollection: false,
    label: "Crédité immédiatement sur ton portefeuille dès validation.",
  };
}

export function priceLabel(price: OfferDefinition["prices"][number]): string {
  const unit = price.currency === "xaf" ? "XAF" : price.currency === "nkap" ? "Nkap" : "Koris";
  return `${price.amount.toLocaleString("fr-FR")} ${unit}`;
}

/** Formate un prix boutique dans la devise choisie par le joueur (avec conversion multi-devises pour le fiat). */
export function formatShopPrice(
  price: OfferDefinition["prices"][number],
  economyPricing: EconomyPricingConfig,
  displayCurrency: string,
  fiatOverrides?: Record<string, number>,
): string {
  if (price.currency !== "xaf") return priceLabel(price);
  const code = displayCurrency.trim().toUpperCase();
  const quote = quoteFiatFromXaf(price.amount, code, economyPricing, {
    overrideAmount: fiatOverrides?.[code],
  });
  return quote.formatted;
}
