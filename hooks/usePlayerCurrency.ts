"use client";

/* Préférence pays & devise d'affichage du joueur (stockée en localStorage,
   initialisée automatiquement depuis le fuseau horaire / la config admin). */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ALL_PLAYER_COUNTRIES,
  DEFAULT_ECONOMY_PRICING,
  findPlayerCountry,
  type EconomyPricingConfig,
  type PlayerCountryOption,
} from "@/domain";

const STORAGE_COUNTRY_KEY = "njambo_player_country_v1";
const STORAGE_CURRENCY_KEY = "njambo_player_currency_v1";

const TZ_TO_COUNTRY: Record<string, string> = {
  "Africa/Douala": "CM",
  "Africa/Libreville": "GA",
  "Africa/Brazzaville": "CG",
  "Africa/Ndjamena": "TD",
  "Africa/Bangui": "CF",
  "Africa/Malabo": "GQ",
  "Africa/Abidjan": "CI",
  "Africa/Dakar": "SN",
  "Africa/Porto-Novo": "BJ",
  "Africa/Lome": "TG",
  "Africa/Ouagadougou": "BF",
  "Africa/Bamako": "ML",
  "Africa/Niamey": "NE",
  "Africa/Bissau": "GW",
  "Europe/Paris": "FR",
  "Europe/Brussels": "BE",
  "Europe/Zurich": "CH",
  "Europe/Berlin": "DE",
  "Europe/London": "GB",
  "America/Toronto": "CA",
  "America/Montreal": "CA",
  "America/Vancouver": "CA",
  "America/New_York": "US",
  "America/Chicago": "US",
  "America/Los_Angeles": "US",
};

function detectInitialCountry(defaultCountry: string): string {
  if (typeof window === "undefined") return defaultCountry;
  try {
    const saved = window.localStorage.getItem(STORAGE_COUNTRY_KEY);
    if (saved && ALL_PLAYER_COUNTRIES.some((c) => c.code === saved)) return saved;
  } catch {
    /* ignore storage error */
  }
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && TZ_TO_COUNTRY[tz]) return TZ_TO_COUNTRY[tz];
  } catch {
    /* ignore Intl error */
  }
  return defaultCountry;
}

export function usePlayerCurrency(pricing: EconomyPricingConfig = DEFAULT_ECONOMY_PRICING) {
  const defaultCountry = pricing.payment.defaultCountry || "CM";
  const enabledCurrencies = useMemo(
    () => pricing.currencies.filter((c) => c.enabled),
    [pricing.currencies],
  );

  const [countryCode, setCountryCodeState] = useState<string>(() => defaultCountry);
  const [displayCurrency, setDisplayCurrencyState] = useState<string>(() => "XAF");

  // Hydratation côté client (évite tout mismatch SSR).
  useEffect(() => {
    const detectedCountry = detectInitialCountry(defaultCountry);
    setCountryCodeState(detectedCountry);
    let savedCurrency: string | null = null;
    try {
      savedCurrency = window.localStorage.getItem(STORAGE_CURRENCY_KEY);
    } catch {
      savedCurrency = null;
    }
    const countryObj = findPlayerCountry(detectedCountry);
    const candidate = savedCurrency || countryObj.displayCurrency;
    const valid = enabledCurrencies.some((c) => c.code === candidate)
      ? candidate
      : (enabledCurrencies[0]?.code ?? "XAF");
    setDisplayCurrencyState(valid);
  }, [defaultCountry, enabledCurrencies]);

  const setCountryCode = useCallback(
    (code: string) => {
      const target = findPlayerCountry(code);
      setCountryCodeState(target.code);
      try {
        window.localStorage.setItem(STORAGE_COUNTRY_KEY, target.code);
      } catch {
        /* ignore */
      }
      if (enabledCurrencies.some((c) => c.code === target.displayCurrency)) {
        setDisplayCurrencyState(target.displayCurrency);
        try {
          window.localStorage.setItem(STORAGE_CURRENCY_KEY, target.displayCurrency);
        } catch {
          /* ignore */
        }
      }
    },
    [enabledCurrencies],
  );

  const setDisplayCurrency = useCallback(
    (code: string) => {
      const upper = code.trim().toUpperCase();
      if (!enabledCurrencies.some((c) => c.code === upper)) return;
      setDisplayCurrencyState(upper);
      try {
        window.localStorage.setItem(STORAGE_CURRENCY_KEY, upper);
      } catch {
        /* ignore */
      }
    },
    [enabledCurrencies],
  );

  const country: PlayerCountryOption = useMemo(
    () => findPlayerCountry(countryCode),
    [countryCode],
  );

  const activeCurrency = enabledCurrencies.some((c) => c.code === displayCurrency)
    ? displayCurrency
    : (enabledCurrencies[0]?.code ?? "XAF");

  return {
    countryCode: country.code,
    country,
    displayCurrency: activeCurrency,
    enabledCurrencies,
    setCountryCode,
    setDisplayCurrency,
  };
}
