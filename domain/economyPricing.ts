/* ═══════════════ Économie centrale : Cauris ↔ Nkap ↔ Devises réelles ═══════════════
   Document public `runtime_config/economy_pricing` (AUCUNE clé secrète ici).
   Définit l'étalon unique du jeu :
     caurisBasis Cauris = nkapPerBasis Nkap = pivotXafPerBasis XAF
   ainsi que la table des devises fiat actives (XAF, XOF, EUR, USD, CAD, GBP…)
   et l'état public non sensible de la passerelle BisoPay (Sandbox / Live). */

import type { OfferDefinition, Price } from "./catalog";

export const ECONOMY_PRICING_DOC = "economy_pricing";

export type PaymentEnvironment = "sandbox" | "live";
export type BisoPayFeeBearer = "MERCHANT" | "CUSTOMER" | "APP_DEFAULT";
export type BisoPaySettlementCurrency = "XAF" | "XOF";
export type BisoPayChannel =
  | "MTN_MOMO"
  | "ORANGE_MONEY"
  | "MOOV_MONEY"
  | "AIRTEL_MONEY"
  | "WAVE"
  | "CARD"
  | "PAYPAL"
  | "BANK_TRANSFER";

export type FiatRoundingRule =
  | "none"
  | "nearest_50"
  | "nearest_100"
  | "psych_49_99"
  | "psych_99";

export interface FiatCurrencyConfig {
  /** Code ISO 4217 en majuscules (ex. XAF, XOF, EUR, USD, CAD, GBP). */
  code: string;
  /** Libellé lisible affiché dans l'admin et la boutique. */
  label: string;
  /** Symbole affiché (ex. FCFA, €, $, £). */
  symbol: string;
  /** Placement du symbole : avant ou après le montant. */
  symbolPosition: "prefix" | "suffix";
  /** Nombre de décimales (0 pour XAF/XOF, 2 pour EUR/USD/CAD/GBP). */
  decimals: number;
  /** Valeur en XAF (devise pivot) d'une unité de cette devise. */
  xafPerUnit: number;
  /** Multiplicateur régional / pouvoir d'achat (1 = conversion stricte). */
  regionalMultiplier: number;
  /** Règle d'arrondi appliquée aux montants convertis. */
  rounding: FiatRoundingRule;
  /** Devise facturée sur BisoPay en Phase 1 (XAF en CEMAC/International, XOF en UEMOA). */
  settlementCurrency: BisoPaySettlementCurrency;
  /** Devise proposée au joueur dans la boutique. */
  enabled: boolean;
}

export interface PublicPaymentSettings {
  mode: PaymentEnvironment;
  bisopayConfigured: boolean;
  sandboxConfigured: boolean;
  liveConfigured: boolean;
  feeBearer: BisoPayFeeBearer;
  restrictSandboxToAdmins: boolean;
  allowSimulatedFallback: boolean;
  defaultCountry: string;
}

export interface EconomyPricingConfig {
  version: 1;
  /** Quantité de référence en Cauris (ex. 10 cauris). */
  caurisBasis: number;
  /** Équivalent en Nkap pour `caurisBasis` cauris (ex. 500 Nkap). */
  nkapPerBasis: number;
  /** Équivalent en XAF (devise pivot) pour `caurisBasis` cauris (ex. 100 XAF). */
  pivotXafPerBasis: number;
  /** Devise pivot interne (toujours XAF). */
  pivotCurrency: "XAF";
  /** Table des devises configurées dans l'admin. */
  currencies: FiatCurrencyConfig[];
  /** État public (sans secret) du moteur de paiement BisoPay. */
  payment: PublicPaymentSettings;
}

export interface BisoPayCountryInfo {
  code: string;
  name: string;
  dialCode: string;
  nationalLength: number;
  currency: BisoPaySettlementCurrency;
  zone: "CEMAC" | "UEMOA";
  mobileMoneyChannels: BisoPayChannel[];
}

