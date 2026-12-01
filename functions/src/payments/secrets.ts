/* ═══════════════ Secrets BisoPay chiffrés au repos (serveur uniquement) ═══════════════
   Stockés dans `server_secrets/bisopay` (collection absente de firestore.rules et
   de server/src/realtime/authz.ts → totalement inaccessible aux clients).
   Chiffrement AES-256-GCM avec `PAYMENT_SECRETS_KEY` (server/.env). */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { BisoPayFeeBearer, PaymentEnvironment } from "../../../domain";

export const BISOPAY_SECRETS_DOC = "server_secrets/bisopay";
export const DEFAULT_BISOPAY_BASE_URL = "https://bisopay-back.bisoft-solutions.com";

export interface EncryptedSecretBlob {
  v: 1;
  iv: string;
  tag: string;
  ct: string;
  masked: string;
  updatedAt: number;
}

export interface BisoPayEnvSecrets {
  secretKey?: EncryptedSecretBlob | null;
  webhookSecret?: EncryptedSecretBlob | null;
}

export interface BisoPayServerConfig {
  mode: PaymentEnvironment;
  baseUrl: string;
  feeBearer: BisoPayFeeBearer;
  restrictSandboxToAdmins: boolean;
  sandboxTesterEmails: string[];
  allowSimulatedFallback: boolean;
  defaultCountry: string;
  sandbox: BisoPayEnvSecrets;
  live: BisoPayEnvSecrets;
  updatedAt?: number;
  updatedBy?: string;
}

export interface BisoPayEnvAdminView {
  secretKeyConfigured: boolean;
  secretKeyMasked: string | null;
  secretKeyUpdatedAt: number | null;
  webhookSecretConfigured: boolean;
  webhookSecretMasked: string | null;
  webhookSecretUpdatedAt: number | null;
}

export interface BisoPayAdminView {
  mode: PaymentEnvironment;
  baseUrl: string;
  feeBearer: BisoPayFeeBearer;
  restrictSandboxToAdmins: boolean;
  sandboxTesterEmails: string[];
  allowSimulatedFallback: boolean;
  defaultCountry: string;
  dedicatedSecretsKeyConfigured: boolean;
  sandbox: BisoPayEnvAdminView;
  live: BisoPayEnvAdminView;
  updatedAt: number | null;
}

export const DEFAULT_BISOPAY_SERVER_CONFIG: BisoPayServerConfig = {
  mode: "sandbox",
  baseUrl: DEFAULT_BISOPAY_BASE_URL,
  feeBearer: "MERCHANT",
  restrictSandboxToAdmins: true,
  sandboxTesterEmails: [],
  allowSimulatedFallback: false,
  defaultCountry: "CM",
  sandbox: {},
  live: {},
};

let warnedFallbackKey = false;

export function hasDedicatedPaymentSecretsKey(): boolean {
  return Boolean(process.env.PAYMENT_SECRETS_KEY && process.env.PAYMENT_SECRETS_KEY.trim().length >= 16);
}

function deriveMasterKey(overrideMaterial?: string): Buffer {
  const material =
    overrideMaterial?.trim() ||
    process.env.PAYMENT_SECRETS_KEY?.trim() ||
    process.env.AUTH_JWT_SECRET?.trim() ||
    process.env.NJAMBO_GRID_SECRET?.trim();
  if (!material) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("PAYMENT_SECRETS_KEY_REQUIRED_IN_PRODUCTION");
    }
    if (!warnedFallbackKey) {
      warnedFallbackKey = true;
      console.warn("[payments] PAYMENT_SECRETS_KEY absente : clé de chiffrement dev locale utilisée (à définir dans server/.env en prod).");
    }
    return createHash("sha256").update("njambo-dev-payment-secrets-key", "utf8").digest();
  }
  return createHash("sha256").update(`njambo:payments:v1:${material}`, "utf8").digest();
}

export function maskSecret(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length <= 8) return "••••••••";
  const prefixMatch = /^(sk_test_|sk_live_|whsec_|ws_)/i.exec(trimmed);
  const prefix = prefixMatch ? prefixMatch[1] : trimmed.slice(0, 4);
  const tail = trimmed.slice(-4);
  return `${prefix}••••${tail}`;
}

export function encryptSecret(plaintext: string, now = Date.now(), masterKeyOverride?: string): EncryptedSecretBlob {
  const clean = plaintext.trim();
  const key = deriveMasterKey(masterKeyOverride);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ct: ct.toString("base64"),
    masked: maskSecret(clean),
    updatedAt: now,
  };
}

export function decryptSecret(blob: EncryptedSecretBlob | null | undefined, masterKeyOverride?: string): string | null {
  if (!blob || blob.v !== 1 || !blob.iv || !blob.tag || !blob.ct) return null;
  try {
    const key = deriveMasterKey(masterKeyOverride);
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(blob.iv, "base64"));
    decipher.setAuthTag(Buffer.from(blob.tag, "base64"));
    const out = Buffer.concat([decipher.update(Buffer.from(blob.ct, "base64")), decipher.final()]);
    return out.toString("utf8");
  } catch {
    return null;
  }
}

