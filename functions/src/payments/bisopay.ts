/* ═══════════════ Client REST & vérification webhook BisoPay ═══════════════
   Référence : https://bisopay.bisoft-solutions.com/documentation
   URL de base : https://bisopay-back.bisoft-solutions.com
   Auth serveur-à-serveur : Authorization: Bearer sk_test_... | sk_live_...
   Signature webhook : HMAC_SHA256(webhookSecret, `${t}.${rawBody}`) == v1 */

import { createHmac, timingSafeEqual } from "node:crypto";
import type { BisoPayChannel, BisoPayFeeBearer, BisoPaySettlementCurrency, PaymentEnvironment } from "../../../domain";

export type InternalPaymentStatus =
  | "pending"
  | "processing"
  | "awaiting_validation"
  | "paid"
  | "refused"
  | "expired"
  | "refunded";

export interface BisoPayMethodPricingExample {
  amount: number;
  fees: number;
  customer_fee: number;
  merchant_fee_gain: number;
  customer_pays: number;
  merchant_receives: number;
}

export interface BisoPayDepositOp {
  available: boolean;
  min_amount: number;
  max_amount: number;
  otp_required?: boolean;
  customer_instructions?: string | null;
  pricing?: {
    fee_bearer?: "CUSTOMER" | "MERCHANT";
    fee_percent?: number;
    fixed_fee?: number;
    min_fee?: number;
    example?: BisoPayMethodPricingExample;
  };
}

export interface BisoPayMethodItem {
  channel: BisoPayChannel;
  label: string;
  icon_url?: string | null;
  operations?: {
    deposit?: BisoPayDepositOp;
  };
}

export interface BisoPayCountryMethods {
  country: string;
  name: string;
  currency: BisoPaySettlementCurrency;
  dial_code?: string;
  methods: BisoPayMethodItem[];
}

export interface BisoPayTestNumber {
  country: string;
  channel: string;
  scenario: string;
  msisdn: string;
  outcome: string;
}

export interface BisoPayMethodsResult {
  environment: "SANDBOX" | "LIVE";
  countries: BisoPayCountryMethods[];
  test_numbers?: BisoPayTestNumber[];
}

export interface BisoPayDepositRequest {
  channel: BisoPayChannel;
  amount: number;
  msisdn?: string;
  country: string;
  currency?: BisoPaySettlementCurrency;
  external_order_id: string;
  customer_name?: string;
  customer_email?: string;
  description?: string;
  return_url?: string;
  fee_bearer?: Exclude<BisoPayFeeBearer, "APP_DEFAULT">;
}

export interface BisoPayDepositResponse {
  transactionId: string;
  status: string;
  channel: string;
  country: string;
  currency: string;
  amount: number;
  fee?: number | string;
  customerFee?: number | string;
  merchantFee?: number | string;
  merchantFeeMode?: string;
  totalCharged?: number | string;
  netCredited?: number | string;
  checkoutUrl?: string | null;
  bankTransferRef?: string | null;
  failureReason?: string | null;
}

export interface BisoPayTransactionDetails {
  id: string;
  external_order_id?: string | null;
  type?: string;
  channel?: string;
  country?: string;
  currency?: string;
  environment?: "SANDBOX" | "LIVE";
  status: number | string;
  amount?: number | string;
  fee_amount?: number | string;
  fee_bearer?: string;
  customer_fee_amount?: number | string;
  merchant_fee_amount?: number | string;
  merchant_fee_mode?: string;
  net_amount?: number | string;
  failure_reason?: string | null;
  created_at?: string;
  completed_at?: string | null;
}

export interface BisoPayWebhookPayload {
  id: string;
  event: "payment.success" | "payment.failed" | "payout.success" | "payout.failed" | string;
  environment?: "SANDBOX" | "LIVE";
  livemode?: boolean;
  created_at?: string;
  data: {
    transaction_id: string;
    external_order_id?: string | null;
    merchant_id?: number;
    app_id?: number;
    type?: string;
    channel?: string;
    country?: string;
    currency?: string;
    gross_amount?: number | string;
    platform_fee_amount?: number | string;
    customer_fee_amount?: number | string;
    merchant_fee_amount?: number | string;
    merchant_fee_mode?: string;
    net_amount?: number | string;
    status?: string | number;
    failure_reason?: string | null;
    customer_name?: string | null;
    msisdn?: string | null;
    created_at?: string;
    completed_at?: string | null;
  };
}

