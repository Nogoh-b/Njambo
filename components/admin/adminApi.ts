"use client";

/* Appels typés de la console admin (commandes du back VPS) + upload d'images. */

import type { CosmeticDefinition, CosmeticIdentityConfig, DefaultCosmeticsConfig, EventLifecycle, EventValidationIssue, EventVersion, SeasonDefinition } from "@/domain";
import { BACKEND_URL, BackendError, callBackend } from "@/lib/backend";
import type { EventLeaderboardData } from "@/hooks/useEventLeaderboard";
import { auth } from "@/lib/authClient";
import type { ImportedSystemPack, ImportedSystemPackId, SystemAssetKey, SystemPackDetails } from "@/domain/systemAssetPacks";
import type { AiContext, AiMessage, AiModule, AiProviderId, AiSettings, ProviderCapabilities } from "../../server/src/ai/types";

export interface AdminEventSummary {
  eventId: string;
  title: string;
  mode: "pve" | "pvp";
  imageUrl: string | null;
  startsAt: number;
  endsAt: number;
  lifecycle: EventLifecycle;
  activeRevision: number | null;
  latestRevision: number;
  scheduledRevision: number | null;
  scheduledAt: number | null;
  hasDraft: boolean;
  draftUpdatedAt: number | null;
  updatedAt: number;
}

export interface AdminEventDetail {
  summary: AdminEventSummary;
  active: EventVersion | null;
  draft: EventVersion | null;
  working: EventVersion | null;
  issues: EventValidationIssue[];
}

export interface AdminEventStats {
  eventId: string;
  runs: number;
  players: number;
  active: number;
  eliminated: number;
  completed: number;
  abandoned: number;
  revives: number;
  reviveCauris: number;
  perfect: number;
  challenges?: Record<string, number>;
  byStatus: Record<string, number>;
  funnel: number[];
}

export interface AdminUpload {
  id: string;
  kind: string;
  audioRole?: "sfx" | "music";
  label?: string;
  path: string;
  url: string;
  width: number;
  height: number;
  bytes: number;
  durationMs?: number | null;
  createdAt: number;
}

export interface AdminPlayerHit { uid: string; name: string; emoji: string; email: string | null }

export interface AdminPlayerRun {
  runId: string;
  eventId: string;
  eventTitle: string;
  revision: number;
  status: string;
  stageIndex: number;
  stageCount: number;
  losses: number;
  allowedLosses: number;
  inMatch: boolean;
  ticketTier: string;
  createdAt: number;
  updatedAt: number;
}

export interface AdminPlayerDetail {
  uid: string;
  email: string | null;
  name: string;
  emoji: string;
  crowns: number;
  nkap: number;
  cauris: number;
  tickets: Record<"bronze" | "argent" | "or", number>;
  /** Identifiants des cosmétiques possédés. */
  cosmetics: string[];
  runs: AdminPlayerRun[];
}

export interface AdminCampaign {
  id: string;
  source: "event" | "manual";
  eventId?: string;
  eventTitle?: string;
  notificationId?: string;
  title: string;
  body: string;
  audience: "all" | "active_run" | "not_joined";
  sendAt: number;
  status: "scheduled" | "sending" | "sent" | "cancelled";
  cancelledReason?: string;
  sentAt?: number;
  stats?: { targeted: number; inApp: number; pushSent: number; pushFailed: number; optedOut: number; tokensInvalidated: number };
}

export interface AdminPowerCardRow {
  id: string;
  def: import("@/types/game").PowerCardDef;
  script: import("@/engine/power/types").PowerScript;
  dev: boolean;
  published: boolean;
  revision: number;
  source: string;
  hasDraft: boolean;
  updatedAt: number;
  issues: Array<{ path: string; message: string }>;
}

export interface AdminPowerCardDetail {
  cardId: string;
  published: boolean;
  revision: number;
  current: import("@/engine/power/types").PowerModule | null;
  draft: import("@/engine/power/types").PowerModule | null;
  working: import("@/engine/power/types").PowerModule | null;
  issues: Array<{ path: string; message: string }>;
}

const call = async <T,>(name: string, payload: Record<string, unknown> = {}) => (await callBackend<T>(name, payload)).data;

