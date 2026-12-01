/* ═══════════════ Commandes Économie, Multi-devises & Paiements BisoPay ═══════════════
   - Admin :
     · getEconomyPricingAdmin : lit taux Cauris/Nkap/devises + config BisoPay masquée
     · saveEconomyPricing : met à jour `runtime_config/economy_pricing` (public, sans secret)
     · saveBisoPayConfig : met à jour `server_secrets/bisopay` (chiffré AES-256-GCM) + miroir public
     · testBisoPayConnection : teste `GET /payment/methods` sur Sandbox ou Live
     · listPaymentOrdersAdmin : liste les paiements + KPI séparés Live / Sandbox
     · reconcilePaymentOrderAdmin : force `POST /payment/transaction/:id/verify`
   - Joueur :
     · getPaymentMethods : renvoie les pays, devises et moyens BisoPay disponibles (avec frais)
     · checkPaymentOrder : vérifie sa propre commande (et appelle `/verify` côté serveur si en cours)
   - Serveur / Webhook / Cron :
     · handleBisoPayWebhook : vérifie HMAC-SHA256 sur rawBody et livre de façon idempotente
     · reconcilePendingBisoPayOrdersImpl : rattrapage automatique des webhooks manqués */

import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import {
  ALL_PLAYER_COUNTRIES,
  BISOPAY_COUNTRIES,
  BISOPAY_SANDBOX_SCENARIOS,
  ECONOMY_PRICING_DOC,
  buildBisoPayTestMsisdn,
  findBisoPayCountry,
  findPlayerCountry,
  normalizeEconomyPricing,
  validateEconomyPricing,
  type BisoPayChannel,
  type BisoPayFeeBearer,
  type EconomyPricingConfig,
  type PaymentEnvironment,
} from "../../domain";
import { authDirectory } from "./authDirectory";
import { asObject, db, optionalString, requireAdmin, requireUid, requiredString, runIdempotent } from "./core";
import {
  BisoPayApiError,
  clearBisoPayMethodsCache,
  fetchBisoPayMethods,
  mapBisoPayStatus,
  normalizeBisoPayEnv,
  normalizeBisoPayIconUrl,
  toNumericAmount,
  verifyBisoPayTransaction,
  verifyBisoPayWebhookSignature,
  type BisoPayMethodItem,
  type BisoPayWebhookPayload,
} from "./payments/bisopay";
import { fulfillPaidOrderInTransaction } from "./payments/orderFulfillment";
import {
  BISOPAY_SECRETS_DOC,
  decryptSecret,
  encryptSecret,
  isAllowedInSandbox,
  normalizeBisoPayBaseUrl,
  normalizeBisoPayServerConfig,
  toBisoPayAdminView,
  validateBisoPaySecretKey,
  validateBisoPayWebhookSecret,
  type BisoPayServerConfig,
} from "./payments/secrets";

const ALLOWED_BISOPAY_CHANNELS = new Set<BisoPayChannel>([
  "MTN_MOMO",
  "ORANGE_MONEY",
  "MOOV_MONEY",
  "AIRTEL_MONEY",
  "WAVE",
  "CARD",
  "PAYPAL",
  "BANK_TRANSFER",
]);

export function isValidBisoPayChannel(value: string): value is BisoPayChannel {
  return ALLOWED_BISOPAY_CHANNELS.has(value as BisoPayChannel);
}

/** Lit la configuration publique `runtime_config/economy_pricing`. */
export async function loadEconomyPricing(): Promise<EconomyPricingConfig> {
  const snap = await db.doc(`runtime_config/${ECONOMY_PRICING_DOC}`).get();
  return normalizeEconomyPricing(snap.exists ? snap.data() : undefined);
}

/** Lit la configuration serveur privée `server_secrets/bisopay`. */
export async function loadBisoPayServerConfig(): Promise<BisoPayServerConfig> {
  const snap = await db.doc(BISOPAY_SECRETS_DOC).get();
  return normalizeBisoPayServerConfig(snap.exists ? snap.data() : undefined);
}

/** Construit le miroir public non sensible stocké dans `runtime_config/economy_pricing.payment`. */
export function buildPublicPaymentMirror(serverConfig: BisoPayServerConfig): EconomyPricingConfig["payment"] {
  const sandboxConfigured = Boolean(serverConfig.sandbox.secretKey?.ct);
  const liveConfigured = Boolean(serverConfig.live.secretKey?.ct);
  const bisopayConfigured = serverConfig.mode === "live" ? liveConfigured : sandboxConfigured;
  return {
    mode: serverConfig.mode,
    bisopayConfigured,
    sandboxConfigured,
    liveConfigured,
    feeBearer: serverConfig.feeBearer,
    restrictSandboxToAdmins: serverConfig.restrictSandboxToAdmins,
    allowSimulatedFallback: serverConfig.allowSimulatedFallback,
    defaultCountry: serverConfig.defaultCountry,
  };
}

