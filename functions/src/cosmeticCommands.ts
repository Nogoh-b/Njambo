/* ═══════════════ Cosmétiques (phase 5) ═══════════════
   Catalogue admin (cosmetics/{id}, lisible par tous si published), collection
   et équipement du joueur (copie publique dans players/{uid}.equippedCosmetics). */

import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import {
  ASSET_PACK_DOC,
  ASSET_PACK_FIELD,
  isAssetPackId,
  isAssetPackForScope,
  isAssetPackScope,
  isPowerBorderId,
  isPowerBorderParticlesMode,
  isPowerCardTextLayout,
  isCardFaceId,
  readCardFaceConfig,
  readPowerBorderConfig,
  COSMETIC_DEFAULTS_DOC,
  COSMETIC_IDENTITY_DOC,
  COSMETIC_PACK_SCOPE,
  COSMETIC_RARITIES,
  COSMETIC_SLOT,
  COSMETIC_TYPES,
  cosmeticSlotFor,
  equippedCopy,
  isCosmeticTypeEnabled,
  isValidCosmeticAssetPackId,
  isValidCosmeticImageUrl,
  readCosmeticIdentityConfig,
  readDefaultCosmetics,
  readPlayerCosmetics,
  validateCosmetic,
  validateCosmeticBundleItems,
  validateCosmeticIdentityConfig,
  type CardFaceConfig,
  type CosmeticDefinition,
  type CosmeticSlot,
  type DefaultCosmeticChoice,
  type DefaultCosmeticsConfig,
  type PowerBorderConfig,
} from "../../domain";
import { asObject, db, requireAdmin, requireUid, requiredString, runIdempotent } from "./core";
import { isImportedPowerPackId, POWER_PACKS_DOC, readImportedPowerPacks } from "../../domain/assetPacks";
import { isImportedSystemPackId, readImportedSystemPacks, SYSTEM_PACKS_DOC } from "../../domain/systemAssetPacks";

function cosmeticFrom(raw: unknown): CosmeticDefinition {
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const cosmetic: CosmeticDefinition = {
    id: String(source.id ?? ""),
    type: (COSMETIC_TYPES.includes(source.type as CosmeticDefinition["type"]) ? source.type : "badge") as CosmeticDefinition["type"],
    name: String(source.name ?? ""),
    rarity: (COSMETIC_RARITIES.includes(source.rarity as CosmeticDefinition["rarity"]) ? source.rarity : "commun") as CosmeticDefinition["rarity"],
    published: source.published === true,
  };
  if (typeof source.description === "string" && source.description) cosmetic.description = source.description;
  if (typeof source.imageUrl === "string" && source.imageUrl) cosmetic.imageUrl = source.imageUrl;
  // Réglages bruts : validateCosmetic refuse un réglage hors liste blanche avant l'enregistrement.
  if (source.style !== undefined && source.style !== null) cosmetic.style = source.style as CosmeticDefinition["style"];
  if (Array.isArray(source.emotes)) cosmetic.emotes = source.emotes.map((entry) => String(entry));
  if (cosmetic.type === "card_face" && source.cardFace && typeof source.cardFace === "object") {
    cosmetic.cardFace = readCardFaceConfig(source.cardFace);
  }
  if (cosmetic.type === "power_border" && source.powerBorder && typeof source.powerBorder === "object") {
    cosmetic.powerBorder = readPowerBorderConfig(source.powerBorder);
  }
  if (COSMETIC_PACK_SCOPE[cosmetic.type] && isValidCosmeticAssetPackId(source.assetPackId)) {
    cosmetic.assetPackId = source.assetPackId;
  }
  if (cosmetic.type === "bundle" && Array.isArray(source.bundleItems)) {
    cosmetic.bundleItems = source.bundleItems.map((entry) => String(entry).trim()).filter(Boolean);
  }
  return cosmetic;
}

/* ─────────────── Admin ─────────────── */