export const adminApi = {
  listEvents: () => call<{ events: AdminEventSummary[]; now: number }>("listAdminEvents"),
  getEvent: (eventId: string) => call<AdminEventDetail>("getAdminEvent", { eventId }),
  saveDraft: (event: EventVersion) => call<{ eventId: string; revision: number; issues: EventValidationIssue[] }>("saveEventDraft", { event }),
  publish: (eventId: string, publishAt?: number | null) =>
    call<{ eventId: string; revision: number; scheduled: boolean; publishAt: number }>("publishEventDraft", { eventId, publishAt: publishAt ?? null }),
  cancelSchedule: (eventId: string) => call<{ eventId: string }>("cancelScheduledEvent", { eventId }),
  duplicate: (eventId: string, newEventId: string) => call<{ eventId: string }>("duplicateEvent", { eventId, newEventId }),
  archive: (eventId: string, archived: boolean) => call<{ eventId: string; archived: boolean }>("archiveEvent", { eventId, archived }),
  discardDraft: (eventId: string) => call<{ eventId: string }>("discardEventDraft", { eventId }),
  stats: (eventId: string) => call<AdminEventStats>("getAdminEventStats", { eventId }),
  searchPlayers: (query: string) => call<{ players: AdminPlayerHit[] }>("adminSearchPlayers", { query }),
  getPlayer: (uid: string) => call<AdminPlayerDetail>("adminGetPlayer", { uid }),
  grantTicket: (uid: string, tier: string, amount: number, reason: string) =>
    call<{ uid: string; tickets: Record<string, number> }>("adminGrantTicket", { uid, tier, amount, reason }),
  grantCosmetic: (uid: string, cosmeticId: string, reason: string) =>
    call<{ uid: string; cosmetics: string[] }>("adminGrantCosmetic", { uid, cosmeticId, reason }),
  // Assistant IA (clés des fournisseurs côté serveur uniquement)
  aiConfig: () => call<AiConfigView>("aiAssistantConfig"),
  aiConversations: () => call<{ conversations: AiConversationSummary[] }>("aiAssistantConversations"),
  aiConversation: (conversationId: string) => call<AiConversationView>("aiAssistantConversation", { conversationId }),
  aiSend: (args: { conversationId?: string; module: AiModule; context?: AiContext; working?: unknown; text: string; settings: AiSettings }) => call<AiConversationView>("aiAssistantSend", args),
  aiContinue: (conversationId: string, settings?: AiSettings) => call<AiConversationView>("aiAssistantContinue", { conversationId, ...(settings ? { settings } : {}) }),
  aiResolve: (conversationId: string, proposalId: string, outcome: "confirmed" | "dismissed") => call<AiConversationView>("aiAssistantResolve", { conversationId, proposalId, outcome }),
  aiDelete: (conversationId: string) => call<{ conversationId: string }>("aiAssistantDelete", { conversationId }),
  resetRun: (runId: string, mode: "restart" | "close", reason: string) =>
    call<{ runId: string; status: string }>("adminResetEventRun", { runId, mode, reason }),
  leaderboard: (eventId: string) => call<EventLeaderboardData>("getEventLeaderboard", { eventId }),
  campaigns: () => call<{ campaigns: AdminCampaign[] }>("listCampaigns"),
  createCampaign: (input: { title: string; body: string; audience: string; eventId?: string; sendAt?: number | null }) =>
    call<{ campaignId: string; sendAt: number }>("createCampaign", input),
  cancelCampaign: (campaignId: string) => call<{ campaignId: string }>("cancelCampaign", { campaignId }),
  cosmetics: () => call<{ cosmetics: CosmeticDefinition[]; defaults?: DefaultCosmeticsConfig; identityConfig?: CosmeticIdentityConfig }>("listCosmetics"),
  saveCosmetic: (cosmetic: CosmeticDefinition) => call<{ cosmetic: CosmeticDefinition }>("saveCosmetic", { cosmetic }),
  saveCosmeticIdentityConfig: (config: CosmeticIdentityConfig) =>
    call<{ identityConfig: CosmeticIdentityConfig }>("saveCosmeticIdentityConfig", { config }),
  saveCosmeticDefaults: (defaults: {
    cardBack?: { cosmeticId?: string | null; imageUrl?: string | null; name?: string | null } | null;
    handArc?: { cosmeticId?: string | null; imageUrl?: string | null; name?: string | null } | null;
    tableSkin?: { cosmeticId?: string | null; imageUrl?: string | null; name?: string | null } | null;
  }) =>
    call<{ defaults: DefaultCosmeticsConfig }>("saveCosmeticDefaults", { defaults }),
  saveAssetPack: (pack: string, scope: "system" | "interface" | "powers") => call<{ pack: string; scope: string }>("saveAssetPack", { pack, scope }),
  saveSystemPack: (pack: SystemPackDetails & { id?: ImportedSystemPackId }) => call<{ pack: ImportedSystemPack }>("saveSystemPack", { pack }),
  deleteSystemPack: (packId: ImportedSystemPackId) => call<{ packId: ImportedSystemPackId }>("deleteSystemPack", { packId }),
  savePowerBorder: (config: import("@/domain/powerBorders").PowerBorderConfig) =>
    call<{ powerBorder: import("@/domain/powerBorders").PowerBorderConfig }>("savePowerBorder", { ...config }),
  saveCardFace: (config: import("@/domain/cardFaces").CardFaceConfig) =>
    call<{ cardFace: import("@/domain/cardFaces").CardFaceConfig }>("saveCardFace", { ...config }),
  savePowerPack: (pack: { id?: string; name: string; description: string; portrait: boolean }) =>
    call<{ pack: import("@/domain/assetPacks").ImportedPowerPack }>("savePowerPack", { pack }),
  deletePowerPack: (packId: string) => call<{ packId: string }>("deletePowerPack", { packId }),
  saveAudioConfig: (config: import("@/domain/audioCatalog").AudioCatalogConfig) =>
    call<{ config: import("@/domain/audioCatalog").AudioCatalogConfig }>("saveAudioConfig", { config }),
  seasons: () => call<{ seasons: SeasonDefinition[]; now: number }>("listSeasons"),
  saveSeason: (season: SeasonDefinition) => call<{ season: SeasonDefinition }>("saveSeason", { season }),
  shopAdmin: () =>
    call<{ offers: import("@/domain").OfferDefinition[]; shopConfig: import("@/domain").ShopConfig; seeded: boolean }>("listShopAdmin"),
  saveShopOffer: (offer: import("@/domain").OfferDefinition, featured?: boolean) =>
    call<{ offer: import("@/domain").OfferDefinition; shopConfig: import("@/domain").ShopConfig }>("saveShopOffer", { offer, featured }),
  deleteShopOffer: (offerId: string) =>
    call<{ offerId: string; shopConfig: import("@/domain").ShopConfig }>("deleteShopOffer", { offerId }),
  saveShopConfig: (config: import("@/domain").ShopConfig) =>
    call<{ shopConfig: import("@/domain").ShopConfig }>("saveShopConfig", { config }),
  economyPricingAdmin: () =>
    call<AdminEconomyPricingResponse>("getEconomyPricingAdmin"),
  saveEconomyPricing: (pricing: import("@/domain").EconomyPricingConfig) =>
    call<{ pricing: import("@/domain").EconomyPricingConfig }>("saveEconomyPricing", { pricing }),
  saveBisoPayConfig: (config: SaveBisoPayConfigPayload) =>
    call<{ bisopay: AdminBisoPayView; pricing: import("@/domain").EconomyPricingConfig }>("saveBisoPayConfig", { config }),
  testBisoPayConnection: (environment: "sandbox" | "live", country = "CM") =>
    call<BisoPayConnectionTestResult>("testBisoPayConnection", { environment, country }),
  listPaymentOrders: (filters: { environment?: string; status?: string; limit?: number } = {}) =>
    call<AdminPaymentOrdersResponse>("listPaymentOrdersAdmin", filters),
  reconcilePaymentOrder: (orderId: string) =>
    call<{ orderId: string; status: string; changed: boolean; failureReason?: string | null }>("reconcilePaymentOrderAdmin", { orderId }),
  seasonStats: (seasonId: string) => call<{ players: number; premium: number; premiumRevenueXaf: number; sandboxRevenueXaf?: number; averagePoints: number; tiers: Array<{ points: number; reached: number; claimedFree: number; claimedPremium: number }> }>("getSeasonStats", { seasonId }),
  powerCards: () => call<{ cards: AdminPowerCardRow[]; seeded: boolean }>("listAdminPowerCards"),
  powerCard: (cardId: string) => call<AdminPowerCardDetail>("getAdminPowerCard", { cardId }),
  savePowerCardDraft: (card: Pick<import("@/engine/power/types").PowerModule, "def" | "script" | "dev">) => call<{ cardId: string; issues: Array<{ path: string; message: string }> }>("savePowerCardDraft", { card }),
  publishPowerCard: (cardId: string) => call<{ cardId: string; revision: number; catalogRevision: number }>("publishPowerCard", { cardId }),
  duplicatePowerCard: (cardId: string, newCardId: string) => call<{ cardId: string }>("duplicatePowerCard", { cardId, newCardId }),
  discardPowerCardDraft: (cardId: string) => call<{ cardId: string }>("discardPowerCardDraft", { cardId }),
  setPowerCardStatus: (cardId: string, status: { archived?: boolean; disabled?: boolean }) => call<{ cardId: string }>("setPowerCardStatus", { cardId, ...status }),
  seedPowerCards: () => call<{ created: number; total: number; published: number; catalogRevision: number }>("seedPowerCards"),
  uploads: (kind?: string) => call<{ uploads: AdminUpload[] }>("listAdminUploads", kind ? { kind } : {}),
  animMotifs: () => call<{ motifs: AdminMotifRow[]; moments: import("@/engine/anim/moments").MomentMap }>("listAdminAnimMotifs"),
  setGameMoments: (moments: import("@/engine/anim/moments").MomentMap) => call<{ moments: import("@/engine/anim/moments").MomentMap; catalogRevision: number }>("setGameMoments", { moments }),
  saveAnimMotifDraft: (motif: import("@/engine/anim/motif").AnimMotif) => call<{ motifId: string; issues: Array<{ path: string; message: string }> }>("saveAnimMotifDraft", { motif }),
  publishAnimMotif: (motifId: string) => call<{ motifId: string; revision: number; catalogRevision: number }>("publishAnimMotif", { motifId }),
  discardAnimMotifDraft: (motifId: string) => call<{ motifId: string }>("discardAnimMotifDraft", { motifId }),
  setAnimMotifArchived: (motifId: string, archived: boolean) => call<{ motifId: string; archived: boolean }>("setAnimMotifArchived", { motifId, archived }),
  animsV2: () => call<{ models: AdminAnimV2Row[]; moments: import("@/engine/anim/moments").MomentMap }>("listAdminAnimsV2"),
  saveAnimV2Draft: (model: import("@/engine/anim/v2/model").AnimV2) => call<{ modelId: string; issues: Array<{ path: string; message: string }> }>("saveAnimV2Draft", { model }),
  publishAnimV2: (modelId: string) => call<{ modelId: string; revision: number; catalogRevision: number }>("publishAnimV2", { modelId }),
  discardAnimV2Draft: (modelId: string) => call<{ modelId: string }>("discardAnimV2Draft", { modelId }),
  setAnimV2Archived: (modelId: string, archived: boolean) => call<{ modelId: string; archived: boolean }>("setAnimV2Archived", { modelId, archived }),
};