export interface PlayerCountryOption {
  code: string;
  name: string;
  displayCurrency: string;
  settlementCountry: string;
  settlementCurrency: BisoPaySettlementCurrency;
  dialCode?: string;
  zone: "CEMAC" | "UEMOA" | "INTERNATIONAL";
}

/** 14 pays nativement couverts par BisoPay (CEMAC XAF + UEMOA XOF). */
export const BISOPAY_COUNTRIES: readonly BisoPayCountryInfo[] = [
  { code: "CM", name: "Cameroun", dialCode: "237", nationalLength: 9, currency: "XAF", zone: "CEMAC", mobileMoneyChannels: ["MTN_MOMO", "ORANGE_MONEY"] },
  { code: "GA", name: "Gabon", dialCode: "241", nationalLength: 8, currency: "XAF", zone: "CEMAC", mobileMoneyChannels: ["AIRTEL_MONEY", "MOOV_MONEY"] },
  { code: "CG", name: "Congo", dialCode: "242", nationalLength: 9, currency: "XAF", zone: "CEMAC", mobileMoneyChannels: ["MTN_MOMO", "AIRTEL_MONEY"] },
  { code: "TD", name: "Tchad", dialCode: "235", nationalLength: 8, currency: "XAF", zone: "CEMAC", mobileMoneyChannels: ["AIRTEL_MONEY", "MOOV_MONEY"] },
  { code: "CF", name: "Centrafrique", dialCode: "236", nationalLength: 8, currency: "XAF", zone: "CEMAC", mobileMoneyChannels: ["ORANGE_MONEY", "MOOV_MONEY"] },
  { code: "GQ", name: "Guinée équatoriale", dialCode: "240", nationalLength: 9, currency: "XAF", zone: "CEMAC", mobileMoneyChannels: [] },
  { code: "CI", name: "Côte d’Ivoire", dialCode: "225", nationalLength: 10, currency: "XOF", zone: "UEMOA", mobileMoneyChannels: ["MTN_MOMO", "ORANGE_MONEY", "MOOV_MONEY", "WAVE"] },
  { code: "SN", name: "Sénégal", dialCode: "221", nationalLength: 9, currency: "XOF", zone: "UEMOA", mobileMoneyChannels: ["ORANGE_MONEY", "WAVE"] },
  { code: "BJ", name: "Bénin", dialCode: "229", nationalLength: 8, currency: "XOF", zone: "UEMOA", mobileMoneyChannels: ["MTN_MOMO", "MOOV_MONEY"] },
  { code: "TG", name: "Togo", dialCode: "228", nationalLength: 8, currency: "XOF", zone: "UEMOA", mobileMoneyChannels: ["MOOV_MONEY"] },
  { code: "BF", name: "Burkina Faso", dialCode: "226", nationalLength: 8, currency: "XOF", zone: "UEMOA", mobileMoneyChannels: ["ORANGE_MONEY", "MOOV_MONEY"] },
  { code: "ML", name: "Mali", dialCode: "223", nationalLength: 8, currency: "XOF", zone: "UEMOA", mobileMoneyChannels: ["ORANGE_MONEY", "MOOV_MONEY"] },
  { code: "NE", name: "Niger", dialCode: "227", nationalLength: 8, currency: "XOF", zone: "UEMOA", mobileMoneyChannels: ["AIRTEL_MONEY", "MOOV_MONEY"] },
  { code: "GW", name: "Guinée-Bissau", dialCode: "245", nationalLength: 7, currency: "XOF", zone: "UEMOA", mobileMoneyChannels: ["ORANGE_MONEY"] },
] as const;