export async function listCosmeticsHandler(request: CallableRequest<unknown>) {
  requireAdmin(request);
  const [snap, defaultsSnap, identitySnap] = await Promise.all([
    db.collection("cosmetics").get(),
    db.doc(`runtime_config/${COSMETIC_DEFAULTS_DOC}`).get(),
    db.doc(`runtime_config/${COSMETIC_IDENTITY_DOC}`).get(),
  ]);
  const cosmetics = snap.docs.map((doc) => cosmeticFrom({ ...doc.data(), id: doc.id })).sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
  const defaults = readDefaultCosmetics(defaultsSnap.exists ? defaultsSnap.data() : undefined);
  const identityConfig = readCosmeticIdentityConfig(identitySnap.exists ? identitySnap.data() : undefined);
  return { cosmetics, defaults, identityConfig };
}

/** Configuration globale de l'identité cosmétique joueur (`runtime_config/cosmetics_identity`). */
export async function saveCosmeticIdentityConfigHandler(request: CallableRequest<unknown>) {
  const uid = requireAdmin(request);
  const data = asObject(request.data);
  const err = validateCosmeticIdentityConfig(data.config);
  if (err) throw new HttpsError("invalid-argument", `COSMETIC_IDENTITY_INVALID:${err}`);
  const normalized = readCosmeticIdentityConfig(data.config);
  return runIdempotent(uid, "saveCosmeticIdentityConfig", data.idempotencyKey, async (transaction, now) => {
    transaction.set(
      db.doc(`runtime_config/${COSMETIC_IDENTITY_DOC}`),
      { ...normalized, updatedAt: now, updatedBy: uid },
      { merge: false },
    );
    transaction.create(db.collection("admin_audit").doc(), {
      uid,
      action: "cosmetic_identity_config_update",
      enabled: normalized.enabled,
      enabledTypesCount: normalized.enabledTypes.length,
      createdAt: now,
    });
    return { identityConfig: normalized };
  });
}

const DEFAULT_SLOT_TYPE = {
  cardBack: "card_back",
  handArc: "hand_arc",
  tableSkin: "table_skin",
} as const;

export async function saveCosmeticDefaultsHandler(request: CallableRequest<unknown>) {
  const uid = requireAdmin(request);
  const data = asObject(request.data);
  const rawDefaults = asObject(data.defaults);

  return runIdempotent(uid, "saveCosmeticDefaults", data.idempotencyKey, async (transaction, now) => {
    const next: DefaultCosmeticsConfig = {};

    for (const slot of ["cardBack", "handArc", "tableSkin"] as const) {
      const entry = rawDefaults[slot];
      if (!entry || typeof entry !== "object") continue;
      const obj = entry as Record<string, unknown>;
      const cosmeticId = typeof obj.cosmeticId === "string" && obj.cosmeticId.trim() ? obj.cosmeticId.trim() : null;
      const customImageUrl = typeof obj.imageUrl === "string" && obj.imageUrl.trim() ? obj.imageUrl.trim() : null;
      const customName = typeof obj.name === "string" && obj.name.trim() ? obj.name.trim().slice(0, 40) : undefined;

      if (cosmeticId) {
        const snap = await transaction.get(db.doc(`cosmetics/${cosmeticId}`));
        if (!snap.exists) throw new HttpsError("not-found", `COSMETIC_NOT_FOUND:${cosmeticId}`);
        const cosmetic = cosmeticFrom({ ...snap.data(), id: cosmeticId });
        if (cosmetic.type !== DEFAULT_SLOT_TYPE[slot]) throw new HttpsError("invalid-argument", `COSMETIC_WRONG_SLOT:${slot}`);
        if (!isValidCosmeticImageUrl(cosmetic.imageUrl)) throw new HttpsError("invalid-argument", `COSMETIC_NO_IMAGE:${cosmeticId}`);
        const choice: DefaultCosmeticChoice = {
          cosmeticId: cosmetic.id,
          name: cosmetic.name,
          imageUrl: cosmetic.imageUrl,
        };
        next[slot] = choice;
      } else if (customImageUrl) {
        if (!isValidCosmeticImageUrl(customImageUrl)) throw new HttpsError("invalid-argument", `INVALID_IMAGE_URL:${slot}`);
        next[slot] = {
          imageUrl: customImageUrl,
          ...(customName ? { name: customName } : {}),
        };
      }
    }

    const ref = db.doc(`runtime_config/${COSMETIC_DEFAULTS_DOC}`);
    transaction.set(ref, { ...next, updatedAt: now, updatedBy: uid }, { merge: false });
    transaction.create(db.collection("admin_audit").doc(), {
      uid,
      action: "cosmetic_defaults_update",
      cardBackId: next.cardBack?.cosmeticId ?? null,
      handArcId: next.handArc?.cosmeticId ?? null,
      tableSkinId: next.tableSkin?.cosmeticId ?? null,
      createdAt: now,
    });
    return { defaults: next };
  });
}

