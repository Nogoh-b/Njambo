import { createHmac } from "node:crypto";
import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { normalizeGameplayConfig } from "../../domain/gameplayConfig";
import {
  DAILY_GRID_WEIGHTS,
  DEFAULT_BOOSTERS,
  DEFAULT_ECONOMY,
  DEFAULT_EVENTS,
  DEFAULT_OFFERS,
  ECONOMY_PRICING_DOC,
  WHEEL_REWARDS,
  aggregateRewards,
  allCosmeticIdsInOffer,
  doualaDayKey,
  enforceMinimumRarity,
  extendUnlimitedEnergy,
  findPlayerCountry,
  isStoredPackOffer,
  normalizeEconomyPricing,
  pickWeighted,
  quoteFiatFromXaf,
  quoteOfferFiat,
  reservedTicketIsRefundable,
  resolveOfferPrices,
  type BoosterDefinition,
  type CardRarity,
  normalizeEventVersion,
  normalizeSeason,
  seasonPhase,
  type EventVersion,
  type OfferDefinition,
  type PlayerEconomy,
  type Reward,
  type StoredPack,
} from "../../domain";
import {
  applyReward,
  asObject,
  boundedNumber,
  db,
  economyFrom,
  integer,
  ledger,
  optionalString,
  publicEconomy,
  randomRoll,
  requireAdmin,
  requireUid,
  requiredString,
  runIdempotent,
  stableId,
} from "./core";
import { isBisoPayProvider, paymentProvider } from "./payments/providers";
import {
  BisoPayApiError,
  createBisoPayDeposit,
  mapBisoPayStatus,
  toNumericAmount,
} from "./payments/bisopay";
import { fulfillPaidOrderInTransaction } from "./payments/orderFulfillment";
import {
  BISOPAY_SECRETS_DOC,
  decryptSecret,
  isAllowedInSandbox,
  normalizeBisoPayServerConfig,
} from "./payments/secrets";
import { isValidBisoPayChannel, resolveActorEmail } from "./paymentCommands";
import { boosterTierOf, getPowerModule, isInBoosters, listPowerModules } from "../../config/powers/registry";
import { ensurePowerCatalogFresh } from "./powerCatalog";
import { SEASON_PREMIUM_PREFIX } from "./seasonCommands";
import { bindChallengeRuns } from "./challengeCommands";
import type { Transaction } from "./firestoreTypes";

/* Cartes pouvoir pouvant tomber dans un livre, par palier — calculé depuis
   le catalogue dynamique (palier réglé dans l'admin ; cartes du code : palier
   historique). Palier vide → toutes les cartes éligibles. */
export function boosterCardPool(rarity: CardRarity): string[] {
  const eligible = listPowerModules().filter((card) => !card.dev && isInBoosters(card.def));
  const pool = eligible.filter((card) => boosterTierOf(card.def) === rarity).map((card) => card.def.id);
  if (pool.length > 0) return pool;
  return eligible.map((card) => card.def.id);
}

function pickCard(rarity: CardRarity) {
  const pool = boosterCardPool(rarity);
  return pool[Math.floor(randomRoll() * pool.length)];
}

function offerFallback(id: string) {
  return DEFAULT_OFFERS.find((offer) => offer.id === id);
}

function boosterFallback(id: string) {
  return DEFAULT_BOOSTERS.find((booster) => booster.id === id);
}

function eventFallback(id: string) {
  return DEFAULT_EVENTS.find((event) => event.eventId === id);
}

function resolveOfferRewards(offer: OfferDefinition): Reward[] {
  return [
    ...offer.rewards,
    ...(offer.randomRewards?.length ? [pickWeighted(offer.randomRewards, randomRoll())] : []),
    ...(offer.rewardGroups ?? []).map((group) => pickWeighted(group, randomRoll())),
  ];
}

async function economyAndInventory(transaction: Transaction, uid: string, now: number) {
  const economyRef = db.doc(`economies/${uid}`);
  const inventoryRef = db.doc(`inventories/${uid}`);
  const [economySnap, inventorySnap] = await Promise.all([transaction.get(economyRef), transaction.get(inventoryRef)]);
  if (!economySnap.exists) throw new HttpsError("failed-precondition", "PROFILE_NOT_INITIALIZED");
  return {
    economyRef,
    inventoryRef,
    economy: economyFrom(economySnap.data(), now),
    inventory: inventorySnap.data() ?? { tickets: { bronze: 0, argent: 0, or: 0 }, cards: {}, boosterBooks: {}, energyPasses: {}, packs: [] },
  };
}

export async function ensurePlayerProfileHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const name = optionalString(data, "name", 32) ?? "Joueur du Mboa";
  const emoji = optionalString(data, "emoji", 32) ?? "🎴";
  return runIdempotent(uid, "ensurePlayerProfile", data.idempotencyKey, async (transaction, now) => {
    const refs = {
      user: db.doc(`users/${uid}`), player: db.doc(`players/${uid}`),
      economy: db.doc(`economies/${uid}`), inventory: db.doc(`inventories/${uid}`),
      config: db.doc("runtime_config/economy"),
    };
    const [userSnap, playerSnap, economySnap, inventorySnap, configSnap] = await Promise.all([
      transaction.get(refs.user), transaction.get(refs.player), transaction.get(refs.economy), transaction.get(refs.inventory), transaction.get(refs.config),
    ]);
    const legacy = userSnap.data() ?? {};
    const energyMax = Math.floor(boundedNumber(configSnap.get("energyMax"), DEFAULT_ECONOMY.energy.max, 1, 1_000));
    const energyRegenMs = Math.floor(boundedNumber(configSnap.get("energyRegenMs"), DEFAULT_ECONOMY.energy.regenMs, 10_000, 86_400_000));
    const startingNkap = Math.floor(boundedNumber(configSnap.get("startingNkap"), DEFAULT_ECONOMY.nkap, 0, 1_000_000_000));
    const startingCauris = Math.floor(boundedNumber(configSnap.get("startingCauris"), DEFAULT_ECONOMY.cauris, 0, 1_000_000_000));
    const startingCrowns = Math.floor(boundedNumber(configSnap.get("startingCrowns"), 1_000, 0, 1_000_000_000));
    const economy: PlayerEconomy = economySnap.exists
      ? economyFrom(economySnap.data(), now)
      : {
          ...DEFAULT_ECONOMY,
          nkap: Number.isFinite(legacy.balance) ? Math.max(0, Math.floor(legacy.balance)) : startingNkap,
          cauris: Number.isFinite(legacy.cauris) ? Math.max(0, Math.floor(legacy.cauris)) : startingCauris,
          energy: { ...DEFAULT_ECONOMY.energy, stored: energyMax, max: energyMax, regenMs: energyRegenMs, anchorAt: now },
        };
    transaction.set(refs.user, {
      name, emoji, locale: typeof legacy.locale === "string" ? legacy.locale : "fr",
      ageBand: typeof legacy.ageBand === "string" ? legacy.ageBand : "unknown",
      createdAt: legacy.createdAt ?? now, updatedAt: now,
    }, { merge: true });
    transaction.set(refs.player, {
      uid, name, emoji, crowns: Number.isFinite(playerSnap.get("crowns")) ? playerSnap.get("crowns") : startingCrowns,
      placementMatchesRemaining: Number.isFinite(playerSnap.get("placementMatchesRemaining")) ? playerSnap.get("placementMatchesRemaining") : 5,
      stats: playerSnap.get("stats") ?? legacy.stats ?? { played: 0, won: 0, bestWin: 0 },
      createdAt: playerSnap.get("createdAt") ?? legacy.createdAt ?? now, updatedAt: now,
    }, { merge: true });
    transaction.set(refs.economy, economy, { merge: false });
    if (!inventorySnap.exists) {
      transaction.create(refs.inventory, {
        cards: legacy.powerInventory ?? {}, equippedCards: legacy.equippedPowers ?? [],
        tickets: { bronze: 0, argent: 0, or: 0 }, boosterBooks: {}, energyPasses: {}, packs: [], updatedAt: now,
      });
    }
    return { economy: publicEconomy(economy, now), migrated: !economySnap.exists };
  });
}

export async function getPlayerEconomyHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  requiredString(data, "idempotencyKey", 160);
  const [economySnap, inventorySnap, playerSnap, pendingOpeningSnap] = await Promise.all([
    db.doc(`economies/${uid}`).get(), db.doc(`inventories/${uid}`).get(), db.doc(`players/${uid}`).get(),
    db.collection("booster_openings").where("uid", "==", uid).where("status", "==", "awaiting_choice").limit(1).get(),
  ]);
  if (!economySnap.exists) throw new HttpsError("failed-precondition", "PROFILE_NOT_INITIALIZED");
  const now = Date.now();
  return {
    economy: publicEconomy(economyFrom(economySnap.data(), now), now),
    inventory: inventorySnap.data() ?? {},
    player: playerSnap.data() ?? {},
    pendingBoosterOpening: pendingOpeningSnap.empty ? null : {
      openingId: pendingOpeningSnap.docs[0].id,
      boosterId: pendingOpeningSnap.docs[0].get("boosterId"),
      positions: Array.from({ length: 9 }, (_, position) => position),
    },
  };
}

export async function claimDailyRewardHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  return runIdempotent(uid, "claimDailyReward", data.idempotencyKey, async (transaction, now) => {
    const [state, configSnap] = await Promise.all([
      economyAndInventory(transaction, uid, now),
      transaction.get(db.doc("runtime_config/live_ops")),
    ]);
    const threshold = Math.floor(boundedNumber(configSnap.get("loyaltyThreshold"), 7, 1, 100));
    const rewardNkap = Math.floor(boundedNumber(configSnap.get("dailyRewardNkap"), 100, 0, 1_000_000));
    const day = doualaDayKey(now);
    if (state.economy.daily.lastClaimDay === day) throw new HttpsError("already-exists", "DAILY_ALREADY_CLAIMED");
    const accumulated = state.economy.daily.loyaltyPoints + 1;
    const newSpins = Math.floor(accumulated / threshold);
    const next = {
      ...state.economy,
      nkap: state.economy.nkap + rewardNkap,
      daily: {
        lastClaimDay: day,
        loyaltyPoints: accumulated % threshold,
        availableSpins: state.economy.daily.availableSpins + newSpins,
      },
    };
    transaction.set(state.economyRef, next, { merge: false });
    ledger(transaction, uid, stableId(uid, "daily", day), "claimDailyReward", { nkap: rewardNkap }, next, now, { day, newSpins, threshold });
    return { reward: { type: "nkap", amount: rewardNkap }, economy: publicEconomy(next, now), newSpins };
  });
}