export function validateBisoPaySecretKey(env: PaymentEnvironment, key: string): string | null {
  const clean = key.trim();
  if (clean.length < 12 || clean.length > 256) {
    return "La clé secrète BisoPay doit contenir entre 12 et 256 caractères.";
  }
  if (env === "sandbox" && !clean.startsWith("sk_test_")) {
    return "La clé Sandbox doit commencer par sk_test_ (ne colle jamais une clé Live ici).";
  }
  if (env === "live" && !clean.startsWith("sk_live_")) {
    return "La clé Live doit commencer par sk_live_ (ne colle jamais une clé Sandbox ici).";
  }
  return null;
}

export function validateBisoPayWebhookSecret(secret: string): string | null {
  const clean = secret.trim();
  if (clean.length < 8 || clean.length > 256) {
    return "Le secret de signature webhook doit contenir entre 8 et 256 caractères.";
  }
  return null;
}

export function normalizeBisoPayBaseUrl(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return DEFAULT_BISOPAY_BASE_URL;
  const trimmed = raw.trim().replace(/\/+$/, "");
  try {
    const url = new URL(trimmed);
    const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocal && process.env.NODE_ENV !== "production")) {
      return DEFAULT_BISOPAY_BASE_URL;
    }
    return trimmed;
  } catch {
    return DEFAULT_BISOPAY_BASE_URL;
  }
}

export function normalizeBisoPayServerConfig(raw: unknown): BisoPayServerConfig {
  const s = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const envBlock = (value: unknown): BisoPayEnvSecrets => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const b = value as Record<string, unknown>;
    return {
      secretKey: (b.secretKey as EncryptedSecretBlob | null | undefined) ?? null,
      webhookSecret: (b.webhookSecret as EncryptedSecretBlob | null | undefined) ?? null,
    };
  };
  const testerEmails = Array.isArray(s.sandboxTesterEmails)
    ? [...new Set(
        s.sandboxTesterEmails
          .filter((e): e is string => typeof e === "string")
          .map((e) => e.trim().toLowerCase())
          .filter((e) => e.includes("@") && e.length <= 160),
      )].slice(0, 100)
    : [];
  const feeBearer: BisoPayFeeBearer =
    s.feeBearer === "CUSTOMER" || s.feeBearer === "APP_DEFAULT" ? s.feeBearer : "MERCHANT";
  return {
    mode: s.mode === "live" ? "live" : "sandbox",
    baseUrl: normalizeBisoPayBaseUrl(s.baseUrl),
    feeBearer,
    restrictSandboxToAdmins: s.restrictSandboxToAdmins !== false,
    sandboxTesterEmails: testerEmails,
    allowSimulatedFallback: s.allowSimulatedFallback === true,
    defaultCountry: typeof s.defaultCountry === "string" && /^[A-Z]{2}$/.test(s.defaultCountry.trim().toUpperCase())
      ? s.defaultCountry.trim().toUpperCase()
      : "CM",
    sandbox: envBlock(s.sandbox),
    live: envBlock(s.live),
    updatedAt: typeof s.updatedAt === "number" ? s.updatedAt : undefined,
    updatedBy: typeof s.updatedBy === "string" ? s.updatedBy : undefined,
  };
}

export function toBisoPayAdminView(config: BisoPayServerConfig): BisoPayAdminView {
  const envView = (env: BisoPayEnvSecrets): BisoPayEnvAdminView => ({
    secretKeyConfigured: Boolean(env.secretKey?.ct),
    secretKeyMasked: env.secretKey?.masked ?? null,
    secretKeyUpdatedAt: env.secretKey?.updatedAt ?? null,
    webhookSecretConfigured: Boolean(env.webhookSecret?.ct),
    webhookSecretMasked: env.webhookSecret?.masked ?? null,
    webhookSecretUpdatedAt: env.webhookSecret?.updatedAt ?? null,
  });
  return {
    mode: config.mode,
    baseUrl: config.baseUrl,
    feeBearer: config.feeBearer,
    restrictSandboxToAdmins: config.restrictSandboxToAdmins,
    sandboxTesterEmails: config.sandboxTesterEmails,
    allowSimulatedFallback: config.allowSimulatedFallback,
    defaultCountry: config.defaultCountry,
    dedicatedSecretsKeyConfigured: hasDedicatedPaymentSecretsKey(),
    sandbox: envView(config.sandbox),
    live: envView(config.live),
    updatedAt: config.updatedAt ?? null,
  };
}

/** Vérifie si un utilisateur est autorisé à exécuter un paiement dans le mode Sandbox actif. */
export function isAllowedInSandbox(
  config: Pick<BisoPayServerConfig, "restrictSandboxToAdmins" | "sandboxTesterEmails">,
  actor: { admin: boolean; email?: string | null },
): boolean {
  if (!config.restrictSandboxToAdmins) return true;
  if (actor.admin) return true;
  const email = actor.email?.trim().toLowerCase();
  if (email && config.sandboxTesterEmails.includes(email)) return true;
  return false;
}
