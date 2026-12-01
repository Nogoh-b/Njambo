"use client";

/* Modale de paiement BisoPay unifiée (Boutique, Grille quotidienne, Passe de saison).
   - Charge les moyens réellement disponibles par pays via `getPaymentMethods`.
   - Affiche le prix dans la devise du joueur + le montant facturé sur BisoPay si différent.
   - Gère Mobile Money (push USSD + polling), Carte/PayPal (checkoutUrl), Virement (référence)
     et les numéros de test rapides en mode Sandbox. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ALL_PLAYER_COUNTRIES,
  BISOPAY_SANDBOX_SCENARIOS,
  buildBisoPayTestMsisdn,
  findPlayerCountry,
  quoteFiatFromXaf,
  type BisoPayChannel,
  type EconomyPricingConfig,
  type PlayerCountryOption,
} from "@/domain";
import { GameModal } from "@/components/ui/GameModal";
import { useAuth } from "@/hooks/useAuth";
import { useEconomy } from "@/contexts/EconomyContext";
import styles from "./BisoPayCheckoutModal.module.css";

interface ApiMethodItem {
  channel: BisoPayChannel;
  label: string;
  icon_url?: string | null;
  operations?: {
    deposit?: {
      available: boolean;
      min_amount: number;
      max_amount: number;
      otp_required?: boolean;
      customer_instructions?: string | null;
      pricing?: {
        fee_bearer?: "CUSTOMER" | "MERCHANT";
        example?: {
          customer_fee?: number;
          customer_pays?: number;
        };
      };
    };
  };
}

interface PaymentMethodsResponse {
  mode: "sandbox" | "live";
  bisopayConfigured: boolean;
  sandboxAllowed: boolean;
  accountEmail?: string | null;
  isAdmin?: boolean;
  allowSimulatedFallback: boolean;
  feeBearer: "MERCHANT" | "CUSTOMER" | "APP_DEFAULT";
  country: PlayerCountryOption;
  settlementCountry: string;
  settlementCurrency: "XAF" | "XOF";
  methods: ApiMethodItem[];
  testNumbers: Array<{ channel: string; scenario: string; msisdn: string; outcome: string }>;
}

interface CreateIntentResponse {
  orderId: string;
  transactionId?: string | null;
  status: string;
  environment?: "sandbox" | "live";
  amount?: number;
  currency?: string;
  totalCharged?: number;
  checkoutUrl?: string | null;
  bankTransferRef?: string | null;
  simulated?: boolean;
}

interface CheckOrderResponse {
  orderId: string;
  status: string;
  checkoutUrl?: string | null;
  bankTransferRef?: string | null;
  failureReason?: string | null;
}

export interface BisoPayCheckoutItem {
  offerId: string;
  title: string;
  subtitle?: string;
  pivotXafAmount: number;
  fiatOverrides?: Record<string, number>;
}

export interface BisoPayCheckoutModalProps {
  open: boolean;
  item: BisoPayCheckoutItem | null;
  pricing: EconomyPricingConfig;
  countryCode: string;
  displayCurrency: string;
  onCountryChange: (countryCode: string) => void;
  onClose: () => void;
  onPaid: (info: { orderId: string; simulated: boolean }) => void | Promise<void>;
}

const MOBILE_CHANNELS = new Set<BisoPayChannel>([
  "MTN_MOMO",
  "ORANGE_MONEY",
  "MOOV_MONEY",
  "AIRTEL_MONEY",
  "WAVE",
]);

/** Logos SVG locaux garantis sans latence ni image cassée pour tous les canaux BisoPay. */
const LOCAL_CHANNEL_ICONS: Record<BisoPayChannel, string> = {
  MTN_MOMO: "/assets/njambo/payments/mtn_momo.svg",
  ORANGE_MONEY: "/assets/njambo/payments/orange_money.svg",
  MOOV_MONEY: "/assets/njambo/payments/moov_money.svg",
  AIRTEL_MONEY: "/assets/njambo/payments/airtel_money.svg",
  WAVE: "/assets/njambo/payments/wave.svg",
  CARD: "/assets/njambo/payments/card.svg",
  PAYPAL: "/assets/njambo/payments/paypal.svg",
  BANK_TRANSFER: "/assets/njambo/payments/bank_transfer.svg",
};