export async function purchaseOfferHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  await ensurePowerCatalogFresh();
  const data = asObject(request.data);
  const offerId = requiredString(data, "offerId");
  const requestedCurrency = optionalString(data, "currency", 16);
  if (requestedCurrency && requestedCurrency !== "cauris" && requestedCurrency !== "nkap") {
    throw new HttpsError("invalid-argument", "INVALID_CURRENCY");
  }
  return runIdempotent(uid, "purchaseOffer", data.idempotencyKey, async (transaction, now) => {
    const offerRef = db.doc(`offers/${offerId}`);
    const [state, offerSnap, pricingSnap] = await Promise.all([
      economyAndInventory(transaction, uid, now),
      transaction.get(offerRef),
      transaction.get(db.doc(`runtime_config/${ECONOMY_PRICING_DOC}`)),
    ]);
    const offer = (offerSnap.exists ? offerSnap.data() : offerFallback(offerId)) as OfferDefinition | undefined;
    if (!offer?.published || (offer.startsAt && offer.startsAt > now) || (offer.endsAt && offer.endsAt <= now)) {
      throw new HttpsError("not-found", "OFFER_UNAVAILABLE");
    }
    const pricing = normalizeEconomyPricing(pricingSnap.exists ? pricingSnap.data() : undefined);
    const effectivePrices = resolveOfferPrices(offer, pricing);
    const price = requestedCurrency
      ? effectivePrices.find((candidate) => candidate.currency === requestedCurrency)
      : effectivePrices.find((candidate) => candidate.currency === "cauris") ??
        effectivePrices.find((candidate) => candidate.currency === "nkap");
    if (!price) {
      throw new HttpsError("failed-precondition", requestedCurrency ? "PRICE_CURRENCY_UNAVAILABLE" : "XAF_REQUIRES_CHECKOUT");
    }
    if (state.economy.spendingBlocked || state.economy.debtCauris > 0) throw new HttpsError("failed-precondition", "SPENDING_BLOCKED");
    if (price.currency === "cauris" && state.economy.cauris < price.amount) {
      throw new HttpsError("resource-exhausted", "INSUFFICIENT_CAURIS");
    }
    if (price.currency === "nkap" && state.economy.nkap < price.amount) {
      throw new HttpsError("resource-exhausted", "INSUFFICIENT_NKAP");
    }
    if (offer.type === "power_card") {
      const cardReward = offer.rewards.find((r): r is Extract<Reward, { type: "card" }> => r.type === "card");
      if (!cardReward || !getPowerModule(cardReward.cardId)) throw new HttpsError("not-found", "UNKNOWN_POWER_CARD");
      const ownedCards = (state.inventory.cards ?? {}) as Record<string, unknown>;
      if (ownedCards[cardReward.cardId]) throw new HttpsError("already-exists", "CARD_ALREADY_OWNED");
    }
    if (offer.type === "cosmetic") {
      const targetIds = allCosmeticIdsInOffer(offer);
      if (targetIds.length === 0) throw new HttpsError("not-found", "UNKNOWN_COSMETIC");
      const ownedCosmetics = Array.isArray(state.inventory.cosmetics) ? (state.inventory.cosmetics as string[]) : [];
      if (targetIds.every((id) => ownedCosmetics.includes(id))) throw new HttpsError("already-exists", "COSMETIC_ALREADY_OWNED");
    }
    const rawRewards = resolveOfferRewards(offer);
    // Enrichit les récompenses cosmétiques de type "bundle" dont bundleItems ne serait pas encore renseigné sur l'offre.
    const missingBundleCosmeticIds = rawRewards
      .filter((r): r is Extract<Reward, { type: "cosmetic" }> => r.type === "cosmetic" && !r.bundleItems?.length)
      .map((r) => r.cosmeticId);
    const cosmeticBundleLookup = new Map<string, string[]>();
    if (missingBundleCosmeticIds.length > 0) {
      const snaps = await Promise.all(
        [...new Set(missingBundleCosmeticIds)].map((id) => transaction.get(db.doc(`cosmetics/${id}`))),
      );
      for (const snap of snaps) {
        if (snap.exists && snap.get("type") === "bundle" && Array.isArray(snap.get("bundleItems"))) {
          cosmeticBundleLookup.set(
            snap.id,
            (snap.get("bundleItems") as unknown[]).filter((x): x is string => typeof x === "string" && x.length > 0),
          );
        }
      }
    }
    const rewards = rawRewards.map((r) => {
      if (r.type === "cosmetic" && !r.bundleItems?.length) {
        const items = cosmeticBundleLookup.get(r.cosmeticId);
        if (items && items.length > 0) return { ...r, bundleItems: items };
      }
      return r;
    });
    let nextEconomy =
      price.currency === "nkap"
        ? { ...state.economy, nkap: state.economy.nkap - price.amount }
        : { ...state.economy, cauris: state.economy.cauris - price.amount };
    let nextInventory = state.inventory;
    let storedPack: StoredPack | undefined;
    if (isStoredPackOffer(offer)) {
      const packInstanceId = stableId(uid, "pack", offerId, String(data.idempotencyKey)).slice(0, 32);
      storedPack = {
        packInstanceId,
        offerId: offer.id,
        title: offer.title,
        description: offer.description,
        acquiredAt: now,
        guaranteedRewards: offer.rewards,
        hasRandomRewards: Boolean(offer.randomRewards?.length || offer.rewardGroups?.length),
      };
      const existingPacks = Array.isArray(nextInventory.packs) ? [...nextInventory.packs] : [];
      nextInventory = { ...nextInventory, packs: [...existingPacks, storedPack] };
      transaction.create(db.doc(`sealed_packs/${packInstanceId}`), {
        uid,
        packInstanceId,
        offerId: offer.id,
        offerRevision: offer.revision,
        title: offer.title,
        description: offer.description,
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
    transaction.set(state.economyRef, nextEconomy, { merge: false });
    transaction.set(state.inventoryRef, { ...nextInventory, updatedAt: now }, { merge: false });
    const ledgerDelta = price.currency === "nkap" ? { nkap: -price.amount } : { cauris: -price.amount };
    ledger(transaction, uid, stableId(uid, "offer", String(data.idempotencyKey)), "purchaseOffer", ledgerDelta, nextEconomy, now, {
      offerId,
      currency: price.currency,
      amount: price.amount,
      revision: offer.revision,
      ...(storedPack ? { storedPackId: storedPack.packInstanceId } : {}),
    });
    return {
      offerId,
      currency: price.currency,
      amount: price.amount,
      rewards: storedPack ? [] : rewards,
      storedPack: storedPack ?? null,
      economy: publicEconomy(nextEconomy, now),
      inventory: nextInventory,
    };
  });
}

/** Achat d'un livre de booster sans ouverture immédiate : ajouté au stock dans Ma collection. */
export async function buyBoosterBookHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const boosterId = requiredString(data, "boosterId", 64);
  return runIdempotent(uid, "buyBoosterBook", data.idempotencyKey, async (transaction, now) => {
    const defRef = db.doc(`booster_definitions/${boosterId}`);
    const [state, definitionSnap] = await Promise.all([economyAndInventory(transaction, uid, now), transaction.get(defRef)]);
    const definition = (definitionSnap.exists ? definitionSnap.data() : boosterFallback(boosterId)) as BoosterDefinition | undefined;
    if (!definition?.published) throw new HttpsError("not-found", "BOOSTER_UNAVAILABLE");
    const price = definition.prices.find((candidate) => candidate.currency === "cauris");
    if (!price) throw new HttpsError("failed-precondition", "XAF_REQUIRES_CHECKOUT");
    if (state.economy.spendingBlocked || state.economy.debtCauris > 0) throw new HttpsError("failed-precondition", "SPENDING_BLOCKED");
    if (state.economy.cauris < price.amount) throw new HttpsError("resource-exhausted", "INSUFFICIENT_CAURIS");
    const nextEconomy = { ...state.economy, cauris: state.economy.cauris - price.amount };
    const nextBooks = { ...(state.inventory.boosterBooks ?? {}) } as Record<string, number>;
    nextBooks[boosterId] = Number(nextBooks[boosterId] ?? 0) + 1;
    const nextInventory = { ...state.inventory, boosterBooks: nextBooks };
    transaction.set(state.economyRef, nextEconomy, { merge: false });
    transaction.set(state.inventoryRef, { ...nextInventory, updatedAt: now }, { merge: false });
    ledger(transaction, uid, stableId(uid, "buy-booster", String(data.idempotencyKey)), "buyBoosterBook", { cauris: -price.amount }, nextEconomy, now, {
      boosterId,
      revision: definition.revision,
    });
    return {
      boosterId,
      title: definition.title,
      ownedCount: nextBooks[boosterId],
      economy: publicEconomy(nextEconomy, now),
      inventory: nextInventory,
    };
  });
}

/** Ouvre un pack scellé stocké dans Ma collection et applique ses récompenses. */
export async function openPackHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const packInstanceId = requiredString(data, "packInstanceId", 96);
  return runIdempotent(uid, "openPack", data.idempotencyKey, async (transaction, now) => {
    const packRef = db.doc(`sealed_packs/${packInstanceId}`);
    const [state, packSnap] = await Promise.all([economyAndInventory(transaction, uid, now), transaction.get(packRef)]);
    if (!packSnap.exists || packSnap.get("uid") !== uid) throw new HttpsError("not-found", "PACK_NOT_FOUND");
    if (packSnap.get("status") !== "sealed") throw new HttpsError("failed-precondition", "PACK_ALREADY_OPENED");
    const rewards = (packSnap.get("rewards") ?? []) as Reward[];
    const existingPacks = Array.isArray(state.inventory.packs) ? (state.inventory.packs as StoredPack[]) : [];
    const remainingPacks = existingPacks.filter((entry) => entry.packInstanceId !== packInstanceId);
    let nextEconomy = state.economy;
    let nextInventory = { ...state.inventory, packs: remainingPacks };
    for (const reward of rewards) {
      ({ economy: nextEconomy, inventory: nextInventory } = applyReward(nextEconomy, nextInventory, reward, now));
    }
    transaction.set(state.economyRef, nextEconomy, { merge: false });
    transaction.set(state.inventoryRef, { ...nextInventory, updatedAt: now }, { merge: false });
    transaction.update(packRef, { status: "opened", openedAt: now, updatedAt: now });
    ledger(
      transaction,
      uid,
      stableId(uid, "open-pack", packInstanceId),
      "openPack",
      { nkap: nextEconomy.nkap - state.economy.nkap, cauris: nextEconomy.cauris - state.economy.cauris },
      nextEconomy,
      now,
      { packInstanceId, offerId: String(packSnap.get("offerId") ?? ""), rewards },
    );
    return {
      packInstanceId,
      offerId: String(packSnap.get("offerId") ?? ""),
      title: String(packSnap.get("title") ?? "Pack"),
      rewards,
      economy: publicEconomy(nextEconomy, now),
      inventory: nextInventory,
    };
  });
}