export const INTERNATIONAL_COUNTRIES: readonly PlayerCountryOption[] = [
  { code: "FR", name: "France", displayCurrency: "EUR", settlementCountry: "CM", settlementCurrency: "XAF", zone: "INTERNATIONAL" },
  { code: "BE", name: "Belgique", displayCurrency: "EUR", settlementCountry: "CM", settlementCurrency: "XAF", zone: "INTERNATIONAL" },
  { code: "CH", name: "Suisse", displayCurrency: "EUR", settlementCountry: "CM", settlementCurrency: "XAF", zone: "INTERNATIONAL" },
  { code: "DE", name: "Allemagne", displayCurrency: "EUR", settlementCountry: "CM", settlementCurrency: "XAF", zone: "INTERNATIONAL" },
  { code: "CA", name: "Canada", displayCurrency: "CAD", settlementCountry: "CM", settlementCurrency: "XAF", zone: "INTERNATIONAL" },
  { code: "US", name: "États-Unis", displayCurrency: "USD", settlementCountry: "CM", settlementCurrency: "XAF", zone: "INTERNATIONAL" },
  { code: "GB", name: "Royaume-Uni", displayCurrency: "GBP", settlementCountry: "CM", settlementCurrency: "XAF", zone: "INTERNATIONAL" },
  { code: "INTL", name: "Autre pays (Carte / PayPal)", displayCurrency: "USD", settlementCountry: "CM", settlementCurrency: "XAF", zone: "INTERNATIONAL" },
] as const;

export const ALL_PLAYER_COUNTRIES: readonly PlayerCountryOption[] = [
  ...BISOPAY_COUNTRIES.map((c): PlayerCountryOption => ({
    code: c.code,
    name: c.name,
    displayCurrency: c.currency,
    settlementCountry: c.code,
    settlementCurrency: c.currency,
    dialCode: c.dialCode,
    zone: c.zone,
  })),
  ...INTERNATIONAL_COUNTRIES,
];

export const BISOPAY_SANDBOX_SCENARIOS = [
  { suffix: "01", scenario: "SUCCESS", outcome: "success", label: "Réussi immédiatement" },
  { suffix: "02", scenario: "SUCCESS_DELAYED", outcome: "success", label: "Réussi après ~10 s (webhook)" },
  { suffix: "03", scenario: "DECLINED", outcome: "failed", label: "Refusé par le client" },
  { suffix: "04", scenario: "INSUFFICIENT_BALANCE", outcome: "failed", label: "Solde insuffisant" },
  { suffix: "05", scenario: "NOT_FOUND", outcome: "failed", label: "Numéro inconnu" },
  { suffix: "06", scenario: "NO_RESPONSE", outcome: "processing", label: "Sans réponse (en cours)" },
] as const;

/** Construit un numéro de test officiel BisoPay pour un pays, un canal et un scénario (01..06). */
export function buildBisoPayTestMsisdn(countryCode: string, channel: BisoPayChannel, suffix = "01"): string | null {
  const country = BISOPAY_COUNTRIES.find((entry) => entry.code === countryCode.toUpperCase());
  if (!country) return null;
  const prefix = country.code === "CM" ? (channel === "ORANGE_MONEY" ? "69" : "67") : "9";
  const zeros = Math.max(0, country.nationalLength - prefix.length - suffix.length);
  return `${country.dialCode}${prefix}${"0".repeat(zeros)}${suffix}`;
}

export function findBisoPayCountry(countryCode: string): BisoPayCountryInfo | undefined {
  return BISOPAY_COUNTRIES.find((entry) => entry.code === countryCode.trim().toUpperCase());
}

export function findPlayerCountry(countryCode: string): PlayerCountryOption {
  const normalized = countryCode.trim().toUpperCase();
  return (
    ALL_PLAYER_COUNTRIES.find((entry) => entry.code === normalized) ??
    ALL_PLAYER_COUNTRIES[0]
  );
}