/** Pack actif pour un réglage : système, interface ou illustrations des cartes Pouvoir. */
export async function saveAssetPackHandler(request: CallableRequest<unknown>) {
  const uid = requireAdmin(request);
  const data = asObject(request.data);
  const pack = data.pack;
  const scope = data.scope ?? "system";
  if (!isAssetPackScope(scope)) throw new HttpsError("invalid-argument", "ASSET_PACK_SCOPE_UNKNOWN");
  const field = ASSET_PACK_FIELD[scope];
  return runIdempotent(uid, "saveAssetPack", data.idempotencyKey, async (transaction, now) => {
    const imported = isImportedPowerPackId(pack)
      ? readImportedPowerPacks((await transaction.get(db.doc(`runtime_config/${POWER_PACKS_DOC}`))).data()) : [];
    const systemPacks = isImportedSystemPackId(pack)
      ? readImportedSystemPacks((await transaction.get(db.doc(`runtime_config/${SYSTEM_PACKS_DOC}`))).data()) : [];
    if (!isAssetPackId(pack, imported, systemPacks)) throw new HttpsError("invalid-argument", "ASSET_PACK_UNKNOWN");
    if (!isAssetPackForScope(pack, scope, imported, systemPacks)) throw new HttpsError("invalid-argument", "ASSET_PACK_SCOPE_MISMATCH");
    transaction.set(db.doc(`runtime_config/${ASSET_PACK_DOC}`), { [field]: pack, updatedAt: now, updatedBy: uid }, { merge: true });
    transaction.create(db.collection("admin_audit").doc(), { uid, action: "asset_pack_update", scope, pack, createdAt: now });
    return { pack, scope };
  });
}

/** Style de bordure, particules et texte global des cartes Pouvoir (`runtime_config/asset_pack.powerBorder`). */
export async function savePowerBorderHandler(request: CallableRequest<unknown>) {
  const uid = requireAdmin(request);
  const data = asObject(request.data);
  const border = data.border;
  const particles = data.particles ?? "normal";
  const onPortrait = typeof data.onPortrait === "boolean" ? data.onPortrait : true;
  const textLayout = data.textLayout ?? "classique";
  if (!isPowerBorderId(border)) throw new HttpsError("invalid-argument", "POWER_BORDER_UNKNOWN");
  if (!isPowerBorderParticlesMode(particles)) throw new HttpsError("invalid-argument", "POWER_BORDER_PARTICLES_INVALID");
  if (!isPowerCardTextLayout(textLayout)) throw new HttpsError("invalid-argument", "POWER_TEXT_LAYOUT_INVALID");
  const powerBorder: PowerBorderConfig = { border, particles, onPortrait, textLayout };
  return runIdempotent(uid, "savePowerBorder", data.idempotencyKey, async (transaction, now) => {
    transaction.set(db.doc(`runtime_config/${ASSET_PACK_DOC}`), { powerBorder, updatedAt: now, updatedBy: uid }, { merge: true });
    transaction.create(db.collection("admin_audit").doc(), { uid, action: "power_border_update", ...powerBorder, createdAt: now });
    return { powerBorder };
  });
}