const BATCH_OPEN_LIMIT = 40;

/** Ouvre plusieurs packs/sacs scellés d'un seul coup (par type/offre ou tous les packs du joueur). */
export async function openAllPacksHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const offerId = optionalString(data, "offerId", 96);
  const titleFilter = optionalString(data, "title", 120);
  const maxCount = data.maxCount !== undefined ? integer(data, "maxCount", 1, BATCH_OPEN_LIMIT) : BATCH_OPEN_LIMIT;

  return runIdempotent(uid, "openAllPacks", data.idempotencyKey, async (transaction, now) => {
    const state = await economyAndInventory(transaction, uid, now);
    const existingPacks = Array.isArray(state.inventory.packs) ? (state.inventory.packs as StoredPack[]) : [];
    const matching = existingPacks.filter(
      (entry) => (!offerId || entry.offerId === offerId) && (!titleFilter || entry.title === titleFilter),
    );
    if (matching.length === 0) throw new HttpsError("failed-precondition", "NO_PACKS_TO_OPEN");

    const batch = matching.slice(0, maxCount);
    const batchRefs = batch.map((entry) => db.doc(`sealed_packs/${entry.packInstanceId}`));
    const packSnaps = await Promise.all(batchRefs.map((ref) => transaction.get(ref)));

    const processedIds = new Set<string>();
    const openedRefs: Array<ReturnType<typeof db.doc>> = [];
    const allRewards: Reward[] = [];
    let openedCount = 0;
    let firstTitle = batch[0]?.title ?? "Packs";
    let firstOfferId = offerId ?? batch[0]?.offerId ?? "";

    let nextEconomy = state.economy;
    let nextInventory = { ...state.inventory };

    for (let i = 0; i < batch.length; i += 1) {
      const entry = batch[i];
      const snap = packSnaps[i];
      if (!snap.exists || snap.get("uid") !== uid || snap.get("status") !== "sealed") {
        // Retire une éventuelle référence obsolète déjà ouverte pour assainir l'inventaire.
        processedIds.add(entry.packInstanceId);
        continue;
      }
      processedIds.add(entry.packInstanceId);
      openedRefs.push(batchRefs[i]);
      openedCount += 1;
      if (openedCount === 1) {
        firstTitle = String(snap.get("title") ?? entry.title ?? "Pack");
        firstOfferId = String(snap.get("offerId") ?? entry.offerId ?? "");
      }
      const rewards = (snap.get("rewards") ?? []) as Reward[];
      allRewards.push(...rewards);
    }

    const remainingPacks = existingPacks.filter((entry) => !processedIds.has(entry.packInstanceId));
    nextInventory = { ...nextInventory, packs: remainingPacks };

    if (openedCount === 0) {
      transaction.set(state.inventoryRef, { ...nextInventory, updatedAt: now }, { merge: false });
      throw new HttpsError("failed-precondition", "PACK_ALREADY_OPENED");
    }

    for (const reward of allRewards) {
      ({ economy: nextEconomy, inventory: nextInventory } = applyReward(nextEconomy, nextInventory, reward, now));
    }

    transaction.set(state.economyRef, nextEconomy, { merge: false });
    transaction.set(state.inventoryRef, { ...nextInventory, updatedAt: now }, { merge: false });
    for (const packRef of openedRefs) {
      transaction.update(packRef, { status: "opened", openedAt: now, updatedAt: now });
    }

    const mergedRewards = aggregateRewards(allRewards);
    const remainingMatchingCount = remainingPacks.filter(
      (entry) => (!offerId || entry.offerId === offerId) && (!titleFilter || entry.title === titleFilter),
    ).length;

    ledger(
      transaction,
      uid,
      stableId(uid, "open-all-packs", String(data.idempotencyKey)),
      "openAllPacks",
      { nkap: nextEconomy.nkap - state.economy.nkap, cauris: nextEconomy.cauris - state.economy.cauris },
      nextEconomy,
      now,
      { openedCount, offerId: offerId ?? null, rewardsCount: allRewards.length },
    );

    return {
      openedCount,
      remainingMatchingCount,
      offerId: firstOfferId,
      title: openedCount > 1 && !offerId ? `${openedCount} packs ouverts` : firstTitle,
      rewards: mergedRewards,
      economy: publicEconomy(nextEconomy, now),
      inventory: nextInventory,
    };
  });
}

/** Active un ou plusieurs pass d'énergie illimitée stockés dans Ma collection. */
export async function useEnergyPassHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const durationMinutes = integer(data, "durationMinutes", 1, 60 * 24 * 30);
  const useAll = data.useAll === true;
  const requestedQty = data.quantity !== undefined ? integer(data, "quantity", 1, 100) : 1;
  return runIdempotent(uid, "useEnergyPass", data.idempotencyKey, async (transaction, now) => {
    const state = await economyAndInventory(transaction, uid, now);
    const key = String(durationMinutes);
    const energyPasses = { ...(state.inventory.energyPasses ?? {}) } as Record<string, number>;
    const owned = Number(energyPasses[key] ?? 0);
    if (owned < 1) throw new HttpsError("resource-exhausted", "ENERGY_PASS_NOT_OWNED");
    const usedCount = useAll ? Math.min(owned, 100) : Math.min(owned, requestedQty);
    if (usedCount < requestedQty && !useAll) throw new HttpsError("resource-exhausted", "ENERGY_PASS_NOT_OWNED");
    const remaining = owned - usedCount;
    if (remaining <= 0) delete energyPasses[key];
    else energyPasses[key] = remaining;
    const totalMinutes = durationMinutes * usedCount;
    const nextEconomy: PlayerEconomy = {
      ...state.economy,
      energy: extendUnlimitedEnergy(state.economy.energy, totalMinutes * 60_000, now),
    };
    const nextInventory = { ...state.inventory, energyPasses };
    transaction.set(state.economyRef, nextEconomy, { merge: false });
    transaction.set(state.inventoryRef, { ...nextInventory, updatedAt: now }, { merge: false });
    ledger(transaction, uid, stableId(uid, "use-energy-pass", String(data.idempotencyKey)), "useEnergyPass", {}, nextEconomy, now, {
      durationMinutes,
      usedCount,
      totalMinutes,
      unlimitedUntil: nextEconomy.energy.unlimitedUntil,
    });
    return {
      durationMinutes,
      usedCount,
      totalMinutes,
      unlimitedUntil: nextEconomy.energy.unlimitedUntil,
      economy: publicEconomy(nextEconomy, now),
      inventory: nextInventory,
    };
  });
}

function chooseRarity(definition: BoosterDefinition, pityCount: number): CardRarity {
  const forcedMinimum = pityCount + 1 >= definition.pity.threshold ? definition.pity.minimumRarity : definition.minimumRarity;
  return enforceMinimumRarity(pickWeighted(definition.rarityWeights, randomRoll()), forcedMinimum);
}

export async function openBoosterBookHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  await ensurePowerCatalogFresh();
  const data = asObject(request.data);
  const boosterId = requiredString(data, "boosterId", 64);
  const openingId = stableId(uid, "booster", String(data.idempotencyKey));
  return runIdempotent(uid, "openBoosterBook", data.idempotencyKey, async (transaction, now) => {
    const defRef = db.doc(`booster_definitions/${boosterId}`);
    const openingRef = db.doc(`booster_openings/${openingId}`);
    const [state, definitionSnap, existingOpening] = await Promise.all([
      economyAndInventory(transaction, uid, now), transaction.get(defRef), transaction.get(openingRef),
    ]);
    if (existingOpening.exists) return { openingId, status: existingOpening.get("status") };
    const definition = (definitionSnap.exists ? definitionSnap.data() : boosterFallback(boosterId)) as BoosterDefinition | undefined;
    if (!definition?.published) throw new HttpsError("not-found", "BOOSTER_UNAVAILABLE");
    let nextEconomy = { ...state.economy, pity: { ...state.economy.pity } };
    const nextInventory = { ...state.inventory, boosterBooks: { ...(state.inventory.boosterBooks ?? {}) } };
    const ownedBooks = Number(nextInventory.boosterBooks[boosterId] ?? 0);
    const requireOwned = data.requireOwned === true;
    if (ownedBooks > 0) nextInventory.boosterBooks[boosterId] = ownedBooks - 1;
    else if (requireOwned) throw new HttpsError("failed-precondition", "BOOSTER_NOT_OWNED");
    else {
      const price = definition.prices.find((candidate) => candidate.currency === "cauris");
      if (!price || nextEconomy.cauris < price.amount) throw new HttpsError("resource-exhausted", "INSUFFICIENT_CAURIS");
      if (nextEconomy.spendingBlocked) throw new HttpsError("failed-precondition", "SPENDING_BLOCKED");
      nextEconomy = { ...nextEconomy, cauris: nextEconomy.cauris - price.amount };
    }
    const pityCount = Number(nextEconomy.pity[boosterId] ?? 0);
    const slots = Array.from({ length: 9 }, (_, position) => {
      const rarity = chooseRarity(definition, pityCount);
      return { position, rarity, cardId: pickCard(rarity) };
    });
    transaction.set(state.economyRef, nextEconomy, { merge: false });
    transaction.set(state.inventoryRef, { ...nextInventory, updatedAt: now }, { merge: false });
    transaction.create(openingRef, { uid, boosterId, definitionRevision: definition.revision, slots, status: "awaiting_choice", createdAt: now, updatedAt: now });
    ledger(transaction, uid, stableId(uid, "booster-debit", openingId), "openBoosterBook", { cauris: nextEconomy.cauris - state.economy.cauris }, nextEconomy, now, { boosterId, openingId });
    return { openingId, status: "awaiting_choice", positions: Array.from({ length: 9 }, (_, position) => position) };
  });
}