export const DEFAULT_FIAT_CURRENCIES: readonly FiatCurrencyConfig[] = [
  {
    code: "XAF",
    label: "Franc CFA (CEMAC)",
    symbol: "FCFA",
    symbolPosition: "suffix",
    decimals: 0,
    xafPerUnit: 1,
    regionalMultiplier: 1,
    rounding: "nearest_50",
    settlementCurrency: "XAF",
    enabled: true,
  },
  {
    code: "XOF",
    label: "Franc CFA (UEMOA)",
    symbol: "FCFA",
    symbolPosition: "suffix",
    decimals: 0,
    xafPerUnit: 1,
    regionalMultiplier: 1,
    rounding: "nearest_50",
    settlementCurrency: "XOF",
    enabled: true,
  },
  {
    code: "EUR",
    label: "Euro",
    symbol: "€",
    symbolPosition: "suffix",
    decimals: 2,
    xafPerUnit: 655.957,
    regionalMultiplier: 1,
    rounding: "psych_49_99",
    settlementCurrency: "XAF",
    enabled: true,
  },
  {
    code: "USD",
    label: "Dollar US",
    symbol: "USD",
    symbolPosition: "suffix",
    decimals: 2,
    xafPerUnit: 605,
    regionalMultiplier: 1,
    rounding: "psych_49_99",
    settlementCurrency: "XAF",
    enabled: true,
  },
  {
    code: "CAD",
    label: "Dollar canadien",
    symbol: "CAD",
    symbolPosition: "suffix",
    decimals: 2,
    xafPerUnit: 440,
    regionalMultiplier: 1,
    rounding: "psych_49_99",
    settlementCurrency: "XAF",
    enabled: true,
  },
  {
    code: "GBP",
    label: "Livre sterling",
    symbol: "£",
    symbolPosition: "prefix",
    decimals: 2,
    xafPerUnit: 765,
    regionalMultiplier: 1,
    rounding: "psych_49_99",
    settlementCurrency: "XAF",
    enabled: true,
  },
] as const;

export const DEFAULT_PUBLIC_PAYMENT_SETTINGS: PublicPaymentSettings = {
  mode: "sandbox",
  bisopayConfigured: false,
  sandboxConfigured: false,
  liveConfigured: false,
  feeBearer: "MERCHANT",
  restrictSandboxToAdmins: true,
  allowSimulatedFallback: false,
  defaultCountry: "CM",
};

export const DEFAULT_ECONOMY_PRICING: EconomyPricingConfig = {
  version: 1,
  caurisBasis: 10,
  nkapPerBasis: 500,
  pivotXafPerBasis: 100,
  pivotCurrency: "XAF",
  currencies: DEFAULT_FIAT_CURRENCIES.map((c) => ({ ...c })),
  payment: { ...DEFAULT_PUBLIC_PAYMENT_SETTINGS },
};

const ROUNDING_RULES: readonly FiatRoundingRule[] = [
  "none",
  "nearest_50",
  "nearest_100",
  "psych_49_99",
  "psych_99",
];

const FEE_BEARERS: readonly BisoPayFeeBearer[] = ["MERCHANT", "CUSTOMER", "APP_DEFAULT"];
const CURRENCY_CODE_RE = /^[A-Z]{3,5}$/;

const finitePos = (value: unknown, fallback: number, min: number, max: number): number => {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
};