/* ─────────────── Assistant IA ─────────────── */

export type { AiContext, AiContextKind, AiModule, AiSettings, AiProviderId, ThinkingLevel, AiToolResult, AiProposal } from "../../server/src/ai/types";

export interface AiProviderView {
  id: AiProviderId;
  label: string;
  enabled: boolean;
  reason: string | null;
  capabilities: ProviderCapabilities;
  models: string[];
  defaultModel?: string;
  /** Liste lue en direct chez le fournisseur (sinon : liste de repli). */
  live: boolean;
}

export interface AiConfigView {
  providers: AiProviderView[];
  modules: AiModule[];
  maxToolRounds: number;
}

export interface AiConversationSummary {
  id: string;
  title: string;
  module: AiModule;
  context: AiContext | null;
  updatedAt: number;
  provider: AiProviderId | null;
  model: string | null;
  count: number;
}

/** Message tel que le renvoie le serveur (sans la réponse brute du fournisseur). */
export type AiViewMessage = Exclude<AiMessage, { role: "assistant" }> | Omit<Extract<AiMessage, { role: "assistant" }>, "raw">;

export interface AiConversationView {
  id: string;
  title: string;
  module: AiModule;
  context: AiContext | null;
  settings: AiSettings;
  messages: AiViewMessage[];
  rounds: number;
  usage: { inputTokens: number; outputTokens: number };
  createdAt: number;
  updatedAt: number;
  pending: boolean;
  retryable: boolean;
  limitReached: boolean;
}