export async function chooseBoosterCardHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const openingId = requiredString(data, "openingId", 128);
  const position = Number(data.position);
  if (!Number.isInteger(position) || position < 0 || position > 8) throw new HttpsError("invalid-argument", "INVALID_POSITION");
  return runIdempotent(uid, "chooseBoosterCard", data.idempotencyKey, async (transaction, now) => {
    const openingRef = db.doc(`booster_openings/${openingId}`);
    const [state, openingSnap] = await Promise.all([economyAndInventory(transaction, uid, now), transaction.get(openingRef)]);
    if (!openingSnap.exists || openingSnap.get("uid") !== uid) throw new HttpsError("not-found", "OPENING_NOT_FOUND");
    if (openingSnap.get("status") !== "awaiting_choice") {
      return { openingId, reward: openingSnap.get("chosen"), duplicateCompensation: openingSnap.get("duplicateCompensation") ?? 0 };
    }
    const slots = openingSnap.get("slots") as Array<{ position: number; rarity: CardRarity; cardId: string }>;
    const chosen = slots.find((slot) => slot.position === position);
    if (!chosen) throw new HttpsError("invalid-argument", "INVALID_POSITION");
    const alreadyOwned = Boolean(state.inventory.cards?.[chosen.cardId]);
    const applied = applyReward(state.economy, state.inventory, { type: "card", cardId: chosen.cardId, rarity: chosen.rarity }, now);
    const boosterId = String(openingSnap.get("boosterId"));
    const definition = boosterFallback(boosterId);
    const rarityOrder: CardRarity[] = ["village", "notable", "chef", "ancetre"];
    const metPity = definition ? rarityOrder.indexOf(chosen.rarity) >= rarityOrder.indexOf(definition.pity.minimumRarity) : true;
    applied.economy.pity[boosterId] = metPity ? 0 : Number(applied.economy.pity[boosterId] ?? 0) + 1;
    transaction.set(state.economyRef, applied.economy, { merge: false });
    transaction.set(state.inventoryRef, { ...applied.inventory, updatedAt: now }, { merge: false });
    const compensation = applied.economy.cauris - state.economy.cauris;
    transaction.update(openingRef, { status: "chosen", chosen, chosenAt: now, updatedAt: now, slots: [], duplicateCompensation: alreadyOwned ? compensation : 0 });
    ledger(transaction, uid, stableId(uid, "booster-choice", openingId), "chooseBoosterCard", { cauris: compensation }, applied.economy, now, { openingId, cardId: chosen.cardId, rarity: chosen.rarity, duplicate: alreadyOwned });
    return { openingId, reward: chosen, duplicateCompensation: alreadyOwned ? compensation : 0, economy: publicEconomy(applied.economy, now) };
  });
}

/** Ouvre tous les livres de boosters possédés (d'un type précis ou de tous types) en une seule transaction. */
export async function openAllBoosterBooksHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  await ensurePowerCatalogFresh();
  const data = asObject(request.data);
  const boosterIdFilter = optionalString(data, "boosterId", 64);
  const maxCount = data.maxCount !== undefined ? integer(data, "maxCount", 1, BATCH_OPEN_LIMIT) : BATCH_OPEN_LIMIT;

  return runIdempotent(uid, "openAllBoosterBooks", data.idempotencyKey, async (transaction, now) => {
    const state = await economyAndInventory(transaction, uid, now);
    const ownedMap = { ...(state.inventory.boosterBooks ?? {}) } as Record<string, number>;
    const candidateIds = boosterIdFilter
      ? [boosterIdFilter]
      : Object.keys(ownedMap).filter((id) => Number(ownedMap[id] ?? 0) > 0);

    const plan: Array<{ boosterId: string; count: number }> = [];
    let plannedTotal = 0;
    for (const id of candidateIds) {
      const available = Math.max(0, Math.floor(Number(ownedMap[id] ?? 0)));
      if (available <= 0) continue;
      const take = Math.min(available, maxCount - plannedTotal);
      if (take > 0) {
        plan.push({ boosterId: id, count: take });
        plannedTotal += take;
      }
      if (plannedTotal >= maxCount) break;
    }

    if (plannedTotal === 0) throw new HttpsError("failed-precondition", "BOOSTER_NOT_OWNED");

    const defSnaps = await Promise.all(plan.map((item) => transaction.get(db.doc(`booster_definitions/${item.boosterId}`))));
    const definitions = new Map<string, BoosterDefinition>();
    for (let i = 0; i < plan.length; i += 1) {
      const id = plan[i].boosterId;
      const snap = defSnaps[i];
      const def = (snap.exists ? snap.data() : boosterFallback(id)) as BoosterDefinition | undefined;
      if (!def?.published) throw new HttpsError("not-found", "BOOSTER_UNAVAILABLE");
      definitions.set(id, def);
    }

    const rarityOrder: CardRarity[] = ["village", "notable", "chef", "ancetre"];
    let nextEconomy: PlayerEconomy = { ...state.economy, pity: { ...state.economy.pity } };
    let nextInventory: Record<string, unknown> & { boosterBooks: Record<string, number> } = {
      ...state.inventory,
      boosterBooks: { ...ownedMap },
    };

    const results: Array<{
      boosterId: string;
      cardId: string;
      rarity: CardRarity;
      isNew: boolean;
      duplicateCompensation: number;
    }> = [];
    let newCardsCount = 0;
    let totalDuplicateCauris = 0;

    for (const item of plan) {
      const definition = definitions.get(item.boosterId)!;
      const currentOwned = Number(nextInventory.boosterBooks[item.boosterId] ?? 0);
      const afterOwned = Math.max(0, currentOwned - item.count);
      if (afterOwned <= 0) delete nextInventory.boosterBooks[item.boosterId];
      else nextInventory.boosterBooks[item.boosterId] = afterOwned;

      for (let draw = 0; draw < item.count; draw += 1) {
        const pityCount = Number(nextEconomy.pity[item.boosterId] ?? 0);
        const rarity = chooseRarity(definition, pityCount);
        const cardId = pickCard(rarity);
        const alreadyOwned = Boolean((nextInventory.cards as Record<string, unknown> | undefined)?.[cardId]);
        const caurisBefore = nextEconomy.cauris;
        const applied = applyReward(nextEconomy, nextInventory, { type: "card", cardId, rarity }, now);
        nextEconomy = applied.economy;
        nextInventory = applied.inventory;
        const compensation = alreadyOwned ? nextEconomy.cauris - caurisBefore : 0;
        const metPity = rarityOrder.indexOf(rarity) >= rarityOrder.indexOf(definition.pity.minimumRarity);
        nextEconomy.pity[item.boosterId] = metPity ? 0 : pityCount + 1;
        if (alreadyOwned) totalDuplicateCauris += compensation;
        else newCardsCount += 1;
        results.push({
          boosterId: item.boosterId,
          cardId,
          rarity,
          isNew: !alreadyOwned,
          duplicateCompensation: compensation,
        });
      }
    }

    const remainingMatchingCount = boosterIdFilter
      ? Math.max(0, Number(nextInventory.boosterBooks[boosterIdFilter] ?? 0))
      : Object.values(nextInventory.boosterBooks).reduce((sum, n) => sum + Math.max(0, Number(n ?? 0)), 0);

    transaction.set(state.economyRef, nextEconomy, { merge: false });
    transaction.set(state.inventoryRef, { ...nextInventory, updatedAt: now }, { merge: false });
    ledger(
      transaction,
      uid,
      stableId(uid, "open-all-books", String(data.idempotencyKey)),
      "openAllBoosterBooks",
      { cauris: nextEconomy.cauris - state.economy.cauris },
      nextEconomy,
      now,
      { openedCount: results.length, boosterId: boosterIdFilter ?? null, newCardsCount, totalDuplicateCauris },
    );

    return {
      openedCount: results.length,
      remainingMatchingCount,
      boosterId: boosterIdFilter ?? null,
      results,
      newCardsCount,
      totalDuplicateCauris,
      economy: publicEconomy(nextEconomy, now),
      inventory: nextInventory,
    };
  });
}

function deterministicGridRarity(uid: string, day: string, position: number): CardRarity {
  const secret = process.env.NJAMBO_GRID_SECRET || process.env.GCLOUD_PROJECT || "emulator-only-secret";
  const hex = createHmac("sha256", secret).update(`${uid}:${day}:${position}`).digest("hex").slice(0, 12);
  const roll = Number.parseInt(hex, 16) / 0xffffffffffff;
  return pickWeighted(DAILY_GRID_WEIGHTS, Math.min(0.999999999, roll));
}

function deterministicGridCard(uid: string, day: string, position: number, rarity: CardRarity): string {
  const secret = process.env.NJAMBO_GRID_SECRET || process.env.GCLOUD_PROJECT || "emulator-only-secret";
  const hex = createHmac("sha256", secret).update(`${uid}:${day}:${position}:card`).digest("hex").slice(0, 12);
  const pool = boosterCardPool(rarity);
  return pool[Number.parseInt(hex, 16) % pool.length];
}