/** Face globale des cartes à jouer (`runtime_config/asset_pack.cardFace`). */
export async function saveCardFaceHandler(request: CallableRequest<unknown>) {
  const uid = requireAdmin(request);
  const data = asObject(request.data);
  const face = data.face;
  const fourColor = typeof data.fourColor === "boolean" ? data.fourColor : false;
  if (!isCardFaceId(face)) throw new HttpsError("invalid-argument", "CARD_FACE_UNKNOWN");
  const cardFace: CardFaceConfig = { face, fourColor };
  return runIdempotent(uid, "saveCardFace", data.idempotencyKey, async (transaction, now) => {
    transaction.set(db.doc(`runtime_config/${ASSET_PACK_DOC}`), { cardFace, updatedAt: now, updatedBy: uid }, { merge: true });
    transaction.create(db.collection("admin_audit").doc(), { uid, action: "card_face_update", ...cardFace, createdAt: now });
    return { cardFace };
  });
}

export async function saveCosmeticHandler(request: CallableRequest<unknown>) {
  const uid = requireAdmin(request);
  const data = asObject(request.data);
  const cosmetic = cosmeticFrom(data.cosmetic);
  const issues = validateCosmetic(cosmetic);
  if (issues.length) throw new HttpsError("invalid-argument", "COSMETIC_INVALID", { issues });
  return runIdempotent(uid, "saveCosmetic", data.idempotencyKey, async (transaction, now) => {
    const ref = db.doc(`cosmetics/${cosmetic.id}`);
    const defaultsRef = db.doc(`runtime_config/${COSMETIC_DEFAULTS_DOC}`);
    const packScope = COSMETIC_PACK_SCOPE[cosmetic.type];
    const bundleItemIds = cosmetic.type === "bundle" ? (cosmetic.bundleItems ?? []) : [];
    const [existing, defaultsSnap, powerPacksSnap, systemPacksSnap, ...bundleItemSnaps] = await Promise.all([
      transaction.get(ref),
      transaction.get(defaultsRef),
      packScope === "powers" ? transaction.get(db.doc(`runtime_config/${POWER_PACKS_DOC}`)) : Promise.resolve(null),
      packScope === "system" ? transaction.get(db.doc(`runtime_config/${SYSTEM_PACKS_DOC}`)) : Promise.resolve(null),
      ...bundleItemIds.map((itemId) => transaction.get(db.doc(`cosmetics/${itemId}`))),
    ]);
    if (existing.exists && existing.get("type") !== cosmetic.type) throw new HttpsError("failed-precondition", "COSMETIC_TYPE_LOCKED");
    if (cosmetic.type === "bundle") {
      const catalogMap = new Map<string, CosmeticDefinition>();
      bundleItemSnaps.forEach((snap, idx) => {
        if (snap && snap.exists) {
          const itemId = bundleItemIds[idx];
          catalogMap.set(itemId, cosmeticFrom({ ...snap.data(), id: itemId }));
        }
      });
      const bundleIssues = validateCosmeticBundleItems(cosmetic, catalogMap);
      if (bundleIssues.length) throw new HttpsError("invalid-argument", "COSMETIC_BUNDLE_INVALID", { issues: bundleIssues });
    }
    if (packScope && cosmetic.assetPackId) {
      const imported = powerPacksSnap?.exists ? readImportedPowerPacks(powerPacksSnap.data()) : [];
      const systemPacks = systemPacksSnap?.exists ? readImportedSystemPacks(systemPacksSnap.data()) : [];
      if (!isAssetPackForScope(cosmetic.assetPackId, packScope, imported, systemPacks)) {
        throw new HttpsError("invalid-argument", "COSMETIC_ASSET_PACK_UNKNOWN");
      }
    }
    transaction.set(ref, { ...cosmetic, createdAt: existing.get("createdAt") ?? now, updatedAt: now, updatedBy: uid }, { merge: false });
    if (defaultsSnap.exists && isValidCosmeticImageUrl(cosmetic.imageUrl)) {
      const currentDefaults = readDefaultCosmetics(defaultsSnap.data());
      const slot =
        cosmetic.type === "card_back"
          ? "cardBack"
          : cosmetic.type === "hand_arc"
            ? "handArc"
            : cosmetic.type === "table_skin"
              ? "tableSkin"
              : null;
      if (slot && currentDefaults[slot]?.cosmeticId === cosmetic.id) {
        transaction.set(defaultsRef, {
          ...currentDefaults,
          [slot]: { cosmeticId: cosmetic.id, name: cosmetic.name, imageUrl: cosmetic.imageUrl },
          updatedAt: now,
          updatedBy: uid,
        }, { merge: false });
      }
    }
    transaction.create(db.collection("admin_audit").doc(), { uid, action: existing.exists ? "cosmetic_update" : "cosmetic_create", cosmeticId: cosmetic.id, published: cosmetic.published, createdAt: now });
    return { cosmetic };
  });
}