/** Modèle d'animation vu par l'admin (atelier, phase G3). */
export interface AdminMotifRow {
  id: string;
  motif: import("@/engine/anim/motif").AnimMotif;
  published: boolean;
  revision: number;
  hasDraft: boolean;
  isDefault: boolean;
  archived: boolean;
  updatedAt: number;
  issues: Array<{ path: string; message: string }>;
}

/** Modèle d'animation V2 vu par l'admin (atelier V2, étape V2-4). */
export interface AdminAnimV2Row {
  id: string;
  model: import("@/engine/anim/v2/model").AnimV2;
  published: boolean;
  revision: number;
  hasDraft: boolean;
  isDefault: boolean;
  archived: boolean;
  updatedAt: number;
  issues: Array<{ path: string; message: string }>;
}

export async function uploadImage(file: File, kind: "event" | "boss" | "cosmetic" | "season" | "power") {
  const user = auth.currentUser;
  if (!user) throw new BackendError("unauthenticated", "AUTH_REQUIRED");
  if (file.size > 2 * 1024 * 1024) throw new BackendError("invalid-argument", "FILE_TOO_LARGE");
  const response = await fetch(`${BACKEND_URL}/admin/upload?kind=${kind}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": file.type },
    body: file,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new BackendError(body.code ?? "internal", body.message ?? `HTTP_${response.status}`);
  return body as { url: string; path: string; width: number; height: number; bytes: number };
}

/** Illustration d'une carte dans un pack importé : envoyée réduite (≤ 1 080 px), déclinée en 3 tailles par le serveur. */
export async function uploadPowerPackArt(packId: string, card: string, image: Blob) {
  const user = auth.currentUser;
  if (!user) throw new BackendError("unauthenticated", "AUTH_REQUIRED");
  if (image.size > 3 * 1024 * 1024) throw new BackendError("invalid-argument", "FILE_TOO_LARGE");
  const query = `?pack=${encodeURIComponent(packId)}&card=${encodeURIComponent(card)}`;
  const response = await fetch(`${BACKEND_URL}/admin/power-pack-art${query}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": image.type || "image/webp" },
    body: image,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new BackendError(body.code ?? "internal", body.message ?? `HTTP_${response.status}`);
  return body as { card: string; art: import("@/domain/assetPacks").ImportedPowerArt; pack: import("@/domain/assetPacks").ImportedPowerPack };
}

export async function uploadPowerPackArchive(archive: Blob, idempotencyKey: string) {
  return uploadPackFile<{ pack: import("@/domain/assetPacks").ImportedPowerPack }>("/admin/power-pack-import", archive, idempotencyKey);
}

export function uploadSystemPackArchive(archive: Blob, idempotencyKey: string) {
  return uploadPackFile<{ pack: ImportedSystemPack }>("/admin/system-pack-import", archive, idempotencyKey);
}

export function uploadSystemPackAsset(pack: ImportedSystemPackId, asset: SystemAssetKey, image: Blob) {
  return uploadPackFile<{ pack: ImportedSystemPack }>(`/admin/system-pack-asset?${new URLSearchParams({ pack, asset })}`, image);
}

async function uploadPackFile<T>(path: string, file: Blob, idempotencyKey?: string): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new BackendError("unauthenticated", "AUTH_REQUIRED");
  const send = async (refresh: boolean) => fetch(`${BACKEND_URL}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await user.getIdToken(refresh)}`,
      "Content-Type": file.type || "application/octet-stream",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: file,
  });
  let response = await send(false);
  if (response.status === 401) response = await send(true);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new BackendError(body.code ?? "internal", body.message ?? `HTTP_${response.status}`);
  return body as T;
}