export async function buyDailyGridSlotHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  await ensurePowerCatalogFresh();
  const data = asObject(request.data);
  const position = Number(data.position);
  if (!Number.isInteger(position) || position < 0 || position > 8) throw new HttpsError("invalid-argument", "INVALID_POSITION");
  return runIdempotent(uid, "buyDailyGridSlot", data.idempotencyKey, async (transaction, now) => {
    const day = doualaDayKey(now);
    const rotationRef = db.doc(`daily_rotations/${day}/players/${uid}`);
    const orderId = optionalString(data, "orderId", 96);
    const orderRef = orderId ? db.doc(`orders/${orderId}`) : null;
    const [state, rotationSnap, orderSnap] = await Promise.all([
      economyAndInventory(transaction, uid, now), transaction.get(rotationRef), orderRef ? transaction.get(orderRef) : Promise.resolve(null),
    ]);
    const purchased = (rotationSnap.get("purchased") ?? {}) as Record<string, unknown>;
    const duplicateCompensations = (rotationSnap.get("duplicateCompensations") ?? {}) as Record<string, number>;
    if (purchased[position]) {
      return {
        day,
        position,
        reward: purchased[position],
        duplicateCompensation: Number(duplicateCompensations[position] ?? 0),
        economy: publicEconomy(state.economy, now),
      };
    }
    const paidWithXaf = Boolean(orderRef && orderSnap?.exists && orderSnap.get("uid") === uid && orderSnap.get("offerId") === "daily_grid_slot_xaf" && orderSnap.get("status") === "paid" && !orderSnap.get("consumedAt"));
    if (!paidWithXaf && (state.economy.spendingBlocked || state.economy.cauris < 15)) throw new HttpsError("resource-exhausted", "INSUFFICIENT_CAURIS");
    const rarity = deterministicGridRarity(uid, day, position);
    const reward = { type: "card" as const, cardId: deterministicGridCard(uid, day, position, rarity), rarity };
    const alreadyOwned = Boolean(state.inventory.cards?.[reward.cardId]);
    const charged = { ...state.economy, cauris: state.economy.cauris - (paidWithXaf ? 0 : 15) };
    const applied = applyReward(charged, state.inventory, reward, now);
    const duplicateCompensation = alreadyOwned ? applied.economy.cauris - charged.cauris : 0;
    transaction.set(state.economyRef, applied.economy, { merge: false });
    transaction.set(state.inventoryRef, { ...applied.inventory, updatedAt: now }, { merge: false });
    transaction.set(rotationRef, {
      uid,
      day,
      purchased: { ...purchased, [position]: reward },
      duplicateCompensations: { ...duplicateCompensations, [position]: duplicateCompensation },
      updatedAt: now,
    }, { merge: true });
    if (paidWithXaf && orderRef) transaction.update(orderRef, { consumedAt: now, consumedFor: `daily_grid:${day}:${position}`, updatedAt: now });
    ledger(transaction, uid, stableId(uid, "daily-grid", day, String(position)), "buyDailyGridSlot", { cauris: applied.economy.cauris - state.economy.cauris }, applied.economy, now, { day, position, reward, duplicateCompensation });
    return { day, position, reward, duplicateCompensation, economy: publicEconomy(applied.economy, now) };
  });
}

export async function spinLoyaltyWheelHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  return runIdempotent(uid, "spinLoyaltyWheel", data.idempotencyKey, async (transaction, now) => {
    const state = await economyAndInventory(transaction, uid, now);
    if (state.economy.daily.availableSpins < 1) throw new HttpsError("failed-precondition", "NO_SPIN_AVAILABLE");
    const reward = pickWeighted(WHEEL_REWARDS, randomRoll());
    const consumed = { ...state.economy, daily: { ...state.economy.daily, availableSpins: state.economy.daily.availableSpins - 1 } };
    const applied = applyReward(consumed, state.inventory, reward, now);
    transaction.set(state.economyRef, applied.economy, { merge: false });
    transaction.set(state.inventoryRef, { ...applied.inventory, updatedAt: now }, { merge: false });
    ledger(transaction, uid, stableId(uid, "wheel", String(data.idempotencyKey)), "spinLoyaltyWheel", { nkap: applied.economy.nkap - state.economy.nkap, cauris: applied.economy.cauris - state.economy.cauris }, applied.economy, now, { reward });
    return { reward, economy: publicEconomy(applied.economy, now), inventory: applied.inventory };
  });
}

export async function equipPowerCardsHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  await ensurePowerCatalogFresh();
  const data = asObject(request.data);
  const rawCardIds = data.cardIds;
  if (!Array.isArray(rawCardIds) || rawCardIds.length > 8 || rawCardIds.some((value) => typeof value !== "string" || value.length > 64)) {
    throw new HttpsError("invalid-argument", "INVALID_EQUIPPED_CARDS");
  }
  const cardIds = [...new Set(rawCardIds as string[])];
  if (cardIds.length !== rawCardIds.length) throw new HttpsError("invalid-argument", "DUPLICATE_EQUIPPED_CARD");
  return runIdempotent(uid, "equipPowerCards", data.idempotencyKey, async (transaction, now) => {
    const gameplay = normalizeGameplayConfig((await transaction.get(db.doc("runtime_config/gameplay"))).data());
    if (cardIds.length > gameplay.maxEquippedPowers) throw new HttpsError("invalid-argument", "INVALID_EQUIPPED_CARDS");
    const state = await economyAndInventory(transaction, uid, now);
    const ownedCards = (state.inventory.cards ?? {}) as Record<string, unknown>;
    if (cardIds.some((cardId) => !ownedCards[cardId])) throw new HttpsError("failed-precondition", "CARD_NOT_OWNED");
    if (cardIds.some((cardId) => !getPowerModule(cardId))) throw new HttpsError("failed-precondition", "UNKNOWN_POWER_CARD");
    const inventory = { ...state.inventory, equippedCards: cardIds, updatedAt: now };
    transaction.set(state.inventoryRef, inventory, { merge: false });
    return { equippedCards: cardIds };
  });
}

export async function joinEventHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const eventId = requiredString(data, "eventId", 96);
  const runId = stableId(uid, eventId, String(data.idempotencyKey)).slice(0, 40);
  const result = await joinEventTransaction(uid, eventId, runId, data.idempotencyKey);
  // Défis entre amis (phase 7) : ce nouveau parcours compte pour les duels acceptés.
  try { await bindChallengeRuns(uid, eventId, result.runId); } catch (error) { console.error("bindChallengeRuns", error); }
  return result;
}

function joinEventTransaction(uid: string, eventId: string, runId: string, idempotencyKey: unknown) {
  return runIdempotent(uid, "joinEvent", idempotencyKey, async (transaction, now) => {
    const eventRef = db.doc(`events/${eventId}`);
    const [state, eventSnap] = await Promise.all([economyAndInventory(transaction, uid, now), transaction.get(eventRef)]);
    const activeRevision = Number(eventSnap.get("activeRevision") ?? 1);
    const versionRef = db.doc(`event_versions/${eventId}_v${activeRevision}`);
    const versionSnap = await transaction.get(versionRef);
    const rawVersion = versionSnap.exists ? versionSnap.data() : eventFallback(eventId);
    const version: EventVersion | undefined = rawVersion ? normalizeEventVersion(rawVersion) : undefined;
    if (!version?.published || version.startsAt > now || version.endsAt <= now) throw new HttpsError("not-found", "EVENT_UNAVAILABLE");
    const tickets = { bronze: 0, argent: 0, or: 0, ...(state.inventory.tickets ?? {}) };
    if (Number(tickets[version.ticketTier]) < 1) throw new HttpsError("resource-exhausted", "TICKET_REQUIRED");
    tickets[version.ticketTier] = Number(tickets[version.ticketTier]) - 1;
    const ticketStatus = version.mode === "pve" ? "consumed" : "reserved";
    transaction.set(state.inventoryRef, { ...state.inventory, tickets, updatedAt: now }, { merge: false });
    transaction.create(db.doc(`event_runs/${runId}`), {
      uid, eventId, eventRevision: version.revision, versionSnapshot: version,
      mode: version.mode, status: version.mode === "pvp" ? "matchmaking" : "active",
      ticketTier: version.ticketTier, ticketStatus, stageIndex: 0, losses: 0,
      claimedRewardKeys: [], createdAt: now, updatedAt: now,
    });
    return { runId, event: version, ticketStatus };
  });
}

export async function leaveEventHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const runId = requiredString(data, "runId", 96);
  return runIdempotent(uid, "leaveEvent", data.idempotencyKey, async (transaction, now) => {
    const runRef = db.doc(`event_runs/${runId}`);
    const [state, runSnap] = await Promise.all([economyAndInventory(transaction, uid, now), transaction.get(runRef)]);
    if (!runSnap.exists || runSnap.get("uid") !== uid) throw new HttpsError("not-found", "EVENT_RUN_NOT_FOUND");
    const currentMatchId = runSnap.get("currentMatchId");
    if (typeof currentMatchId === "string" && currentMatchId) {
      const match = await transaction.get(db.doc(`matches/${currentMatchId}`));
      // Le groupe a pu démarrer pendant le clic Quitter : le client doit
      // abandonner ce match, jamais marquer son parcours « left » derrière lui.
      if (match.exists && ["playing", "between_rounds"].includes(String(match.get("status")))) return { runId, ticketReturned: false, matchId: currentMatchId };
    }
    // Nettoie aussi la file PvP si le joueur y figurait.
    const rawVersion = runSnap.get("versionSnapshot");
    const runVersion = rawVersion ? normalizeEventVersion(rawVersion) : null;
    const stageIndex = Number(runSnap.get("stageIndex") ?? 0);
    const queueRef = runVersion?.mode === "pvp"
      ? db.doc(`event_matchmaking/${runVersion.eventId}_v${runVersion.revision}_s${stageIndex}`)
      : null;
    const queueSnap = queueRef ? await transaction.get(queueRef) : null;
    const remainingEntries = queueSnap?.exists
      ? ((queueSnap.get("entries") ?? []) as Array<{ uid: string; runId: string; joinedAt: number }>)
        .filter((entry) => entry.uid !== uid && entry.runId !== runId)
      : null;
    const refundable = reservedTicketIsRefundable(String(runSnap.get("ticketStatus")), runSnap.get("firstMatchId"));
    let inventory = state.inventory;
    if (refundable) {
      const tier = String(runSnap.get("ticketTier"));
      const tickets = { bronze: 0, argent: 0, or: 0, ...(inventory.tickets ?? {}) } as Record<string, number>;
      tickets[tier] = Number(tickets[tier] ?? 0) + 1;
      inventory = { ...inventory, tickets };
      transaction.set(state.inventoryRef, { ...inventory, updatedAt: now }, { merge: false });
    }
    if (queueRef && remainingEntries) {
      transaction.set(queueRef, { entries: remainingEntries, updatedAt: now }, { merge: true });
    }
    transaction.update(runRef, { status: "left", ticketStatus: refundable ? "returned" : runSnap.get("ticketStatus"), matchmaking: null, leftAt: now, updatedAt: now });
    return { runId, ticketReturned: refundable };
  });
}

