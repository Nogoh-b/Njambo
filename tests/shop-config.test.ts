import { describe, expect, it } from "vitest";
import {
  DEFAULT_FEATURED_OFFER_IDS,
  DEFAULT_SHOP_CONFIG,
  normalizeShopConfig,
  normalizeShopOffer,
  primaryPowerCardReward,
  validateShopConfig,
  validateShopOffer,
  type OfferDefinition,
} from "../domain";
import { priceLabel } from "../lib/shopVisuals";

describe("shop config & multi-currency power card offers", () => {
  it("normalizes missing or partial shop_config safely", () => {
    expect(normalizeShopConfig(undefined)).toEqual(DEFAULT_SHOP_CONFIG);
    expect(normalizeShopConfig({ featuredOfferIds: ["card_foudre", "pack_mboa", "card_foudre", "BAD ID!"] })).toEqual({
      featuredOfferIds: ["card_foudre", "pack_mboa"],
      heroLabel: DEFAULT_SHOP_CONFIG.heroLabel,
    });
    expect(validateShopConfig(DEFAULT_SHOP_CONFIG)).toBeNull();
    expect(validateShopConfig({ featuredOfferIds: ["invalid id!"] })).not.toBeNull();
    expect(DEFAULT_FEATURED_OFFER_IDS.length).toBeGreaterThanOrEqual(3);
  });

  it("validates and normalizes power_card offers with Cauris, Nkap, and XAF prices", () => {
    const offer: OfferDefinition = {
      id: "card_eclair_roi",
      type: "power_card",
      title: "Éclair du Roi",
      description: "Débloque immédiatement la carte Éclair du Roi.",
      badge: "Vedette",
      prices: [
        { currency: "cauris", amount: 60 },
        { currency: "nkap", amount: 4_500 },
        { currency: "xaf", amount: 600 },
      ],
      rewards: [{ type: "card", cardId: "eclair_roi", rarity: "notable" }],
      published: true,
      revision: 1,
    };

    expect(validateShopOffer(offer)).toBeNull();
    const normalized = normalizeShopOffer(offer, 2);
    expect(normalized.revision).toBe(3);
    expect(normalized.ageRestrictedXaf).toBe(true);
    expect(primaryPowerCardReward(normalized)).toEqual({
      type: "card",
      cardId: "eclair_roi",
      rarity: "notable",
    });

    expect(priceLabel({ currency: "cauris", amount: 60 })).toBe("60 cauris");
    expect(priceLabel({ currency: "nkap", amount: 4_500 })).toMatch(/4.500 Nkap/);
    expect(priceLabel({ currency: "xaf", amount: 600 })).toBe("600 XAF");
  });

  it("rejects invalid offers (duplicate currencies, missing card reward, invalid price)", () => {
    expect(
      validateShopOffer({
        id: "card_vide",
        type: "power_card",
        title: "Carte Sans Lot",
        description: "",
        prices: [{ currency: "nkap", amount: 1_000 }],
        rewards: [{ type: "nkap", amount: 100 }],
        published: true,
        revision: 1,
      }),
    ).toContain("Carte Pouvoir");

    expect(
      validateShopOffer({
        id: "pack_dup",
        type: "element_pack",
        title: "Double Devise",
        description: "",
        prices: [
          { currency: "cauris", amount: 10 },
          { currency: "cauris", amount: 20 },
        ],
        rewards: [{ type: "nkap", amount: 500 }],
        published: true,
        revision: 1,
      }),
    ).toContain("double");

    expect(
      validateShopOffer({
        id: "pack_zero",
        type: "element_pack",
        title: "Prix Zéro",
        description: "",
        prices: [{ currency: "nkap", amount: 0 }],
        rewards: [{ type: "nkap", amount: 500 }],
        published: true,
        revision: 1,
      }),
    ).toContain("Montant invalide");
  });
});