interface SandboxScenarioMeta {
  label: string;
  badge: string;
  tone: "ok" | "wait" | "fail";
}

const SANDBOX_SCENARIO_META: Record<string, SandboxScenarioMeta> = {
  SUCCESS: { label: "Succès immédiat", badge: "✓", tone: "ok" },
  SUCCESS_DELAYED: { label: "Succès (~10 s)", badge: "⏱", tone: "wait" },
  DECLINED: { label: "Refus client", badge: "✕", tone: "fail" },
  INSUFFICIENT_BALANCE: { label: "Solde insuffisant", badge: "✕", tone: "fail" },
  NOT_FOUND: { label: "Numéro inconnu", badge: "✕", tone: "fail" },
  NO_RESPONSE: { label: "Aucune réponse", badge: "⌛", tone: "wait" },
};

function nationalDigits(msisdn: string, dialCode?: string): string {
  const digits = msisdn.replace(/\D+/g, "");
  if (dialCode && digits.startsWith(dialCode) && digits.length > dialCode.length + 5) {
    return digits.slice(dialCode.length);
  }
  return digits;
}

function formatTestNumber(msisdn: string, dialCode?: string): string {
  const nat = nationalDigits(msisdn, dialCode);
  const grouped =
    nat.length === 9
      ? `${nat.slice(0, 3)} ${nat.slice(3, 5)} ${nat.slice(5, 7)} ${nat.slice(7)}`
      : nat.replace(/(\d{2})(?=\d)/g, "$1 ").trim();
  return dialCode ? `+${dialCode} ${grouped}` : grouped;
}

function humanizeCheckoutError(cause: unknown): string {
  const raw = cause instanceof Error ? cause.message : String(cause ?? "");
  if (/CHECKOUT_REQUIRES_ADULT_CONFIRMATION/i.test(raw)) {
    return "Confirme d’abord que tu as 18 ans ou plus dans ton profil pour payer en argent réel.";
  }
  if (/SANDBOX_RESTRICTED/i.test(raw)) {
    return "La boutique est actuellement en mode Sandbox (test) réservé aux administrateurs et testeurs.";
  }
  if (/BISOPAY_NOT_CONFIGURED/i.test(raw)) {
    return "La passerelle BisoPay n’est pas encore configurée dans l’administration.";
  }
  if (/INVALID_MSISDN/i.test(raw)) {
    return "Numéro Mobile Money invalide. Vérifie les chiffres saisis.";
  }
  if (/CARD_ALREADY_OWNED/i.test(raw)) return "Tu possèdes déjà cette Carte Pouvoir.";
  if (/COSMETIC_ALREADY_OWNED/i.test(raw)) return "Tu possèdes déjà ce cosmétique.";
  if (/SEASON_PREMIUM_OWNED/i.test(raw)) return "Tu possèdes déjà ce passe premium.";
  if (raw.startsWith("BISOPAY_ERROR:")) {
    return raw.slice("BISOPAY_ERROR:".length).trim() || "Le paiement BisoPay a été refusé.";
  }
  return raw || "Impossible d’initier le paiement pour le moment.";
}