const MOBILE_MONEY_CHANNELS = new Set([
  "MTN_MOMO",
  "ORANGE_MONEY",
  "MOOV_MONEY",
  "AIRTEL_MONEY",
  "WAVE",
]);

function normalizeMsisdnInput(raw: string, dialCode?: string): string {
  const digits = raw.replace(/\D+/g, "");
  if (!digits) return "";
  if (dialCode && !digits.startsWith(dialCode) && digits.length <= 10) {
    return `${dialCode}${digits}`;
  }
  return digits;
}

export async function createPaymentIntentHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const offerId = requiredString(data, "offerId", 96);
  const provider = requiredString(data, "provider", 32);

  /* ─── Flux réel BisoPay (Sandbox ou Live, piloté par server_secrets/bisopay) ─── */
  if (isBisoPayProvider(provider)) {
    const channelRaw = requiredString(data, "channel", 32).toUpperCase();
    if (!isValidBisoPayChannel(channelRaw)) {
      throw new HttpsError("invalid-argument", "INVALID_BISOPAY_CHANNEL");
    }
    const rawKey = requiredString(data, "idempotencyKey", 160);
    const requestedCountry = (optionalString(data, "country", 8) ?? "CM").toUpperCase();
    const playerCountry = findPlayerCountry(requestedCountry);
    const requestedDisplayCurrency = (optionalString(data, "displayCurrency", 8) ?? playerCountry.displayCurrency).toUpperCase();
    const rawMsisdn = optionalString(data, "msisdn", 32) ?? "";
    const msisdn = rawMsisdn ? normalizeMsisdnInput(rawMsisdn, playerCountry.dialCode) : "";
    if (MOBILE_MONEY_CHANNELS.has(channelRaw) && (msisdn.length < 9 || msisdn.length > 15)) {
      throw new HttpsError("invalid-argument", "INVALID_MSISDN");
    }
    const returnUrl = optionalString(data, "returnUrl", 512);
    const customerNameInput = optionalString(data, "customerName", 96);
    const customerEmailInput = optionalString(data, "customerEmail", 160);
    const accountEmail = (await resolveActorEmail(request)) ?? undefined;
    const receiptEmail = customerEmailInput ?? accountEmail;
    const isAdmin = request.auth?.token.admin === true;

    const orderId = stableId(uid, offerId, rawKey).slice(0, 40);

    // Phase 1 : transaction rapide pour valider, calculer le prix serveur et créer la commande en `pending`.
    const prepared = await db.runTransaction(async (transaction) => {
      const now = Date.now();
      const orderRef = db.doc(`orders/${orderId}`);
      const intentRef = db.doc(`payment_intents/${orderId}`);
      const [existingOrder, existingIntent, userSnap, pricingSnap, secretsSnap] = await Promise.all([
        transaction.get(orderRef),
        transaction.get(intentRef),
        transaction.get(db.doc(`users/${uid}`)),
        transaction.get(db.doc(`runtime_config/${ECONOMY_PRICING_DOC}`)),
        transaction.get(db.doc(BISOPAY_SECRETS_DOC)),
      ]);

      // Replay idempotent si déjà initialisé côté BisoPay.
      if (existingOrder.exists && existingOrder.get("uid") === uid) {
        return {
          replayed: true as const,
          order: existingOrder.data() ?? {},
          intent: existingIntent.data() ?? {},
        };
      }

      if (userSnap.get("ageBand") !== "18_plus") {
        throw new HttpsError("permission-denied", "CHECKOUT_REQUIRES_ADULT_CONFIRMATION");
      }

      const serverConfig = normalizeBisoPayServerConfig(secretsSnap.exists ? secretsSnap.data() : undefined);
      const env = serverConfig.mode;
      const secretKey = decryptSecret((env === "live" ? serverConfig.live : serverConfig.sandbox).secretKey);
      if (!secretKey) {
        throw new HttpsError("failed-precondition", "BISOPAY_NOT_CONFIGURED");
      }
      if (env === "sandbox" && !isAllowedInSandbox(serverConfig, { admin: isAdmin, email: accountEmail })) {
        throw new HttpsError("permission-denied", "SANDBOX_RESTRICTED");
      }

      const pricing = normalizeEconomyPricing(pricingSnap.exists ? pricingSnap.data() : undefined);
      const customerName = customerNameInput ?? (typeof userSnap.get("name") === "string" ? String(userSnap.get("name")) : "Joueur Njambo");

      if (offerId.startsWith(SEASON_PREMIUM_PREFIX)) {
        const seasonId = offerId.slice(SEASON_PREMIUM_PREFIX.length);
        const [seasonSnap, progressSnap] = await Promise.all([
          transaction.get(db.doc(`seasons/${seasonId}`)),
          transaction.get(db.doc(`season_progress/${seasonId}_${uid}`)),
        ]);
        const season = normalizeSeason({ ...(seasonSnap.data() ?? {}), id: seasonId });
        if (!seasonSnap.exists || !season.published || seasonPhase(season, now) !== "live" || season.premiumPriceXaf <= 0) {
          throw new HttpsError("not-found", "SEASON_PREMIUM_UNAVAILABLE");
        }
        if (progressSnap.get("premium") === true) {
          throw new HttpsError("already-exists", "SEASON_PREMIUM_OWNED");
        }
        const quote = quoteFiatFromXaf(season.premiumPriceXaf, requestedDisplayCurrency, pricing, {
          settlementCurrencyOverride: playerCountry.settlementCurrency,
        });
        transaction.create(orderRef, {
          uid,
          offerId,
          offerTitle: `Passe premium · ${season.title}`,
          kind: "season_premium",
          seasonId,
          environment: env,
          provider: "bisopay",
          channel: channelRaw,
          country: playerCountry.code,
          settlementCountry: playerCountry.settlementCountry,
          currency: quote.settlementCurrency,
          amount: quote.settlementAmount,
          amountXaf: quote.pivotXafAmount,
          displayAmount: quote.displayAmount,
          displayCurrency: quote.displayCurrency,
          fxRateToXaf: quote.xafPerDisplayUnit,
          feeBearer: serverConfig.feeBearer,
          status: "pending",
          rewards: [],
          createdAt: now,
          updatedAt: now,
        });
        transaction.create(intentRef, {
          uid,
          orderId,
          environment: env,
          provider: "bisopay",
          channel: channelRaw,
          externalRef: null,
          status: "pending",
          simulation: false,
          createdAt: now,
          updatedAt: now,
        });
        return {
          replayed: false as const,
          env,
          baseUrl: serverConfig.baseUrl,
          secretKey,
          feeBearer: serverConfig.feeBearer,
          quote,
          description: `Njambo — Passe premium ${season.title}`.slice(0, 120),
          customerName,
        };
      }

      const [offerSnap, inventorySnap] = await Promise.all([
        transaction.get(db.doc(`offers/${offerId}`)),
        transaction.get(db.doc(`inventories/${uid}`)),
      ]);
      const offer = (offerSnap.exists ? offerSnap.data() : offerFallback(offerId)) as OfferDefinition | undefined;
      if (!offer?.published || (offer.startsAt && offer.startsAt > now) || (offer.endsAt && offer.endsAt <= now)) {
        throw new HttpsError("not-found", "XAF_OFFER_UNAVAILABLE");
      }
      const quote = quoteOfferFiat(offer, requestedDisplayCurrency, pricing, playerCountry.settlementCurrency);
      if (!quote) throw new HttpsError("not-found", "XAF_OFFER_UNAVAILABLE");

      if (offer.type === "power_card") {
        const cardReward = offer.rewards.find((r): r is Extract<Reward, { type: "card" }> => r.type === "card");
        const ownedCards = (inventorySnap.get("cards") ?? {}) as Record<string, unknown>;
        if (cardReward && ownedCards[cardReward.cardId]) throw new HttpsError("already-exists", "CARD_ALREADY_OWNED");
      }
      if (offer.type === "cosmetic") {
        const targetIds = allCosmeticIdsInOffer(offer);
        const ownedCosmetics = Array.isArray(inventorySnap.get("cosmetics")) ? (inventorySnap.get("cosmetics") as string[]) : [];
        if (targetIds.length > 0 && targetIds.every((id) => ownedCosmetics.includes(id))) {
          throw new HttpsError("already-exists", "COSMETIC_ALREADY_OWNED");
        }
      }

      const rewards = resolveOfferRewards(offer);
      const storeAsPack = isStoredPackOffer(offer);
      transaction.create(orderRef, {
        uid,
        offerId,
        offerRevision: offer.revision,
        offerTitle: offer.title,
        offerDescription: offer.description,
        guaranteedRewards: offer.rewards,
        hasRandomRewards: Boolean(offer.randomRewards?.length || offer.rewardGroups?.length),
        storeAsPack,
        environment: env,
        provider: "bisopay",
        channel: channelRaw,
        country: playerCountry.code,
        settlementCountry: playerCountry.settlementCountry,
        currency: quote.settlementCurrency,
        amount: quote.settlementAmount,
        amountXaf: quote.pivotXafAmount,
        displayAmount: quote.displayAmount,
        displayCurrency: quote.displayCurrency,
        fxRateToXaf: quote.xafPerDisplayUnit,
        feeBearer: serverConfig.feeBearer,
        status: "pending",
        rewards,
        createdAt: now,
        updatedAt: now,
      });
      transaction.create(intentRef, {
        uid,
        orderId,
        environment: env,
        provider: "bisopay",
        channel: channelRaw,
        externalRef: null,
        status: "pending",
        simulation: false,
        createdAt: now,
        updatedAt: now,
      });
      return {
        replayed: false as const,
        env,
        baseUrl: serverConfig.baseUrl,
        secretKey,
        feeBearer: serverConfig.feeBearer,
        quote,
        description: `Njambo — ${offer.title}`.slice(0, 120),
        customerName,
      };
    });

    if (prepared.replayed) {
      const o = prepared.order;
      return {
        orderId,
        transactionId: o.externalTransactionId ?? null,
        status: String(o.status ?? "pending"),
        environment: String(o.environment ?? "sandbox"),
        amount: Number(o.amount ?? o.amountXaf ?? 0),
        currency: String(o.currency ?? "XAF"),
        amountXaf: Number(o.amountXaf ?? 0),
        displayAmount: o.displayAmount !== undefined ? Number(o.displayAmount) : null,
        displayCurrency: o.displayCurrency ? String(o.displayCurrency) : null,
        totalCharged: o.totalCharged !== undefined ? Number(o.totalCharged) : Number(o.amount ?? 0),
        checkoutUrl: o.checkoutUrl ?? null,
        bankTransferRef: o.bankTransferRef ?? null,
        provider: "bisopay",
        channel: o.channel ?? channelRaw,
        simulated: false,
      };
    }

    // Phase 2 : appel HTTP vers BisoPay HORS transaction DB (jamais de verrou SQL pendant un appel réseau).
    let deposit;
    try {
      deposit = await createBisoPayDeposit({
        baseUrl: prepared.baseUrl,
        secretKey: prepared.secretKey,
        payload: {
          channel: channelRaw,
          amount: prepared.quote.settlementAmount,
          ...(msisdn ? { msisdn } : {}),
          country: playerCountry.settlementCountry,
          currency: prepared.quote.settlementCurrency,
          external_order_id: orderId,
          customer_name: prepared.customerName,
          ...(receiptEmail ? { customer_email: receiptEmail } : {}),
          description: prepared.description,
          ...(returnUrl ? { return_url: returnUrl } : {}),
          ...(prepared.feeBearer !== "APP_DEFAULT" ? { fee_bearer: prepared.feeBearer } : {}),
        },
      });
    } catch (cause) {
      const message = cause instanceof BisoPayApiError
        ? cause.message
        : cause instanceof Error
          ? cause.message
          : "BISOPAY_REQUEST_FAILED";
      const now = Date.now();
      await db.doc(`orders/${orderId}`).set({ status: "refused", failureReason: message, updatedAt: now }, { merge: true });
      await db.doc(`payment_intents/${orderId}`).set({ status: "refused", failureReason: message, updatedAt: now }, { merge: true });
      throw new HttpsError("failed-precondition", `BISOPAY_ERROR:${message}`);
    }

    const mappedStatus = mapBisoPayStatus(deposit.status);
    const now = Date.now();
    const feeAmount = toNumericAmount(deposit.fee);
    const customerFeeAmount = toNumericAmount(deposit.customerFee);
    const merchantFeeAmount = toNumericAmount(deposit.merchantFee);
    const totalCharged = toNumericAmount(deposit.totalCharged) || prepared.quote.settlementAmount;
    const netAmount = toNumericAmount(deposit.netCredited);

    await db.doc(`orders/${orderId}`).set(
      {
        externalTransactionId: deposit.transactionId,
        status: mappedStatus === "paid" ? "processing" : mappedStatus,
        feeAmount,
        customerFeeAmount,
        merchantFeeAmount,
        ...(deposit.merchantFeeMode ? { merchantFeeMode: deposit.merchantFeeMode } : {}),
        totalCharged,
        netAmount,
        checkoutUrl: deposit.checkoutUrl ?? null,
        bankTransferRef: deposit.bankTransferRef ?? null,
        ...(deposit.failureReason ? { failureReason: deposit.failureReason } : {}),
        updatedAt: now,
      },
      { merge: true },
    );
    await db.doc(`payment_intents/${orderId}`).set(
      {
        externalRef: deposit.transactionId,
        status: mappedStatus === "paid" ? "processing" : mappedStatus,
        updatedAt: now,
      },
      { merge: true },
    );

    // Succès immédiat (ex. scénario Sandbox ...01 ou paiement synchrone) : livraison atomique dans la foulée.
    if (mappedStatus === "paid") {
      const fulfilled = await db.runTransaction(async (transaction) =>
        fulfillPaidOrderInTransaction(transaction, orderId, Date.now(), {
          source: "bisopay_instant",
          externalTransactionId: deposit.transactionId,
          feeAmount,
          customerFeeAmount,
          merchantFeeAmount,
          merchantFeeMode: deposit.merchantFeeMode,
          netAmount,
          totalCharged,
        }),
      );
      return {
        orderId,
        transactionId: deposit.transactionId,
        status: "paid",
        environment: prepared.env,
        amount: prepared.quote.settlementAmount,
        currency: prepared.quote.settlementCurrency,
        amountXaf: prepared.quote.pivotXafAmount,
        displayAmount: prepared.quote.displayAmount,
        displayCurrency: prepared.quote.displayCurrency,
        totalCharged,
        checkoutUrl: deposit.checkoutUrl ?? null,
        bankTransferRef: deposit.bankTransferRef ?? null,
        provider: "bisopay",
        channel: channelRaw,
        simulated: false,
        rewards: fulfilled.rewards,
        storedPack: fulfilled.storedPack,
        economy: fulfilled.economy,
        inventory: fulfilled.inventory,
      };
    }

    return {
      orderId,
      transactionId: deposit.transactionId,
      status: mappedStatus,
      environment: prepared.env,
      amount: prepared.quote.settlementAmount,
      currency: prepared.quote.settlementCurrency,
      amountXaf: prepared.quote.pivotXafAmount,
      displayAmount: prepared.quote.displayAmount,
      displayCurrency: prepared.quote.displayCurrency,
      totalCharged,
      checkoutUrl: deposit.checkoutUrl ?? null,
      bankTransferRef: deposit.bankTransferRef ?? null,
      provider: "bisopay",
      channel: channelRaw,
      simulated: false,
    };
  }

  /* ─── Flux simulé local (uniquement si autorisé explicitement ou hors prod sans BisoPay) ─── */
  const adapter = paymentProvider(provider);
  if (!adapter) throw new HttpsError("invalid-argument", "INVALID_PROVIDER");
  const isAdmin = request.auth?.token.admin === true;
  const actorEmail = await resolveActorEmail(request);

  return runIdempotent(uid, "createPaymentIntent", data.idempotencyKey, async (transaction, now) => {
    const [secretsSnap, pricingSnap] = await Promise.all([
      transaction.get(db.doc(BISOPAY_SECRETS_DOC)),
      transaction.get(db.doc(`runtime_config/${ECONOMY_PRICING_DOC}`)),
    ]);
    const serverConfig = normalizeBisoPayServerConfig(secretsSnap.exists ? secretsSnap.data() : undefined);
    const activeConfigured = serverConfig.mode === "live"
      ? Boolean(serverConfig.live.secretKey?.ct)
      : Boolean(serverConfig.sandbox.secretKey?.ct);
    const devFallbackAllowed = process.env.NODE_ENV !== "production" && !activeConfigured;
    if (!serverConfig.allowSimulatedFallback && !devFallbackAllowed) {
      throw new HttpsError("failed-precondition", "SIMULATED_PAYMENTS_DISABLED");
    }
    if (!isAllowedInSandbox(serverConfig, { admin: isAdmin, email: actorEmail }) && process.env.NODE_ENV === "production") {
      throw new HttpsError("permission-denied", "SANDBOX_RESTRICTED");
    }
    const pricing = normalizeEconomyPricing(pricingSnap.exists ? pricingSnap.data() : undefined);

    /* Passe premium de saison (phase 6) : commande spéciale, prix lu sur la saison. */
    if (offerId.startsWith(SEASON_PREMIUM_PREFIX)) {
      const seasonId = offerId.slice(SEASON_PREMIUM_PREFIX.length);
      const [userSnap, seasonSnap, progressSnap] = await Promise.all([
        transaction.get(db.doc(`users/${uid}`)), transaction.get(db.doc(`seasons/${seasonId}`)), transaction.get(db.doc(`season_progress/${seasonId}_${uid}`)),
      ]);
      if (userSnap.get("ageBand") !== "18_plus") throw new HttpsError("permission-denied", "CHECKOUT_REQUIRES_ADULT_CONFIRMATION");
      const season = normalizeSeason({ ...(seasonSnap.data() ?? {}), id: seasonId });
      if (!seasonSnap.exists || !season.published || seasonPhase(season, now) !== "live" || season.premiumPriceXaf <= 0) throw new HttpsError("not-found", "SEASON_PREMIUM_UNAVAILABLE");
      if (progressSnap.get("premium") === true) throw new HttpsError("already-exists", "SEASON_PREMIUM_OWNED");
      const orderId = stableId(uid, offerId, String(data.idempotencyKey)).slice(0, 40);
      const external = await adapter.createIntent({ orderId, amountXaf: season.premiumPriceXaf, uid });
      transaction.create(db.doc(`orders/${orderId}`), {
        uid, offerId, offerTitle: `Passe premium · ${season.title}`, kind: "season_premium", seasonId,
        environment: "sandbox", currency: "XAF", amount: season.premiumPriceXaf, amountXaf: season.premiumPriceXaf,
        provider, status: external.status, rewards: [], createdAt: now, updatedAt: now,
      });
      transaction.create(db.doc(`payment_intents/${orderId}`), { uid, orderId, environment: "sandbox", provider, externalRef: external.externalRef, status: external.status, simulation: adapter.simulated, createdAt: now, updatedAt: now });
      return { orderId, status: external.status, amountXaf: season.premiumPriceXaf, provider, simulated: adapter.simulated };
    }
    const [userSnap, offerSnap, inventorySnap] = await Promise.all([
      transaction.get(db.doc(`users/${uid}`)),
      transaction.get(db.doc(`offers/${offerId}`)),
      transaction.get(db.doc(`inventories/${uid}`)),
    ]);
    if (userSnap.get("ageBand") !== "18_plus") throw new HttpsError("permission-denied", "CHECKOUT_REQUIRES_ADULT_CONFIRMATION");
    const offer = (offerSnap.exists ? offerSnap.data() : offerFallback(offerId)) as OfferDefinition | undefined;
    const effectivePrices = offer ? resolveOfferPrices(offer, pricing) : [];
    const price = effectivePrices.find((candidate) => candidate.currency === "xaf");
    if (!offer?.published || !price) throw new HttpsError("not-found", "XAF_OFFER_UNAVAILABLE");
    if (offer.type === "power_card") {
      const cardReward = offer.rewards.find((r): r is Extract<Reward, { type: "card" }> => r.type === "card");
      const ownedCards = (inventorySnap.get("cards") ?? {}) as Record<string, unknown>;
      if (cardReward && ownedCards[cardReward.cardId]) throw new HttpsError("already-exists", "CARD_ALREADY_OWNED");
    }
    if (offer.type === "cosmetic") {
      const targetIds = allCosmeticIdsInOffer(offer);
      const ownedCosmetics = Array.isArray(inventorySnap.get("cosmetics")) ? (inventorySnap.get("cosmetics") as string[]) : [];
      if (targetIds.length > 0 && targetIds.every((id) => ownedCosmetics.includes(id))) {
        throw new HttpsError("already-exists", "COSMETIC_ALREADY_OWNED");
      }
    }
    const orderId = stableId(uid, offerId, String(data.idempotencyKey)).slice(0, 40);
    const rewards = resolveOfferRewards(offer);
    const storeAsPack = isStoredPackOffer(offer);
    const external = await adapter.createIntent({ orderId, amountXaf: price.amount, uid });
    const status = external.status;
    transaction.create(db.doc(`orders/${orderId}`), {
      uid,
      offerId,
      offerRevision: offer.revision,
      offerTitle: offer.title,
      offerDescription: offer.description,
      guaranteedRewards: offer.rewards,
      hasRandomRewards: Boolean(offer.randomRewards?.length || offer.rewardGroups?.length),
      storeAsPack,
      environment: "sandbox",
      currency: "XAF",
      amount: price.amount,
      amountXaf: price.amount,
      provider,
      status,
      rewards,
      createdAt: now,
      updatedAt: now,
    });
    transaction.create(db.doc(`payment_intents/${orderId}`), { uid, orderId, environment: "sandbox", provider, externalRef: external.externalRef, status, simulation: adapter.simulated, createdAt: now, updatedAt: now });
    return { orderId, status, amountXaf: price.amount, provider, simulated: adapter.simulated };
  });
}