/** Résout l'email d'un utilisateur connecté (jeton Auth ou répertoire Postgres). */
export async function resolveActorEmail(request: CallableRequest<unknown>): Promise<string | null> {
  const tokenEmail = typeof request.auth?.token.email === "string" ? request.auth.token.email : null;
  if (tokenEmail) return tokenEmail;
  const uid = request.auth?.uid;
  if (!uid) return null;
  try {
    return await authDirectory().emailOf(uid);
  } catch {
    return null;
  }
}

function publicWebhookUrl(): string {
  const base = process.env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
  if (base) return `${base}/webhooks/bisopay`;
  return "https://VOTRE_DOMAINE_API/webhooks/bisopay";
}

/* ═══════════════ COMMANDES ADMIN ═══════════════ */

export async function getEconomyPricingAdminHandler(request: CallableRequest<unknown>) {
  requireAdmin(request);
  const [pricing, serverConfig] = await Promise.all([
    loadEconomyPricing(),
    loadBisoPayServerConfig(),
  ]);
  const syncedPricing: EconomyPricingConfig = {
    ...pricing,
    payment: buildPublicPaymentMirror(serverConfig),
  };
  return {
    pricing: syncedPricing,
    bisopay: toBisoPayAdminView(serverConfig),
    webhookUrl: publicWebhookUrl(),
    countries: BISOPAY_COUNTRIES,
    sandboxScenarios: BISOPAY_SANDBOX_SCENARIOS,
  };
}

export async function saveEconomyPricingHandler(request: CallableRequest<unknown>) {
  const uid = requireAdmin(request);
  const data = asObject(request.data);
  const err = validateEconomyPricing(data.pricing);
  if (err) throw new HttpsError("invalid-argument", `INVALID_ECONOMY_PRICING:${err}`);

  return runIdempotent(uid, "saveEconomyPricing", data.idempotencyKey, async (transaction, now) => {
    const serverSnap = await transaction.get(db.doc(BISOPAY_SECRETS_DOC));
    const serverConfig = normalizeBisoPayServerConfig(serverSnap.exists ? serverSnap.data() : undefined);
    const normalized = normalizeEconomyPricing(data.pricing);
    const merged: EconomyPricingConfig = {
      ...normalized,
      payment: buildPublicPaymentMirror(serverConfig),
    };
    transaction.set(
      db.doc(`runtime_config/${ECONOMY_PRICING_DOC}`),
      { ...merged, updatedAt: now, updatedBy: uid },
      { merge: false },
    );
    transaction.create(db.collection("admin_audit").doc(), {
      uid,
      action: "save_economy_pricing",
      caurisBasis: merged.caurisBasis,
      nkapPerBasis: merged.nkapPerBasis,
      pivotXafPerBasis: merged.pivotXafPerBasis,
      enabledCurrencies: merged.currencies.filter((c) => c.enabled).map((c) => c.code),
      createdAt: now,
    });
    return { pricing: merged };
  });
}