/* ─────────────── Joueur ─────────────── */

/** Collection : cosmétiques possédés (même désactivés, avec pièces des ensembles résolues) + équipement. */
export async function getCosmeticCollectionHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const [inventory, player] = await Promise.all([db.doc(`inventories/${uid}`).get(), db.doc(`players/${uid}`).get()]);
  const ownedIds = (inventory.get("cosmetics") ?? []) as string[];
  const defs = await Promise.all(ownedIds.map((id) => db.doc(`cosmetics/${id}`).get()));
  const byId = new Map<string, CosmeticDefinition>();
  for (const snap of defs) {
    if (snap.exists) {
      byId.set(snap.id, cosmeticFrom({ ...snap.data(), id: snap.id }));
    }
  }
  // Si un ensemble possédé référence des pièces pas encore présentes dans inventory.cosmetics, les charger aussi.
  const extraIds = new Set<string>();
  for (const item of byId.values()) {
    if (item.type === "bundle" && item.bundleItems) {
      for (const pieceId of item.bundleItems) {
        if (!byId.has(pieceId)) extraIds.add(pieceId);
      }
    }
  }
  if (extraIds.size > 0) {
    const extraSnaps = await Promise.all([...extraIds].map((id) => db.doc(`cosmetics/${id}`).get()));
    for (const snap of extraSnaps) {
      if (snap.exists) {
        const piece = cosmeticFrom({ ...snap.data(), id: snap.id });
        if (piece.type !== "bundle") byId.set(snap.id, piece);
      }
    }
  }
  return {
    owned: [...byId.values()],
    equipped: readPlayerCosmetics(player.get("equippedCosmetics")),
  };
}