function normalizeCurrency(raw: unknown, fallback?: FiatCurrencyConfig): FiatCurrencyConfig | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback ? { ...fallback } : null;
  const s = raw as Record<string, unknown>;
  const code = typeof s.code === "string" ? s.code.trim().toUpperCase() : (fallback?.code ?? "");
  if (!CURRENCY_CODE_RE.test(code)) return null;
  const base = fallback ?? DEFAULT_FIAT_CURRENCIES.find((c) => c.code === code);
  const label = typeof s.label === "string" && s.label.trim() ? s.label.trim().slice(0, 48) : (base?.label ?? code);
  const symbol = typeof s.symbol === "string" && s.symbol.trim() ? s.symbol.trim().slice(0, 8) : (base?.symbol ?? code);
  const symbolPosition = s.symbolPosition === "prefix" ? "prefix" : s.symbolPosition === "suffix" ? "suffix" : (base?.symbolPosition ?? "suffix");
  const decimals = Math.round(finitePos(s.decimals, base?.decimals ?? (code === "XAF" || code === "XOF" ? 0 : 2), 0, 2));
  const xafPerUnit = code === "XAF"
    ? 1
    : finitePos(s.xafPerUnit, base?.xafPerUnit ?? 1, 0.01, 100_000);
  const regionalMultiplier = finitePos(s.regionalMultiplier, base?.regionalMultiplier ?? 1, 0.1, 10);
  const rounding: FiatRoundingRule = typeof s.rounding === "string" && (ROUNDING_RULES as readonly string[]).includes(s.rounding)
    ? (s.rounding as FiatRoundingRule)
    : (base?.rounding ?? (decimals === 0 ? "nearest_50" : "psych_49_99"));
  const settlementCurrency: BisoPaySettlementCurrency = s.settlementCurrency === "XOF"
    ? "XOF"
    : s.settlementCurrency === "XAF"
      ? "XAF"
      : (base?.settlementCurrency ?? (code === "XOF" ? "XOF" : "XAF"));
  const enabled = code === "XAF" ? true : s.enabled !== false;
  return {
    code,
    label,
    symbol,
    symbolPosition,
    decimals,
    xafPerUnit,
    regionalMultiplier,
    rounding,
    settlementCurrency,
    enabled,
  };
}

export function normalizeEconomyPricing(raw: unknown): EconomyPricingConfig {
  const s = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const caurisBasis = Math.round(finitePos(s.caurisBasis, DEFAULT_ECONOMY_PRICING.caurisBasis, 1, 1_000_000));
  const nkapPerBasis = Math.round(finitePos(s.nkapPerBasis, DEFAULT_ECONOMY_PRICING.nkapPerBasis, 1, 100_000_000));
  const pivotXafPerBasis = Math.round(finitePos(s.pivotXafPerBasis, DEFAULT_ECONOMY_PRICING.pivotXafPerBasis, 1, 100_000_000));

  const currencies: FiatCurrencyConfig[] = [];
  const seen = new Set<string>();
  if (Array.isArray(s.currencies) && s.currencies.length > 0) {
    for (const entry of s.currencies) {
      const normalized = normalizeCurrency(entry);
      if (!normalized || seen.has(normalized.code)) continue;
      seen.add(normalized.code);
      currencies.push(normalized);
      if (currencies.length >= 24) break;
    }
  }
  if (!seen.has("XAF")) {
    currencies.unshift({ ...DEFAULT_FIAT_CURRENCIES[0] });
    seen.add("XAF");
  }
  if (currencies.length === 1 && !Array.isArray(s.currencies)) {
    for (const def of DEFAULT_FIAT_CURRENCIES) {
      if (!seen.has(def.code)) {
        currencies.push({ ...def });
        seen.add(def.code);
      }
    }
  }

  const rawPay = s.payment && typeof s.payment === "object" && !Array.isArray(s.payment)
    ? (s.payment as Record<string, unknown>)
    : {};
  const mode: PaymentEnvironment = rawPay.mode === "live" ? "live" : "sandbox";
  const feeBearer: BisoPayFeeBearer = typeof rawPay.feeBearer === "string" && (FEE_BEARERS as readonly string[]).includes(rawPay.feeBearer)
    ? (rawPay.feeBearer as BisoPayFeeBearer)
    : DEFAULT_PUBLIC_PAYMENT_SETTINGS.feeBearer;
  const rawCountry = typeof rawPay.defaultCountry === "string" ? rawPay.defaultCountry.trim().toUpperCase() : "CM";
  const defaultCountry = findBisoPayCountry(rawCountry)?.code ?? "CM";

  return {
    version: 1,
    caurisBasis,
    nkapPerBasis,
    pivotXafPerBasis,
    pivotCurrency: "XAF",
    currencies,
    payment: {
      mode,
      bisopayConfigured: rawPay.bisopayConfigured === true,
      sandboxConfigured: rawPay.sandboxConfigured === true,
      liveConfigured: rawPay.liveConfigured === true,
      feeBearer,
      restrictSandboxToAdmins: rawPay.restrictSandboxToAdmins !== false,
      allowSimulatedFallback: rawPay.allowSimulatedFallback === true,
      defaultCountry,
    },
  };
}

