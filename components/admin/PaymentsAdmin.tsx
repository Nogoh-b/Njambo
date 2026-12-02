"use client";

/* Section admin « Économie & Paiements » (`/admin/paiements`) :
   1. Équivalences Cauris ↔ Nkap ↔ XAF + table des devises mondiales + simulateur.
   2. Configuration BisoPay (switch Sandbox / Live, clés sk_test_/sk_live_ et
      secrets webhook chiffrés côté serveur, restriction Sandbox aux admins,
      qui paie les frais, test de connexion en direct, numéros de test).
   3. Journal des transactions (KPI séparés Live vs Sandbox + réconciliation). */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BISOPAY_COUNTRIES,
  BISOPAY_SANDBOX_SCENARIOS,
  DEFAULT_ECONOMY_PRICING,
  buildBisoPayTestMsisdn,
  caurisToNkap,
  caurisToPivotXaf,
  formatFiatAmount,
  quoteFiatFromXaf,
  validateEconomyPricing,
  type BisoPayFeeBearer,
  type EconomyPricingConfig,
  type FiatCurrencyConfig,
  type FiatRoundingRule,
  type PaymentEnvironment,
} from "@/domain";
import {
  adminApi,
  adminErrorText,
  type AdminBisoPayView,
  type AdminPaymentOrderRow,
  type AdminPaymentOrdersResponse,
  type BisoPayConnectionTestResult,
} from "./adminApi";
import { AdminModal, AdminPanel, formatDateTime } from "./adminUi";
import styles from "./AdminConsole.module.css";

type TabId = "rates" | "bisopay" | "orders";

const ROUNDING_LABELS: Record<FiatRoundingRule, string> = {
  nearest_50: "Multiple de 50 (FCFA)",
  nearest_100: "Multiple de 100 (FCFA)",
  psych_49_99: "Psychologique (,49 / ,99)",
  psych_99: "Psychologique (,99)",
  none: "Conversion exacte",
};

const ORDER_STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  paid: { label: "Payée", cls: "status_live" },
  processing: { label: "En cours", cls: "status_scheduled" },
  pending: { label: "En attente", cls: "status_draft" },
  awaiting_validation: { label: "Virement à valider", cls: "status_scheduled" },
  refused: { label: "Refusée", cls: "status_archived" },
  expired: { label: "Expirée", cls: "status_ended" },
  refunded: { label: "Remboursée", cls: "status_archived" },
};

interface BisoPayFormState {
  mode: PaymentEnvironment;
  baseUrl: string;
  feeBearer: BisoPayFeeBearer;
  restrictSandboxToAdmins: boolean;
  sandboxTestersText: string;
  allowSimulatedFallback: boolean;
  defaultCountry: string;
  sandboxSecretKey: string;
  sandboxWebhookSecret: string;
  clearSandboxSecretKey: boolean;
  clearSandboxWebhookSecret: boolean;
  liveSecretKey: string;
  liveWebhookSecret: string;
  clearLiveSecretKey: boolean;
  clearLiveWebhookSecret: boolean;
}

function bisopayFormFromView(view: AdminBisoPayView): BisoPayFormState {
  return {
    mode: view.mode,
    baseUrl: view.baseUrl,
    feeBearer: view.feeBearer,
    restrictSandboxToAdmins: view.restrictSandboxToAdmins,
    sandboxTestersText: view.sandboxTesterEmails.join("\n"),
    allowSimulatedFallback: view.allowSimulatedFallback,
    defaultCountry: view.defaultCountry,
    sandboxSecretKey: "",
    sandboxWebhookSecret: "",
    clearSandboxSecretKey: false,
    clearSandboxWebhookSecret: false,
    liveSecretKey: "",
    liveWebhookSecret: "",
    clearLiveSecretKey: false,
    clearLiveWebhookSecret: false,
  };
}