export async function saveBisoPayConfigHandler(request: CallableRequest<unknown>) {
  const uid = requireAdmin(request);
  const data = asObject(request.data);
  const raw = asObject(data.config);

  const requestedMode: PaymentEnvironment = raw.mode === "live" ? "live" : "sandbox";
  const feeBearer: BisoPayFeeBearer =
    raw.feeBearer === "CUSTOMER" || raw.feeBearer === "APP_DEFAULT" ? raw.feeBearer : "MERCHANT";
  const restrictSandboxToAdmins = raw.restrictSandboxToAdmins !== false;
  const allowSimulatedFallback = raw.allowSimulatedFallback === true;
  const baseUrl = normalizeBisoPayBaseUrl(raw.baseUrl);
  const rawDefaultCountry = typeof raw.defaultCountry === "string" ? raw.defaultCountry.trim().toUpperCase() : "CM";
  const defaultCountry = findBisoPayCountry(rawDefaultCountry)?.code ?? "CM";

  const sandboxTesterEmails = Array.isArray(raw.sandboxTesterEmails)
    ? [...new Set(
        raw.sandboxTesterEmails
          .filter((e): e is string => typeof e === "string")
          .map((e) => e.trim().toLowerCase())
          .filter((e) => e.includes("@") && e.length <= 160),
      )].slice(0, 100)
    : [];

  const sandboxInput = raw.sandbox && typeof raw.sandbox === "object" && !Array.isArray(raw.sandbox)
    ? (raw.sandbox as Record<string, unknown>)
    : {};
  const liveInput = raw.live && typeof raw.live === "object" && !Array.isArray(raw.live)
    ? (raw.live as Record<string, unknown>)
    : {};

  const newSandboxSk = typeof sandboxInput.secretKey === "string" ? sandboxInput.secretKey.trim() : "";
  const newSandboxWs = typeof sandboxInput.webhookSecret === "string" ? sandboxInput.webhookSecret.trim() : "";
  const clearSandboxSk = sandboxInput.clearSecretKey === true;
  const clearSandboxWs = sandboxInput.clearWebhookSecret === true;

  const newLiveSk = typeof liveInput.secretKey === "string" ? liveInput.secretKey.trim() : "";
  const newLiveWs = typeof liveInput.webhookSecret === "string" ? liveInput.webhookSecret.trim() : "";
  const clearLiveSk = liveInput.clearSecretKey === true;
  const clearLiveWs = liveInput.clearWebhookSecret === true;

  if (newSandboxSk) {
    const err = validateBisoPaySecretKey("sandbox", newSandboxSk);
    if (err) throw new HttpsError("invalid-argument", `INVALID_BISOPAY_KEY:${err}`);
  }
  if (newLiveSk) {
    const err = validateBisoPaySecretKey("live", newLiveSk);
    if (err) throw new HttpsError("invalid-argument", `INVALID_BISOPAY_KEY:${err}`);
  }
  if (newSandboxWs) {
    const err = validateBisoPayWebhookSecret(newSandboxWs);
    if (err) throw new HttpsError("invalid-argument", `INVALID_BISOPAY_WEBHOOK:${err}`);
  }
  if (newLiveWs) {
    const err = validateBisoPayWebhookSecret(newLiveWs);
    if (err) throw new HttpsError("invalid-argument", `INVALID_BISOPAY_WEBHOOK:${err}`);
  }

  const result = await runIdempotent(uid, "saveBisoPayConfig", data.idempotencyKey, async (transaction, now) => {
    const [existingSnap, pricingSnap] = await Promise.all([
      transaction.get(db.doc(BISOPAY_SECRETS_DOC)),
      transaction.get(db.doc(`runtime_config/${ECONOMY_PRICING_DOC}`)),
    ]);
    const current = normalizeBisoPayServerConfig(existingSnap.exists ? existingSnap.data() : undefined);

    const nextSandboxSk = clearSandboxSk
      ? null
      : newSandboxSk
        ? encryptSecret(newSandboxSk, now)
        : (current.sandbox.secretKey ?? null);
    const nextSandboxWs = clearSandboxWs
      ? null
      : newSandboxWs
        ? encryptSecret(newSandboxWs, now)
        : (current.sandbox.webhookSecret ?? null);

    const nextLiveSk = clearLiveSk
      ? null
      : newLiveSk
        ? encryptSecret(newLiveSk, now)
        : (current.live.secretKey ?? null);
    const nextLiveWs = clearLiveWs
      ? null
      : newLiveWs
        ? encryptSecret(newLiveWs, now)
        : (current.live.webhookSecret ?? null);

    // Garde-fou : impossible de basculer en Live sans clé sk_live_ + secret webhook Live.
    if (requestedMode === "live") {
      if (!nextLiveSk?.ct) {
        throw new HttpsError("failed-precondition", "BISOPAY_LIVE_KEY_REQUIRED");
      }
      if (!nextLiveWs?.ct) {
        throw new HttpsError("failed-precondition", "BISOPAY_LIVE_WEBHOOK_REQUIRED");
      }
    }

    const nextServerConfig: BisoPayServerConfig = {
      mode: requestedMode,
      baseUrl,
      feeBearer,
      restrictSandboxToAdmins,
      sandboxTesterEmails,
      allowSimulatedFallback,
      defaultCountry,
      sandbox: {
        secretKey: nextSandboxSk,
        webhookSecret: nextSandboxWs,
      },
      live: {
        secretKey: nextLiveSk,
        webhookSecret: nextLiveWs,
      },
      updatedAt: now,
      updatedBy: uid,
    };

    const currentPricing = normalizeEconomyPricing(pricingSnap.exists ? pricingSnap.data() : undefined);
    const nextPricing: EconomyPricingConfig = {
      ...currentPricing,
      payment: buildPublicPaymentMirror(nextServerConfig),
    };

    transaction.set(db.doc(BISOPAY_SECRETS_DOC), nextServerConfig, { merge: false });
    transaction.set(
      db.doc(`runtime_config/${ECONOMY_PRICING_DOC}`),
      { ...nextPricing, updatedAt: now, updatedBy: uid },
      { merge: false },
    );
    transaction.create(db.collection("admin_audit").doc(), {
      uid,
      action: "save_bisopay_config",
      mode: requestedMode,
      previousMode: current.mode,
      feeBearer,
      restrictSandboxToAdmins,
      sandboxTesterCount: sandboxTesterEmails.length,
      sandboxKeyChanged: Boolean(newSandboxSk || clearSandboxSk),
      sandboxWebhookChanged: Boolean(newSandboxWs || clearSandboxWs),
      liveKeyChanged: Boolean(newLiveSk || clearLiveSk),
      liveWebhookChanged: Boolean(newLiveWs || clearLiveWs),
      createdAt: now,
    });

    return {
      bisopay: toBisoPayAdminView(nextServerConfig),
      pricing: nextPricing,
    };
  });

  clearBisoPayMethodsCache();
  return result;
}

