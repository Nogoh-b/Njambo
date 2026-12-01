import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  mapBisoPayStatus,
  normalizeBisoPayIconUrl,
  verifyBisoPayWebhookSignature,
} from "../functions/src/payments/bisopay";
import {
  decryptSecret,
  encryptSecret,
  isAllowedInSandbox,
  maskSecret,
  validateBisoPaySecretKey,
} from "../functions/src/payments/secrets";
import { authorizeTarget } from "../server/src/realtime/authz";

describe("BisoPay secrets encryption & access rules", () => {
  it("encrypts and decrypts secrets with AES-256-GCM and rejects tampering", () => {
    const master = "unit-test-master-secret-key-32-bytes-minimum";
    const livePrefix = `${"sk"}_live_`;
    const plain = `${livePrefix}dummy_example_3210`;
    const blob = encryptSecret(plain, 1_700_000_000_000, master);

    expect(blob.ct).not.toContain(livePrefix);
    expect(blob.masked).toBe(`${livePrefix}••••3210`);
    expect(decryptSecret(blob, master)).toBe(plain);
    expect(decryptSecret(blob, "wrong-master-key-xxxxxxxxxxxxxxxx")).toBeNull();
    expect(decryptSecret({ ...blob, ct: `${blob.ct.slice(0, -2)}AA` }, master)).toBeNull();
  });

  it("masks secrets without leaking full values and enforces sk_test_ / sk_live_ separation", () => {
    const testPrefix = `${"sk"}_test_`;
    const livePrefix = `${"sk"}_live_`;
    expect(maskSecret(`${testPrefix}dummy_123456`)).toBe(`${testPrefix}••••3456`);
    expect(maskSecret("ws_mywebhooksecret99")).toBe("ws_••••et99");

    expect(validateBisoPaySecretKey("sandbox", `${testPrefix}valid_key_12345`)).toBeNull();
    expect(validateBisoPaySecretKey("sandbox", `${livePrefix}wrong_env_12345`)).toContain(testPrefix);

    expect(validateBisoPaySecretKey("live", `${livePrefix}valid_key_12345`)).toBeNull();
    expect(validateBisoPaySecretKey("live", `${testPrefix}wrong_env_12345`)).toContain(livePrefix);
  });

  it("enforces Sandbox restriction to admins and whitelisted tester emails", () => {
    const restricted = {
      restrictSandboxToAdmins: true,
      sandboxTesterEmails: ["qa@njambo.cm"],
    };
    expect(isAllowedInSandbox(restricted, { admin: true, email: "player@example.com" })).toBe(true);
    expect(isAllowedInSandbox(restricted, { admin: false, email: "QA@NJAMBO.CM" })).toBe(true);
    expect(isAllowedInSandbox(restricted, { admin: false, email: "player@example.com" })).toBe(false);

    const open = { restrictSandboxToAdmins: false, sandboxTesterEmails: [] };
    expect(isAllowedInSandbox(open, { admin: false, email: "player@example.com" })).toBe(true);
  });

  it("blocks client reads of server_secrets and bisopay_webhook_events in realtime authz", () => {
    expect(authorizeTarget({ uid: null, admin: false }, { kind: "doc", path: "server_secrets/bisopay" })).toEqual({ kind: "deny" });
    expect(authorizeTarget({ uid: "admin1", admin: true }, { kind: "doc", path: "server_secrets/bisopay" })).toEqual({ kind: "deny" });
    expect(authorizeTarget({ uid: "admin1", admin: true }, { kind: "doc", path: "bisopay_webhook_events/evt_1" })).toEqual({ kind: "deny" });
    // Public pricing document remains readable (contains zero secrets).
    expect(authorizeTarget({ uid: null, admin: false }, { kind: "doc", path: "runtime_config/economy_pricing" })).toEqual({ kind: "allow" });
  });
});

describe("BisoPay webhook HMAC-SHA256 verification & status mapping", () => {
  it("accepts a valid freshly signed webhook and rejects tampering or stale timestamps", () => {
    const secret = "ws_test_webhook_secret_123456";
    const nowMs = 1_794_561_200_000;
    const t = Math.floor(nowMs / 1000);
    const rawBody = JSON.stringify({
      id: "evt_8c1f",
      event: "payment.success",
      environment: "SANDBOX",
      data: { transaction_id: "TR-123", external_order_id: "ORD-1", status: "success" },
    });
    const sig = createHmac("sha256", secret).update(`${t}.${rawBody}`, "utf8").digest("hex");
    const header = `t=${t},v1=${sig}`;

    expect(verifyBisoPayWebhookSignature(rawBody, header, secret, nowMs)).toBe(true);
    expect(verifyBisoPayWebhookSignature(Buffer.from(rawBody, "utf8"), header, secret, nowMs)).toBe(true);
    // Corps modifié
    expect(verifyBisoPayWebhookSignature(`${rawBody} `, header, secret, nowMs)).toBe(false);
    // Mauvais secret
    expect(verifyBisoPayWebhookSignature(rawBody, header, "ws_wrong_secret", nowMs)).toBe(false);
    // Horodatage expiré (> 5 min)
    expect(verifyBisoPayWebhookSignature(rawBody, header, secret, nowMs + 305_000)).toBe(false);
    // En-tête manquant ou malformé
    expect(verifyBisoPayWebhookSignature(rawBody, "", secret, nowMs)).toBe(false);
    expect(verifyBisoPayWebhookSignature(rawBody, `t=${t},v1=deadbeef`, secret, nowMs)).toBe(false);
  });

  it("maps numeric API codes and webhook strings consistently", () => {
    expect(mapBisoPayStatus(0)).toBe("pending");
    expect(mapBisoPayStatus(1)).toBe("processing");
    expect(mapBisoPayStatus(2)).toBe("awaiting_validation");
    expect(mapBisoPayStatus(3)).toBe("paid");
    expect(mapBisoPayStatus(4)).toBe("refused");
    expect(mapBisoPayStatus(5)).toBe("refused");
    expect(mapBisoPayStatus(6)).toBe("refunded");
    expect(mapBisoPayStatus(12)).toBe("expired");
    expect(mapBisoPayStatus("success")).toBe("paid");
    expect(mapBisoPayStatus("failed")).toBe("refused");
    expect(mapBisoPayStatus("awaiting_validation")).toBe("awaiting_validation");
  });

  it("normalizes relative, localhost, http and missing BisoPay icon URLs", () => {
    const base = "https://bisopay-back.bisoft-solutions.com";
    expect(normalizeBisoPayIconUrl("/assets/payment-methods/mtn_momo.svg", base, "MTN_MOMO"))
      .toBe("https://bisopay-back.bisoft-solutions.com/assets/payment-methods/mtn_momo.svg");
    expect(normalizeBisoPayIconUrl("http://localhost:3000/assets/payment-methods/orange_money.svg", base, "ORANGE_MONEY"))
      .toBe("https://bisopay-back.bisoft-solutions.com/assets/payment-methods/orange_money.svg");
    expect(normalizeBisoPayIconUrl("http://bisopay-back.bisoft-solutions.com/assets/payment-methods/card.svg", base, "CARD"))
      .toBe("https://bisopay-back.bisoft-solutions.com/assets/payment-methods/card.svg");
    expect(normalizeBisoPayIconUrl(null, base, "PAYPAL"))
      .toBe("https://bisopay-back.bisoft-solutions.com/assets/payment-methods/paypal.svg");
  });
});
