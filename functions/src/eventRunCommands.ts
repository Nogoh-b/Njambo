/* ═══════════════ Parcours d'événement : sauver une vie (phase 4) ═══════════════
   Un parcours éliminé peut racheter une vie en cauris, dans la fenêtre et
   la limite fixées par la fiche (revive). Débit + ledger dans la même
   transaction que la remise en jeu du parcours. */

import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { canRevive, normalizeEventVersion } from "../../domain";
import { asObject, db, economyFrom, ledger, requireUid, requiredString, runIdempotent, stableId } from "./core";

const REFUSALS: Record<string, string> = {
  disabled: "REVIVE_DISABLED",
  not_eliminated: "RUN_NOT_ELIMINATED",
  max_reached: "REVIVE_LIMIT_REACHED",
  window_expired: "REVIVE_WINDOW_EXPIRED",
};

export async function reviveEventRunHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const runId = requiredString(data, "runId", 96);
  return runIdempotent(uid, "reviveEventRun", data.idempotencyKey, async (transaction, now) => {
    const runRef = db.doc(`event_runs/${runId}`);
    const economyRef = db.doc(`economies/${uid}`);
    const [runSnap, economySnap] = await Promise.all([transaction.get(runRef), transaction.get(economyRef)]);
    if (!runSnap.exists || runSnap.get("uid") !== uid) throw new HttpsError("not-found", "EVENT_RUN_NOT_FOUND");
    if (!economySnap.exists) throw new HttpsError("failed-precondition", "PROFILE_NOT_INITIALIZED");
    const version = normalizeEventVersion(runSnap.get("versionSnapshot"));
    const revivesUsed = Number(runSnap.get("revivesUsed") ?? 0);
    const check = canRevive({ status: String(runSnap.get("status")), eliminatedAt: runSnap.get("eliminatedAt") ?? null, revivesUsed }, version.revive, now);
    if (!check.ok) throw new HttpsError("failed-precondition", REFUSALS[check.reason ?? "disabled"]);
    // L'événement doit être encore ouvert pour rejouer.
    if (version.endsAt <= now) throw new HttpsError("failed-precondition", "EVENT_ENDED");
    const economy = economyFrom(economySnap.data(), now);
    if (economy.spendingBlocked || economy.debtCauris > 0) throw new HttpsError("failed-precondition", "SPENDING_BLOCKED");
    if (economy.cauris < check.price) throw new HttpsError("resource-exhausted", "INSUFFICIENT_CAURIS");
    const next = { ...economy, cauris: economy.cauris - check.price };
    transaction.set(economyRef, next, { merge: false });
    ledger(transaction, uid, stableId(uid, "event-revive", runId, String(revivesUsed)), "reviveEventRun", { cauris: -check.price }, next, now, {
      eventId: version.eventId, runId, revive: revivesUsed + 1,
    });
    const losses = Math.max(0, Number(runSnap.get("losses") ?? 0) - 1);
    const status = version.mode === "pvp" ? "matchmaking" : "active";
    transaction.update(runRef, {
      status, losses, revivesUsed: revivesUsed + 1,
      reviveCaurisSpent: Number(runSnap.get("reviveCaurisSpent") ?? 0) + check.price,
      eliminatedAt: null, lastRevivedAt: now, currentMatchId: null, matchmaking: null, updatedAt: now,
    });
    return { runId, status, losses, revivesUsed: revivesUsed + 1, price: check.price, cauris: next.cauris };
  });
}

/** Retire le joueur de la file PvP sans abandonner son parcours ni consommer
 *  son ticket (il pourra relancer la recherche depuis la fiche événement).
 *  Si le groupe s'est déjà formé entre-temps, renvoie le matchId pour entrer à la table. */
export async function cancelEventMatchmakingHandler(request: CallableRequest<unknown>) {
  const uid = requireUid(request);
  const data = asObject(request.data);
  const runId = requiredString(data, "runId", 96);
  return runIdempotent(uid, "cancelEventMatchmaking", data.idempotencyKey, async (transaction, now) => {
    const runRef = db.doc(`event_runs/${runId}`);
    const runSnap = await transaction.get(runRef);
    if (!runSnap.exists || runSnap.get("uid") !== uid) throw new HttpsError("not-found", "EVENT_RUN_NOT_FOUND");
    const currentMatchId = runSnap.get("currentMatchId");
    if (typeof currentMatchId === "string" && currentMatchId) {
      return { runId, cancelled: false, matchId: currentMatchId };
    }
    const status = String(runSnap.get("status") ?? "");
    if (status !== "matchmaking") {
      return { runId, cancelled: true };
    }
    const version = normalizeEventVersion(runSnap.get("versionSnapshot"));
    const stageIndex = Number(runSnap.get("stageIndex") ?? 0);
    const stage = version.stages[stageIndex];
    const requiredPlayers = Math.max(2, Math.min(4, Number(stage?.playerCount ?? 4)));
    const queueRef = db.doc(`event_matchmaking/${version.eventId}_v${version.revision}_s${stageIndex}`);
    const queueSnap = await transaction.get(queueRef);
    const entries = ((queueSnap.get("entries") ?? []) as Array<{ uid: string; runId: string; joinedAt: number }>)
      .filter((entry) => entry.uid !== uid && entry.runId !== runId);

    // Lecture des autres runs & joueurs encore en file pour rafraîchir leur compteur en direct.
    const peerRefs = entries.map((entry) => db.doc(`event_runs/${entry.runId}`));
    const [peerSnaps, playerSnaps] = await Promise.all([
      Promise.all(peerRefs.map((ref) => transaction.get(ref))),
      Promise.all(entries.map((entry) => transaction.get(db.doc(`players/${entry.uid}`)))),
    ]);
    const validPeers = entries
      .map((entry, index) => ({ entry, ref: peerRefs[index], snap: peerSnaps[index], playerSnap: playerSnaps[index] }))
      .filter(({ entry, snap }) =>
        snap.exists
        && snap.get("uid") === entry.uid
        && snap.get("status") === "matchmaking"
        && Number(snap.get("stageIndex") ?? -1) === stageIndex
        && !snap.get("currentMatchId"));

    const remainingEntries = validPeers.map(({ entry }) => entry);
    const remainingPlayers = validPeers.map(({ entry, playerSnap }) => ({
      uid: entry.uid,
      name: String(playerSnap.get("name") ?? "Joueur"),
      emoji: String(playerSnap.get("emoji") ?? "🎴"),
    }));
    const peerMatchmaking = {
      stageIndex,
      playersFound: remainingEntries.length,
      playersRequired: requiredPlayers,
      players: remainingPlayers,
      complete: false,
      updatedAt: now,
    };

    if (queueSnap.exists) {
      transaction.set(queueRef, {
        eventId: version.eventId,
        revision: version.revision,
        stageIndex,
        entries: remainingEntries,
        updatedAt: now,
      }, { merge: false });
    }
    validPeers.forEach(({ ref }) => {
      transaction.update(ref, { matchmaking: peerMatchmaking, updatedAt: now });
    });
    transaction.update(runRef, { matchmaking: null, updatedAt: now });
    return { runId, cancelled: true };
  });
}