export async function testBisoPayConnectionHandler(request: CallableRequest<unknown>) {
  requireAdmin(request);
  const data = asObject(request.data);
  const targetEnv: PaymentEnvironment = data.environment === "live" ? "live" : "sandbox";
  const country = optionalString(data, "country", 4)?.toUpperCase() ?? "CM";
  const config = await loadBisoPayServerConfig();
  const block = targetEnv === "live" ? config.live : config.sandbox;
  const secretKey = decryptSecret(block.secretKey);
  if (!secretKey) {
    throw new HttpsError(
      "failed-precondition",
      targetEnv === "live" ? "BISOPAY_LIVE_KEY_REQUIRED" : "BISOPAY_SANDBOX_KEY_REQUIRED",
    );
  }
  const started = Date.now();
  try {
    const result = await fetchBisoPayMethods({
      baseUrl: config.baseUrl,
      secretKey,
      country,
      operation: "deposit",
      amount: 1_000,
      bypassCache: true,
    });
    const latencyMs = Date.now() - started;
    const countryEntry = result.countries?.[0];
    const methods = (countryEntry?.methods ?? []).filter((m) => m.operations?.deposit?.available !== false);
    return {
      ok: true,
      requestedEnvironment: targetEnv,
      reportedEnvironment: result.environment,
      latencyMs,
      country: countryEntry?.country ?? country,
      currency: countryEntry?.currency ?? "XAF",
      methodsCount: methods.length,
      channels: methods.map((m) => m.channel),
    };
  } catch (cause) {
    const latencyMs = Date.now() - started;
    const message = cause instanceof BisoPayApiError
      ? `HTTP ${cause.statusCode} — ${cause.message}`
      : cause instanceof Error
        ? cause.message
        : "Erreur réseau vers BisoPay";
    return {
      ok: false,
      requestedEnvironment: targetEnv,
      reportedEnvironment: null,
      latencyMs,
      error: message,
    };
  }
}

export async function listPaymentOrdersAdminHandler(request: CallableRequest<unknown>) {
  requireAdmin(request);
  const data = asObject(request.data);
  const envFilter = optionalString(data, "environment", 16) ?? "all";
  const statusFilter = optionalString(data, "status", 24) ?? "all";
  const rawLimit = typeof data.limit === "number" ? Math.floor(data.limit) : 60;
  const maxItems = Math.max(1, Math.min(200, rawLimit));

  const snap = await db.collection("orders").orderBy("createdAt", "desc").limit(200).get();
  const kpis = {
    live: { count: 0, paidCount: 0, volumeXaf: 0, feesXaf: 0, netXaf: 0 },
    sandbox: { count: 0, paidCount: 0, volumeXaf: 0, feesXaf: 0, netXaf: 0 },
  };

  const rows: Array<Record<string, unknown>> = [];
  for (const docSnap of snap.docs) {
    const d = docSnap.data() ?? {};
    const env: PaymentEnvironment = d.environment === "live"
      ? "live"
      : d.environment === "sandbox"
        ? "sandbox"
        : d.provider === "simulated"
          ? "sandbox"
          : "sandbox";
    const status = String(d.status ?? "pending");
    const amountXaf = Number(d.amountXaf ?? d.amount ?? 0);
    const feeAmount = Number(d.feeAmount ?? 0);
    const netAmount = Number(d.netAmount ?? (status === "paid" ? Math.max(0, amountXaf - feeAmount) : 0));

    const bucket = env === "live" ? kpis.live : kpis.sandbox;
    bucket.count += 1;
    if (status === "paid") {
      bucket.paidCount += 1;
      bucket.volumeXaf += amountXaf;
      bucket.feesXaf += feeAmount;
      bucket.netXaf += netAmount;
    }

    if (envFilter !== "all" && env !== envFilter) continue;
    if (statusFilter !== "all" && status !== statusFilter) continue;
    if (rows.length >= maxItems) continue;

    rows.push({
      orderId: docSnap.id,
      uid: String(d.uid ?? ""),
      offerId: String(d.offerId ?? ""),
      offerTitle: String(d.offerTitle ?? d.offerId ?? ""),
      kind: String(d.kind ?? "offer"),
      environment: env,
      provider: String(d.provider ?? "simulated"),
      channel: d.channel ? String(d.channel) : null,
      country: d.country ? String(d.country) : null,
      currency: String(d.currency ?? "XAF"),
      amount: Number(d.amount ?? amountXaf),
      amountXaf,
      displayAmount: d.displayAmount !== undefined ? Number(d.displayAmount) : null,
      displayCurrency: d.displayCurrency ? String(d.displayCurrency) : null,
      feeAmount,
      customerFeeAmount: Number(d.customerFeeAmount ?? 0),
      netAmount,
      status,
      externalTransactionId: d.externalTransactionId ? String(d.externalTransactionId) : null,
      failureReason: d.failureReason ? String(d.failureReason) : null,
      createdAt: Number(d.createdAt ?? 0),
      paidAt: d.paidAt ? Number(d.paidAt) : null,
    });
  }

  return { orders: rows, kpis };
}

