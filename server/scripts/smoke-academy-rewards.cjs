/* Récompenses de l'Académie (A9), sans accès réseau ni base réelle.
   Usage : npm --prefix server run build && node server/scripts/smoke-academy-rewards.cjs */
const assert = require("node:assert/strict");
const path = require("node:path");
const dist = path.join(__dirname, "../dist");
const core = require(path.join(dist, "functions/src/core.js"));
const { DEFAULT_ECONOMY, DUPLICATE_COMPENSATION } = require(path.join(dist, "domain/index.js"));
const { DEFAULT_ACADEMY_REWARDS } = require(path.join(dist, "domain/academyRewards.js"));
const data = new Map();
let serial = 0;
const clone = (value) => value === undefined ? undefined : structuredClone(value);
const merge = (a, b) => {
  const result = { ...a };
  for (const [key, value] of Object.entries(b)) result[key] = value && typeof value === "object" && !Array.isArray(value) ? merge(result[key], value) : clone(value);
  return result;
};
const snapshot = (ref) => ({ id: ref.id, ref, exists: data.has(ref.path), data: () => clone(data.get(ref.path)), get: (field) => clone(field.split(".").reduce((value, key) => value?.[key], data.get(ref.path))) });
const doc = (refPath) => ({ path: refPath, id: refPath.split("/").at(-1), get: async () => snapshot(doc(refPath)), set: async (value, options) => data.set(refPath, options?.merge ? merge(data.get(refPath), value) : clone(value)) });
const collection = (refPath) => ({ doc: (id = `generated_${++serial}`) => doc(`${refPath}/${id}`) });
const store = {
  doc, collection,
  runTransaction: async (fn) => {
    const writes = [];
    const result = await fn({
      get: async (ref) => { assert.equal(writes.length, 0, "toutes les lectures doivent précéder les écritures"); return snapshot(ref); },
      create: (ref, value) => writes.push(() => { assert.ok(!data.has(ref.path), `doublon ${ref.path}`); data.set(ref.path, clone(value)); }),
      set: (ref, value, options) => writes.push(() => data.set(ref.path, options?.merge ? merge(data.get(ref.path), value) : clone(value))),
      update: (ref, value) => writes.push(() => { assert.ok(data.has(ref.path)); data.set(ref.path, { ...data.get(ref.path), ...clone(value) }); }),
      delete: (ref) => writes.push(() => data.delete(ref.path)),
    });
    writes.forEach((write) => write());
    return result;
  },
};
core.setDbBackend(store);
const { claimAcademyRewardHandler, saveAcademyRewardsHandler } = require(path.join(dist, "functions/src/academyCommands.js"));
const request = (uid, payload, admin = false) => ({ auth: uid ? { uid, token: { admin } } : undefined, data: { idempotencyKey: `test_key_${++serial}`, ...payload } });
const seedPlayer = (uid, cards = {}) => {
  data.set(`economies/${uid}`, clone(DEFAULT_ECONOMY));
  data.set(`inventories/${uid}`, { cards, equippedCards: [] });
};
const ledgerOf = (uid) => [...data.keys()].filter((key) => key.startsWith(`economies/${uid}/ledger/`)).map((key) => data.get(key));

async function main() {
  await assert.rejects(() => claimAcademyRewardHandler(request(null, { chapterId: "ch1" })), /AUTH_REQUIRED/);
  await assert.rejects(() => claimAcademyRewardHandler(request("ghost", { chapterId: "ch1" })), /PROFILE_NOT_INITIALIZED/);
  seedPlayer("novice");
  await assert.rejects(() => claimAcademyRewardHandler(request("novice", { chapterId: "ch9" })), /INVALID_CHAPTERID/);

  const first = request("novice", { chapterId: "ch1" });
  const result = await claimAcademyRewardHandler(first);
  assert.deepEqual(result.rewards, DEFAULT_ACADEMY_REWARDS.ch1);
  assert.equal(data.get("economies/novice").nkap, DEFAULT_ECONOMY.nkap + 100);
  assert.equal(typeof data.get("inventories/novice").academyClaims.ch1, "number");
  // Même requête rejouée (réseau) : même réponse, pas de second crédit.
  assert.deepEqual(await claimAcademyRewardHandler(first), result);
  await assert.rejects(() => claimAcademyRewardHandler(request("novice", { chapterId: "ch1" })), /ACADEMY_ALREADY_CLAIMED/);
  assert.equal(data.get("economies/novice").nkap, DEFAULT_ECONOMY.nkap + 100);
  assert.deepEqual(ledgerOf("novice").map((entry) => [entry.command, entry.delta.nkap, entry.metadata.chapterId]), [["claimAcademyReward", 100, "ch1"]]);
  console.log("ok - une seule fois par compte et par chapitre, écrit au journal");

  await claimAcademyRewardHandler(request("novice", { chapterId: "ch4" }));
  assert.deepEqual(data.get("inventories/novice").cards.tambour_appel.rarity, "village");
  seedPlayer("owner", { tambour_appel: { unlockedAt: 1, rarity: "village" } });
  await claimAcademyRewardHandler(request("owner", { chapterId: "ch4" }));
  assert.equal(data.get("economies/owner").cauris, DEFAULT_ECONOMY.cauris + DUPLICATE_COMPENSATION.village);
  console.log("ok - carte commune du chapitre 4, compensée si déjà possédée");

  const rewards = { ...DEFAULT_ACADEMY_REWARDS, final: [{ type: "cauris", amount: 35 }] };
  await assert.rejects(() => saveAcademyRewardsHandler(request("novice", { rewards })), /ADMIN_REQUIRED/);
  await assert.rejects(() => saveAcademyRewardsHandler(request("admin", { rewards: { ...rewards, ch1: [{ type: "nkap", amount: 999_999 }] } }, true)), /INVALID_ACADEMY_REWARDS/);
  await assert.rejects(() => saveAcademyRewardsHandler(request("admin", { rewards: { ...rewards, ch2: [{ type: "ticket", tier: "or", amount: 1 }] } }, true)), /INVALID_ACADEMY_REWARDS/);
  await assert.rejects(() => saveAcademyRewardsHandler(request("admin", { rewards: { ...rewards, ch4: [{ type: "card", cardId: "carte_inconnue", rarity: "village" }] } }, true)), /INVALID_ACADEMY_REWARDS/);
  await saveAcademyRewardsHandler(request("admin", { rewards }, true));
  await claimAcademyRewardHandler(request("novice", { chapterId: "final" }));
  assert.equal(data.get("economies/novice").cauris, DEFAULT_ECONOMY.cauris + 35);
  console.log("ok - montants réglés dans l'admin, validés côté serveur");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
