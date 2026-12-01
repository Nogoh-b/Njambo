/* ═══════════════ Livraison atomique d'une commande payée ═══════════════
   Partagée par le webhook BisoPay, la réconciliation serveur (`checkPaymentOrder`,
   `reconcilePaymentOrderAdmin`, job cron) et la simulation locale.
   Toutes les lectures transactionnelles précèdent toutes les écritures. */

import { HttpsError } from "firebase-functions/v2/https";
import {
  DEFAULT_OFFERS,
  isStoredPackOffer,
  type OfferDefinition,
  type Reward,
  type StoredPack,
} from "../../../domain";
import {
  applyReward,
  db,
  economyFrom,
  ledger,
  publicEconomy,
  stableId,
} from "../core";
import type { DocumentData, DocumentSnapshot, Transaction } from "../firestoreTypes";

export interface FulfillmentMeta {
  source: "bisopay_webhook" | "bisopay_instant" | "bisopay_verify" | "bisopay_admin_reconcile" | "bisopay_cron" | "simulated";
  externalTransactionId?: string | null;
  feeAmount?: number;
  customerFeeAmount?: number;
  merchantFeeAmount?: number;
  merchantFeeMode?: string;
  netAmount?: number;
  totalCharged?: number;
  receiptId?: string | null;
}

export interface FulfillmentResult {
  orderId: string;
  status: "paid" | "refunded";
  duplicate?: boolean;
  terminal?: boolean;
  rewards?: Reward[];
  storedPack?: StoredPack | null;
  economy?: ReturnType<typeof publicEconomy>;
  inventory?: DocumentData;
}

function offerFallback(id: string): OfferDefinition | undefined {
  return DEFAULT_OFFERS.find((offer) => offer.id === id);
}

/** Exécute la livraison atomique d'une commande dans une transaction ouverte.
 *  Idempotente : si la commande est déjà `paid`, renvoie `{ status: "paid", duplicate: true }`. */
