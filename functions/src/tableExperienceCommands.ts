import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import {
  TABLE_EXPERIENCE_DOC,
  normalizeTableExperienceConfig,
  validateTableExperienceConfig,
} from "../../domain/tableExperience";
import { asObject, db, requireAdmin, runIdempotent } from "./core";

export async function saveTableExperienceConfigHandler(request: CallableRequest<unknown>) {
  const uid = requireAdmin(request);
  const data = asObject(request.data);
  if (!validateTableExperienceConfig(data.config)) {
    throw new HttpsError("invalid-argument", "INVALID_TABLE_EXPERIENCE_CONFIG");
  }
  const config = normalizeTableExperienceConfig(data.config);
  return runIdempotent(uid, "saveTableExperienceConfig", data.idempotencyKey, async (transaction, now) => {
    transaction.set(db.doc(`runtime_config/${TABLE_EXPERIENCE_DOC}`), {
      ...config,
      updatedAt: now,
      updatedBy: uid,
    });
    transaction.create(db.collection("admin_audit").doc(), {
      uid,
      action: "saveTableExperienceConfig",
      masterEnabled: config.masterEnabled,
      activePresetId: config.activePresetId,
      layoutVariant: config.layout.variant,
      opponentHandScalePct: config.layout.opponentHandScalePct,
      createdAt: now,
    });
    return { config };
  });
}