export function PaymentsAdmin() {
  const [tab, setTab] = useState<TabId>("rates");
  const [pricing, setPricing] = useState<EconomyPricingConfig>(DEFAULT_ECONOMY_PRICING);
  const [pricingDirty, setPricingDirty] = useState(false);
  const [bisopayView, setBisopayView] = useState<AdminBisoPayView | null>(null);
  const [bisopayForm, setBisopayForm] = useState<BisoPayFormState | null>(null);
  const [webhookUrl, setWebhookUrl] = useState<string>("");
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [simCauris, setSimCauris] = useState<number>(100);
  const [newCurrency, setNewCurrency] = useState<{ code: string; label: string; symbol: string; xafPerUnit: number }>({
    code: "",
    label: "",
    symbol: "",
    xafPerUnit: 600,
  });
  const [addCurrencyOpen, setAddCurrencyOpen] = useState(false);

  const [testResult, setTestResult] = useState<BisoPayConnectionTestResult | null>(null);
  const [testingEnv, setTestingEnv] = useState<PaymentEnvironment | null>(null);
  const [confirmLiveOpen, setConfirmLiveOpen] = useState(false);

  const [ordersData, setOrdersData] = useState<AdminPaymentOrdersResponse | null>(null);
  const [orderEnvFilter, setOrderEnvFilter] = useState<"all" | "live" | "sandbox">("all");
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>("all");
  const [reconcilingId, setReconcilingId] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const loadConfig = useCallback(async () => {
    try {
      const res = await adminApi.economyPricingAdmin();
      setPricing(res.pricing);
      setPricingDirty(false);
      setBisopayView(res.bisopay);
      setBisopayForm(bisopayFormFromView(res.bisopay));
      setWebhookUrl(res.webhookUrl);
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    }
  }, []);

  const loadOrders = useCallback(async () => {
    try {
      const res = await adminApi.listPaymentOrders({
        environment: orderEnvFilter,
        status: orderStatusFilter,
        limit: 80,
      });
      setOrdersData(res);
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    }
  }, [orderEnvFilter, orderStatusFilter]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  useEffect(() => {
    if (tab === "orders") void loadOrders();
  }, [tab, loadOrders]);

  const pricingError = useMemo(() => validateEconomyPricing(pricing), [pricing]);

  const simulatedQuotes = useMemo(() => {
    const qty = Math.max(1, Math.round(simCauris || 0));
    const nkap = caurisToNkap(qty, pricing);
    const pivotXaf = caurisToPivotXaf(qty, pricing);
    const quotes = pricing.currencies
      .filter((c) => c.enabled)
      .map((c) => quoteFiatFromXaf(pivotXaf, c.code, pricing));
    return { qty, nkap, pivotXaf, quotes };
  }, [simCauris, pricing]);

  const patchPricing = (patch: Partial<EconomyPricingConfig>) => {
    setPricing((prev) => ({ ...prev, ...patch }));
    setPricingDirty(true);
  };

  const patchCurrency = (code: string, patch: Partial<FiatCurrencyConfig>) => {
    setPricing((prev) => ({
      ...prev,
      currencies: prev.currencies.map((c) => (c.code === code ? { ...c, ...patch } : c)),
    }));
    setPricingDirty(true);
  };

  const removeCurrency = (code: string) => {
    if (code === "XAF") return;
    setPricing((prev) => ({
      ...prev,
      currencies: prev.currencies.filter((c) => c.code !== code),
    }));
    setPricingDirty(true);
  };

  const addCurrency = () => {
    const code = newCurrency.code.trim().toUpperCase();
    if (!/^[A-Z]{3,5}$/.test(code)) {
      setNotice({ kind: "error", text: "Code devise invalide (ex. CHF, MAD, NGN — 3 à 5 lettres)." });
      return;
    }
    if (pricing.currencies.some((c) => c.code === code)) {
      setNotice({ kind: "error", text: `La devise ${code} existe déjà.` });
      return;
    }
    const added: FiatCurrencyConfig = {
      code,
      label: newCurrency.label.trim() || code,
      symbol: newCurrency.symbol.trim() || code,
      symbolPosition: "suffix",
      decimals: 2,
      xafPerUnit: Math.max(0.01, Number(newCurrency.xafPerUnit) || 1),
      regionalMultiplier: 1,
      rounding: "psych_49_99",
      settlementCurrency: code === "XOF" ? "XOF" : "XAF",
      enabled: true,
    };
    setPricing((prev) => ({ ...prev, currencies: [...prev.currencies, added] }));
    setPricingDirty(true);
    setNewCurrency({ code: "", label: "", symbol: "", xafPerUnit: 600 });
    setAddCurrencyOpen(false);
    setNotice(null);
  };

  const savePricing = async () => {
    if (pricingError) {
      setNotice({ kind: "error", text: pricingError });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await adminApi.saveEconomyPricing(pricing);
      setPricing(res.pricing);
      setPricingDirty(false);
      setNotice({
        kind: "ok",
        text: "Équivalences Koris / Nkap et devises enregistrées et publiées en temps réel.",
      });
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    } finally {
      setBusy(false);
    }
  };

  const submitBisoPayConfig = async (overrideMode?: PaymentEnvironment) => {
    if (!bisopayForm) return;
    const mode = overrideMode ?? bisopayForm.mode;
    const testerEmails = bisopayForm.sandboxTestersText
      .split(/[\n,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes("@"));

    setBusy(true);
    setNotice(null);
    setConfirmLiveOpen(false);
    try {
      const res = await adminApi.saveBisoPayConfig({
        mode,
        baseUrl: bisopayForm.baseUrl,
        feeBearer: bisopayForm.feeBearer,
        restrictSandboxToAdmins: bisopayForm.restrictSandboxToAdmins,
        sandboxTesterEmails: testerEmails,
        allowSimulatedFallback: bisopayForm.allowSimulatedFallback,
        defaultCountry: bisopayForm.defaultCountry,
        sandbox: {
          ...(bisopayForm.sandboxSecretKey.trim() ? { secretKey: bisopayForm.sandboxSecretKey.trim() } : {}),
          ...(bisopayForm.sandboxWebhookSecret.trim() ? { webhookSecret: bisopayForm.sandboxWebhookSecret.trim() } : {}),
          clearSecretKey: bisopayForm.clearSandboxSecretKey,
          clearWebhookSecret: bisopayForm.clearSandboxWebhookSecret,
        },
        live: {
          ...(bisopayForm.liveSecretKey.trim() ? { secretKey: bisopayForm.liveSecretKey.trim() } : {}),
          ...(bisopayForm.liveWebhookSecret.trim() ? { webhookSecret: bisopayForm.liveWebhookSecret.trim() } : {}),
          clearSecretKey: bisopayForm.clearLiveSecretKey,
          clearWebhookSecret: bisopayForm.clearLiveWebhookSecret,
        },
      });
      setBisopayView(res.bisopay);
      setBisopayForm(bisopayFormFromView(res.bisopay));
      setPricing(res.pricing);
      setNotice({
        kind: "ok",
        text: `Configuration BisoPay enregistrée (mode actif : ${res.bisopay.mode === "live" ? "LIVE — argent réel" : "SANDBOX — test"}).`,
      });
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBisoPayClick = () => {
    if (!bisopayForm || !bisopayView) return;
    if (bisopayForm.mode === "live" && bisopayView.mode !== "live") {
      setConfirmLiveOpen(true);
      return;
    }
    void submitBisoPayConfig();
  };

  const runConnectionTest = async (env: PaymentEnvironment) => {
    setTestingEnv(env);
    setTestResult(null);
    setNotice(null);
    try {
      const res = await adminApi.testBisoPayConnection(env, bisopayForm?.defaultCountry ?? "CM");
      setTestResult(res);
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    } finally {
      setTestingEnv(null);
    }
  };

  const reconcileOrder = async (order: AdminPaymentOrderRow) => {
    setReconcilingId(order.orderId);
    setNotice(null);
    try {
      const res = await adminApi.reconcilePaymentOrder(order.orderId);
      setNotice({
        kind: "ok",
        text: res.changed
          ? `Commande ${order.orderId.slice(0, 10)}… mise à jour → statut : ${res.status}.`
          : `Commande ${order.orderId.slice(0, 10)}… vérifiée auprès de BisoPay (statut inchangé : ${res.status}).`,
      });
      await loadOrders();
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    } finally {
      setReconcilingId(null);
    }
  };

  const copyWebhookUrl = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedWebhook(true);
      window.setTimeout(() => setCopiedWebhook(false), 1800);
    } catch {
      /* ignore clipboard error */
    }
  };

  const unitNkap = (pricing.nkapPerBasis / Math.max(1, pricing.caurisBasis)).toLocaleString("fr-FR", { maximumFractionDigits: 2 });
  const unitXaf = (pricing.pivotXafPerBasis / Math.max(1, pricing.caurisBasis)).toLocaleString("fr-FR", { maximumFractionDigits: 2 });
  const activeModeIsLive = bisopayView?.mode === "live";

  return (
    <>
      <div className={styles.pageHead}>
        <div>
          <h1>Économie &amp; Paiements</h1>
          <p>
            Configure l’équivalence centrale <strong>Koris ↔ Nkap ↔ XAF / Devises mondiales</strong> et pilote
            la passerelle <strong>BisoPay</strong> (Sandbox &amp; Live) en toute sécurité.
          </p>
        </div>
        {bisopayView && (
          <div className={styles.row}>
            <span
              className={`${styles.status} ${activeModeIsLive ? styles.status_live : styles.status_scheduled}`}
              style={{ fontSize: 12, padding: "5px 12px" }}
            >
              BisoPay : {activeModeIsLive ? "LIVE · ARGENT RÉEL" : "SANDBOX · MODE TEST"}
            </span>
          </div>
        )}
      </div>

      {notice && <div className={`${styles.notice} ${styles[notice.kind]}`}>{notice.text}</div>}

      <div className={styles.tabs} role="tablist" aria-label="Sous-sections Économie et Paiements">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "rates"}
          className={styles.tab}
          onClick={() => setTab("rates")}
        >
          Équivalences &amp; Devises {pricingDirty && <span className={styles.badge}>•</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "bisopay"}
          className={styles.tab}
          onClick={() => setTab("bisopay")}
        >
          BisoPay (Sandbox / Live)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "orders"}
          className={styles.tab}
          onClick={() => setTab("orders")}
        >
          Transactions
        </button>
      </div>

      {/* ═══════════════ ONGLET 1 : ÉQUIVALENCES & DEVISES ═══════════════ */}
      {tab === "rates" && (
        <>
          <AdminPanel
            title="Étalon central du jeu (base Koris)"
            subtitle="Définis la règle de référence : les offres boutique en mode « Auto (Koris) » et le bouton de calcul rapide dérivent automatiquement le Nkap, le XAF et toutes les autres devises de cette base."
            actions={
              <>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.small}`}
                  disabled={busy}
                  onClick={() => {
                    setPricing((prev) => ({
                      ...DEFAULT_ECONOMY_PRICING,
                      payment: prev.payment,
                    }));
                    setPricingDirty(true);
                  }}
                >
                  Valeurs par défaut
                </button>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.small} ${styles.primary}`}
                  disabled={busy || Boolean(pricingError)}
                  onClick={() => void savePricing()}
                >
                  {busy ? "Enregistrement…" : "Enregistrer les équivalences"}
                </button>
              </>
            }
          >
            <div className={styles.grid3}>
              <label className={styles.field}>
                <span>Base Koris (X Koris)</span>
                <input
                  type="number"
                  min={1}
                  max={1_000_000}
                  value={pricing.caurisBasis}
                  onChange={(e) => patchPricing({ caurisBasis: Math.max(1, Math.round(Number(e.target.value) || 1)) })}
                />
              </label>
              <label className={styles.field}>
                <span>= Équivalent en Nkap</span>
                <input
                  type="number"
                  min={1}
                  max={100_000_000}
                  step={50}
                  value={pricing.nkapPerBasis}
                  onChange={(e) => patchPricing({ nkapPerBasis: Math.max(1, Math.round(Number(e.target.value) || 1)) })}
                />
              </label>
              <label className={styles.field}>
                <span>= Équivalent en XAF (devise pivot)</span>
                <input
                  type="number"
                  min={1}
                  max={100_000_000}
                  step={50}
                  value={pricing.pivotXafPerBasis}
                  onChange={(e) => patchPricing({ pivotXafPerBasis: Math.max(1, Math.round(Number(e.target.value) || 1)) })}
                />
              </label>
            </div>

            <div
              className={styles.stageCard}
              style={{ marginTop: 12, display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center" }}
            >
              <div>
                <div className={styles.hint}>Équivalence unitaire calculée</div>
                <strong style={{ fontSize: 16, color: "var(--gold)" }}>
                  1 Koris = {unitNkap} Nkap = {unitXaf} XAF
                </strong>
              </div>
              <div className={styles.spacer} />
              <div className={styles.hint}>
                Base : <strong>{pricing.caurisBasis.toLocaleString("fr-FR")} Koris</strong> ={" "}
                <strong>{pricing.nkapPerBasis.toLocaleString("fr-FR")} Nkap</strong> ={" "}
                <strong>{pricing.pivotXafPerBasis.toLocaleString("fr-FR")} XAF</strong>
              </div>
            </div>
            {pricingError && <p className={styles.fieldError}>{pricingError}</p>}
          </AdminPanel>

          <AdminPanel title="Simulateur instantané">
            <div className={styles.row} style={{ marginBottom: 12 }}>
              <label className={styles.field} style={{ width: 200 }}>
                <span>Tester pour combien de Koris ?</span>
                <input
                  type="number"
                  min={1}
                  max={1_000_000}
                  value={simCauris}
                  onChange={(e) => setSimCauris(Math.max(1, Math.round(Number(e.target.value) || 1)))}
                />
              </label>
              {[20, 50, 100, 300, 650].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={styles.chip}
                  aria-pressed={simCauris === preset}
                  onClick={() => setSimCauris(preset)}
                >
                  {preset} Koris
                </button>
              ))}
            </div>
            <div className={styles.kpis}>
              <div className={styles.kpi}>
                <span>Nkap équivalents</span>
                <strong>{simulatedQuotes.nkap.toLocaleString("fr-FR")}</strong>
              </div>
              {simulatedQuotes.quotes.map((q) => (
                <div key={q.displayCurrency} className={styles.kpi}>
                  <span>
                    {q.displayCurrency}
                    {q.convertedFromSettlement ? ` (facturé ${q.settlementFormatted})` : ""}
                  </span>
                  <strong>{q.formatted}</strong>
                </div>
              ))}
            </div>
          </AdminPanel>

          <AdminPanel
            title={`Devises mondiales & règles d’arrondi (${pricing.currencies.length})`}
            subtitle={<>En Phase 1, BisoPay encaisse nativement en <strong>XAF</strong> (CEMAC) et <strong>XOF</strong> (UEMOA). Les joueurs hors zone FCFA voient le prix dans leur devise locale (EUR, USD, CAD, GBP…) et règlent par Carte ou PayPal BisoPay avec conversion automatique.</>}
            actions={
              <button
                type="button"
                className={`${styles.btn} ${styles.small} ${styles.primary}`}
                onClick={() => setAddCurrencyOpen(true)}
              >
                + Ajouter une devise
              </button>
            }
          >
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Active</th>
                    <th>Code</th>
                    <th>Libellé</th>
                    <th>Symbole</th>
                    <th>Déc.</th>
                    <th>1 unité = ? XAF</th>
                    <th>Coeff. régional</th>
                    <th>Arrondi</th>
                    <th>Règlement BisoPay</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {pricing.currencies.map((cur) => {
                    const isPivot = cur.code === "XAF";
                    return (
                      <tr key={cur.code}>
                        <td>
                          <input
                            type="checkbox"
                            checked={cur.enabled}
                            disabled={isPivot}
                            onChange={(e) => patchCurrency(cur.code, { enabled: e.target.checked })}
                          />
                        </td>
                        <td>
                          <strong>{cur.code}</strong>
                          {isPivot && <div className={styles.hint}>Pivot</div>}
                        </td>
                        <td>
                          <input
                            className={styles.inlineSelect}
                            style={{ width: 148, fontWeight: 500 }}
                            value={cur.label}
                            onChange={(e) => patchCurrency(cur.code, { label: e.target.value })}
                          />
                        </td>
                        <td>
                          <input
                            className={styles.inlineSelect}
                            style={{ width: 68, fontWeight: 600 }}
                            value={cur.symbol}
                            onChange={(e) => patchCurrency(cur.code, { symbol: e.target.value })}
                          />
                        </td>
                        <td>
                          <select
                            className={styles.inlineSelect}
                            value={cur.decimals}
                            disabled={isPivot}
                            onChange={(e) => patchCurrency(cur.code, { decimals: Number(e.target.value) })}
                          >
                            <option value={0}>0</option>
                            <option value={2}>2</option>
                          </select>
                        </td>
                        <td>
                          <input
                            type="number"
                            step="0.001"
                            min="0.01"
                            className={styles.inlineSelect}
                            style={{ width: 96 }}
                            disabled={isPivot}
                            value={cur.xafPerUnit}
                            onChange={(e) =>
                              patchCurrency(cur.code, { xafPerUnit: Math.max(0.01, Number(e.target.value) || 1) })
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            step="0.05"
                            min="0.1"
                            max="10"
                            className={styles.inlineSelect}
                            style={{ width: 74 }}
                            value={cur.regionalMultiplier}
                            onChange={(e) =>
                              patchCurrency(cur.code, {
                                regionalMultiplier: Math.max(0.1, Number(e.target.value) || 1),
                              })
                            }
                          />
                        </td>
                        <td>
                          <select
                            className={styles.inlineSelect}
                            value={cur.rounding}
                            onChange={(e) => patchCurrency(cur.code, { rounding: e.target.value as FiatRoundingRule })}
                          >
                            {Object.entries(ROUNDING_LABELS).map(([k, label]) => (
                              <option key={k} value={k}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <select
                            className={styles.inlineSelect}
                            value={cur.settlementCurrency}
                            disabled={isPivot}
                            onChange={(e) =>
                              patchCurrency(cur.code, { settlementCurrency: e.target.value as "XAF" | "XOF" })
                            }
                          >
                            <option value="XAF">XAF</option>
                            <option value="XOF">XOF</option>
                          </select>
                        </td>
                        <td>
                          {!isPivot && (
                            <button
                              type="button"
                              className={`${styles.btn} ${styles.small} ${styles.danger}`}
                              onClick={() => removeCurrency(cur.code)}
                            >
                              Retirer
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </AdminPanel>

          <AdminModal
            open={addCurrencyOpen}
            onClose={() => setAddCurrencyOpen(false)}
            size="md"
            title="Ajouter une devise"
            subtitle="La devise est convertie automatiquement à partir du XAF (devise pivot)."
            footer={
              <>
                <button type="button" className={styles.btn} onClick={() => setAddCurrencyOpen(false)}>Annuler</button>
                <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={addCurrency}>+ Ajouter la devise</button>
              </>
            }
          >
            <div className={styles.grid2}>
              <label className={styles.field}>
                <span>Code ISO (3–5 lettres)</span>
                <input
                  autoFocus
                  placeholder="ex. CHF, MAD, NGN"
                  value={newCurrency.code}
                  onChange={(e) => setNewCurrency((prev) => ({ ...prev, code: e.target.value.toUpperCase() }))}
                />
              </label>
              <label className={styles.field}>
                <span>Libellé</span>
                <input
                  placeholder="ex. Franc suisse"
                  value={newCurrency.label}
                  onChange={(e) => setNewCurrency((prev) => ({ ...prev, label: e.target.value }))}
                />
              </label>
              <label className={styles.field}>
                <span>Symbole</span>
                <input
                  placeholder="ex. CHF, DH"
                  value={newCurrency.symbol}
                  onChange={(e) => setNewCurrency((prev) => ({ ...prev, symbol: e.target.value }))}
                />
              </label>
              <label className={styles.field}>
                <span>Taux : 1 unité = ? XAF</span>
                <input
                  type="number"
                  step="0.1"
                  min="0.01"
                  value={newCurrency.xafPerUnit}
                  onChange={(e) => setNewCurrency((prev) => ({ ...prev, xafPerUnit: Number(e.target.value) || 1 }))}
                />
              </label>
            </div>
          </AdminModal>
        </>
      )}

      {/* ═══════════════ ONGLET 2 : BISOPAY (SANDBOX / LIVE) ═══════════════ */}
      {tab === "bisopay" && bisopayView && bisopayForm && (
        <>
          {!bisopayView.dedicatedSecretsKeyConfigured && (
            <div className={`${styles.notice} ${styles.error}`}>
              <strong>Recommandation VPS :</strong> ajoute <code>PAYMENT_SECRETS_KEY</code> (32 octets hex) dans{" "}
              <code>server/.env</code> puis redémarre le serveur afin de chiffrer les clés BisoPay avec une clé dédiée.
            </div>
          )}

          <AdminPanel
            title="Mode actif & réglages généraux BisoPay"
            subtitle={<>Les clés secrètes (<code>sk_test_</code>, <code>sk_live_</code> et secrets webhook) sont chiffrées en AES-256-GCM côté serveur et ne sont jamais exposées au navigateur.</>}
            actions={
              <button
                type="button"
                className={`${styles.btn} ${styles.small} ${styles.primary}`}
                disabled={busy}
                onClick={handleSaveBisoPayClick}
              >
                {busy ? "Enregistrement…" : "Enregistrer la configuration"}
              </button>
            }
          >

            <div className={styles.grid2}>
              <div className={styles.stageCard} style={{ marginTop: 0 }}>
                <div className={styles.hint} style={{ marginBottom: 8 }}>
                  Environnement actif (switch Sandbox ↔ Live)
                </div>
                <div className={styles.row}>
                  <button
                    type="button"
                    className={styles.chip}
                    aria-pressed={bisopayForm.mode === "sandbox"}
                    onClick={() => setBisopayForm((p) => (p ? { ...p, mode: "sandbox" } : p))}
                  >
                    🧪 Sandbox (Test)
                  </button>
                  <button
                    type="button"
                    className={styles.chip}
                    aria-pressed={bisopayForm.mode === "live"}
                    onClick={() => setBisopayForm((p) => (p ? { ...p, mode: "live" } : p))}
                  >
                    ⚡ Live (Argent réel)
                  </button>
                </div>
                <p className={styles.hint} style={{ marginTop: 8, marginBottom: 0 }}>
                  {bisopayForm.mode === "live"
                    ? "⚠️ Les joueurs paieront avec de l’argent réel. Clé sk_live_ + secret webhook Live requis."
                    : "Aucun argent réel n’est débité. Utilise les numéros de test BisoPay (…01 à …06)."}
                </p>
              </div>

              <div className={styles.stageCard} style={{ marginTop: 0 }}>
                <div className={styles.hint} style={{ marginBottom: 6 }}>
                  URL Webhook à renseigner dans votre espace BisoPay
                </div>
                <div className={styles.row}>
                  <code style={{ flex: 1, fontSize: 12, wordBreak: "break-all" }}>{webhookUrl}</code>
                  <button type="button" className={`${styles.btn} ${styles.small}`} onClick={() => void copyWebhookUrl()}>
                    {copiedWebhook ? "Copié ✓" : "Copier"}
                  </button>
                </div>
                <p className={styles.hint} style={{ marginTop: 6, marginBottom: 0 }}>
                  Événements traités : <code>payment.success</code> et <code>payment.failed</code> (vérification
                  HMAC-SHA256 + anti-rejeu 5 min).
                </p>
              </div>
            </div>

            <div className={styles.grid3} style={{ marginTop: 14 }}>
              <label className={styles.field}>
                <span>Qui paie les frais BisoPay (fee_bearer) ?</span>
                <select
                  value={bisopayForm.feeBearer}
                  onChange={(e) =>
                    setBisopayForm((p) => (p ? { ...p, feeBearer: e.target.value as BisoPayFeeBearer } : p))
                  }
                >
                  <option value="MERCHANT">Marchand — Njambo paie les frais (prix rond joueur)</option>
                  <option value="CUSTOMER">Client — frais ajoutés au montant payé</option>
                  <option value="APP_DEFAULT">Réglage de l’application côté BisoPay</option>
                </select>
              </label>

              <label className={styles.field}>
                <span>Pays par défaut</span>
                <select
                  value={bisopayForm.defaultCountry}
                  onChange={(e) => setBisopayForm((p) => (p ? { ...p, defaultCountry: e.target.value } : p))}
                >
                  {BISOPAY_COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.code} · {c.currency})
                    </option>
                  ))}
                </select>
              </label>

              <label className={styles.field}>
                <span>URL de base API BisoPay</span>
                <input
                  value={bisopayForm.baseUrl}
                  onChange={(e) => setBisopayForm((p) => (p ? { ...p, baseUrl: e.target.value } : p))}
                  placeholder="https://bisopay-back.bisoft-solutions.com"
                />
              </label>
            </div>

            <div className={styles.grid2} style={{ marginTop: 14 }}>
              <div className={styles.stageCard} style={{ marginTop: 0 }}>
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    checked={bisopayForm.restrictSandboxToAdmins}
                    onChange={(e) =>
                      setBisopayForm((p) => (p ? { ...p, restrictSandboxToAdmins: e.target.checked } : p))
                    }
                  />
                  <span>Restreindre le mode Sandbox aux comptes Admin et testeurs autorisés</span>
                </label>
                <p className={styles.hint} style={{ margin: "6px 0 8px" }}>
                  Protège l’économie en empêchant les joueurs normaux d’acheter des Koris gratuits si Sandbox est actif.
                </p>
                <label className={styles.field}>
                  <span>E-mails des testeurs Sandbox supplémentaires (1 par ligne)</span>
                  <textarea
                    rows={3}
                    placeholder="testeur1@exemple.com&#10;testeur2@exemple.com"
                    disabled={!bisopayForm.restrictSandboxToAdmins}
                    value={bisopayForm.sandboxTestersText}
                    onChange={(e) => setBisopayForm((p) => (p ? { ...p, sandboxTestersText: e.target.value } : p))}
                  />
                </label>
              </div>

              <div className={styles.stageCard} style={{ marginTop: 0 }}>
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    checked={bisopayForm.allowSimulatedFallback}
                    onChange={(e) =>
                      setBisopayForm((p) => (p ? { ...p, allowSimulatedFallback: e.target.checked } : p))
                    }
                  />
                  <span>Autoriser le simulateur local (sans appel BisoPay)</span>
                </label>
                <p className={styles.hint} style={{ marginTop: 6 }}>
                  Laisse décoché dès que tes clés BisoPay Sandbox sont renseignées. Utile uniquement en développement
                  hors ligne.
                </p>
              </div>
            </div>
          </AdminPanel>

          <div className={styles.grid2} style={{ marginTop: 14 }}>
            {/* Bloc SANDBOX */}
            <AdminPanel
              title="Clés Sandbox (Test)"
              style={{ marginTop: 0 }}
              actions={
                <button
                  type="button"
                  className={`${styles.btn} ${styles.small}`}
                  disabled={testingEnv !== null || !bisopayView.sandbox.secretKeyConfigured}
                  onClick={() => void runConnectionTest("sandbox")}
                >
                  {testingEnv === "sandbox" ? "Test en cours…" : "Tester Sandbox"}
                </button>
              }
            >

              <div style={{ display: "grid", gap: 10 }}>
                <label className={styles.field}>
                  <span>
                    Clé secrète Sandbox (<code>sk_test_…</code>){" "}
                    {bisopayView.sandbox.secretKeyConfigured ? (
                      <strong style={{ color: "var(--ok)" }}>· {bisopayView.sandbox.secretKeyMasked}</strong>
                    ) : (
                      <strong style={{ color: "var(--danger)" }}>· Non configurée</strong>
                    )}
                  </span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    placeholder={
                      bisopayView.sandbox.secretKeyConfigured
                        ? "Laisser vide pour conserver la clé enregistrée"
                        : "sk_test_…"
                    }
                    value={bisopayForm.sandboxSecretKey}
                    onChange={(e) =>
                      setBisopayForm((p) =>
                        p ? { ...p, sandboxSecretKey: e.target.value, clearSandboxSecretKey: false } : p,
                      )
                    }
                  />
                </label>

                <label className={styles.field}>
                  <span>
                    Secret Webhook Sandbox{" "}
                    {bisopayView.sandbox.webhookSecretConfigured ? (
                      <strong style={{ color: "var(--ok)" }}>· {bisopayView.sandbox.webhookSecretMasked}</strong>
                    ) : (
                      <strong style={{ color: "var(--warn)" }}>· Non configuré</strong>
                    )}
                  </span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    placeholder={
                      bisopayView.sandbox.webhookSecretConfigured
                        ? "Laisser vide pour conserver le secret enregistré"
                        : "Secret de signature webhook Sandbox (ws_…)"
                    }
                    value={bisopayForm.sandboxWebhookSecret}
                    onChange={(e) =>
                      setBisopayForm((p) =>
                        p ? { ...p, sandboxWebhookSecret: e.target.value, clearSandboxWebhookSecret: false } : p,
                      )
                    }
                  />
                </label>
              </div>
            </AdminPanel>

            {/* Bloc LIVE */}
            <AdminPanel
              title="Clés Live (Production)"
              style={{ marginTop: 0 }}
              actions={
                <button
                  type="button"
                  className={`${styles.btn} ${styles.small}`}
                  disabled={testingEnv !== null || !bisopayView.live.secretKeyConfigured}
                  onClick={() => void runConnectionTest("live")}
                >
                  {testingEnv === "live" ? "Test en cours…" : "Tester Live"}
                </button>
              }
            >

              <div style={{ display: "grid", gap: 10 }}>
                <label className={styles.field}>
                  <span>
                    Clé secrète Live (<code>sk_live_…</code>){" "}
                    {bisopayView.live.secretKeyConfigured ? (
                      <strong style={{ color: "var(--ok)" }}>· {bisopayView.live.secretKeyMasked}</strong>
                    ) : (
                      <strong style={{ color: "var(--faint)" }}>· Non configurée</strong>
                    )}
                  </span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    placeholder={
                      bisopayView.live.secretKeyConfigured
                        ? "Laisser vide pour conserver la clé enregistrée"
                        : "sk_live_…"
                    }
                    value={bisopayForm.liveSecretKey}
                    onChange={(e) =>
                      setBisopayForm((p) =>
                        p ? { ...p, liveSecretKey: e.target.value, clearLiveSecretKey: false } : p,
                      )
                    }
                  />
                </label>

                <label className={styles.field}>
                  <span>
                    Secret Webhook Live{" "}
                    {bisopayView.live.webhookSecretConfigured ? (
                      <strong style={{ color: "var(--ok)" }}>· {bisopayView.live.webhookSecretMasked}</strong>
                    ) : (
                      <strong style={{ color: "var(--faint)" }}>· Non configuré</strong>
                    )}
                  </span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    placeholder={
                      bisopayView.live.webhookSecretConfigured
                        ? "Laisser vide pour conserver le secret enregistré"
                        : "Secret de signature webhook Live (ws_…)"
                    }
                    value={bisopayForm.liveWebhookSecret}
                    onChange={(e) =>
                      setBisopayForm((p) =>
                        p ? { ...p, liveWebhookSecret: e.target.value, clearLiveWebhookSecret: false } : p,
                      )
                    }
                  />
                </label>
              </div>
            </AdminPanel>
          </div>

          {testResult && (
            <AdminPanel title={`Résultat du test de connexion (${testResult.requestedEnvironment.toUpperCase()})`} style={{ marginTop: 14 }}>
              {testResult.ok ? (
                <div className={`${styles.notice} ${styles.ok}`} style={{ marginBottom: 0 }}>
                  Connexion BisoPay réussie en <strong>{testResult.latencyMs} ms</strong> · Environnement renvoyé :{" "}
                  <strong>{testResult.reportedEnvironment}</strong> · Pays {testResult.country} ({testResult.currency}) ·{" "}
                  <strong>{testResult.methodsCount}</strong> moyen(s) actif(s) :{" "}
                  <code>{(testResult.channels ?? []).join(", ") || "aucun"}</code>.
                </div>
              ) : (
                <div className={`${styles.notice} ${styles.error}`} style={{ marginBottom: 0 }}>
                  Échec de connexion ({testResult.latencyMs} ms) : <strong>{testResult.error}</strong>
                </div>
              )}
            </AdminPanel>
          )}

          <AdminPanel
            title="Numéros de test BisoPay (Sandbox uniquement)"
            subtitle="Les 2 derniers chiffres déterminent le scénario. Exemple pour le Cameroun (MTN MoMo / Orange Money) :"
            style={{ marginTop: 14 }}
          >
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Fin</th>
                    <th>Scénario</th>
                    <th>MTN MoMo (CM)</th>
                    <th>Orange Money (CM)</th>
                    <th>Effet</th>
                  </tr>
                </thead>
                <tbody>
                  {BISOPAY_SANDBOX_SCENARIOS.map((sc) => (
                    <tr key={sc.suffix}>
                      <td><code>…{sc.suffix}</code></td>
                      <td><code>{sc.scenario}</code></td>
                      <td><code>{buildBisoPayTestMsisdn("CM", "MTN_MOMO", sc.suffix)}</code></td>
                      <td><code>{buildBisoPayTestMsisdn("CM", "ORANGE_MONEY", sc.suffix)}</code></td>
                      <td>{sc.label}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </AdminPanel>
        </>
      )}

      {/* ═══════════════ ONGLET 3 : TRANSACTIONS ═══════════════ */}
      {tab === "orders" && (
        <>
          <AdminPanel
            title="Revenus réels (LIVE) vs Tests (SANDBOX)"
            actions={
              <button type="button" className={`${styles.btn} ${styles.small}`} onClick={() => void loadOrders()}>
                Actualiser
              </button>
            }
          >
            {ordersData && (
              <div className={styles.kpis}>
                <div className={styles.kpi}>
                  <span>LIVE · Paiements réussis</span>
                  <strong style={{ color: "var(--ok)" }}>{ordersData.kpis.live.paidCount}</strong>
                </div>
                <div className={styles.kpi}>
                  <span>LIVE · Volume brut (XAF)</span>
                  <strong style={{ color: "var(--ok)" }}>
                    {formatFiatAmount(ordersData.kpis.live.volumeXaf, "XAF", pricing)}
                  </strong>
                </div>
                <div className={styles.kpi}>
                  <span>LIVE · Net estimé (XAF)</span>
                  <strong>{formatFiatAmount(ordersData.kpis.live.netXaf, "XAF", pricing)}</strong>
                </div>
                <div className={styles.kpi}>
                  <span>SANDBOX · Paiements test</span>
                  <strong style={{ color: "var(--info)" }}>{ordersData.kpis.sandbox.paidCount}</strong>
                </div>
                <div className={styles.kpi}>
                  <span>SANDBOX · Volume test (XAF)</span>
                  <strong style={{ color: "var(--info)" }}>
                    {formatFiatAmount(ordersData.kpis.sandbox.volumeXaf, "XAF", pricing)}
                  </strong>
                </div>
              </div>
            )}
          </AdminPanel>

          <AdminPanel title={`Journal des transactions (${ordersData?.orders.length ?? 0})`}>
            <div className={styles.row} style={{ marginBottom: 12 }}>
              <div className={styles.filters} style={{ marginBottom: 0 }}>
                {(["all", "live", "sandbox"] as const).map((env) => (
                  <button
                    key={env}
                    type="button"
                    className={styles.chip}
                    aria-pressed={orderEnvFilter === env}
                    onClick={() => setOrderEnvFilter(env)}
                  >
                    {env === "all" ? "Tous" : env === "live" ? "Live uniquement" : "Sandbox uniquement"}
                  </button>
                ))}
              </div>
              <div className={styles.spacer} />
              <select
                className={styles.inlineSelect}
                value={orderStatusFilter}
                onChange={(e) => setOrderStatusFilter(e.target.value)}
              >
                <option value="all">Tous les statuts</option>
                <option value="paid">Payées</option>
                <option value="processing">En cours</option>
                <option value="pending">En attente</option>
                <option value="awaiting_validation">Virement à valider</option>
                <option value="refused">Refusées</option>
                <option value="expired">Expirées</option>
                <option value="refunded">Remboursées</option>
              </select>
            </div>

            {!ordersData ? (
              <p className={styles.empty}>Chargement des transactions…</p>
            ) : ordersData.orders.length === 0 ? (
              <p className={styles.empty}>Aucune commande pour ces filtres.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Env.</th>
                      <th>Offre</th>
                      <th>Pays / Canal</th>
                      <th>Facturé</th>
                      <th>Affiché</th>
                      <th>Frais / Net</th>
                      <th>Statut</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ordersData.orders.map((order) => {
                      const st = ORDER_STATUS_LABELS[order.status] ?? { label: order.status, cls: "status_draft" };
                      const canReconcile =
                        order.provider === "bisopay" &&
                        Boolean(order.externalTransactionId) &&
                        ["pending", "processing", "awaiting_validation"].includes(order.status);
                      return (
                        <tr key={order.orderId}>
                          <td style={{ whiteSpace: "nowrap" }}>
                            {formatDateTime(order.createdAt)}
                            <div className={styles.hint}>
                              <code>{order.orderId.slice(0, 12)}…</code>
                            </div>
                          </td>
                          <td>
                            <span
                              className={`${styles.status} ${
                                order.environment === "live" ? styles.status_live : styles.status_scheduled
                              }`}
                            >
                              {order.environment.toUpperCase()}
                            </span>
                          </td>
                          <td>
                            <strong>{order.offerTitle}</strong>
                            <div className={styles.hint}>
                              UID <code>{order.uid.slice(0, 10)}…</code>
                              {order.externalTransactionId && (
                                <> · TX <code>{order.externalTransactionId}</code></>
                              )}
                            </div>
                          </td>
                          <td>
                            {order.country ?? "CM"} · <code>{order.channel ?? order.provider}</code>
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            <strong>
                              {order.amount.toLocaleString("fr-FR")} {order.currency}
                            </strong>
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            {order.displayCurrency && order.displayAmount !== null
                              ? formatFiatAmount(order.displayAmount, order.displayCurrency, pricing)
                              : "—"}
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            <div className={styles.hint}>Frais : {order.feeAmount.toLocaleString("fr-FR")}</div>
                            <div>Net : {order.netAmount.toLocaleString("fr-FR")}</div>
                          </td>
                          <td>
                            <span className={`${styles.status} ${styles[st.cls]}`}>{st.label}</span>
                            {order.failureReason && (
                              <div className={styles.fieldError} style={{ maxWidth: 160 }}>
                                {order.failureReason}
                              </div>
                            )}
                          </td>
                          <td>
                            {canReconcile ? (
                              <button
                                type="button"
                                className={`${styles.btn} ${styles.small}`}
                                disabled={reconcilingId === order.orderId}
                                onClick={() => void reconcileOrder(order)}
                              >
                                {reconcilingId === order.orderId ? "…" : "Revérifier"}
                              </button>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </AdminPanel>
        </>
      )}

      {/* Dialogue de confirmation avant bascule en LIVE */}
      {confirmLiveOpen && (
        <div className={styles.dialogBackdrop} role="dialog" aria-modal="true" aria-label="Confirmer le passage en LIVE">
          <div className={styles.dialog}>
            <h2>Activer BisoPay en mode LIVE ?</h2>
            <p>
              Les paiements de la boutique et des passes de saison utiliseront désormais ta clé{" "}
              <code>sk_live_…</code> et débiteront <strong>de l’argent réel</strong> aux joueurs.
            </p>
            <p className={styles.hint}>
              Assure-toi que ton entité et ton application BisoPay sont bien validées en Live (KYC approuvé) et que
              l’URL webhook <code>{webhookUrl}</code> est configurée.
            </p>
            <div className={styles.row}>
              <button type="button" className={styles.btn} onClick={() => setConfirmLiveOpen(false)}>
                Annuler
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.primary}`}
                disabled={busy}
                onClick={() => void submitBisoPayConfig("live")}
              >
                Confirmer le passage en LIVE
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