export async function verifyStorePurchaseHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const orderId = requiredString(data, "orderId", 96);
  const outcome = optionalString(data, "simulationOutcome", 32) ?? "success";
  if (!["success", "pending", "refused", "duplicate", "refunded"].includes(outcome)) throw new HttpsError("invalid-argument", "INVALID_SIMULATION_OUTCOME");
  return runIdempotent(uid, "verifyStorePurchase", data.idempotencyKey, async (transaction, now) => {
    const orderRef = db.doc(`orders/${orderId}`);
    const intentRef = db.doc(`payment_intents/${orderId}`);
    const [state, orderSnap, intentSnap] = await Promise.all([economyAndInventory(transaction, uid, now), transaction.get(orderRef), transaction.get(intentRef)]);
    if (!orderSnap.exists || orderSnap.get("uid") !== uid || !intentSnap.exists) throw new HttpsError("not-found", "ORDER_NOT_FOUND");
    // Sécurité critique : un paiement BisoPay réel ne peut JAMAIS être validé par le client.
    if (intentSnap.get("simulation") !== true) {
      throw new HttpsError("permission-denied", "BISOPAY_REQUIRES_SERVER_VERIFICATION");
    }
    /* Passe premium de saison & éventuel pack scellé : lus ici (toutes les lectures avant les écritures). */
    const seasonId = orderSnap.get("kind") === "season_premium" ? String(orderSnap.get("seasonId")) : null;
    const seasonProgressRef = seasonId ? db.doc(`season_progress/${seasonId}_${uid}`) : null;
    const sealedPackId = typeof orderSnap.get("sealedPackId") === "string" ? String(orderSnap.get("sealedPackId")) : null;
    const sealedPackRef = sealedPackId ? db.doc(`sealed_packs/${sealedPackId}`) : null;
    const [, sealedPackSnap] = await Promise.all([
      seasonProgressRef ? transaction.get(seasonProgressRef) : Promise.resolve(null),
      sealedPackRef ? transaction.get(sealedPackRef) : Promise.resolve(null),
    ]);
    if (orderSnap.get("status") === "paid" && outcome === "refunded") {
      if (sealedPackRef && sealedPackSnap?.exists && sealedPackSnap.get("status") === "sealed") {
        const existingPacks = Array.isArray(state.inventory.packs) ? (state.inventory.packs as StoredPack[]) : [];
        const remainingPacks = existingPacks.filter((entry) => entry.packInstanceId !== sealedPackId);
        transaction.set(state.inventoryRef, { ...state.inventory, packs: remainingPacks, updatedAt: now }, { merge: false });
        transaction.update(sealedPackRef, { status: "refunded", refundedAt: now, updatedAt: now });
        transaction.update(orderRef, { status: "refunded", refundedAt: now, updatedAt: now });
        transaction.update(intentRef, { status: "refunded", updatedAt: now });
        ledger(transaction, uid, stableId(uid, "refund", orderId), "refundPayment", {}, state.economy, now, { orderId, sealedPackId, packRevoked: true });
        return { orderId, status: "refunded", debtCauris: state.economy.debtCauris, spendingBlocked: state.economy.spendingBlocked };
      }
      const rewards = (orderSnap.get("rewards") ?? []) as Reward[];
      const caurisToReverse = rewards.filter((reward) => reward.type === "cauris").reduce((sum, reward) => sum + (reward.type === "cauris" ? reward.amount : 0), 0);
      const available = state.economy.cauris;
      const debt = Math.max(0, caurisToReverse - available);
      const nextEconomy = {
        ...state.economy,
        cauris: Math.max(0, available - caurisToReverse),
        debtCauris: state.economy.debtCauris + debt,
        spendingBlocked: state.economy.spendingBlocked || debt > 0,
      };
      transaction.set(state.economyRef, nextEconomy, { merge: false });
      transaction.update(orderRef, { status: "refunded", refundedAt: now, updatedAt: now });
      // Remboursement d'un passe premium : le premium est retiré (les paliers déjà réclamés restent).
      if (seasonProgressRef) transaction.set(seasonProgressRef, { premium: false, premiumRefundedAt: now, updatedAt: now }, { merge: true });
      transaction.update(intentRef, { status: "refunded", updatedAt: now });
      ledger(transaction, uid, stableId(uid, "refund", orderId), "refundPayment", { cauris: nextEconomy.cauris - available }, nextEconomy, now, { orderId, debtCreated: debt });
      return { orderId, status: "refunded", debtCauris: nextEconomy.debtCauris, spendingBlocked: nextEconomy.spendingBlocked };
    }
    if (orderSnap.get("status") === "paid") return { orderId, status: "paid", duplicate: true };
    if (orderSnap.get("status") === "refunded") return { orderId, status: "refunded", terminal: true };
    if (outcome !== "success" && outcome !== "duplicate") {
      transaction.update(orderRef, { status: outcome, updatedAt: now });
      transaction.update(intentRef, { status: outcome, updatedAt: now });
      return { orderId, status: outcome };
    }
    return fulfillPaidOrderInTransaction(
      transaction,
      orderId,
      now,
      { source: "simulated" },
      { orderSnap, intentSnap },
    );
  });
}

