import cron from "node-cron";
import { db } from "../../functions/src/core";
import { refundCancelledMatchImpl, refundExpiredEventQueuesImpl } from "../../functions/src/triggers";
import { notifyFullEnergyImpl } from "../../functions/src/notificationCommands";
import { promoteScheduledEventsImpl } from "../../functions/src/eventAdminCommands";
import { settleEventRankingsImpl } from "../../functions/src/eventLeaderboardCommands";
import { sendDueCampaignsImpl } from "../../functions/src/campaignCommands";
import { settleEventChallengesImpl } from "../../functions/src/challengeCommands";
import { autoPlayExpiredMatchesImpl } from "../../functions/src/matchTimeouts";
import { reconcilePendingBisoPayOrdersImpl } from "../../functions/src/paymentCommands";

function watchCancelledMatches() {
  db.collection("matches")
    .where("status", "==", "cancelled")
    .onSnapshot((snapshot) => {
      snapshot.docChanges().forEach((change) => {
        if (change.type === "removed") return;
        const after = change.doc.data();
        if (!after || after.refundId) return;
        refundCancelledMatchImpl(change.doc.id, after).catch((error) => {
          console.error(`refundCancelledMatchImpl failed for match ${change.doc.id}`, error);
        });
      });
    }, (error) => {
      console.error("watchCancelledMatches listener error", error);
    });
}

export function startJobs() {
  watchCancelledMatches();
  // Auto-play au timeout : boucle courte (node-cron ne descend pas sous la
  // minute) avec verrou anti-réentrance.
  let autoPlayRunning = false;
  setInterval(() => {
    if (autoPlayRunning) return;
    autoPlayRunning = true;
    autoPlayExpiredMatchesImpl()
      .catch((error) => console.error("autoPlayExpiredMatchesImpl failed", error))
      .finally(() => { autoPlayRunning = false; });
  }, 500);
  cron.schedule("*/5 * * * *", () => {
    refundExpiredEventQueuesImpl().catch((error) => console.error("refundExpiredEventQueuesImpl failed", error));
  });
  // Publication programmée des événements (admin) : activée à la minute près.
  cron.schedule("* * * * *", () => {
    promoteScheduledEventsImpl().catch((error) => console.error("promoteScheduledEventsImpl failed", error));
  });
  // Campagnes de notifications dues (événements + campagnes libres), avec verrou anti-réentrance.
  let campaignsRunning = false;
  cron.schedule("* * * * *", () => {
    if (campaignsRunning) return;
    campaignsRunning = true;
    sendDueCampaignsImpl()
      .catch((error) => console.error("sendDueCampaignsImpl failed", error))
      .finally(() => { campaignsRunning = false; });
  });
  // Défis entre amis : expiration des invitations et règlement des duels terminés.
  cron.schedule("*/2 * * * *", () => {
    settleEventChallengesImpl().catch((error) => console.error("settleEventChallengesImpl failed", error));
  });
  // Fin d'événement : distribution des récompenses par rang (une seule fois).
  cron.schedule("*/5 * * * *", () => {
    settleEventRankingsImpl().catch((error) => console.error("settleEventRankingsImpl failed", error));
  });
  cron.schedule("*/15 * * * *", () => {
    notifyFullEnergyImpl().catch((error) => console.error("notifyFullEnergyImpl failed", error));
  });
  // Réconciliation BisoPay : rattrape les paiements en cours dont le webhook aurait été manqué.
  let bisopayReconciling = false;
  cron.schedule("*/2 * * * *", () => {
    if (bisopayReconciling) return;
    bisopayReconciling = true;
    reconcilePendingBisoPayOrdersImpl()
      .catch((error) => console.error("reconcilePendingBisoPayOrdersImpl failed", error))
      .finally(() => { bisopayReconciling = false; });
  });
}