export function validateEconomyPricing(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return "Configuration des équivalences invalide.";
  }
  const s = raw as Record<string, unknown>;
  const checkInt = (v: unknown, label: string, max: number) => {
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > max) {
      return `${label} doit être un entier entre 1 et ${max.toLocaleString("fr-FR")}.`;
    }
    return null;
  };
  const errBasis = checkInt(s.caurisBasis, "La base en Koris", 1_000_000);
  if (errBasis) return errBasis;
  const errNkap = checkInt(s.nkapPerBasis, "L’équivalence en Nkap", 100_000_000);
  if (errNkap) return errNkap;
  const errXaf = checkInt(s.pivotXafPerBasis, "L’équivalence en XAF", 100_000_000);
  if (errXaf) return errXaf;

  if (!Array.isArray(s.currencies) || s.currencies.length === 0 || s.currencies.length > 24) {
    return "Définis entre 1 et 24 devises.";
  }
  const seen = new Set<string>();
  for (const item of s.currencies) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return "Entrée de devise invalide.";
    const c = item as Record<string, unknown>;
    const code = typeof c.code === "string" ? c.code.trim().toUpperCase() : "";
    if (!CURRENCY_CODE_RE.test(code)) return `Code devise invalide : « ${String(c.code)} » (3 à 5 lettres A-Z).`;
    if (seen.has(code)) return `Devise « ${code} » en double.`;
    seen.add(code);
    const rate = Number(c.xafPerUnit);
    if (!Number.isFinite(rate) || rate <= 0 || rate > 100_000) {
      return `Taux XAF invalide pour ${code}.`;
    }
    const mult = Number(c.regionalMultiplier ?? 1);
    if (!Number.isFinite(mult) || mult < 0.1 || mult > 10) {
      return `Multiplicateur régional invalide pour ${code} (0,1 à 10).`;
    }
  }
  if (!seen.has("XAF")) return "La devise pivot XAF est obligatoire.";
  return null;
}

/* ═══════════════ Moteur de conversion pur ═══════════════ */

export function caurisToNkap(cauris: number, pricing: EconomyPricingConfig = DEFAULT_ECONOMY_PRICING): number {
  if (!Number.isFinite(cauris) || cauris <= 0) return 0;
  return Math.max(1, Math.round((cauris * pricing.nkapPerBasis) / Math.max(1, pricing.caurisBasis)));
}

export function caurisToPivotXaf(cauris: number, pricing: EconomyPricingConfig = DEFAULT_ECONOMY_PRICING): number {
  if (!Number.isFinite(cauris) || cauris <= 0) return 0;
  const raw = (cauris * pricing.pivotXafPerBasis) / Math.max(1, pricing.caurisBasis);
  const xafCfg = pricing.currencies.find((c) => c.code === "XAF");
  return applyFiatRounding(raw, 0, xafCfg?.rounding ?? "nearest_50");
}

export function nkapToCauris(nkap: number, pricing: EconomyPricingConfig = DEFAULT_ECONOMY_PRICING): number {
  if (!Number.isFinite(nkap) || nkap <= 0) return 0;
  return Math.max(1, Math.round((nkap * pricing.caurisBasis) / Math.max(1, pricing.nkapPerBasis)));
}