export class BisoPayApiError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "BisoPayApiError";
  }
}

/** Traduit les statuts numériques (API) ou textuels (webhook / deposit) BisoPay en statut interne Njambo. */
export function mapBisoPayStatus(raw: number | string | undefined | null): InternalPaymentStatus {
  if (typeof raw === "number") {
    switch (raw) {
      case 0: return "pending";
      case 1: return "processing";
      case 2: return "awaiting_validation";
      case 3: return "paid";
      case 4:
      case 5: return "refused";
      case 6: return "refunded";
      case 12: return "expired";
      default: return "processing";
    }
  }
  const s = String(raw ?? "").trim().toLowerCase();
  if (s === "3" || s === "success" || s === "paid" || s === "completed") return "paid";
  if (s === "0" || s === "pending") return "pending";
  if (s === "1" || s === "processing") return "processing";
  if (s === "2" || s === "awaiting_validation") return "awaiting_validation";
  if (s === "6" || s === "refunded") return "refunded";
  if (s === "12" || s === "expired") return "expired";
  if (s === "4" || s === "5" || s === "failed" || s === "declined" || s === "disputed" || s === "cancelled" || s === "refused") {
    return "refused";
  }
  return "processing";
}

export function normalizeBisoPayEnv(raw: unknown): PaymentEnvironment {
  return String(raw ?? "").trim().toUpperCase() === "LIVE" ? "live" : "sandbox";
}

