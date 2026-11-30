import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { getPowerModule } from "../../config/powers/registry";
import {
  DEFAULT_OFFERS,
  SHOP_CONFIG_DOC,
  normalizeShopConfig,
  normalizeShopOffer,
  validateShopConfig,
  validateShopOffer,
  type OfferDefinition,
  type Reward,
  type ShopConfig,
} from "../../domain";
import { asObject, db, requireAdmin, requiredString, runIdempotent } from "./core";
import { ensurePowerCatalogFresh } from "./powerCatalog";

/** Liste toutes les offres boutique (base + offres par défaut non encore enregistrées) et la config Sélection. */
export async function listShopAdminHandler(request: CallableRequest<unknown>) {
  requireAdmin(request);
  const [offersSnap, configSnap] = await Promise.all([
    db.collection("offers").get(),
    db.doc(`runtime_config/${SHOP_CONFIG_DOC}`).get(),
  ]);

  const byId = new Map<string, OfferDefinition>();
  for (const def of DEFAULT_OFFERS) {
    byId.set(def.id, def);
  }
  for (const docSnap of offersSnap.docs) {
    const data = docSnap.data() as OfferDefinition | undefined;
    if (data) byId.set(docSnap.id, { ...data, id: docSnap.id });
  }

  const offers = Array.from(byId.values()).filter((offer) => offer.id !== "daily_grid_slot_xaf");
  const shopConfig = normalizeShopConfig(configSnap.exists ? configSnap.data() : undefined);
  return { offers, shopConfig, seeded: offersSnap.docs.length > 0 };
}

/** Crée ou modifie une offre boutique (pack, monnaie, énergie, ticket ou Carte Pouvoir) avec prix Cauris / Nkap / XAF. */
export async function saveShopOfferHandler(request: CallableRequest<unknown>) {
  const uid = requireAdmin(request);
  await ensurePowerCatalogFresh();
  const data = asObject(request.data);
  const rawOffer = data.offer;
  const validationError = validateShopOffer(rawOffer);
  if (validationError) {
    throw new HttpsError("invalid-argument", `INVALID_SHOP_OFFER:${validationError}`);
  }

  const candidate = rawOffer as OfferDefinition;
  for (const reward of candidate.rewards) {
    if (reward.type === "card" && !getPowerModule(reward.cardId)) {
      throw new HttpsError("invalid-argument", `UNKNOWN_POWER_CARD:${reward.cardId}`);
    }
  }

  const featuredToggle = typeof data.featured === "boolean" ? data.featured : undefined;

  // Vérifie si la collection `offers` est encore vide (avant tout premier enregistrement) afin de ne jamais
  // faire disparaître les offres par défaut lorsqu'on crée une première carte ou offre personnalisée.
  const existingCollection = await db.collection("offers").limit(1).get();
  const needsDefaultSeed = existingCollection.empty;

  return runIdempotent(uid, "saveShopOffer", data.idempotencyKey, async (transaction, now) => {
    const offerId = candidate.id.trim().toLowerCase();
    const offerRef = db.doc(`offers/${offerId}`);
    const configRef = db.doc(`runtime_config/${SHOP_CONFIG_DOC}`);
    const [existingSnap, configSnap] = await Promise.all([transaction.get(offerRef), transaction.get(configRef)]);

    const prevRevision = existingSnap.exists ? Number(existingSnap.get("revision") ?? 0) : 0;
    const normalized = normalizeShopOffer(candidate, prevRevision);

    if (needsDefaultSeed) {
      for (const def of DEFAULT_OFFERS) {
        if (def.id === offerId) continue;
        transaction.set(db.doc(`offers/${def.id}`), { ...def, seededAt: now, updatedAt: now }, { merge: false });
      }
    }

    transaction.set(
      offerRef,
      {
        ...normalized,
        createdAt: existingSnap.exists ? existingSnap.get("createdAt") ?? now : now,
        updatedAt: now,
        updatedBy: uid,
      },
      { merge: false },
    );

    let shopConfig = normalizeShopConfig(configSnap.exists ? configSnap.data() : undefined);
    if (featuredToggle !== undefined) {
      const currentIds = shopConfig.featuredOfferIds.filter((id) => id !== offerId);
      const nextIds = featuredToggle ? [offerId, ...currentIds].slice(0, 24) : currentIds;
      shopConfig = { ...shopConfig, featuredOfferIds: nextIds };
      transaction.set(configRef, { ...shopConfig, updatedAt: now, updatedBy: uid }, { merge: false });
    }

    transaction.create(db.collection("admin_audit").doc(), {
      uid,
      action: "save_shop_offer",
      offerId,
      type: normalized.type,
      published: normalized.published,
      prices: normalized.prices,
      featured: featuredToggle ?? null,
      createdAt: now,
    });

    return { offer: normalized, shopConfig };
  });
}

/** Supprime une offre boutique et la retire automatiquement de la Sélection. */
export async function deleteShopOfferHandler(request: CallableRequest<unknown>) {
  const uid = requireAdmin(request);
  const data = asObject(request.data);
  const offerId = requiredString(data, "offerId", 64);

  return runIdempotent(uid, "deleteShopOffer", data.idempotencyKey, async (transaction, now) => {
    const offerRef = db.doc(`offers/${offerId}`);
    const configRef = db.doc(`runtime_config/${SHOP_CONFIG_DOC}`);
    const [offerSnap, configSnap] = await Promise.all([transaction.get(offerRef), transaction.get(configRef)]);
    if (offerSnap.exists) {
      transaction.delete(offerRef);
    }
    const currentConfig = normalizeShopConfig(configSnap.exists ? configSnap.data() : undefined);
    const nextConfig: ShopConfig = {
      ...currentConfig,
      featuredOfferIds: currentConfig.featuredOfferIds.filter((id) => id !== offerId),
    };
    transaction.set(configRef, { ...nextConfig, updatedAt: now, updatedBy: uid }, { merge: false });
    transaction.create(db.collection("admin_audit").doc(), {
      uid,
      action: "delete_shop_offer",
      offerId,
      createdAt: now,
    });
    return { offerId, shopConfig: nextConfig };
  });
}

/** Enregistre l'ordre et la composition de l'onglet « Sélection » (`runtime_config/shop_config`). */
export async function saveShopConfigHandler(request: CallableRequest<unknown>) {
  const uid = requireAdmin(request);
  const data = asObject(request.data);
  const validationError = validateShopConfig(data.config);
  if (validationError) {
    throw new HttpsError("invalid-argument", `INVALID_SHOP_CONFIG:${validationError}`);
  }
  const shopConfig = normalizeShopConfig(data.config);

  return runIdempotent(uid, "saveShopConfig", data.idempotencyKey, async (transaction, now) => {
    transaction.set(
      db.doc(`runtime_config/${SHOP_CONFIG_DOC}`),
      { ...shopConfig, updatedAt: now, updatedBy: uid },
      { merge: false },
    );
    transaction.create(db.collection("admin_audit").doc(), {
      uid,
      action: "save_shop_config",
      featuredCount: shopConfig.featuredOfferIds.length,
      featuredOfferIds: shopConfig.featuredOfferIds,
      createdAt: now,
    });
    return { shopConfig };
  });
}

/** Utilisé pour vérifier la validité des offres à l'export si besoin. */
export type { Reward };