/** Vérifie le statut d'une commande BisoPay auprès de BisoPay et applique la livraison si payée. */
export async function reconcileOrderWithBisoPay(
  orderId: string,
  source: "bisopay_verify" | "bisopay_admin_reconcile" | "bisopay_cron",
): Promise<{
  orderId: string;
  status: string;
  changed: boolean;
  failureReason?: string | null;
  fulfillment?: Awaited<ReturnType<typeof fulfillPaidOrderInTransaction>>;
}> {
  const [orderSnap, config] = await Promise.all([
    db.doc(`orders/${orderId}`).get(),
    loadBisoPayServerConfig(),
  ]);
  if (!orderSnap.exists) throw new HttpsError("not-found", "ORDER_NOT_FOUND");
  const currentStatus = String(orderSnap.get("status") ?? "pending");
  if (currentStatus === "paid" || currentStatus === "refunded") {
    return { orderId, status: currentStatus, changed: false };
  }
  const txId = typeof orderSnap.get("externalTransactionId") === "string" ? String(orderSnap.get("externalTransactionId")) : null;
  if (!txId) {
    return { orderId, status: currentStatus, changed: false };
  }
  const orderEnv: PaymentEnvironment = orderSnap.get("environment") === "live" ? "live" : "sandbox";
  const secretKey = decryptSecret((orderEnv === "live" ? config.live : config.sandbox).secretKey);
  if (!secretKey) {
    throw new HttpsError("failed-precondition", "BISOPAY_NOT_CONFIGURED");
  }

  const tx = await verifyBisoPayTransaction({
    baseUrl: config.baseUrl,
    secretKey,
    transactionId: txId,
  });
  const mapped = mapBisoPayStatus(tx.status);
  if (tx.environment && normalizeBisoPayEnv(tx.environment) !== orderEnv) {
    throw new HttpsError("failed-precondition", "BISOPAY_ENVIRONMENT_MISMATCH");
  }

  if (mapped === "paid") {
    const fulfillment = await db.runTransaction(async (transaction) =>
      fulfillPaidOrderInTransaction(transaction, orderId, Date.now(), {
        source,
        externalTransactionId: tx.id ?? txId,
        feeAmount: toNumericAmount(tx.fee_amount),
        customerFeeAmount: toNumericAmount(tx.customer_fee_amount),
        merchantFeeAmount: toNumericAmount(tx.merchant_fee_amount),
        merchantFeeMode: tx.merchant_fee_mode,
        netAmount: toNumericAmount(tx.net_amount),
      }),
    );
    return { orderId, status: "paid", changed: !fulfillment.duplicate, fulfillment };
  }

  if (mapped !== currentStatus && ["refused", "expired", "processing", "awaiting_validation"].includes(mapped)) {
    const now = Date.now();
    await db.runTransaction(async (transaction) => {
      const ref = db.doc(`orders/${orderId}`);
      const intentRef = db.doc(`payment_intents/${orderId}`);
      const [fresh, intent] = await Promise.all([transaction.get(ref), transaction.get(intentRef)]);
      if (!fresh.exists || fresh.get("status") === "paid" || fresh.get("status") === "refunded") return;
      transaction.update(ref, {
        status: mapped,
        ...(tx.failure_reason ? { failureReason: tx.failure_reason } : {}),
        updatedAt: now,
      });
      if (intent.exists) {
        transaction.update(intentRef, { status: mapped, updatedAt: now });
      }
    });
    return { orderId, status: mapped, changed: true, failureReason: tx.failure_reason ?? null };
  }

  return { orderId, status: currentStatus, changed: false, failureReason: tx.failure_reason ?? null };
}

export async function reconcilePaymentOrderAdminHandler(request: CallableRequest<unknown>) {
  const uid = requireAdmin(request);
  const data = asObject(request.data);
  const orderId = requiredString(data, "orderId", 96);
  const res = await reconcileOrderWithBisoPay(orderId, "bisopay_admin_reconcile");
  await db.collection("admin_audit").doc().set({
    uid,
    action: "reconcile_payment_order",
    orderId,
    status: res.status,
    changed: res.changed,
    createdAt: Date.now(),
  });
  return res;
}

/* ═══════════════ COMMANDES JOUEUR ═══════════════ */

function fallbackMethodsForCountry(
  settlementCountry: string,
  isInternational: boolean,
  baseUrl: string,
): BisoPayMethodItem[] {
  const country = findBisoPayCountry(settlementCountry);
  const mobile: BisoPayMethodItem[] = isInternational
    ? []
    : (country?.mobileMoneyChannels ?? []).map((channel) => ({
        channel,
        label:
          channel === "MTN_MOMO"
            ? "MTN Mobile Money"
            : channel === "ORANGE_MONEY"
              ? "Orange Money"
              : channel === "WAVE"
                ? "Wave"
                : channel === "MOOV_MONEY"
                  ? "Moov Money"
                  : "Airtel Money",
        icon_url: normalizeBisoPayIconUrl(null, baseUrl, channel),
        operations: { deposit: { available: true, min_amount: 100, max_amount: 2_000_000 } },
      }));
  return [
    ...mobile,
    {
      channel: "CARD",
      label: "Carte bancaire (Visa / Mastercard)",
      icon_url: normalizeBisoPayIconUrl(null, baseUrl, "CARD"),
      operations: { deposit: { available: true, min_amount: 500, max_amount: 5_000_000 } },
    },
    {
      channel: "PAYPAL",
      label: "PayPal",
      icon_url: normalizeBisoPayIconUrl(null, baseUrl, "PAYPAL"),
      operations: { deposit: { available: true, min_amount: 1_000, max_amount: 5_000_000 } },
    },
  ];
}

