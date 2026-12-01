import { describe, expect, it } from "vitest";
import {
  DEFAULT_ECONOMY_PRICING,
  DEFAULT_OFFERS,
  applyFiatRounding,
  buildBisoPayTestMsisdn,
  caurisToNkap,
  caurisToPivotXaf,
  nkapToCauris,
  normalizeEconomyPricing,
  pivotXafToCauris,
  quoteFiatFromXaf,
  quoteOfferFiat,
  resolveOfferPrices,
  validateEconomyPricing,
  type EconomyPricingConfig,
  type OfferDefinition,
} from "../domain";

describe("economy pricing (Cauris ↔ Nkap ↔ XAF ↔ multi-devises)", () => {
  it("normalizes and validates default and custom pricing configs", () => {
    expect(normalizeEconomyPricing(undefined)).toEqual(DEFAULT_ECONOMY_PRICING);
    expect(validateEconomyPricing(DEFAULT_ECONOMY_PRICING)).toBeNull();

    const custom = normalizeEconomyPricing({
      caurisBasis: 20,
      nkapPerBasis: 1_500,
      pivotXafPerBasis: 300,
      currencies: [
        { code: "XAF", label: "FCFA", symbol: "FCFA", decimals: 0, xafPerUnit: 1, regionalMultiplier: 1, rounding: "nearest_50", settlementCurrency: "XAF", enabled: true },
        { code: "EUR", label: "Euro", symbol: "€", decimals: 2, xafPerUnit: 655.957, regionalMultiplier: 1.2, rounding: "psych_99", settlementCurrency: "XAF", enabled: true },
      ],
    });
    expect(validateEconomyPricing(custom)).toBeNull();
    expect(caurisToNkap(20, custom)).toBe(1_500);
    expect(caurisToPivotXaf(20, custom)).toBe(300);
    expect(nkapToCauris(1_500, custom)).toBe(20);
    expect(pivotXafToCauris(300, custom)).toBe(20);

    expect(validateEconomyPricing({ ...DEFAULT_ECONOMY_PRICING, caurisBasis: 0 })).not.toBeNull();
    expect(
      validateEconomyPricing({
        ...DEFAULT_ECONOMY_PRICING,
        currencies: DEFAULT_ECONOMY_PRICING.currencies.filter((c) => c.code !== "XAF"),
      }),
    ).toContain("XAF");
  });

  it("applies rounding rules cleanly for FCFA and decimal currencies", () => {
    expect(applyFiatRounding(123, 0, "nearest_50")).toBe(100);
    expect(applyFiatRounding(130, 0, "nearest_50")).toBe(150);
    expect(applyFiatRounding(460, 0, "nearest_100")).toBe(500);
    expect(applyFiatRounding(1.52, 2, "psych_49_99")).toBe(1.49);
    expect(applyFiatRounding(1.88, 2, "psych_49_99")).toBe(1.99);
    expect(applyFiatRounding(2.15, 2, "psych_99")).toBe(1.99);
    expect(applyFiatRounding(1.524, 2, "none")).toBe(1.52);
  });

  it("converts XAF to XOF, EUR and USD with settlement currency tracking", () => {
    const xafQuote = quoteFiatFromXaf(1_000, "XAF", DEFAULT_ECONOMY_PRICING);
    expect(xafQuote.displayAmount).toBe(1_000);
    expect(xafQuote.settlementCurrency).toBe("XAF");
    expect(xafQuote.settlementAmount).toBe(1_000);
    expect(xafQuote.convertedFromSettlement).toBe(false);

    const xofQuote = quoteFiatFromXaf(1_000, "XOF", DEFAULT_ECONOMY_PRICING);
    expect(xofQuote.displayAmount).toBe(1_000);
    expect(xofQuote.settlementCurrency).toBe("XOF");
    expect(xofQuote.settlementAmount).toBe(1_000);
    expect(xofQuote.convertedFromSettlement).toBe(false);

    const eurQuote = quoteFiatFromXaf(1_000, "EUR", DEFAULT_ECONOMY_PRICING);
    expect(eurQuote.displayCurrency).toBe("EUR");
    expect(eurQuote.displayAmount).toBe(1.49);
    expect(eurQuote.settlementCurrency).toBe("XAF");
    expect(eurQuote.settlementAmount).toBe(1_000);
    expect(eurQuote.convertedFromSettlement).toBe(true);

    // Override explicite en EUR : ajuste aussi le montant facturé en XAF.
    const eurOverride = quoteFiatFromXaf(1_000, "EUR", DEFAULT_ECONOMY_PRICING, { overrideAmount: 2.99 });
    expect(eurOverride.displayAmount).toBe(2.99);
    expect(eurOverride.isOverride).toBe(true);
    expect(eurOverride.settlementAmount).toBe(Math.round(2.99 * 655.957));
  });

  it("derives offer prices dynamically when pricingMode is auto and leaves manual offers untouched", () => {
    const customPricing: EconomyPricingConfig = {
      ...DEFAULT_ECONOMY_PRICING,
      caurisBasis: 10,
      nkapPerBasis: 800,
      pivotXafPerBasis: 200,
    };

    const autoOffer: OfferDefinition = {
      id: "pack_auto",
      type: "element_pack",
      title: "Pack Auto",
      description: "",
      pricingMode: "auto",
      caurisReference: 50,
      prices: [
        { currency: "cauris", amount: 50 },
        { currency: "nkap", amount: 1 },
        { currency: "xaf", amount: 1 },
      ],
      rewards: [{ type: "nkap", amount: 1_000 }],
      published: true,
      revision: 1,
    };

    expect(resolveOfferPrices(autoOffer, customPricing)).toEqual([
      { currency: "cauris", amount: 50 },
      { currency: "nkap", amount: 4_000 },
      { currency: "xaf", amount: 1_000 },
    ]);

    const fiatQuote = quoteOfferFiat(autoOffer, "XAF", customPricing);
    expect(fiatQuote?.settlementAmount).toBe(1_000);

    const manualOffer: OfferDefinition = { ...autoOffer, pricingMode: "manual" };
    expect(resolveOfferPrices(manualOffer, customPricing)).toEqual(manualOffer.prices);

    // Les offres par défaut en argent réel (packs Koris, packs, grille) suivent automatiquement le taux admin.
    const packMboa = DEFAULT_OFFERS.find((o) => o.id === "pack_mboa")!;
    expect(resolveOfferPrices(packMboa, DEFAULT_ECONOMY_PRICING)).toEqual([{ currency: "xaf", amount: 1_500 }]);
    expect(resolveOfferPrices(packMboa, customPricing)).toEqual([{ currency: "xaf", amount: 3_000 }]);
  });

  it("builds official BisoPay sandbox test numbers for CEMAC and UEMOA countries", () => {
    expect(buildBisoPayTestMsisdn("CM", "MTN_MOMO", "01")).toBe("237670000001");
    expect(buildBisoPayTestMsisdn("CM", "ORANGE_MONEY", "03")).toBe("237690000003");
    expect(buildBisoPayTestMsisdn("CI", "WAVE", "02")).toBe("2259000000002");
    expect(buildBisoPayTestMsisdn("FR", "CARD", "01")).toBeNull();
  });
});