export function toNumericAmount(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Normalise `icon_url` renvoyé par BisoPay (relative, localhost ou HTTP → URL HTTPS sur `baseUrl`). */
export function normalizeBisoPayIconUrl(rawIconUrl: unknown, baseUrl: string, channel: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const fallback = `${cleanBase}/assets/payment-methods/${channel.toLowerCase()}.svg`;
  if (typeof rawIconUrl !== "string" || !rawIconUrl.trim()) return fallback;
  const trimmed = rawIconUrl.trim();
  if (trimmed.startsWith("/")) return `${cleanBase}${trimmed}`;
  try {
    const parsed = new URL(trimmed);
    const baseParsed = new URL(cleanBase);
    const isLocalHost = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (isLocalHost || (parsed.hostname === baseParsed.hostname && parsed.protocol !== baseParsed.protocol)) {
      return `${baseParsed.origin}${parsed.pathname}${parsed.search}`;
    }
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return fallback;
  } catch {
    return fallback;
  }
}

async function bisopayRequest<T>(args: {
  baseUrl: string;
  secretKey: string;
  method: "GET" | "POST" | "PUT";
  path: string;
  body?: unknown;
  timeoutMs?: number;
}): Promise<T> {
  const url = `${args.baseUrl.replace(/\/+$/, "")}${args.path}`;
  const response = await fetch(url, {
    method: args.method,
    headers: {
      Authorization: `Bearer ${args.secretKey.trim()}`,
      Accept: "application/json",
      ...(args.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: args.body !== undefined ? JSON.stringify(args.body) : undefined,
    signal: AbortSignal.timeout(args.timeoutMs ?? 20_000),
  });
  const text = await response.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }
  if (!response.ok) {
    const rawMsg = json?.message;
    const message = Array.isArray(rawMsg)
      ? rawMsg.map(String).join(" · ")
      : typeof rawMsg === "string" && rawMsg
        ? rawMsg
        : `BISOPAY_HTTP_${response.status}`;
    throw new BisoPayApiError(response.status, message, json ?? text);
  }
  if (json && "data" in json && json.data !== undefined) {
    return json.data as T;
  }
  return (json ?? {}) as T;
}

/* Cache court (3 min) pour GET /payment/methods afin d'éviter un appel à chaque clic boutique. */
const methodsCache = new Map<string, { expiresAt: number; data: BisoPayMethodsResult }>();
const METHODS_CACHE_TTL_MS = 180_000;

export function clearBisoPayMethodsCache() {
  methodsCache.clear();
}

export async function fetchBisoPayMethods(args: {
  baseUrl: string;
  secretKey: string;
  country?: string;
  operation?: "deposit" | "withdrawal";
  amount?: number;
  bypassCache?: boolean;
}): Promise<BisoPayMethodsResult> {
  const params = new URLSearchParams();
  if (args.country) params.set("country", args.country.toUpperCase());
  params.set("operation", args.operation ?? "deposit");
  if (typeof args.amount === "number" && Number.isFinite(args.amount) && args.amount > 0) {
    params.set("amount", String(Math.round(args.amount)));
  }
  const cacheKey = `${args.baseUrl}|${args.secretKey.slice(0, 14)}|${params.toString()}`;
  const now = Date.now();
  if (!args.bypassCache) {
    const cached = methodsCache.get(cacheKey);
    if (cached && cached.expiresAt > now) return cached.data;
  }
  const rawData = await bisopayRequest<BisoPayMethodsResult>({
    baseUrl: args.baseUrl,
    secretKey: args.secretKey,
    method: "GET",
    path: `/payment/methods?${params.toString()}`,
  });
  const data: BisoPayMethodsResult = {
    ...rawData,
    countries: (rawData.countries ?? []).map((country) => ({
      ...country,
      methods: (country.methods ?? []).map((method) => ({
        ...method,
        icon_url: normalizeBisoPayIconUrl(method.icon_url, args.baseUrl, method.channel),
      })),
    })),
  };
  methodsCache.set(cacheKey, { expiresAt: now + METHODS_CACHE_TTL_MS, data });
  return data;
}

export async function createBisoPayDeposit(args: {
  baseUrl: string;
  secretKey: string;
  payload: BisoPayDepositRequest;
}): Promise<BisoPayDepositResponse> {
  return bisopayRequest<BisoPayDepositResponse>({
    baseUrl: args.baseUrl,
    secretKey: args.secretKey,
    method: "POST",
    path: "/payment/deposit",
    body: args.payload,
  });
}

export async function getBisoPayTransaction(args: {
  baseUrl: string;
  secretKey: string;
  transactionId: string;
}): Promise<BisoPayTransactionDetails> {
  return bisopayRequest<BisoPayTransactionDetails>({
    baseUrl: args.baseUrl,
    secretKey: args.secretKey,
    method: "GET",
    path: `/payment/transaction/${encodeURIComponent(args.transactionId)}`,
  });
}

export async function verifyBisoPayTransaction(args: {
  baseUrl: string;
  secretKey: string;
  transactionId: string;
}): Promise<BisoPayTransactionDetails> {
  return bisopayRequest<BisoPayTransactionDetails>({
    baseUrl: args.baseUrl,
    secretKey: args.secretKey,
    method: "POST",
    path: `/payment/transaction/${encodeURIComponent(args.transactionId)}/verify`,
  });
}

/** Vérifie la signature `X-BisoPay-Signature: t=<sec>,v1=<hex>` sur le corps brut. */
export function verifyBisoPayWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined | null,
  webhookSecret: string | undefined | null,
  nowMs = Date.now(),
  maxAgeSeconds = 300,
): boolean {
  if (!signatureHeader || !webhookSecret || !webhookSecret.trim()) return false;
  const parts: Record<string, string> = {};
  for (const segment of signatureHeader.split(",")) {
    const idx = segment.indexOf("=");
    if (idx <= 0) continue;
    const key = segment.slice(0, idx).trim();
    const val = segment.slice(idx + 1).trim();
    if (key && val) parts[key] = val;
  }
  const timestamp = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(timestamp) || !v1) return false;
  if (Math.abs(nowMs / 1000 - timestamp) > maxAgeSeconds) return false;

  const rawText = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : rawBody;
  const expected = createHmac("sha256", webhookSecret.trim())
    .update(`${parts.t}.${rawText}`, "utf8")
    .digest("hex");

  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(v1, "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return timingSafeEqual(expectedBuf, actualBuf);
}