export async function getPaymentMethodsHandler(request: CallableRequest<unknown>) {
  requireUid(request);
  const data = asObject(request.data);
  const requestedCountry = (optionalString(data, "country", 8) ?? "CM").toUpperCase();
  const amount = typeof data.amount === "number" && Number.isFinite(data.amount) && data.amount > 0
    ? Math.round(data.amount)
    : 1_000;

  const [pricing, serverConfig, actorEmail] = await Promise.all([
    loadEconomyPricing(),
    loadBisoPayServerConfig(),
    resolveActorEmail(request),
  ]);
  const isAdmin = request.auth?.token.admin === true;
  const playerCountry = findPlayerCountry(requestedCountry);
  const isInternational = playerCountry.zone === "INTERNATIONAL";
  const settlementCountry = playerCountry.settlementCountry;
  const activeBlock = serverConfig.mode === "live" ? serverConfig.live : serverConfig.sandbox;
  const secretKey = decryptSecret(activeBlock.secretKey);
  const sandboxAllowed = serverConfig.mode === "live" || isAllowedInSandbox(serverConfig, { admin: isAdmin, email: actorEmail });

  let methods: BisoPayMethodItem[] = [];
  let testNumbers: Array<{ channel: string; scenario: string; msisdn: string; outcome: string }> = [];
  let liveFromApi = false;
  let apiError: string | null = null;

  if (secretKey) {
    try {
      const apiRes = await fetchBisoPayMethods({
        baseUrl: serverConfig.baseUrl,
        secretKey,
        country: settlementCountry,
        operation: "deposit",
        amount,
      });
      const entry = apiRes.countries?.find((c) => c.country.toUpperCase() === settlementCountry) ?? apiRes.countries?.[0];
      const rawMethods = (entry?.methods ?? []).filter((m) => m.operations?.deposit?.available !== false);
      // Pour les pays hors CEMAC/UEMOA, on ne propose que Carte / PayPal / Virement.
      methods = isInternational
        ? rawMethods.filter((m) => m.channel === "CARD" || m.channel === "PAYPAL" || m.channel === "BANK_TRANSFER")
        : rawMethods;
      liveFromApi = true;

      if (serverConfig.mode === "sandbox") {
        testNumbers = (apiRes.test_numbers ?? [])
          .filter((t) => !t.country || t.country.toUpperCase() === settlementCountry)
          .map((t) => ({
            channel: String(t.channel ?? "").toUpperCase(),
            scenario: String(t.scenario ?? "").toUpperCase(),
            msisdn: String(t.msisdn ?? ""),
            outcome: String(t.outcome ?? ""),
          }))
          .filter((t) => t.channel && t.msisdn);
      }
    } catch (cause) {
      apiError = cause instanceof Error ? cause.message : "BISOPAY_UNREACHABLE";
      methods = fallbackMethodsForCountry(settlementCountry, isInternational, serverConfig.baseUrl);
    }
  } else {
    methods = fallbackMethodsForCountry(settlementCountry, isInternational, serverConfig.baseUrl);
  }

  // En Sandbox, garantit les 6 scénarios de test pour chaque canal Mobile Money disponible.
  if (serverConfig.mode === "sandbox" && !isInternational) {
    const existingKeys = new Set(testNumbers.map((t) => `${t.channel}:${t.scenario}`));
    for (const m of methods) {
      if (["MTN_MOMO", "ORANGE_MONEY", "MOOV_MONEY", "AIRTEL_MONEY", "WAVE"].includes(m.channel)) {
        for (const sc of BISOPAY_SANDBOX_SCENARIOS) {
          const key = `${m.channel}:${sc.scenario}`;
          if (existingKeys.has(key)) continue;
          const msisdn = buildBisoPayTestMsisdn(settlementCountry, m.channel, sc.suffix);
          if (msisdn) {
            existingKeys.add(key);
            testNumbers.push({ channel: m.channel, scenario: sc.scenario, msisdn, outcome: sc.outcome });
          }
        }
      }
    }
  }

  return {
    mode: serverConfig.mode,
    bisopayConfigured: Boolean(secretKey),
    sandboxAllowed,
    accountEmail: actorEmail ?? null,
    isAdmin,
    allowSimulatedFallback: serverConfig.allowSimulatedFallback,
    feeBearer: serverConfig.feeBearer,
    country: playerCountry,
    settlementCountry,
    settlementCurrency: playerCountry.settlementCurrency,
    liveFromApi,
    apiError,
    methods,
    testNumbers: serverConfig.mode === "sandbox" ? testNumbers : [],
    countries: ALL_PLAYER_COUNTRIES,
    enabledCurrencies: pricing.currencies.filter((c) => c.enabled),
  };
}