export async function publishAdminDraftHandler(request: CallableRequest<unknown>) {
  const uid = requireAdmin(request);
  const data = asObject(request.data);
  const draftId = requiredString(data, "draftId", 96);
  return runIdempotent(uid, "publishAdminDraft", data.idempotencyKey, async (transaction, now) => {
    const draftRef = db.doc(`admin_drafts/${draftId}`);
    const draftSnap = await transaction.get(draftRef);
    if (!draftSnap.exists) throw new HttpsError("not-found", "DRAFT_NOT_FOUND");
    const type = draftSnap.get("type");
    const contentId = String(draftSnap.get("contentId"));
    const revision = Number(draftSnap.get("revision") ?? 1);
    const target = type === "event"
      ? db.doc(`event_versions/${contentId}_v${revision}`)
      : type === "runtime_config"
        ? db.doc(`runtime_config/${contentId}`)
        : db.doc(`${String(type)}s/${contentId}`);
    transaction.set(target, { ...draftSnap.get("payload"), revision, published: true, publishedAt: now, publishedBy: uid }, { merge: false });
    if (type === "event") transaction.set(db.doc(`events/${contentId}`), { activeRevision: revision, published: true, updatedAt: now }, { merge: true });
    transaction.update(draftRef, { status: "published", publishedAt: now, updatedAt: now });
    transaction.create(db.collection("admin_audit").doc(), { uid, action: "publish", draftId, type, contentId, revision, createdAt: now });
    return { draftId, type, contentId, revision, published: true };
  });
}