export function BisoPayCheckoutModal({
  open,
  item,
  pricing,
  countryCode,
  displayCurrency,
  onCountryChange,
  onClose,
  onPaid,
}: BisoPayCheckoutModalProps) {
  const { user } = useAuth();
  const { command } = useEconomy();

  const playerCountry = useMemo(() => findPlayerCountry(countryCode), [countryCode]);
  const quote = useMemo(() => {
    if (!item) return null;
    const upper = displayCurrency.trim().toUpperCase();
    return quoteFiatFromXaf(item.pivotXafAmount, upper, pricing, {
      overrideAmount: item.fiatOverrides?.[upper],
      settlementCurrencyOverride: playerCountry.settlementCurrency,
    });
  }, [item, displayCurrency, pricing, playerCountry.settlementCurrency]);

  const [methodsState, setMethodsState] = useState<PaymentMethodsResponse | null>(null);
  const [loadingMethods, setLoadingMethods] = useState(false);
  const [selectedChannel, setSelectedChannel] = useState<BisoPayChannel | null>(null);
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedIcons, setFailedIcons] = useState<Record<string, boolean>>({});
  const lastAutoSandboxKeyRef = useRef<string>("");

  const [pendingOrder, setPendingOrder] = useState<{
    orderId: string;
    status: string;
    channel: BisoPayChannel;
    checkoutUrl?: string | null;
    bankTransferRef?: string | null;
    totalCharged?: number;
    currency: string;
  } | null>(null);
  const [checking, setChecking] = useState(false);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearPoll = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  // Réinitialise l'état à l'ouverture / fermeture.
  useEffect(() => {
    if (!open) {
      clearPoll();
      setPendingOrder(null);
      setError(null);
      setSubmitting(false);
      lastAutoSandboxKeyRef.current = "";
      return;
    }
    setEmail(user?.email ?? "");
  }, [open, user?.email, clearPoll]);

  // Charge les moyens disponibles sur BisoPay pour le pays & le montant sélectionnés.
  useEffect(() => {
    if (!open || !item || !quote) return;
    let cancelled = false;
    setLoadingMethods(true);
    setError(null);
    command<PaymentMethodsResponse>("getPaymentMethods", {
      country: playerCountry.code,
      amount: quote.settlementAmount,
    })
      .then((res) => {
        if (cancelled) return;
        setMethodsState(res);
        const isEligible = (m: ApiMethodItem) => {
          const dep = m.operations?.deposit;
          const min = dep?.min_amount ?? 0;
          const max = dep?.max_amount ?? Number.POSITIVE_INFINITY;
          return quote.settlementAmount >= min && quote.settlementAmount <= max;
        };
        setSelectedChannel((prev) => {
          if (prev && res.methods.some((m) => m.channel === prev && isEligible(m))) return prev;
          return res.methods.find(isEligible)?.channel ?? res.methods[0]?.channel ?? null;
        });
      })
      .catch((cause) => {
        if (!cancelled) setError(humanizeCheckoutError(cause));
      })
      .finally(() => {
        if (!cancelled) setLoadingMethods(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, item, quote, playerCountry.code, command]);

  const checkStatus = useCallback(
    async (orderId: string, forceVerify = false) => {
      setChecking(true);
      try {
        const res = await command<CheckOrderResponse>("checkPaymentOrder", { orderId, forceVerify });
        if (res.status === "paid") {
          clearPoll();
          setPendingOrder(null);
          await onPaid({ orderId, simulated: false });
          return;
        }
        if (res.status === "refused" || res.status === "expired") {
          clearPoll();
          setPendingOrder(null);
          setError(
            res.failureReason
              ? `Paiement ${res.status === "expired" ? "expiré" : "refusé"} : ${res.failureReason}`
              : res.status === "expired"
                ? "Le paiement a expiré sans confirmation."
                : "Le paiement a été refusé par l’opérateur.",
          );
          return;
        }
        setPendingOrder((prev) => (prev ? { ...prev, status: res.status } : prev));
      } catch (cause) {
        if (forceVerify) setError(humanizeCheckoutError(cause));
      } finally {
        setChecking(false);
      }
    },
    [command, clearPoll, onPaid],
  );

  // Polling léger toutes les 4 s pendant l'attente de validation Mobile Money / Carte / PayPal.
  useEffect(() => {
    if (!open || !pendingOrder) {
      clearPoll();
      return;
    }
    let attempts = 0;
    pollTimerRef.current = setInterval(() => {
      attempts += 1;
      if (attempts > 45) {
        clearPoll();
        return;
      }
      void checkStatus(pendingOrder.orderId, attempts % 2 === 0);
    }, 4_000);
    return clearPoll;
  }, [open, pendingOrder, checkStatus, clearPoll]);

  const mode = methodsState?.mode ?? pricing.payment.mode;

  const activeMethod = useMemo(
    () => methodsState?.methods.find((m) => m.channel === selectedChannel) ?? null,
    [methodsState, selectedChannel],
  );
  const isMobileChannel = Boolean(selectedChannel && MOBILE_CHANNELS.has(selectedChannel));

  const channelTestNumbers = useMemo(() => {
    if (mode !== "sandbox" || !selectedChannel || !isMobileChannel || playerCountry.zone === "INTERNATIONAL") {
      return [];
    }
    const fromApi = (methodsState?.testNumbers ?? []).filter(
      (t) => t.channel.toUpperCase() === selectedChannel,
    );
    const byScenario = new Map<string, { channel: string; scenario: string; msisdn: string; outcome: string }>();
    for (const item of fromApi) {
      byScenario.set(item.scenario.toUpperCase(), {
        ...item,
        channel: selectedChannel,
        scenario: item.scenario.toUpperCase(),
      });
    }
    const ordered: Array<{ channel: string; scenario: string; msisdn: string; outcome: string }> = [];
    for (const sc of BISOPAY_SANDBOX_SCENARIOS) {
      const existing = byScenario.get(sc.scenario);
      if (existing) {
        ordered.push(existing);
        byScenario.delete(sc.scenario);
      } else {
        const msisdn = buildBisoPayTestMsisdn(playerCountry.settlementCountry, selectedChannel, sc.suffix);
        if (msisdn) {
          ordered.push({ channel: selectedChannel, scenario: sc.scenario, msisdn, outcome: sc.outcome });
        }
      }
    }
    for (const extra of byScenario.values()) ordered.push(extra);
    return ordered;
  }, [mode, methodsState, selectedChannel, isMobileChannel, playerCountry.zone, playerCountry.settlementCountry]);

  // En mode Sandbox, présélectionne automatiquement le numéro « Succès immédiat » du canal choisi.
  useEffect(() => {
    if (!open || mode !== "sandbox" || !isMobileChannel || channelTestNumbers.length === 0) return;
    const key = `${playerCountry.code}:${selectedChannel}`;
    if (lastAutoSandboxKeyRef.current === key) return;
    lastAutoSandboxKeyRef.current = key;
    const preferred = channelTestNumbers.find((t) => t.scenario === "SUCCESS") ?? channelTestNumbers[0];
    if (preferred) {
      setPhone(nationalDigits(preferred.msisdn, playerCountry.dialCode));
    }
  }, [open, mode, isMobileChannel, channelTestNumbers, playerCountry.code, playerCountry.dialCode, selectedChannel]);

  const handlePayBisoPay = async () => {
    if (!item || !quote || !selectedChannel) return;
    setSubmitting(true);
    setError(null);
    try {
      const returnUrl =
        typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : undefined;
      const res = await command<CreateIntentResponse>("createPaymentIntent", {
        offerId: item.offerId,
        provider: "bisopay",
        channel: selectedChannel,
        country: playerCountry.code,
        displayCurrency: quote.displayCurrency,
        ...(isMobileChannel ? { msisdn: phone.trim() } : {}),
        ...(email.trim() ? { customerEmail: email.trim() } : {}),
        ...(user?.name ? { customerName: user.name } : {}),
        ...(returnUrl ? { returnUrl } : {}),
      });
      if (res.status === "paid") {
        await onPaid({ orderId: res.orderId, simulated: false });
        return;
      }
      if (res.status === "refused" || res.status === "expired") {
        setError("Le paiement a été refusé. Vérifie tes informations et réessaie.");
        return;
      }
      setPendingOrder({
        orderId: res.orderId,
        status: res.status,
        channel: selectedChannel,
        checkoutUrl: res.checkoutUrl ?? null,
        bankTransferRef: res.bankTransferRef ?? null,
        totalCharged: res.totalCharged ?? quote.settlementAmount,
        currency: res.currency ?? quote.settlementCurrency,
      });
      if (res.checkoutUrl && typeof window !== "undefined") {
        window.open(res.checkoutUrl, "_blank", "noopener,noreferrer");
      }
    } catch (cause) {
      setError(humanizeCheckoutError(cause));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSimulatedFallback = async () => {
    if (!item) return;
    setSubmitting(true);
    setError(null);
    try {
      const intent = await command<{ orderId: string }>("createPaymentIntent", {
        offerId: item.offerId,
        provider: "simulated",
      });
      await command("verifyStorePurchase", { orderId: intent.orderId, simulationOutcome: "success" });
      await onPaid({ orderId: intent.orderId, simulated: true });
    } catch (cause) {
      setError(humanizeCheckoutError(cause));
    } finally {
      setSubmitting(false);
    }
  };

  const bisopayReady = methodsState?.bisopayConfigured ?? pricing.payment.bisopayConfigured;
  const sandboxBlocked = mode === "sandbox" && methodsState !== null && !methodsState.sandboxAllowed;
  const activePhoneNational = nationalDigits(phone, playerCountry.dialCode);
  const canSubmitBisoPay =
    Boolean(item && quote && selectedChannel && bisopayReady && !sandboxBlocked && !submitting) &&
    (!isMobileChannel || phone.replace(/\D+/g, "").length >= 7);

  const methodDeposit = activeMethod?.operations?.deposit;
  const outOfLimits = Boolean(
    quote &&
      methodDeposit &&
      ((methodDeposit.min_amount && quote.settlementAmount < methodDeposit.min_amount) ||
        (methodDeposit.max_amount && quote.settlementAmount > methodDeposit.max_amount)),
  );
  const payDisabledReason = !bisopayReady
    ? "BisoPay n’est pas configuré pour le mode actif."
    : sandboxBlocked
      ? "Compte non autorisé en mode Sandbox (connecte-toi en Admin, ajoute cet e-mail aux testeurs Sandbox, ou décoche la restriction dans l’admin)."
      : outOfLimits
        ? "Montant hors limites pour ce moyen de paiement."
        : isMobileChannel && phone.replace(/\D+/g, "").length < 7
          ? "Renseigne ou choisis un numéro Mobile Money valide."
          : null;

  return (
    <GameModal
      open={open && item !== null}
      onClose={onClose}
      size="md"
      tone="gold"
      kicker={mode === "sandbox" ? "Paiement BisoPay · Mode Sandbox (Test)" : "Paiement sécurisé BisoPay"}
      title={item?.title ?? "Paiement"}
      footer={
        pendingOrder ? (
          <div className={styles.actionsRow}>
            <button
              data-nj-skin="none"
              type="button"
              className={styles.btnSecondary}
              onClick={onClose}
            >
              Fermer
            </button>
            <button
              data-nj-skin="none"
              type="button"
              className={styles.btnPrimary}
              disabled={checking}
              onClick={() => void checkStatus(pendingOrder.orderId, true)}
            >
              {checking ? "Vérification…" : "Vérifier mon paiement"}
            </button>
          </div>
        ) : (
          <div className={styles.actionsRow}>
            <button data-nj-skin="none" type="button" className={styles.btnSecondary} onClick={onClose}>
              Annuler
            </button>
            {!bisopayReady && (methodsState?.allowSimulatedFallback || pricing.payment.allowSimulatedFallback) && (
              <button
                data-nj-skin="none"
                type="button"
                className={styles.btnSecondary}
                disabled={submitting}
                onClick={() => void handleSimulatedFallback()}
              >
                {submitting ? "Validation…" : "Simulateur local"}
              </button>
            )}
            <button
              data-nj-skin="none"
              type="button"
              className={styles.btnPrimary}
              disabled={!canSubmitBisoPay || outOfLimits}
              title={payDisabledReason ?? undefined}
              onClick={() => void handlePayBisoPay()}
            >
              {submitting
                ? "Envoi vers BisoPay…"
                : quote
                  ? `Payer ${quote.convertedFromSettlement ? quote.settlementFormatted : quote.formatted}`
                  : "Payer"}
            </button>
          </div>
        )
      }
    >
      {item && quote && (
        <div className={styles.wrap}>
          {mode === "sandbox" && !sandboxBlocked && (
            <div className={styles.bannerSandbox}>
              <strong>Mode Sandbox (Test)</strong> — Aucun argent réel n’est débité. Choisis simplement un numéro de test
              ci-dessous puis clique sur Payer.
            </div>
          )}

          {sandboxBlocked && (
            <div className={styles.bannerWarn}>
              <strong>Mode Sandbox restreint — bouton Payer verrouillé</strong>
              <br />
              Le compte connecté (<code>{methodsState?.accountEmail || user?.email || "compte invité"}</code>) n’est pas
              autorisé à payer en Sandbox. Connecte-toi en <strong>Admin</strong>, ajoute cet e-mail dans{" "}
              <strong>Régie du Ter → Économie &amp; Paiements → Testeurs Sandbox</strong>, ou décoche la restriction
              Sandbox dans l’admin.
            </div>
          )}

          {!bisopayReady && (
            <div className={styles.bannerWarn}>
              BisoPay n’est pas encore configuré pour le mode <strong>{mode.toUpperCase()}</strong>. Ajoute la clé{" "}
              <code>{mode === "live" ? "sk_live_…" : "sk_test_…"}</code> dans{" "}
              <strong>Régie du Ter → Économie &amp; Paiements</strong>.
            </div>
          )}

          <div className={styles.summaryCard}>
            <div>
              <span className={styles.summaryTitle}>{item.title}</span>
              {item.subtitle && <span className={styles.summarySub}>{item.subtitle}</span>}
            </div>
            <div className={styles.summaryAmount}>
              <strong>{quote.formatted}</strong>
              {quote.convertedFromSettlement && (
                <small>Facturé {quote.settlementFormatted} via BisoPay</small>
              )}
            </div>
          </div>

          {error && <div className={styles.bannerWarn}>{error}</div>}

          {pendingOrder ? (
            <div className={styles.pendingBox}>
              <strong>
                {pendingOrder.checkoutUrl
                  ? "Page de paiement ouverte"
                  : pendingOrder.bankTransferRef
                    ? "Virement bancaire en attente"
                    : "Confirme le paiement sur ton téléphone"}
              </strong>
              {pendingOrder.checkoutUrl ? (
                <>
                  <p className={styles.feeNote}>
                    Finalise ton règlement sur la page sécurisée BisoPay, puis reviens ici — la validation est
                    automatique.
                  </p>
                  <a
                    href={pendingOrder.checkoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.btnSecondary}
                  >
                    Rouvrir la page de paiement ↗
                  </a>
                </>
              ) : pendingOrder.bankTransferRef ? (
                <>
                  <p className={styles.feeNote}>Communique cette référence lors de ton virement :</p>
                  <div className={styles.refCode}>{pendingOrder.bankTransferRef}</div>
                </>
              ) : (
                <p className={styles.feeNote}>
                  Une demande de paiement de{" "}
                  <strong>
                    {(pendingOrder.totalCharged ?? quote.settlementAmount).toLocaleString("fr-FR")}{" "}
                    {pendingOrder.currency}
                  </strong>{" "}
                  a été envoyée sur ton mobile. Valide avec ton code secret ; ton compte sera crédité automatiquement.
                </p>
              )}
              <small className={styles.feeNote}>
                Commande <code>{pendingOrder.orderId.slice(0, 14)}…</code> · Statut :{" "}
                <strong>{pendingOrder.status}</strong> (vérification automatique en cours…)
              </small>
            </div>
          ) : (
            <>
              <label className={styles.field}>
                <span>Pays / Zone de paiement</span>
                <select
                  className={styles.select}
                  value={playerCountry.code}
                  onChange={(e) => onCountryChange(e.target.value)}
                >
                  <optgroup label="Zone CEMAC (XAF)">
                    {ALL_PLAYER_COUNTRIES.filter((c) => c.zone === "CEMAC").map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name} ({c.settlementCurrency})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Zone UEMOA (XOF)">
                    {ALL_PLAYER_COUNTRIES.filter((c) => c.zone === "UEMOA").map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name} ({c.settlementCurrency})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="International (Carte / PayPal)">
                    {ALL_PLAYER_COUNTRIES.filter((c) => c.zone === "INTERNATIONAL").map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name} ({c.displayCurrency})
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>

              <div className={styles.field}>
                <span>Moyen de paiement</span>
                {loadingMethods ? (
                  <p className={styles.feeNote}>Chargement des opérateurs disponibles…</p>
                ) : (methodsState?.methods.length ?? 0) === 0 ? (
                  <p className={styles.feeNote}>Aucun moyen de paiement disponible pour ce pays.</p>
                ) : (
                  <div className={styles.methodsGrid}>
                    {(methodsState?.methods ?? []).map((method) => {
                      const dep = method.operations?.deposit;
                      const min = dep?.min_amount ?? 0;
                      const max = dep?.max_amount ?? Number.POSITIVE_INFINITY;
                      const disabled = quote.settlementAmount < min || quote.settlementAmount > max;
                      const active = selectedChannel === method.channel;
                      const localIcon = LOCAL_CHANNEL_ICONS[method.channel];
                      const iconSrc = localIcon ?? (!failedIcons[method.channel] ? method.icon_url : null);
                      return (
                        <button
                          key={method.channel}
                          data-nj-skin="none"
                          type="button"
                          disabled={disabled}
                          className={`${styles.methodBtn}${active ? ` ${styles.methodBtnActive}` : ""}`}
                          onClick={() => setSelectedChannel(method.channel)}
                        >
                          {iconSrc ? (
                            // eslint-disable-next-line @next/next/no-img-element -- logo SVG local ou distant BisoPay
                            <img
                              src={iconSrc}
                              alt=""
                              width={28}
                              height={28}
                              className={styles.methodIcon}
                              onError={() => setFailedIcons((prev) => ({ ...prev, [method.channel]: true }))}
                            />
                          ) : (
                            <span className={styles.methodIconFallback} aria-hidden="true">
                              {method.label.slice(0, 2).toUpperCase()}
                            </span>
                          )}
                          <div>
                            <span className={styles.methodLabel}>{method.label}</span>
                            {disabled && (
                              <span className={styles.methodMeta}>
                                Min {min.toLocaleString("fr-FR")} {quote.settlementCurrency}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {outOfLimits && methodDeposit && (
                <div className={styles.bannerWarn}>
                  Montant hors limites pour ce moyen ({methodDeposit.min_amount.toLocaleString("fr-FR")} –{" "}
                  {methodDeposit.max_amount.toLocaleString("fr-FR")} {quote.settlementCurrency}). Choisis un autre moyen.
                </div>
              )}

              {isMobileChannel && (
                <div className={styles.field}>
                  {mode === "sandbox" && channelTestNumbers.length > 0 && (
                    <div className={styles.sandboxPicker}>
                      <span className={styles.sandboxPickerTitle}>
                        Numéro de test Sandbox — choisis un scénario
                      </span>
                      <div className={styles.testGrid} role="radiogroup" aria-label="Numéros de test BisoPay">
                        {channelTestNumbers.map((tn) => {
                          const meta = SANDBOX_SCENARIO_META[tn.scenario] ?? {
                            label: tn.scenario,
                            badge: "•",
                            tone: "wait" as const,
                          };
                          const nat = nationalDigits(tn.msisdn, playerCountry.dialCode);
                          const isSelected = activePhoneNational === nat;
                          return (
                            <button
                              key={`${tn.channel}-${tn.scenario}-${tn.msisdn}`}
                              data-nj-skin="none"
                              type="button"
                              role="radio"
                              aria-checked={isSelected}
                              className={`${styles.testCard} ${styles[`testTone_${meta.tone}`]}${isSelected ? ` ${styles.testCardActive}` : ""}`}
                              onClick={() => setPhone(nat)}
                            >
                              <span className={styles.testCardHead}>
                                <span className={styles.testBadge} aria-hidden="true">{meta.badge}</span>
                                <span className={styles.testScenario}>{meta.label}</span>
                              </span>
                              <span className={styles.testNumber}>
                                {formatTestNumber(tn.msisdn, playerCountry.dialCode)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <label className={styles.field}>
                    <span>
                      {mode === "sandbox" ? "Numéro Mobile Money (sélectionné ou saisie libre)" : "Numéro Mobile Money"}
                    </span>
                    <div className={styles.phoneRow}>
                      {playerCountry.dialCode && <span className={styles.dialPill}>+{playerCountry.dialCode}</span>}
                      <input
                        type="tel"
                        inputMode="numeric"
                        className={styles.input}
                        placeholder={playerCountry.code === "CM" ? "670 00 00 01" : "Numéro sans indicatif"}
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                      />
                    </div>
                  </label>
                </div>
              )}

              {!isMobileChannel && selectedChannel && (
                <label className={styles.field}>
                  <span>E-mail pour le reçu (facultatif)</span>
                  <input
                    type="email"
                    className={styles.input}
                    placeholder="ton@email.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>
              )}

              <p className={styles.feeNote}>
                {(methodsState?.feeBearer ?? pricing.payment.feeBearer) === "MERCHANT"
                  ? "Frais de paiement pris en charge par Njambo : tu paies exactement le montant affiché."
                  : "Les frais opérateur éventuels sont affichés avant validation finale."}
                {quote.convertedFromSettlement &&
                  ` Ta banque ou PayPal convertit automatiquement ${quote.settlementFormatted} dans ta devise (${quote.displayCurrency}).`}
              </p>
            </>
          )}
        </div>
      )}
    </GameModal>
  );
}