export async function checkPaymentOrderHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const orderId = requiredString(data, "orderId", 96);
  const forceVerify = data.forceVerify === true;

  const orderSnap = await db.doc(`orders/${orderId}`).get();
  if (!orderSnap.exists || orderSnap.get("uid") !== uid) {
    throw new HttpsError("not-found", "ORDER_NOT_FOUND");
  }

  let status = String(orderSnap.get("status") ?? "pending");
  let failureReason = typeof orderSnap.get("failureReason") === "string" ? String(orderSnap.get("failureReason")) : null;
  let fulfillment: Awaited<ReturnType<typeof fulfillPaidOrderInTransaction>> | undefined;

  if (
    orderSnap.get("provider") === "bisopay" &&
    ["pending", "processing", "awaiting_validation"].includes(status) &&
    (forceVerify || Date.now() - Number(orderSnap.get("updatedAt") ?? 0) >= 3_500)
  ) {
    try {
      const reconciled = await reconcileOrderWithBisoPay(orderId, "bisopay_verify");
      status = reconciled.status;
      failureReason = reconciled.failureReason ?? failureReason;
      fulfillment = reconciled.fulfillment;
    } catch (error) {
      console.error("checkPaymentOrder reconcile error", orderId, error);
    }
  }

  // IMPORTANT : ne jamais renvoyer `rewards` avant `status === "paid"` (anti-reroll).
  return {
    orderId,
    status,
    environment: String(orderSnap.get("environment") ?? "sandbox"),
    provider: String(orderSnap.get("provider") ?? "bisopay"),
    channel: orderSnap.get("channel") ? String(orderSnap.get("channel")) : null,
    amount: Number(orderSnap.get("amount") ?? orderSnap.get("amountXaf") ?? 0),
    currency: String(orderSnap.get("currency") ?? "XAF"),
    displayAmount: orderSnap.get("displayAmount") !== undefined ? Number(orderSnap.get("displayAmount")) : null,
    displayCurrency: orderSnap.get("displayCurrency") ? String(orderSnap.get("displayCurrency")) : null,
    checkoutUrl: orderSnap.get("checkoutUrl") ? String(orderSnap.get("checkoutUrl")) : null,
    bankTransferRef: orderSnap.get("bankTransferRef") ? String(orderSnap.get("bankTransferRef")) : null,
    failureReason,
    ...(status === "paid" && fulfillment
      ? {
          rewards: fulfillment.rewards,
          storedPack: fulfillment.storedPack,
          economy: fulfillment.economy,
          inventory: fulfillment.inventory,
        }
      : {}),
  };
}

/* ═══════════════ WEBHOOK BISOPAY (POST /webhooks/bisopay) ═══════════════ */