export async function equipCosmeticHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const bundleId = typeof data.bundleId === "string" && data.bundleId.trim() ? data.bundleId.trim() : null;

  /* ── Équipement / retrait d'un ensemble cosmétique complet en 1 clic ── */
  if (bundleId) {
    const unequip = data.unequip === true;
    return runIdempotent(uid, "equipCosmetic", data.idempotencyKey, async (transaction, now) => {
      const playerRef = db.doc(`players/${uid}`);
      const [inventory, player, bundleSnap, identitySnap] = await Promise.all([
        transaction.get(db.doc(`inventories/${uid}`)),
        transaction.get(playerRef),
        transaction.get(db.doc(`cosmetics/${bundleId}`)),
        transaction.get(db.doc(`runtime_config/${COSMETIC_IDENTITY_DOC}`)),
      ]);
      if (!player.exists) throw new HttpsError("failed-precondition", "PROFILE_NOT_INITIALIZED");
      if (!bundleSnap.exists) throw new HttpsError("not-found", "COSMETIC_NOT_FOUND");
      const bundle = cosmeticFrom({ ...bundleSnap.data(), id: bundleId });
      if (bundle.type !== "bundle" || !bundle.bundleItems?.length) {
        throw new HttpsError("invalid-argument", "COSMETIC_NOT_A_BUNDLE");
      }
      const ownedIds = ((inventory.get("cosmetics") ?? []) as unknown[]).filter((id): id is string => typeof id === "string");
      const ownsBundle = ownedIds.includes(bundleId) || bundle.bundleItems.every((id) => ownedIds.includes(id));
      if (!ownsBundle) throw new HttpsError("permission-denied", "COSMETIC_NOT_OWNED");

      const pieceSnaps = await Promise.all(bundle.bundleItems.map((id) => transaction.get(db.doc(`cosmetics/${id}`))));
      const identityConfig = readCosmeticIdentityConfig(identitySnap.exists ? identitySnap.data() : undefined);
      const equipped = readPlayerCosmetics(player.get("equippedCosmetics"));
      let appliedCount = 0;

      for (const snap of pieceSnaps) {
        if (!snap.exists) continue;
        const piece = cosmeticFrom({ ...snap.data(), id: snap.id });
        const targetSlot = cosmeticSlotFor(piece.type);
        if (!targetSlot) continue;
        if (unequip) {
          if (equipped[targetSlot]?.id === piece.id) {
            delete equipped[targetSlot];
            appliedCount += 1;
          }
        } else if (isCosmeticTypeEnabled(identityConfig, piece.type)) {
          equipped[targetSlot] = equippedCopy(piece);
          appliedCount += 1;
        }
      }
      if (!unequip && appliedCount === 0) {
        throw new HttpsError("failed-precondition", "COSMETIC_IDENTITY_DISABLED");
      }
      transaction.update(playerRef, { equippedCosmetics: equipped, updatedAt: now });
      return { equipped, appliedCount };
    });
  }

  /* ── Équipement / retrait d'un cosmétique individuel sur son emplacement ── */
  const slot = requiredString(data, "slot", 24) as CosmeticSlot;
  if (!Object.values(COSMETIC_SLOT).includes(slot)) throw new HttpsError("invalid-argument", "INVALID_SLOT");
  const cosmeticId = typeof data.cosmeticId === "string" && data.cosmeticId ? data.cosmeticId : null;
  return runIdempotent(uid, "equipCosmetic", data.idempotencyKey, async (transaction, now) => {
    const playerRef = db.doc(`players/${uid}`);
    const [inventory, player, cosmeticSnap, identitySnap] = await Promise.all([
      transaction.get(db.doc(`inventories/${uid}`)),
      transaction.get(playerRef),
      cosmeticId ? transaction.get(db.doc(`cosmetics/${cosmeticId}`)) : Promise.resolve(null),
      cosmeticId ? transaction.get(db.doc(`runtime_config/${COSMETIC_IDENTITY_DOC}`)) : Promise.resolve(null),
    ]);
    const equipped = readPlayerCosmetics(player.get("equippedCosmetics"));
    if (!cosmeticId) {
      delete equipped[slot];
    } else {
      const ownedIds = ((inventory.get("cosmetics") ?? []) as unknown[]).filter((id): id is string => typeof id === "string");
      let ownsPiece = ownedIds.includes(cosmeticId);
      if (!ownsPiece && ownedIds.length > 0) {
        // Autorise aussi une pièce débloquée via un ensemble possédé même si inventory.cosmetics n'avait que le bundleId.
        const ownedSnaps = await Promise.all(ownedIds.map((id) => transaction.get(db.doc(`cosmetics/${id}`))));
        ownsPiece = ownedSnaps.some((snap) => {
          if (!snap.exists || snap.get("type") !== "bundle") return false;
          const items = snap.get("bundleItems");
          return Array.isArray(items) && items.includes(cosmeticId);
        });
      }
      if (!ownsPiece) throw new HttpsError("permission-denied", "COSMETIC_NOT_OWNED");
      if (!cosmeticSnap?.exists) throw new HttpsError("not-found", "COSMETIC_NOT_FOUND");
      const cosmetic = cosmeticFrom({ ...cosmeticSnap.data(), id: cosmeticId });
      if (cosmeticSlotFor(cosmetic.type) !== slot) throw new HttpsError("invalid-argument", "COSMETIC_WRONG_SLOT");
      const identityConfig = readCosmeticIdentityConfig(identitySnap?.exists ? identitySnap.data() : undefined);
      if (!isCosmeticTypeEnabled(identityConfig, cosmetic.type)) {
        throw new HttpsError("failed-precondition", "COSMETIC_IDENTITY_DISABLED");
      }
      equipped[slot] = equippedCopy(cosmetic);
    }
    if (!player.exists) throw new HttpsError("failed-precondition", "PROFILE_NOT_INITIALIZED");
    // update remplace l'objet entier (un merge profond garderait un emplacement retiré).
    transaction.update(playerRef, { equippedCosmetics: equipped, updatedAt: now });
    return { equipped };
  });
}
