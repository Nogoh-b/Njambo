/* ═══════════════ Académie : récompenses de chapitre (A9) ═══════════════
   Une seule fois par compte et par chapitre : la date de réclamation est
   gardée dans l'inventaire (`academyClaims`, qui sert aussi de copie de la
   progression sur le compte) et l'écriture au journal a un identifiant
   stable. Les montants viennent de runtime_config/academy (admin). */

import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import {
  academyClaimsOf,
  isAcademyRewardChapter,
  normalizeAcademyRewards,
  validateAcademyRewards,
  type AcademyReward,
} from "../../domain/academyRewards";
import { boosterTierOf, getPowerModule } from "../../config/powers/registry";
import {
  applyReward,
  asObject,
  db,
  economyFrom,
  ledger,
  publicEconomy,
  requireAdmin,
  requireUid,
  requiredString,
  runIdempotent,
  stableId,
} from "./core";
import { ensurePowerCatalogFresh } from "./powerCatalog";

/** Carte encore offerte (ni retirée, ni de test) ; sa rareté vient du catalogue, pas de l'admin. */
function deliverable(reward: AcademyReward): AcademyReward | null {
  if (reward.type !== "card") return reward;
  const card = getPowerModule(reward.cardId);
  if (!card || card.dev || card.def.archived || card.def.disabled) return null;
  return { ...reward, rarity: boosterTierOf(card.def) };
}

export async function claimAcademyRewardHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const chapterId = requiredString(data, "chapterId", 32);
  if (!isAcademyRewardChapter(chapterId)) throw new HttpsError("invalid-argument", "INVALID_CHAPTERID");
  await ensurePowerCatalogFresh();
  return runIdempotent(uid, "claimAcademyReward", data.idempotencyKey, async (transaction, now) => {
    const refs = { economy: db.doc(`economies/${uid}`), inventory: db.doc(`inventories/${uid}`) };
    const [economySnap, inventorySnap, configSnap] = await Promise.all([
      transaction.get(refs.economy), transaction.get(refs.inventory), transaction.get(db.doc("runtime_config/academy")),
    ]);
    if (!economySnap.exists) throw new HttpsError("failed-precondition", "PROFILE_NOT_INITIALIZED");
    const claims = academyClaimsOf(inventorySnap.data());
    if (claims[chapterId]) throw new HttpsError("already-exists", "ACADEMY_ALREADY_CLAIMED");

    const rewards = normalizeAcademyRewards(configSnap.get("rewards"))[chapterId].flatMap((reward) => deliverable(reward) ?? []);
    const before = economyFrom(economySnap.data(), now);
    let economy = before;
    let inventory: Record<string, unknown> = inventorySnap.data() ?? {};
    for (const reward of rewards) ({ economy, inventory } = applyReward(economy, inventory, reward, now));
    inventory = { ...inventory, academyClaims: { ...claims, [chapterId]: now }, updatedAt: now };

    transaction.set(refs.economy, economy, { merge: false });
    transaction.set(refs.inventory, inventory, { merge: false });
    ledger(transaction, uid, stableId(uid, "academy", chapterId), "claimAcademyReward",
      { nkap: economy.nkap - before.nkap, cauris: economy.cauris - before.cauris }, economy, now, { chapterId, rewards });
    return { chapterId, rewards, economy: publicEconomy(economy, now), inventory };
  });
}

export async function saveAcademyRewardsHandler(request: CallableRequest<unknown>) {
  const uid = requireAdmin(request);
  const data = asObject(request.data);
  const issue = validateAcademyRewards(data.rewards);
  if (issue) throw new HttpsError("invalid-argument", "INVALID_ACADEMY_REWARDS", { reason: issue });
  await ensurePowerCatalogFresh();
  const rewards = normalizeAcademyRewards(data.rewards);
  const unknownCard = Object.values(rewards).flat().find((reward) => reward.type === "card" && !deliverable(reward));
  if (unknownCard?.type === "card") throw new HttpsError("invalid-argument", "INVALID_ACADEMY_REWARDS", { reason: `Carte indisponible : ${unknownCard.cardId}.` });
  return runIdempotent(uid, "saveAcademyRewards", data.idempotencyKey, async (transaction, now) => {
    transaction.set(db.doc("runtime_config/academy"), { rewards, updatedAt: now, updatedBy: uid });
    transaction.create(db.collection("admin_audit").doc(), { uid, action: "saveAcademyRewards", rewards, createdAt: now });
    return { rewards };
  });
}