export async function uploadAudio(
  file: File,
  role: "sfx" | "music" = "sfx",
  options: { rawGain?: boolean; label?: string } = {},
) {
  const user = auth.currentUser;
  if (!user) throw new BackendError("unauthenticated", "AUTH_REQUIRED");
  const maxBytes = role === "music" ? 12 * 1024 * 1024 : 5 * 1024 * 1024;
  if (file.size > maxBytes) throw new BackendError("invalid-argument", "FILE_TOO_LARGE");
  const params = new URLSearchParams();
  if (role === "music") params.set("kind", "music");
  if (options.rawGain) params.set("rawGain", "1");
  const name = (options.label ?? file.name ?? "").trim();
  if (name) params.set("name", name.slice(0, 96));
  const query = params.toString() ? `?${params.toString()}` : "";
  const contentType = file.type || (file.name.toLowerCase().endsWith(".wav")
    ? "audio/wav"
    : file.name.toLowerCase().endsWith(".ogg")
      ? "audio/ogg"
      : file.name.toLowerCase().endsWith(".m4a")
        ? "audio/mp4"
        : "audio/mpeg");
  const response = await fetch(`${BACKEND_URL}/admin/upload-audio${query}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": contentType },
    body: file,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new BackendError(body.code ?? "internal", body.message ?? `HTTP_${response.status}`);
  return body as { url: string; path: string; durationMs: number | null; bytes: number; converted: boolean; role?: "sfx" | "music"; label?: string };
}

const ERROR_LABELS: Record<string, string> = {
  EVENT_INVALID: "La fiche contient des erreurs : corrige-les avant de publier.",
  EVENT_ALREADY_ENDED: "La date de fin est déjà passée.",
  DRAFT_NOT_FOUND: "Aucun brouillon à publier : enregistre d'abord.",
  ANIM_MOTIF_INVALID: "Le modèle contient des erreurs : corrige-les avant de publier.",
  ANIM_MOTIF_NOT_FOUND: "Modèle introuvable (jamais enregistré).",
  COSMETIC_ALREADY_OWNED: "Ce joueur possède déjà ce cosmétique.",
  AI_PROVIDER_ERROR: "Le fournisseur d'IA a renvoyé une erreur.",
  CONVERSATION_BUSY: "La conversation a été modifiée ailleurs (autre onglet) : recharge-la.",
  CONVERSATION_TOO_LONG: "Conversation trop longue : ouvre-en une nouvelle.",
  TOOL_ROUNDS_LIMIT: "L'assistant a atteint sa limite d'étapes pour ce message : écris-lui pour continuer.",
  PROPOSAL_ALREADY_RESOLVED: "Cette proposition a déjà été traitée.",
  INVALID_MODEL: "Nom de modèle invalide.",
  INVALID_CONTEXT: "Page d'origine de la conversation invalide.",
  INVALID_WORKING_COPY: "Copie de travail illisible.",
  WORKING_COPY_TOO_LARGE: "Tes modifications non enregistrées sont trop longues pour être jointes : enregistre le brouillon d'abord.",
  NOTHING_TO_CONTINUE: "L'assistant n'a rien à poursuivre : écris-lui.",
  COSMETIC_NOT_FOUND: "Cosmétique introuvable.",
  CARD_FACE_UNKNOWN: "Style de face de carte inconnu.",
  ANIM_MOTIF_MOMENT_CONFLICT: "Un moment du jeu utilise ce modèle : cette version ne lui convient plus (départ, arrivée ou durée). Change d'abord l'attribution des moments.",
  GAME_MOMENTS_INVALID: "L'attribution des moments contient des erreurs.",
  INVALID_MOTIFID: "Identifiant du modèle : 3 à 48 caractères a-z, 0-9 ou _.",
  ANIM_V2_INVALID: "Le modèle V2 contient des erreurs : corrige-les avant de publier.",
  ANIM_V2_MOMENT_CONFLICT: "Un moment du jeu utilise ce modèle V2 : cette version est trop longue pour lui. Change d'abord l'attribution des moments.",
  INVALID_ANIM_V2_ID: "Identifiant du modèle V2 : 3 à 48 caractères a-z, 0-9 ou _.",
  ANIM_V2_NOT_FOUND: "Modèle V2 introuvable.",
  EVENT_ID_TAKEN: "Cet identifiant est déjà utilisé.",
  NOTHING_SCHEDULED: "Aucune publication programmée.",
  ADMIN_REQUIRED: "Droits admin requis.",
  FILE_TOO_LARGE: "Fichier trop lourd (image : 2 Mo, SFX : 5 Mo, musique : 12 Mo).",
  INVALID_AUDIO_CONFIG: "La configuration audio contient une valeur invalide.",
  NOT_AN_AUDIO_FILE: "Ce fichier n’est pas un son MP3, OGG, WAV ou M4A.",
  UNREADABLE_AUDIO: "Son illisible.",
  AUDIO_TOO_LONG: "Son trop long (SFX : 60 s max avant découpe à 5 s ; musique : 4 min max).",
  NOT_AN_IMAGE: "Ce fichier n'est pas une image PNG, JPEG ou WebP.",
  UNSUPPORTED_TYPE: "Format accepté : PNG, JPEG ou WebP.",
  UNREADABLE_IMAGE: "Image illisible.",
  IMAGE_TOO_DETAILED: "Image trop détaillée pour le budget du pack.",
  POWER_PACK_LIMIT_REACHED: "La limite de packs importés est atteinte.",
  POWER_PACK_UNKNOWN: "Ce pack est introuvable.",
  POWER_PACK_ACTIVE: "Activez un autre pack avant de supprimer celui-ci.",
  POWER_PACK_FORMAT_LOCKED: "Le format est verrouillé dès qu’une illustration a été importée.",
  POWER_PACK_NAME_INVALID: "Indiquez un nom de pack de 2 à 40 caractères.",
  SYSTEM_PACK_UNKNOWN: "Ce pack système est introuvable.",
  SYSTEM_PACK_ACTIVE: "Activez un autre pack système avant de supprimer celui-ci.",
  SYSTEM_PACK_LIMIT_REACHED: "La limite de packs système importés est atteinte.",
  SYSTEM_PACK_DESCRIPTION_TOO_LONG: "La description du pack dépasse 160 caractères.",
  SYSTEM_ASSET_UNKNOWN: "Cet asset système est introuvable.",
  INVALID_EVENTID: "Identifiant invalide (a-z, 0-9, _ ; 3 à 64 caractères).",
  EVENT_REQUIRED_FOR_AUDIENCE: "Choisis un événement pour cibler ses participants.",
  CAMPAIGN_NOT_SCHEDULED: "Cette campagne n’est plus en attente.",
  COSMETIC_INVALID: "Le cosmétique contient des erreurs.",
  COSMETIC_TYPE_LOCKED: "Le type d’un cosmétique existant ne peut pas changer.",
  SEASON_INVALID: "La saison contient des erreurs.",
  POWER_CARD_INVALID: "La carte contient des erreurs : corrige-les avant de publier.",
  POWER_CARD_ID_TAKEN: "Cet identifiant de carte est déjà utilisé.",
  POWER_CARD_NOT_FOUND: "Carte introuvable.",
  INVALID_CARDID: "Identifiant invalide (a-z, 0-9, _ ; 3 à 48 caractères).",
  INVALID_NEWCARDID: "Nouvel identifiant invalide (a-z, 0-9, _ ; 3 à 48 caractères).",
  PLAYER_NOT_FOUND: "Joueur introuvable.",
  RUN_IN_MATCH: "Le joueur est en pleine partie : attends la fin de la partie.",
  INVALID_REASON: "Indique un motif (200 caractères max).",
  EVENT_RUN_NOT_FOUND: "Parcours introuvable.",
  INVALID_NEWEVENTID: "Nouvel identifiant invalide (a-z, 0-9, _ ; 3 à 64 caractères).",
  BISOPAY_LIVE_KEY_REQUIRED: "Renseigne d’abord la clé secrète Live (sk_live_…) avant d’activer le mode Live.",
  BISOPAY_LIVE_WEBHOOK_REQUIRED: "Renseigne d’abord le secret de signature Webhook Live avant d’activer le mode Live.",
  BISOPAY_SANDBOX_KEY_REQUIRED: "Aucune clé secrète Sandbox (sk_test_…) n’est enregistrée.",
  BISOPAY_NOT_CONFIGURED: "BisoPay n’est pas encore configuré pour le mode actif.",
  SANDBOX_RESTRICTED: "Le mode Sandbox est réservé aux comptes admin et testeurs autorisés.",
  SIMULATED_PAYMENTS_DISABLED: "Les paiements simulés locaux sont désactivés.",
  BISOPAY_REQUIRES_SERVER_VERIFICATION: "Ce paiement BisoPay ne peut être confirmé que par le serveur.",
};

export interface AdminBisoPayEnvView {
  secretKeyConfigured: boolean;
  secretKeyMasked: string | null;
  secretKeyUpdatedAt: number | null;
  webhookSecretConfigured: boolean;
  webhookSecretMasked: string | null;
  webhookSecretUpdatedAt: number | null;
}

export interface AdminBisoPayView {
  mode: "sandbox" | "live";
  baseUrl: string;
  feeBearer: "MERCHANT" | "CUSTOMER" | "APP_DEFAULT";
  restrictSandboxToAdmins: boolean;
  sandboxTesterEmails: string[];
  allowSimulatedFallback: boolean;
  defaultCountry: string;
  dedicatedSecretsKeyConfigured: boolean;
  sandbox: AdminBisoPayEnvView;
  live: AdminBisoPayEnvView;
  updatedAt: number | null;
}

export interface SaveBisoPayConfigPayload {
  mode: "sandbox" | "live";
  baseUrl: string;
  feeBearer: "MERCHANT" | "CUSTOMER" | "APP_DEFAULT";
  restrictSandboxToAdmins: boolean;
  sandboxTesterEmails: string[];
  allowSimulatedFallback: boolean;
  defaultCountry: string;
  sandbox: {
    secretKey?: string;
    webhookSecret?: string;
    clearSecretKey?: boolean;
    clearWebhookSecret?: boolean;
  };
  live: {
    secretKey?: string;
    webhookSecret?: string;
    clearSecretKey?: boolean;
    clearWebhookSecret?: boolean;
  };
}

export interface AdminEconomyPricingResponse {
  pricing: import("@/domain").EconomyPricingConfig;
  bisopay: AdminBisoPayView;
  webhookUrl: string;
  countries: readonly import("@/domain").BisoPayCountryInfo[];
  sandboxScenarios: readonly { suffix: string; scenario: string; outcome: string; label: string }[];
}

export interface BisoPayConnectionTestResult {
  ok: boolean;
  requestedEnvironment: "sandbox" | "live";
  reportedEnvironment: "SANDBOX" | "LIVE" | null;
  latencyMs: number;
  country?: string;
  currency?: string;
  methodsCount?: number;
  channels?: string[];
  error?: string;
}

export interface AdminPaymentOrderRow {
  orderId: string;
  uid: string;
  offerId: string;
  offerTitle: string;
  kind: string;
  environment: "sandbox" | "live";
  provider: string;
  channel: string | null;
  country: string | null;
  currency: string;
  amount: number;
  amountXaf: number;
  displayAmount: number | null;
  displayCurrency: string | null;
  feeAmount: number;
  customerFeeAmount: number;
  netAmount: number;
  status: string;
  externalTransactionId: string | null;
  failureReason: string | null;
  createdAt: number;
  paidAt: number | null;
}

export interface AdminPaymentOrdersResponse {
  orders: AdminPaymentOrderRow[];
  kpis: {
    live: { count: number; paidCount: number; volumeXaf: number; feesXaf: number; netXaf: number };
    sandbox: { count: number; paidCount: number; volumeXaf: number; feesXaf: number; netXaf: number };
  };
}

export function adminErrorText(error: unknown): string {
  if (error instanceof BackendError) return ERROR_LABELS[error.message] ?? `${error.message} (${error.code})`;
  return error instanceof Error ? error.message : "Erreur inconnue";
}

export function issuesFromError(error: unknown): EventValidationIssue[] {
  if (!(error instanceof BackendError)) return [];
  const details = error.details as { issues?: EventValidationIssue[] } | undefined;
  return Array.isArray(details?.issues) ? details.issues : [];
}

/* Catalogue des cosmétiques partagé par les RewardPicker (chargé une fois). */
let cosmeticCache: Promise<CosmeticDefinition[]> | null = null;
export function loadCosmeticCatalog(force = false) {
  if (!cosmeticCache || force) cosmeticCache = adminApi.cosmetics().then((result) => result.cosmetics).catch(() => { cosmeticCache = null; return []; });
  return cosmeticCache;
}
