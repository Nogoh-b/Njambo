/* Point d'entrée du moteur générique des cartes pouvoir. */

export * from "./types";
export type { PlayRestriction, PowerApplyMeta, PowerStateAdapter } from "./adapter";
export { applyResolvedOps } from "./apply";
export {
  hasPowerOp,
  pushPowerHistory,
  reflectScript,
  resolveEcho,
  runPowerActivation,
  POWER_HISTORY_LIMIT,
  type PowerActivationInput,
  type PowerActivationOutcome,
  type PowerHistoryEntry,
} from "./activate";
export { canActivatePower } from "./canActivate";
export { checkConditions } from "./conditions";
export { deriveScriptTags, effectBlocks, findBlockingEffect } from "./blocking";
export { interpretPowerScript, type ResolvedOp } from "./interpret";
export { PowerRuntimeState } from "./runtimeState";
export { applyTrickPowerRewards, consumeNextCardModifiers } from "./rewards";
export {
  bestRecommendation,
  selectInDeck,
  selectInHand,
  weakestCardIndex,
} from "./selectors";
export { resolvePlayerRef, resolveTargets } from "./targets";
