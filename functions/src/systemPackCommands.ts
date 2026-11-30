import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { ASSET_PACK_DOC, ASSET_PACK_FIELD } from "../../domain/assetPacks";
import { SYSTEM_PACKS_DOC, SYSTEM_PACK_LIMITS, isImportedSystemPackId, readImportedSystemPacks, systemPackIdFor, type ImportedSystemPack, type ImportedSystemPackId, type SystemAssetKey, type SystemPackDetails } from "../../domain/systemAssetPacks";
import { asObject, db, requireAdmin, runIdempotent } from "./core";

const ref = () => db.doc(`runtime_config/${SYSTEM_PACKS_DOC}`);

export async function loadSystemPacks() {
  return readImportedSystemPacks((await ref().get()).data());
}

export async function saveSystemPack(uid: string, key: unknown, details: SystemPackDetails, input: { id?: ImportedSystemPackId; assets?: ImportedSystemPack["assets"] } = {}) {
  return runIdempotent(uid, input.assets ? "importSystemPack" : "saveSystemPack", key, async (transaction, now) => {
    const packs = readImportedSystemPacks((await transaction.get(ref())).data());
    const index = packs.findIndex(({ id }) => id === input.id);
    if (input.id && index < 0) throw new HttpsError("not-found", "SYSTEM_PACK_UNKNOWN");
    if (!input.id && packs.length >= SYSTEM_PACK_LIMITS.packs) throw new HttpsError("failed-precondition", "SYSTEM_PACK_LIMIT_REACHED");
    const pack: ImportedSystemPack = input.id ? { ...packs[index], ...details, updatedAt: now } : {
      ...details, id: systemPackIdFor(details.name, packs.map(({ id }) => id)), scopes: ["system"],
      assets: input.assets ?? {}, createdAt: now, updatedAt: now,
    };
    if (index < 0) packs.push(pack); else packs[index] = pack;
    transaction.set(ref(), { packs, updatedAt: now, updatedBy: uid });
    transaction.create(db.collection("admin_audit").doc(), { uid, action: input.assets ? "system_pack_import" : "system_pack_save", pack: pack.id, createdAt: now });
    return { pack };
  });
}

export async function saveSystemPackHandler(request: CallableRequest<unknown>) {
  const uid = requireAdmin(request);
  const data = asObject(request.data);
  const input = asObject(data.pack);
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  if (name.length < 2 || name.length > SYSTEM_PACK_LIMITS.name) throw new HttpsError("invalid-argument", "POWER_PACK_NAME_INVALID");
  if (description.length > SYSTEM_PACK_LIMITS.description) throw new HttpsError("invalid-argument", "SYSTEM_PACK_DESCRIPTION_TOO_LONG");
  if (input.id !== undefined && !isImportedSystemPackId(input.id)) throw new HttpsError("invalid-argument", "SYSTEM_PACK_UNKNOWN");
  return saveSystemPack(uid, data.idempotencyKey, { name, description }, { id: input.id });
}

export async function deleteSystemPackHandler(request: CallableRequest<unknown>) {
  const uid = requireAdmin(request);
  const data = asObject(request.data);
  const id = data.packId;
  if (!isImportedSystemPackId(id)) throw new HttpsError("invalid-argument", "SYSTEM_PACK_UNKNOWN");
  return runIdempotent(uid, "deleteSystemPack", data.idempotencyKey, async (transaction, now) => {
    const [snapshot, active] = await Promise.all([
      transaction.get(ref()), transaction.get(db.doc(`runtime_config/${ASSET_PACK_DOC}`)),
    ]);
    if (active.get(ASSET_PACK_FIELD.system) === id) throw new HttpsError("failed-precondition", "SYSTEM_PACK_ACTIVE");
    const packs = readImportedSystemPacks(snapshot.data());
    if (!packs.some((pack) => pack.id === id)) throw new HttpsError("not-found", "SYSTEM_PACK_UNKNOWN");
    transaction.set(ref(), { packs: packs.filter((pack) => pack.id !== id), updatedAt: now, updatedBy: uid });
    transaction.create(db.collection("admin_audit").doc(), { uid, action: "system_pack_delete", pack: id, createdAt: now });
    return { packId: id };
  });
}

export async function recordSystemPackAsset(uid: string, id: ImportedSystemPackId, key: SystemAssetKey, url: string) {
  return db.runTransaction(async (transaction) => {
    const packs = readImportedSystemPacks((await transaction.get(ref())).data());
    const index = packs.findIndex((pack) => pack.id === id);
    if (index < 0) throw new HttpsError("not-found", "SYSTEM_PACK_UNKNOWN");
    const now = Date.now();
    const pack = { ...packs[index], assets: { ...packs[index].assets, [key]: url }, updatedAt: now };
    packs[index] = pack;
    transaction.set(ref(), { packs, updatedAt: now, updatedBy: uid });
    transaction.create(db.collection("admin_audit").doc(), { uid, action: "system_pack_asset", pack: id, asset: key, createdAt: now });
    return { pack };
  });
}