export function pivotXafToCauris(xaf: number, pricing: EconomyPricingConfig = DEFAULT_ECONOMY_PRICING): number {
  if (!Number.isFinite(xaf) || xaf <= 0) return 0;
  return Math.max(1, Math.round((xaf * pricing.caurisBasis) / Math.max(1, pricing.pivotXafPerBasis)));
}

export function applyFiatRounding(value: number, decimals: number, rule: FiatRoundingRule): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (rule === "nearest_50") {
    return Math.max(50, Math.round(value / 50) * 50);
  }
  if (rule === "nearest_100") {
    return Math.max(100, Math.round(value / 100) * 100);
  }
  if (rule === "psych_49_99") {
    if (decimals === 0) return Math.max(50, Math.round(value / 50) * 50);
    if (value <= 0.65) return 0.49;
    const floor = Math.floor(value);
    const frac = value - floor;
    if (frac <= 0.25) return Number(Math.max(0.49, floor - 0.01).toFixed(2));
    if (frac <= 0.72) return Number((floor + 0.49).toFixed(2));
    return Number((floor + 0.99).toFixed(2));
  }
  if (rule === "psych_99") {
    if (decimals === 0) return Math.max(100, Math.round(value / 100) * 100);
    const roundedInt = Math.max(1, Math.round(value));
    return Number((roundedInt - 0.01).toFixed(2));
  }
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function getCurrencyConfig(
  currencyCode: string,
  pricing: EconomyPricingConfig = DEFAULT_ECONOMY_PRICING,
): FiatCurrencyConfig {
  const code = currencyCode.trim().toUpperCase();
  return (
    pricing.currencies.find((c) => c.code === code) ??
    pricing.currencies.find((c) => c.code === "XAF") ??
    DEFAULT_FIAT_CURRENCIES[0]
  );
}

export function formatFiatAmount(
  amount: number,
  currencyCode: string,
  pricing: EconomyPricingConfig = DEFAULT_ECONOMY_PRICING,
): string {
  const cfg = getCurrencyConfig(currencyCode, pricing);
  const formattedNum = amount.toLocaleString("fr-FR", {
    minimumFractionDigits: cfg.decimals,
    maximumFractionDigits: cfg.decimals,
  });
  return cfg.symbolPosition === "prefix"
    ? `${cfg.symbol}${formattedNum}`
    : `${formattedNum} ${cfg.symbol}`;
}

export interface ConvertedFiatQuote {
  /** Montant affiché dans la devise du joueur. */
  displayAmount: number;
  displayCurrency: string;
  formatted: string;
  /** Montant réellement envoyé à BisoPay (en XAF ou XOF). */
  settlementAmount: number;
  settlementCurrency: BisoPaySettlementCurrency;
  settlementFormatted: string;
  /** Vrai si la devise d'affichage diffère de la devise facturée par BisoPay. */
  convertedFromSettlement: boolean;
  /** Montant pivot en XAF (référence comptable unique). */
  pivotXafAmount: number;
  /** Taux XAF par unité de displayCurrency utilisé. */
  xafPerDisplayUnit: number;
  isOverride: boolean;
}