export async function handleBisoPayWebhook(
  rawBody: Buffer | string,
  headers: {
    signature?: string;
    event?: string;
    environment?: string;
  },
): Promise<{ status: number; body: Record<string, unknown> }> {
  const config = await loadBisoPayServerConfig();
  const headerEnv = headers.environment ? normalizeBisoPayEnv(headers.environment) : null;

  const sandboxSecret = decryptSecret(config.sandbox.webhookSecret);
  const liveSecret = decryptSecret(config.live.webhookSecret);

  let verifiedEnv: PaymentEnvironment | null = null;
  if (headerEnv === "live") {
    if (verifyBisoPayWebhookSignature(rawBody, headers.signature, liveSecret)) verifiedEnv = "live";
  } else if (headerEnv === "sandbox") {
    if (verifyBisoPayWebhookSignature(rawBody, headers.signature, sandboxSecret)) verifiedEnv = "sandbox";
  } else {
    if (verifyBisoPayWebhookSignature(rawBody, headers.signature, liveSecret)) verifiedEnv = "live";
    else if (verifyBisoPayWebhookSignature(rawBody, headers.signature, sandboxSecret)) verifiedEnv = "sandbox";
  }

  if (!verifiedEnv) {
    return { status: 401, body: { ok: false, error: "INVALID_SIGNATURE" } };
  }

  let payload: BisoPayWebhookPayload;
  try {
    const text = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : rawBody;
    payload = JSON.parse(text) as BisoPayWebhookPayload;
  } catch {
    return { status: 400, body: { ok: false, error: "INVALID_JSON" } };
  }

  const eventId = typeof payload.id === "string" && payload.id.trim()
    ? payload.id.trim()
    : `evt_${payload.data?.transaction_id ?? Date.now()}_${payload.event ?? "unknown"}`;
  const eventType = String(headers.event ?? payload.event ?? "").trim();
  const payloadEnv = payload.environment ? normalizeBisoPayEnv(payload.environment) : verifiedEnv;
  if (payloadEnv !== verifiedEnv) {
    return { status: 400, body: { ok: false, error: "ENVIRONMENT_MISMATCH" } };
  }

  if (eventType !== "payment.success" && eventType !== "payment.failed") {
    return { status: 200, body: { ok: true, ignored: true, event: eventType } };
  }

  const txId = String(payload.data?.transaction_id ?? "").trim();
  let orderId = typeof payload.data?.external_order_id === "string" ? payload.data.external_order_id.trim() : "";

  if (!orderId && txId) {
    const found = await db.collection("orders").where("externalTransactionId", "==", txId).limit(1).get();
    if (!found.empty) orderId = found.docs[0].id;
  }

  if (!orderId) {
    return { status: 200, body: { ok: true, ignored: true, reason: "ORDER_NOT_FOUND" } };
  }

  const now = Date.now();
  const outcome = await db.runTransaction(async (transaction) => {
    const eventRef = db.doc(`bisopay_webhook_events/${eventId}`);
    const orderRef = db.doc(`orders/${orderId}`);
    const intentRef = db.doc(`payment_intents/${orderId}`);
    const [eventSnap, orderSnap, intentSnap] = await Promise.all([
      transaction.get(eventRef),
      transaction.get(orderRef),
      transaction.get(intentRef),
    ]);
    if (eventSnap.exists) {
      return { ok: true, duplicate: true, orderId };
    }
    if (!orderSnap.exists) {
      return { ok: true, ignored: true, reason: "ORDER_NOT_FOUND", orderId };
    }
    const orderEnv: PaymentEnvironment = orderSnap.get("environment") === "live" ? "live" : "sandbox";
    if (orderEnv !== verifiedEnv) {
      throw new HttpsError("permission-denied", "WEBHOOK_ENVIRONMENT_MISMATCH");
    }

    if (eventType === "payment.success") {
      const fulfilled = await fulfillPaidOrderInTransaction(
        transaction,
        orderId,
        now,
        {
          source: "bisopay_webhook",
          externalTransactionId: txId || undefined,
          feeAmount: toNumericAmount(payload.data?.platform_fee_amount),
          customerFeeAmount: toNumericAmount(payload.data?.customer_fee_amount),
          merchantFeeAmount: toNumericAmount(payload.data?.merchant_fee_amount),
          merchantFeeMode: payload.data?.merchant_fee_mode,
          netAmount: toNumericAmount(payload.data?.net_amount),
          receiptId: eventId,
        },
        { orderSnap, intentSnap },
      );
      transaction.create(eventRef, {
        eventId,
        eventType,
        orderId,
        transactionId: txId || null,
        environment: verifiedEnv,
        processedAt: now,
      });
      return { ok: true, orderId, status: fulfilled.status, duplicate: Boolean(fulfilled.duplicate) };
    }

    // payment.failed
    const currentStatus = String(orderSnap.get("status") ?? "pending");
    if (currentStatus !== "paid" && currentStatus !== "refunded") {
      const mapped = mapBisoPayStatus(payload.data?.status ?? "failed");
      const finalStatus = mapped === "expired" ? "expired" : "refused";
      transaction.update(orderRef, {
        status: finalStatus,
        failureReason: payload.data?.failure_reason ?? "PAYMENT_FAILED",
        updatedAt: now,
      });
      if (intentSnap.exists) {
        transaction.update(intentRef, { status: finalStatus, updatedAt: now });
      }
    }
    transaction.create(eventRef, {
      eventId,
      eventType,
      orderId,
      transactionId: txId || null,
      environment: verifiedEnv,
      processedAt: now,
    });
    return { ok: true, orderId, status: "refused" };
  });

  return { status: 200, body: outcome };
}

/* ═══════════════ JOB DE RÉCONCILIATION AUTOMATIQUE ═══════════════ */

export async function reconcilePendingBisoPayOrdersImpl() {
  const now = Date.now();
  const minAgeMs = 60_000;
  const maxAgeMs = 48 * 60 * 60 * 1_000;

  const snap = await db
    .collection("orders")
    .where("provider", "==", "bisopay")
    .where("status", "==", "processing")
    .limit(25)
    .get();

  for (const docSnap of snap.docs) {
    const createdAt = Number(docSnap.get("createdAt") ?? 0);
    const age = now - createdAt;
    if (age < minAgeMs) continue;
    if (age > maxAgeMs) {
      await db.doc(`orders/${docSnap.id}`).set({ status: "expired", updatedAt: now }, { merge: true });
      await db.doc(`payment_intents/${docSnap.id}`).set({ status: "expired", updatedAt: now }, { merge: true });
      continue;
    }
    try {
      await reconcileOrderWithBisoPay(docSnap.id, "bisopay_cron");
    } catch (error) {
      console.error(`reconcilePendingBisoPayOrdersImpl failed for ${docSnap.id}`, error);
    }
  }
}