export async function fulfillPaidOrderInTransaction(
  transaction: Transaction,
  orderId: string,
  now: number,
  meta: FulfillmentMeta,
  preloaded?: {
    orderSnap?: DocumentSnapshot;
    intentSnap?: DocumentSnapshot;
  },
): Promise<FulfillmentResult> {
  const orderRef = db.doc(`orders/${orderId}`);
  const intentRef = db.doc(`payment_intents/${orderId}`);

  const [orderSnap, intentSnap] = await Promise.all([
    preloaded?.orderSnap ? Promise.resolve(preloaded.orderSnap) : transaction.get(orderRef),
    preloaded?.intentSnap ? Promise.resolve(preloaded.intentSnap) : transaction.get(intentRef),
  ]);
  if (!orderSnap.exists) throw new HttpsError("not-found", "ORDER_NOT_FOUND");

  const currentStatus = String(orderSnap.get("status") ?? "pending");
  if (currentStatus === "paid") {
    return { orderId, status: "paid", duplicate: true };
  }
  if (currentStatus === "refunded") {
    return { orderId, status: "refunded", terminal: true };
  }

  const uid = String(orderSnap.get("uid") ?? "");
  if (!uid) throw new HttpsError("failed-precondition", "ORDER_MISSING_UID");

  const economyRef = db.doc(`economies/${uid}`);
  const inventoryRef = db.doc(`inventories/${uid}`);
  const seasonId = orderSnap.get("kind") === "season_premium" ? String(orderSnap.get("seasonId") ?? "") : null;
  const seasonProgressRef = seasonId ? db.doc(`season_progress/${seasonId}_${uid}`) : null;

  const [economySnap, inventorySnap] = await Promise.all([
    transaction.get(economyRef),
    transaction.get(inventoryRef),
    seasonProgressRef ? transaction.get(seasonProgressRef) : Promise.resolve(null),
  ]);
  if (!economySnap.exists) throw new HttpsError("failed-precondition", "PROFILE_NOT_INITIALIZED");

  const stateEconomy = economyFrom(economySnap.data(), now);
  const stateInventory: DocumentData = inventorySnap.data() ?? {
    tickets: { bronze: 0, argent: 0, or: 0 },
    cards: {},
    boosterBooks: {},
    energyPasses: {},
    packs: [],
  };

  let nextEconomy = stateEconomy;
  let nextInventory = stateInventory;
  const rewards = (orderSnap.get("rewards") ?? []) as Reward[];
  const offerId = String(orderSnap.get("offerId") ?? "");
  const fallbackOffer = offerFallback(offerId);
  const shouldStoreAsPack =
    orderSnap.get("storeAsPack") === true ||
    (orderSnap.get("storeAsPack") === undefined && Boolean(fallbackOffer && isStoredPackOffer(fallbackOffer)));

  let storedPack: StoredPack | null = null;
  if (shouldStoreAsPack) {
    const packInstanceId = stableId(uid, "pack", orderId).slice(0, 32);
    const title =
      typeof orderSnap.get("offerTitle") === "string"
        ? String(orderSnap.get("offerTitle"))
        : (fallbackOffer?.title ?? offerId);
    const description =
      typeof orderSnap.get("offerDescription") === "string"
        ? String(orderSnap.get("offerDescription"))
        : fallbackOffer?.description;
    const guaranteedRewards = Array.isArray(orderSnap.get("guaranteedRewards"))
      ? (orderSnap.get("guaranteedRewards") as Reward[])
      : (fallbackOffer?.rewards ?? []);
    const hasRandomRewards =
      orderSnap.get("hasRandomRewards") === true ||
      Boolean(fallbackOffer?.randomRewards?.length || fallbackOffer?.rewardGroups?.length);
    storedPack = {
      packInstanceId,
      offerId,
      title,
      description,
      acquiredAt: now,
      orderId,
      guaranteedRewards,
      hasRandomRewards,
    };
    const existingPacks = Array.isArray(nextInventory.packs) ? [...(nextInventory.packs as StoredPack[])] : [];
    nextInventory = { ...nextInventory, packs: [...existingPacks, storedPack] };
    transaction.create(db.doc(`sealed_packs/${packInstanceId}`), {
      uid,
      packInstanceId,
      offerId,
      orderId,
      title,
      description,
      rewards,
      status: "sealed",
      createdAt: now,
      updatedAt: now,
    });
  } else {
    for (const reward of rewards) {
      ({ economy: nextEconomy, inventory: nextInventory } = applyReward(nextEconomy, nextInventory, reward, now));
    }
  }

  transaction.set(economyRef, nextEconomy, { merge: false });
  transaction.set(inventoryRef, { ...nextInventory, updatedAt: now }, { merge: false });

  const feePatch: Record<string, unknown> = {};
  if (meta.externalTransactionId) feePatch.externalTransactionId = meta.externalTransactionId;
  if (typeof meta.feeAmount === "number" && Number.isFinite(meta.feeAmount)) feePatch.feeAmount = meta.feeAmount;
  if (typeof meta.customerFeeAmount === "number" && Number.isFinite(meta.customerFeeAmount)) feePatch.customerFeeAmount = meta.customerFeeAmount;
  if (typeof meta.merchantFeeAmount === "number" && Number.isFinite(meta.merchantFeeAmount)) feePatch.merchantFeeAmount = meta.merchantFeeAmount;
  if (meta.merchantFeeMode) feePatch.merchantFeeMode = meta.merchantFeeMode;
  if (typeof meta.netAmount === "number" && Number.isFinite(meta.netAmount)) feePatch.netAmount = meta.netAmount;
  if (typeof meta.totalCharged === "number" && Number.isFinite(meta.totalCharged)) feePatch.totalCharged = meta.totalCharged;

  transaction.update(orderRef, {
    status: "paid",
    paidAt: now,
    fulfilledBy: meta.source,
    ...feePatch,
    ...(storedPack ? { sealedPackId: storedPack.packInstanceId } : {}),
    updatedAt: now,
  });

  if (intentSnap.exists) {
    transaction.update(intentRef, {
      status: "paid",
      verifiedAt: now,
      verifiedBy: meta.source,
      ...(meta.externalTransactionId ? { externalRef: meta.externalTransactionId } : {}),
      ...(meta.receiptId ? { receiptId: meta.receiptId } : {}),
      updatedAt: now,
    });
  }

  if (seasonProgressRef && seasonId) {
    transaction.set(
      seasonProgressRef,
      { seasonId, uid, premium: true, premiumOrderId: orderId, premiumAt: now, updatedAt: now },
      { merge: true },
    );
  }

  const environment = String(orderSnap.get("environment") ?? (intentSnap.get("simulation") === true ? "sandbox" : "live"));
  ledger(
    transaction,
    uid,
    stableId(uid, "payment", orderId),
    meta.source === "simulated" ? "verifyStorePurchase" : "bisopayPayment",
    {
      nkap: nextEconomy.nkap - stateEconomy.nkap,
      cauris: nextEconomy.cauris - stateEconomy.cauris,
    },
    nextEconomy,
    now,
    {
      orderId,
      environment,
      provider: String(orderSnap.get("provider") ?? "bisopay"),
      channel: orderSnap.get("channel") ?? null,
      currency: String(orderSnap.get("currency") ?? "XAF"),
      amount: Number(orderSnap.get("amount") ?? orderSnap.get("amountXaf") ?? 0),
      amountXaf: Number(orderSnap.get("amountXaf") ?? 0),
      source: meta.source,
      ...(storedPack ? { storedPackId: storedPack.packInstanceId } : {}),
    },
  );

  return {
    orderId,
    status: "paid",
    rewards: storedPack ? [] : rewards,
    storedPack,
    economy: publicEconomy(nextEconomy, now),
    inventory: nextInventory,
  };
}