/** Convertit un montant pivot XAF vers la devise demandée par le joueur et calcule le règlement BisoPay. */
export function quoteFiatFromXaf(
  pivotXafAmount: number,
  displayCurrencyCode: string,
  pricing: EconomyPricingConfig = DEFAULT_ECONOMY_PRICING,
  options?: {
    overrideAmount?: number;
    settlementCurrencyOverride?: BisoPaySettlementCurrency;
  },
): ConvertedFiatQuote {
  const cleanPivot = Math.max(1, Math.round(pivotXafAmount));
  const cfg = getCurrencyConfig(displayCurrencyCode, pricing);
  const settlementCurrency: BisoPaySettlementCurrency =
    options?.settlementCurrencyOverride ?? cfg.settlementCurrency;

  const hasOverride = typeof options?.overrideAmount === "number" && Number.isFinite(options.overrideAmount) && options.overrideAmount > 0;
  let displayAmount: number;
  if (hasOverride) {
    const factor = 10 ** cfg.decimals;
    displayAmount = Math.round(options!.overrideAmount! * factor) / factor;
  } else if (cfg.code === "XAF" && cfg.regionalMultiplier === 1) {
    displayAmount = cleanPivot;
  } else {
    const raw = (cleanPivot * cfg.regionalMultiplier) / Math.max(0.0001, cfg.xafPerUnit);
    displayAmount = applyFiatRounding(raw, cfg.decimals, cfg.rounding);
  }

  let settlementAmount: number;
  if (cfg.code === settlementCurrency) {
    settlementAmount = Math.max(1, Math.round(displayAmount));
  } else if (hasOverride || Math.abs(cfg.regionalMultiplier - 1) > 0.001) {
    // Un prix forcé ou un multiplicateur régional s'applique aussi au montant facturé en XAF/XOF.
    settlementAmount = Math.max(1, Math.round(displayAmount * cfg.xafPerUnit));
  } else {
    // Conversion pure : on facture exactement le montant pivot XAF (ou XOF à parité 1:1).
    const settleCfg = getCurrencyConfig(settlementCurrency, pricing);
    settlementAmount = Math.max(1, Math.round(cleanPivot / Math.max(0.0001, settleCfg.xafPerUnit)));
  }

  return {
    displayAmount,
    displayCurrency: cfg.code,
    formatted: formatFiatAmount(displayAmount, cfg.code, pricing),
    settlementAmount,
    settlementCurrency,
    settlementFormatted: formatFiatAmount(settlementAmount, settlementCurrency, pricing),
    convertedFromSettlement: cfg.code !== settlementCurrency,
    pivotXafAmount: cleanPivot,
    xafPerDisplayUnit: cfg.xafPerUnit,
    isOverride: hasOverride,
  };
}

/** Calcule les prix effectifs d'une offre en tenant compte du mode `auto` (dérivé des Cauris). */
export function resolveOfferPrices(
  offer: Pick<OfferDefinition, "prices" | "pricingMode" | "caurisReference">,
  pricing: EconomyPricingConfig = DEFAULT_ECONOMY_PRICING,
): Price[] {
  if (offer.pricingMode !== "auto") {
    return offer.prices;
  }
  const caurisPrice = offer.prices.find((p) => p.currency === "cauris")?.amount;
  const refCauris =
    typeof offer.caurisReference === "number" && offer.caurisReference > 0
      ? offer.caurisReference
      : caurisPrice;
  if (!refCauris || refCauris <= 0) {
    return offer.prices;
  }
  return offer.prices.map((price) => {
    if (price.currency === "cauris") return { currency: "cauris", amount: Math.max(1, Math.round(refCauris)) };
    if (price.currency === "nkap") return { currency: "nkap", amount: caurisToNkap(refCauris, pricing) };
    return { currency: "xaf", amount: caurisToPivotXaf(refCauris, pricing) };
  });
}

/** Retourne le devis fiat pour une offre (si elle possède un prix fiat). */
export function quoteOfferFiat(
  offer: Pick<OfferDefinition, "prices" | "pricingMode" | "caurisReference" | "fiatOverrides">,
  displayCurrencyCode: string,
  pricing: EconomyPricingConfig = DEFAULT_ECONOMY_PRICING,
  settlementCurrencyOverride?: BisoPaySettlementCurrency,
): ConvertedFiatQuote | null {
  const effectivePrices = resolveOfferPrices(offer, pricing);
  const xafPrice = effectivePrices.find((p) => p.currency === "xaf");
  if (!xafPrice) return null;
  const code = displayCurrencyCode.trim().toUpperCase();
  const overrideAmount = offer.fiatOverrides?.[code];
  return quoteFiatFromXaf(xafPrice.amount, code, pricing, {
    overrideAmount,
    settlementCurrencyOverride,
  });
}
