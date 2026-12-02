"use client";

/* Section Cosmétiques : catalogue (dos de carte, arches de main, cadres,
   badges, titres, styles d'animation), création / modification, import en
   1 clic de la bibliothèque intégrée (11 dos + 11 arches) et sélection des
   visuels par défaut de la table. */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BUILTIN_CARD_BACKS,
  BUILTIN_HAND_ARCS,
  BUILTIN_TABLE_SKINS,
  DEFAULT_TABLE_SKIN_ASSET,
  type BuiltinTableCosmeticAsset,
} from "@/config/tableCosmeticAssets";
import {
  ALLOWED_REACTION_EMOJIS,
  CARD_FACES,
  COSMETIC_ITEM_TYPES,
  COSMETIC_PACK_SCOPE,
  COSMETIC_RARITIES,
  COSMETIC_TYPES,
  COSMETIC_TYPE_LABELS,
  DEFAULT_COSMETIC_IDENTITY_CONFIG,
  POWER_BORDERS,
  POWER_BORDER_PARTICLE_LABELS,
  POWER_BORDER_PARTICLE_MODES,
  POWER_CARD_TEXT_LAYOUTS,
  assetPacksForScope,
  isValidCosmeticImageUrl,
  readCosmeticIdentityConfig,
  resolveBundleComponents,
  validateCosmetic,
  validateCosmeticBundleItems,
  type AssetPackId,
  type CardFaceId,
  type CosmeticDefinition,
  type CosmeticIdentityConfig,
  type CosmeticItemType,
  type CosmeticType,
  type DefaultCosmeticsConfig,
  type PowerBorderId,
  type PowerBorderParticlesMode,
  type PowerCardTextLayout,
} from "@/domain";
import { PlayCard } from "@/components/cards/PlayCard";
import { CosmeticBundlePreview, CosmeticPieceThumb } from "@/components/cosmetics/CosmeticBundlePreview";
import { applyCosmeticIdentitySnapshot } from "@/hooks/useCosmeticIdentityConfig";
import { useAssetPackSync } from "@/hooks/useAssetPackSync";
import { DEFAULT_CARD_BACK_ASSET, DEFAULT_HAND_ARC_ASSET } from "@/lib/assets/manifests";
import {
  COSMETIC_IDENTITY_GROUPS,
  buildAllImportableCosmetics,
  cosmeticIdentitySummary,
  cosmeticPreviewUrl,
} from "@/lib/cosmeticVisuals";
import { adminApi, adminErrorText, loadCosmeticCatalog } from "./adminApi";
import { adminHref } from "./adminRoutes";
import { AdminModal, AdminPanel } from "./adminUi";
import { AssetPackPanel } from "./AssetPackPanel";
import { CardFacePanel } from "./CardFacePanel";
import { AnimStyleEditor } from "./anim/AnimStyleEditor";
import { ImageField } from "./ImageField";
import styles from "./AdminConsole.module.css";

const TYPE_LABELS: Record<CosmeticDefinition["type"], string> = COSMETIC_TYPE_LABELS;
const SAMPLE_PREVIEW_CARD = { id: "preview-10H", rank: "10", value: 10, suit: "♥", color: "#c1292e" } as const;
const RARITY_LABELS: Record<CosmeticDefinition["rarity"], string> = { commun: "Commun", rare: "Rare", epique: "Épique", legendaire: "Légendaire" };
const RARITY_COLORS: Record<CosmeticDefinition["rarity"], string> = { commun: "#c9b48f", rare: "#7ab8ff", epique: "#c18cff", legendaire: "#f2bb45" };
const EMPTY: CosmeticDefinition = { id: "", type: "avatar_frame", name: "", rarity: "rare", published: false };

type DefaultSlotMode = "core" | "builtin" | "catalog" | "custom";

interface DefaultSlotDraft {
  mode: DefaultSlotMode;
  cosmeticId: string;
  imageUrl: string;
  name: string;
}

function slotDraftFrom(
  entry: DefaultCosmeticsConfig["cardBack"] | undefined,
  builtins: readonly BuiltinTableCosmeticAsset[],
): DefaultSlotDraft {
  if (!entry?.imageUrl) return { mode: "core", cosmeticId: "", imageUrl: "", name: "" };
  if (entry.cosmeticId) {
    return { mode: "catalog", cosmeticId: entry.cosmeticId, imageUrl: entry.imageUrl, name: entry.name ?? "" };
  }
  const matchedBuiltin = builtins.find((asset) => asset.imageUrl === entry.imageUrl);
  if (matchedBuiltin) {
    return matchedBuiltin.isCoreDefault
      ? { mode: "core", cosmeticId: "", imageUrl: "", name: "" }
      : { mode: "builtin", cosmeticId: matchedBuiltin.id, imageUrl: matchedBuiltin.imageUrl, name: matchedBuiltin.name };
  }
  return { mode: "custom", cosmeticId: "", imageUrl: entry.imageUrl, name: entry.name ?? "" };
}

function serializeDefaultSlot(draft: DefaultSlotDraft) {
  if (draft.mode === "core") return null;
  if (draft.mode === "catalog") {
    return draft.cosmeticId ? { cosmeticId: draft.cosmeticId } : null;
  }
  return draft.imageUrl.trim()
    ? { imageUrl: draft.imageUrl.trim(), ...(draft.name.trim() ? { name: draft.name.trim() } : {}) }
    : null;
}

function isSlotDraftValid(draft: DefaultSlotDraft): boolean {
  if (draft.mode === "core") return true;
  if (draft.mode === "catalog") return Boolean(draft.cosmeticId);
  return isValidCosmeticImageUrl(draft.imageUrl.trim());
}

function selectValueFor(draft: DefaultSlotDraft): string {
  if (draft.mode === "core") return "core";
  if (draft.mode === "builtin") return `bi:${draft.cosmeticId}`;
  if (draft.mode === "catalog") return `cat:${draft.cosmeticId}`;
  return "custom";
}

export function CosmeticsAdmin() {
  const assetPacksRev = useAssetPackSync();
  const [items, setItems] = useState<CosmeticDefinition[] | null>(null);
  const [savedDefaults, setSavedDefaults] = useState<DefaultCosmeticsConfig>({});
  const [identityDraft, setIdentityDraft] = useState<CosmeticIdentityConfig>(DEFAULT_COSMETIC_IDENTITY_CONFIG);
  const [identityDirty, setIdentityDirty] = useState(false);
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [cardBackDraft, setCardBackDraft] = useState<DefaultSlotDraft>(() => slotDraftFrom(undefined, BUILTIN_CARD_BACKS));
  const [handArcDraft, setHandArcDraft] = useState<DefaultSlotDraft>(() => slotDraftFrom(undefined, BUILTIN_HAND_ARCS));
  const [tableSkinDraft, setTableSkinDraft] = useState<DefaultSlotDraft>(() => slotDraftFrom(undefined, BUILTIN_TABLE_SKINS));
  const [defaultsDirty, setDefaultsDirty] = useState(false);
  const [savingDefaults, setSavingDefaults] = useState(false);
  const [importingBuiltins, setImportingBuiltins] = useState(false);
  const [editing, setEditing] = useState<{ cosmetic: CosmeticDefinition; isNew: boolean } | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<CosmeticDefinition["type"] | "all">("all");

  const load = useCallback(async () => {
    try {
      const response = await adminApi.cosmetics();
      setItems(response.cosmetics);
      const nextDefaults = response.defaults ?? {};
      setSavedDefaults(nextDefaults);
      setCardBackDraft(slotDraftFrom(nextDefaults.cardBack, BUILTIN_CARD_BACKS));
      setHandArcDraft(slotDraftFrom(nextDefaults.handArc, BUILTIN_HAND_ARCS));
      setTableSkinDraft(slotDraftFrom(nextDefaults.tableSkin, BUILTIN_TABLE_SKINS));
      setDefaultsDirty(false);
      if (response.identityConfig) {
        const nextIdentity = readCosmeticIdentityConfig(response.identityConfig);
        setIdentityDraft(nextIdentity);
        applyCosmeticIdentitySnapshot(nextIdentity);
        setIdentityDirty(false);
      }
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const cardBackOptions = useMemo(
    () => (items ?? []).filter((item) => item.type === "card_back" && Boolean(item.imageUrl)),
    [items],
  );
  const handArcOptions = useMemo(
    () => (items ?? []).filter((item) => item.type === "hand_arc" && Boolean(item.imageUrl)),
    [items],
  );
  const tableSkinOptions = useMemo(
    () => (items ?? []).filter((item) => item.type === "table_skin" && Boolean(item.imageUrl)),
    [items],
  );

  const allImportable = useMemo(() => {
    void assetPacksRev;
    return buildAllImportableCosmetics();
  }, [assetPacksRev]);

  const missingBuiltins = useMemo(() => {
    if (!items) return [];
    const existingIds = new Set(items.map((item) => item.id));
    return allImportable.filter((asset) => !existingIds.has(asset.id));
  }, [items, allImportable]);

  const importAssetsToCatalog = async (subset: CosmeticDefinition[], label: string) => {
    if (subset.length === 0) return;
    setImportingBuiltins(true);
    setNotice(null);
    let created = 0;
    try {
      for (const cosmetic of subset) {
        await adminApi.saveCosmetic(cosmetic);
        created += 1;
      }
      void loadCosmeticCatalog(true);
      await load();
      setNotice({
        kind: "ok",
        text: `${created} asset(s) « ${label} » importé(s) dans le catalogue cosmétique joueur — prêts à être vendus en Boutique ou attribués.`,
      });
    } catch (cause) {
      setNotice({ kind: "error", text: `Import interrompu après ${created} élément(s) : ${adminErrorText(cause)}` });
      await load();
    } finally {
      setImportingBuiltins(false);
    }
  };

  const toggleIdentityType = (type: CosmeticType) => {
    setIdentityDraft((prev) => {
      const has = prev.enabledTypes.includes(type);
      const nextTypes = has
        ? prev.enabledTypes.filter((t) => t !== type)
        : [...prev.enabledTypes, type];
      return { ...prev, enabledTypes: nextTypes };
    });
    setIdentityDirty(true);
  };

  const saveIdentityConfig = async () => {
    setSavingIdentity(true);
    setNotice(null);
    try {
      const res = await adminApi.saveCosmeticIdentityConfig(identityDraft);
      const next = readCosmeticIdentityConfig(res.identityConfig);
      setIdentityDraft(next);
      applyCosmeticIdentitySnapshot(next);
      setIdentityDirty(false);
      setNotice({
        kind: "ok",
        text: "Configuration de l’identité cosmétique joueur enregistrée et appliquée en temps réel.",
      });
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    } finally {
      setSavingIdentity(false);
    }
  };

  const previewUrlFor = (
    draft: DefaultSlotDraft,
    options: CosmeticDefinition[],
    builtins: readonly BuiltinTableCosmeticAsset[],
    coreUrl: string,
  ) => {
    if (draft.mode === "core") return coreUrl;
    if (draft.mode === "builtin") {
      return builtins.find((asset) => asset.id === draft.cosmeticId)?.imageUrl ?? draft.imageUrl ?? coreUrl;
    }
    if (draft.mode === "catalog") {
      return options.find((item) => item.id === draft.cosmeticId)?.imageUrl ?? draft.imageUrl ?? coreUrl;
    }
    return isValidCosmeticImageUrl(draft.imageUrl.trim()) ? draft.imageUrl.trim() : coreUrl;
  };

  const cardBackPreviewUrl = previewUrlFor(cardBackDraft, cardBackOptions, BUILTIN_CARD_BACKS, DEFAULT_CARD_BACK_ASSET);
  const handArcPreviewUrl = previewUrlFor(handArcDraft, handArcOptions, BUILTIN_HAND_ARCS, DEFAULT_HAND_ARC_ASSET);
  const tableSkinPreviewUrl = previewUrlFor(tableSkinDraft, tableSkinOptions, BUILTIN_TABLE_SKINS, DEFAULT_TABLE_SKIN_ASSET);
  const defaultsValid = isSlotDraftValid(cardBackDraft) && isSlotDraftValid(handArcDraft) && isSlotDraftValid(tableSkinDraft);

  const saveDefaults = async () => {
    setSavingDefaults(true);
    setNotice(null);
    try {
      const response = await adminApi.saveCosmeticDefaults({
        cardBack: serializeDefaultSlot(cardBackDraft),
        handArc: serializeDefaultSlot(handArcDraft),
        tableSkin: serializeDefaultSlot(tableSkinDraft),
      });
      setSavedDefaults(response.defaults);
      setCardBackDraft(slotDraftFrom(response.defaults.cardBack, BUILTIN_CARD_BACKS));
      setHandArcDraft(slotDraftFrom(response.defaults.handArc, BUILTIN_HAND_ARCS));
      setTableSkinDraft(slotDraftFrom(response.defaults.tableSkin, BUILTIN_TABLE_SKINS));
      setDefaultsDirty(false);
      setNotice({ kind: "ok", text: "Visuels par défaut de la table enregistrés (actifs en temps réel pour tous les joueurs)." });
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    } finally {
      setSavingDefaults(false);
    }
  };

  const itemsById = useMemo(() => {
    const map = new Map<string, CosmeticDefinition>();
    for (const item of items ?? []) map.set(item.id, item);
    return map;
  }, [items]);

  const itemsByType = useMemo(() => {
    const map = new Map<CosmeticItemType, CosmeticDefinition[]>();
    for (const type of COSMETIC_ITEM_TYPES) map.set(type, []);
    for (const item of items ?? []) {
      if (item.type !== "bundle") map.get(item.type)?.push(item);
    }
    return map;
  }, [items]);

  const issues = useMemo(() => {
    if (!editing) return [];
    return [
      ...validateCosmetic(editing.cosmetic),
      ...validateCosmeticBundleItems(editing.cosmetic, itemsById),
    ];
  }, [editing, itemsById]);
  const err = (path: string) => issues.find((issue) => issue.path === path)?.message;
  const taken = new Set((items ?? []).map((item) => item.id));
  const idError = editing?.isNew && taken.has(editing.cosmetic.id) ? "Identifiant déjà utilisé." : err("id");

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    setNotice(null);
    try {
      await adminApi.saveCosmetic(editing.cosmetic);
      setNotice({ kind: "ok", text: `« ${editing.cosmetic.name} » enregistré${editing.cosmetic.published ? " et actif" : " (inactif)"}.` });
      setEditing(null);
      void loadCosmeticCatalog(true);
      await load();
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    } finally {
      setBusy(false);
    }
  };
  const patch = (next: Partial<CosmeticDefinition>) => setEditing((current) => (current ? { ...current, cosmetic: { ...current.cosmetic, ...next } } : current));
  const visible = (items ?? []).filter((item) => filter === "all" || item.type === filter);

  const editorBuiltinGallery =
    editing?.cosmetic.type === "card_back"
      ? BUILTIN_CARD_BACKS
      : editing?.cosmetic.type === "hand_arc"
        ? BUILTIN_HAND_ARCS
        : editing?.cosmetic.type === "table_skin"
          ? BUILTIN_TABLE_SKINS
          : null;

  return (
    <div>
      <div className={styles.pageHead}>
        <div>
          <h1>Cosmétiques &amp; Identité joueur</h1>
          <p>
            Configure les visuels par défaut du jeu ET active l’identité cosmétique personnelle : tout ce qui vit ici (faces de cartes, dos, arches, plateaux, bordures, packs Pouvoir/Interface/Système, émojis, cadres, badges, titres, styles) peut être acquis par un joueur et activé comme son identité propre.
          </p>
        </div>
        <div className={styles.row} style={{ gap: 8, flexWrap: "wrap" }}>
          <Link className={styles.btn} href={adminHref("shop")}>
            Exposer en Boutique →
          </Link>
          {missingBuiltins.length > 0 && (
            <button
              type="button"
              className={styles.btn}
              disabled={importingBuiltins}
              onClick={() => void importAssetsToCatalog(missingBuiltins, "Tous les assets")}
            >
              {importingBuiltins ? "Import en cours…" : `+ Importer ${missingBuiltins.length} assets au catalogue`}
            </button>
          )}
          <button
            type="button"
            className={styles.btn}
            onClick={() => setEditing({
              cosmetic: { id: "", type: "bundle", name: "", rarity: "epique", published: false, bundleItems: [] },
              isNew: true,
            })}
          >
            + Nouvel ensemble
          </button>
          <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => setEditing({ cosmetic: { ...EMPTY }, isNew: true })}>+ Nouveau cosmétique</button>
        </div>
      </div>
      {notice && <div className={`${styles.notice} ${styles[notice.kind]}`}>{notice.text}</div>}

      {/* Nouvel aspect configurable : Identité cosmétique personnelle du joueur */}
      <AdminPanel
        title="Identité cosmétique joueur (configurable)"
        subtitle={<>Lorsqu’un joueur récupère un asset (Boutique, événement, récompense ou attribution admin) et l’active dans <strong>Ma collection → Mon identité</strong>, il remplace les réglages globaux pour devenir <strong>son identité personnelle</strong> (cartes, table, bordures, packs d’interface, profil…).</>}
        style={{ borderColor: identityDraft.enabled ? "#f2bb4566" : "#3a2b1b" }}
        actions={
          <>
            <button
              type="button"
              className={`${styles.btn} ${styles.small}`}
              onClick={() => {
                setIdentityDraft((prev) => ({ ...prev, enabled: true, enabledTypes: [...COSMETIC_ITEM_TYPES] }));
                setIdentityDirty(true);
              }}
            >
              Tout activer ({COSMETIC_ITEM_TYPES.length})
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.small} ${styles.primary}`}
              disabled={savingIdentity || !identityDirty}
              onClick={() => void saveIdentityConfig()}
            >
              {savingIdentity ? "Enregistrement…" : identityDirty ? "Enregistrer l’identité" : "Identité à jour"}
            </button>
          </>
        }
      >

        <div className={styles.row} style={{ gap: 16, flexWrap: "wrap", marginBottom: 12 }}>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={identityDraft.enabled}
              onChange={(e) => { setIdentityDraft((prev) => ({ ...prev, enabled: e.target.checked })); setIdentityDirty(true); }}
            />
            <span>Activer l’identité cosmétique personnelle des joueurs</span>
          </label>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={identityDraft.allowPersonalTableSkinAlways}
              disabled={!identityDraft.enabled}
              onChange={(e) => { setIdentityDraft((prev) => ({ ...prev, allowPersonalTableSkinAlways: e.target.checked })); setIdentityDirty(true); }}
            />
            <span>Afficher le plateau équipé par le joueur même sans option globale</span>
          </label>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={identityDraft.showIdentityCard}
              disabled={!identityDraft.enabled}
              onChange={(e) => { setIdentityDraft((prev) => ({ ...prev, showIdentityCard: e.target.checked })); setIdentityDirty(true); }}
            />
            <span>Afficher la carte « Mon identité » dans la collection</span>
          </label>
        </div>

        <div className={styles.grid2} style={{ gap: 10 }}>
          {COSMETIC_IDENTITY_GROUPS.map((group) => {
            const missingInGroup = missingBuiltins.filter((item) => group.types.includes(item.type));
            const catalogInGroup = (items ?? []).filter((item) => group.types.includes(item.type)).length;
            return (
              <div
                key={group.key}
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: "#1b140d",
                  border: "1px solid #352719",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <div className={styles.row} style={{ justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                  <strong>{group.label}</strong>
                  <span className={styles.hint}>{catalogInGroup} au catalogue</span>
                </div>
                <span className={styles.hint} style={{ marginTop: -4 }}>{group.description}</span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {group.types.map((type) => {
                    const active = identityDraft.enabled && identityDraft.enabledTypes.includes(type);
                    const count = (items ?? []).filter((item) => item.type === type).length;
                    return (
                      <button
                        key={type}
                        type="button"
                        className={styles.chip}
                        aria-pressed={active}
                        disabled={!identityDraft.enabled}
                        onClick={() => toggleIdentityType(type)}
                        style={{
                          borderColor: active ? "#f2bb45" : undefined,
                          opacity: identityDraft.enabled ? 1 : 0.45,
                        }}
                      >
                        {active ? "✓ " : "○ "}
                        {TYPE_LABELS[type]}
                        {count > 0 ? ` (${count})` : ""}
                      </button>
                    );
                  })}
                </div>
                {missingInGroup.length > 0 && (
                  <div>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.small}`}
                      disabled={importingBuiltins}
                      onClick={() => void importAssetsToCatalog(missingInGroup, group.label)}
                    >
                      + Rendre {missingInGroup.length} asset(s) récupérables
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </AdminPanel>

      {/* Faces des cartes à jouer (actuelle + 10 itérations) */}
      <CardFacePanel />

      {/* Pack d'assets système (monnaies, tickets, livres, rangs) utilisé dans tout le jeu */}
      <AssetPackPanel />

      {/* Visuels par défaut configurables pour tous les joueurs sans cosmétique équipé */}
      <AdminPanel
        title="Visuels par défaut de la table"
        subtitle="Appliqués automatiquement à tous les joueurs (et bots) n’ayant pas équipé un autre dos de carte ou une autre arche de main."
      >
        <div className={styles.grid2}>
          {/* Dos de carte par défaut */}
          <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 12, borderRadius: 10, background: "#1b140d", border: "1px solid #352719" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={cardBackPreviewUrl}
                alt="Aperçu dos de carte par défaut"
                style={{ width: 58, height: 84, objectFit: "cover", borderRadius: 8, background: "#0c0906", border: "1px solid rgba(255,212,92,0.45)", flexShrink: 0 }}
              />
              <label className={styles.field} style={{ flex: 1 }}>
                <span>Dos de carte par défaut</span>
                <select
                  aria-label="Dos de carte par défaut"
                  value={selectValueFor(cardBackDraft)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDefaultsDirty(true);
                    if (val === "core") setCardBackDraft({ mode: "core", cosmeticId: "", imageUrl: "", name: "" });
                    else if (val === "custom") setCardBackDraft({ mode: "custom", cosmeticId: "", imageUrl: savedDefaults.cardBack?.imageUrl ?? "", name: savedDefaults.cardBack?.name ?? "" });
                    else if (val.startsWith("bi:")) {
                      const id = val.slice(3);
                      const picked = BUILTIN_CARD_BACKS.find((asset) => asset.id === id);
                      if (picked) setCardBackDraft({ mode: "builtin", cosmeticId: picked.id, imageUrl: picked.imageUrl, name: picked.name });
                    } else if (val.startsWith("cat:")) {
                      const id = val.slice(4);
                      const picked = cardBackOptions.find((item) => item.id === id);
                      setCardBackDraft({ mode: "catalog", cosmeticId: id, imageUrl: picked?.imageUrl ?? "", name: picked?.name ?? "" });
                    }
                  }}
                >
                  <option value="core">Défaut intégré — Astrolabe Royal (1B)</option>
                  <optgroup label="Assets intégrés (10 styles)">
                    {BUILTIN_CARD_BACKS.filter((asset) => !asset.isCoreDefault).map((asset) => (
                      <option key={asset.id} value={`bi:${asset.id}`}>
                        {asset.name} ({asset.mood === "lumineux" ? "Lumineux" : "Sobre"})
                      </option>
                    ))}
                  </optgroup>
                  {cardBackOptions.length > 0 && (
                    <optgroup label="Catalogue cosmétiques">
                      {cardBackOptions.map((item) => (
                        <option key={item.id} value={`cat:${item.id}`}>
                          Catalogue — {item.name}{item.published ? "" : " (inactif)"}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <option value="custom">Asset personnalisé (upload direct)</option>
                </select>
              </label>
            </div>
            {cardBackDraft.mode === "custom" && (
              <>
                <ImageField
                  kind="cosmetic"
                  label="Image dos de carte (portrait 5:7, PNG/WebP)"
                  value={cardBackDraft.imageUrl}
                  error={cardBackDraft.imageUrl && !isValidCosmeticImageUrl(cardBackDraft.imageUrl.trim()) ? "URL ou chemin d'image invalide." : undefined}
                  onChange={(imageUrl) => {
                    setDefaultsDirty(true);
                    setCardBackDraft((cur) => ({ ...cur, imageUrl: imageUrl ?? "" }));
                  }}
                />
                <label className={styles.field}>
                  <span>Nom affiché (facultatif)</span>
                  <input
                    value={cardBackDraft.name}
                    maxLength={40}
                    placeholder="Ex. Dos Royal Saisonnier"
                    onChange={(e) => {
                      setDefaultsDirty(true);
                      setCardBackDraft((cur) => ({ ...cur, name: e.target.value }));
                    }}
                  />
                </label>
              </>
            )}
          </div>

          {/* Arche de main par défaut */}
          <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 12, borderRadius: 10, background: "#1b140d", border: "1px solid #352719" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={handArcPreviewUrl}
                alt="Aperçu arche de main par défaut"
                style={{ width: 112, height: 48, objectFit: "contain", objectPosition: "bottom center", borderRadius: 8, background: "#09251c", border: "1px solid rgba(255,212,92,0.45)", padding: "4px 4px 0", flexShrink: 0 }}
              />
              <label className={styles.field} style={{ flex: 1 }}>
                <span>Arche de main par défaut</span>
                <select
                  aria-label="Arche de main par défaut"
                  value={selectValueFor(handArcDraft)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDefaultsDirty(true);
                    if (val === "core") setHandArcDraft({ mode: "core", cosmeticId: "", imageUrl: "", name: "" });
                    else if (val === "custom") setHandArcDraft({ mode: "custom", cosmeticId: "", imageUrl: savedDefaults.handArc?.imageUrl ?? "", name: savedDefaults.handArc?.name ?? "" });
                    else if (val.startsWith("bi:")) {
                      const id = val.slice(3);
                      const picked = BUILTIN_HAND_ARCS.find((asset) => asset.id === id);
                      if (picked) setHandArcDraft({ mode: "builtin", cosmeticId: picked.id, imageUrl: picked.imageUrl, name: picked.name });
                    } else if (val.startsWith("cat:")) {
                      const id = val.slice(4);
                      const picked = handArcOptions.find((item) => item.id === id);
                      setHandArcDraft({ mode: "catalog", cosmeticId: id, imageUrl: picked?.imageUrl ?? "", name: picked?.name ?? "" });
                    }
                  }}
                >
                  <option value="core">Défaut intégré — Soleil de Chefferie (2A)</option>
                  <optgroup label="Assets intégrés (10 styles)">
                    {BUILTIN_HAND_ARCS.filter((asset) => !asset.isCoreDefault).map((asset) => (
                      <option key={asset.id} value={`bi:${asset.id}`}>
                        {asset.name} ({asset.mood === "lumineux" ? "Lumineux" : "Sobre"})
                      </option>
                    ))}
                  </optgroup>
                  {handArcOptions.length > 0 && (
                    <optgroup label="Catalogue cosmétiques">
                      {handArcOptions.map((item) => (
                        <option key={item.id} value={`cat:${item.id}`}>
                          Catalogue — {item.name}{item.published ? "" : " (inactif)"}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <option value="custom">Asset personnalisé (upload direct)</option>
                </select>
              </label>
            </div>
            {handArcDraft.mode === "custom" && (
              <>
                <ImageField
                  kind="cosmetic"
                  label="Image arche circulaire (PNG/WebP transparent, ratio 520×190)"
                  value={handArcDraft.imageUrl}
                  error={handArcDraft.imageUrl && !isValidCosmeticImageUrl(handArcDraft.imageUrl.trim()) ? "URL ou chemin d'image invalide." : undefined}
                  onChange={(imageUrl) => {
                    setDefaultsDirty(true);
                    setHandArcDraft((cur) => ({ ...cur, imageUrl: imageUrl ?? "" }));
                  }}
                />
                <label className={styles.field}>
                  <span>Nom affiché (facultatif)</span>
                  <input
                    value={handArcDraft.name}
                    maxLength={40}
                    placeholder="Ex. Arche Émeraude"
                    onChange={(e) => {
                      setDefaultsDirty(true);
                      setHandArcDraft((cur) => ({ ...cur, name: e.target.value }));
                    }}
                  />
                </label>
              </>
            )}
          </div>

          {/* Plateau de table par défaut (actif quand `skinTextures` est activé dans Expérience de table) */}
          <div className={styles.full} style={{ display: "flex", flexDirection: "column", gap: 10, padding: 12, borderRadius: 10, background: "#1b140d", border: "1px solid #352719" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={tableSkinPreviewUrl}
                alt="Aperçu plateau de table par défaut"
                style={{ width: 118, height: 74, objectFit: "cover", borderRadius: 10, background: "#072219", border: "1px solid rgba(255,212,92,0.45)", flexShrink: 0 }}
              />
              <label className={styles.field} style={{ flex: "1 1 240px" }}>
                <span>Plateau de table par défaut (utilisé quand « Plateaux texturés » est actif)</span>
                <select
                  aria-label="Plateau de table par défaut"
                  value={selectValueFor(tableSkinDraft)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDefaultsDirty(true);
                    if (val === "core") setTableSkinDraft({ mode: "core", cosmeticId: "", imageUrl: "", name: "" });
                    else if (val === "custom") setTableSkinDraft({ mode: "custom", cosmeticId: "", imageUrl: savedDefaults.tableSkin?.imageUrl ?? "", name: savedDefaults.tableSkin?.name ?? "" });
                    else if (val.startsWith("bi:")) {
                      const id = val.slice(3);
                      const picked = BUILTIN_TABLE_SKINS.find((asset) => asset.id === id);
                      if (picked) setTableSkinDraft({ mode: "builtin", cosmeticId: picked.id, imageUrl: picked.imageUrl, name: picked.name });
                    } else if (val.startsWith("cat:")) {
                      const id = val.slice(4);
                      const picked = tableSkinOptions.find((item) => item.id === id);
                      setTableSkinDraft({ mode: "catalog", cosmeticId: id, imageUrl: picked?.imageUrl ?? "", name: picked?.name ?? "" });
                    }
                  }}
                >
                  <option value="core">Défaut intégré — Salon Royal Sculpté (WebP)</option>
                  <optgroup label="Plateaux intégrés (4 styles)">
                    {BUILTIN_TABLE_SKINS.filter((asset) => !asset.isCoreDefault).map((asset) => (
                      <option key={asset.id} value={`bi:${asset.id}`}>
                        {asset.name} ({asset.mood === "lumineux" ? "Lumineux" : "Sobre"})
                      </option>
                    ))}
                  </optgroup>
                  {tableSkinOptions.length > 0 && (
                    <optgroup label="Catalogue cosmétiques">
                      {tableSkinOptions.map((item) => (
                        <option key={item.id} value={`cat:${item.id}`}>
                          Catalogue — {item.name}{item.published ? "" : " (inactif)"}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <option value="custom">Plateau personnalisé (upload direct)</option>
                </select>
              </label>
            </div>
            {tableSkinDraft.mode === "custom" && (
              <>
                <ImageField
                  kind="cosmetic"
                  label="Image du plateau (WebP/PNG/SVG ovale)"
                  value={tableSkinDraft.imageUrl}
                  error={tableSkinDraft.imageUrl && !isValidCosmeticImageUrl(tableSkinDraft.imageUrl.trim()) ? "URL ou chemin d'image invalide." : undefined}
                  onChange={(imageUrl) => {
                    setDefaultsDirty(true);
                    setTableSkinDraft((cur) => ({ ...cur, imageUrl: imageUrl ?? "" }));
                  }}
                />
                <label className={styles.field}>
                  <span>Nom affiché (facultatif)</span>
                  <input
                    value={tableSkinDraft.name}
                    maxLength={40}
                    placeholder="Ex. Plateau Noël Mboa"
                    onChange={(e) => {
                      setDefaultsDirty(true);
                      setTableSkinDraft((cur) => ({ ...cur, name: e.target.value }));
                    }}
                  />
                </label>
              </>
            )}
          </div>
        </div>
        <div className={styles.row} style={{ marginTop: 12 }}>
          <span className={styles.hint}>11 dos de cartes, 11 arches et 5 plateaux intégrés disponibles immédiatement — ou importe-les au catalogue pour les attribuer aux joueurs.</span>
          <span className={styles.spacer} />
          <button
            type="button"
            className={`${styles.btn} ${styles.primary}`}
            disabled={savingDefaults || !defaultsDirty || !defaultsValid}
            onClick={() => void saveDefaults()}
          >
            {savingDefaults ? "Enregistrement…" : "Enregistrer les valeurs par défaut"}
          </button>
        </div>
      </AdminPanel>

      <AdminModal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        preventClose={busy}
        size="xl"
        title={editing ? (editing.isNew ? "Nouveau cosmétique" : `Modifier « ${editing.cosmetic.name} »`) : ""}
        subtitle={editing && !editing.isNew ? `Identifiant : ${editing.cosmetic.id}` : undefined}
        footer={
          editing ? (
            <>
              <label className={styles.check}>
                <input type="checkbox" checked={editing.cosmetic.published} onChange={(e) => patch({ published: e.target.checked })} />
                Actif (attribuable et visible dans le catalogue)
              </label>
              <span className={styles.spacer} />
              <button type="button" className={styles.btn} onClick={() => setEditing(null)} disabled={busy}>Annuler</button>
              <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={busy || issues.length > 0 || Boolean(idError)} onClick={() => void save()}>
                {busy ? "Enregistrement…" : "Enregistrer"}
              </button>
            </>
          ) : undefined
        }
      >
        {editing && (
          <>
          <div className={styles.grid3}>
            <label className={`${styles.field} ${idError ? styles.invalid : ""}`}><span>Identifiant</span>
              <input value={editing.cosmetic.id} disabled={!editing.isNew} onChange={(e) => patch({ id: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_") })} />
              {idError && <span className={styles.fieldError}>{idError}</span>}
            </label>
            <label className={styles.field}><span>Type</span>
              <select value={editing.cosmetic.type} disabled={!editing.isNew} onChange={(e) => {
                const type = e.target.value as CosmeticDefinition["type"];
                const packScope = COSMETIC_PACK_SCOPE[type];
                const defaultPack = packScope ? assetPacksForScope(packScope).find((p) => p.id !== "classique") ?? assetPacksForScope(packScope)[0] : undefined;
                patch({
                  type,
                  style: type === "anim_style" ? editing.cosmetic.style ?? { trail: "light", tone: "gold" } : undefined,
                  emotes: type === "emote_pack" ? editing.cosmetic.emotes ?? ["🌶️", "🍅", "🥁", "🔥", "😂", "👑"] : undefined,
                  cardFace: type === "card_face" ? editing.cosmetic.cardFace ?? { face: "acajou_ivoire", fourColor: false } : undefined,
                  powerBorder: type === "power_border"
                    ? editing.cosmetic.powerBorder ?? { border: "orfevre", particles: "normal", onPortrait: true, textLayout: "classique" }
                    : undefined,
                  assetPackId: packScope ? (editing.cosmetic.assetPackId ?? defaultPack?.id) : undefined,
                  bundleItems: type === "bundle" ? (editing.cosmetic.bundleItems ?? []) : undefined,
                });
              }}>
                {COSMETIC_TYPES.map((type) => <option key={type} value={type}>{TYPE_LABELS[type]}</option>)}
              </select>
            </label>
            <label className={styles.field}><span>Rareté</span>
              <select value={editing.cosmetic.rarity} onChange={(e) => patch({ rarity: e.target.value as CosmeticDefinition["rarity"] })}>
                {COSMETIC_RARITIES.map((rarity) => <option key={rarity} value={rarity}>{RARITY_LABELS[rarity]}</option>)}
              </select>
            </label>
            <label className={`${styles.field} ${err("name") ? styles.invalid : ""}`}><span>Nom {editing.cosmetic.type === "title" ? "(texte affiché sous le pseudo)" : ""}</span>
              <input value={editing.cosmetic.name} maxLength={40} onChange={(e) => patch({ name: e.target.value })} />
              {err("name") && <span className={styles.fieldError}>{err("name")}</span>}
            </label>
            <label className={`${styles.field} ${styles.full}`}><span>Description (facultatif)</span>
              <input value={editing.cosmetic.description ?? ""} maxLength={160} onChange={(e) => patch({ description: e.target.value || undefined })} />
            </label>
          </div>
          {editing.cosmetic.type === "bundle" && (() => {
            const selectedIds = editing.cosmetic.bundleItems ?? [];
            const selectedPieces = resolveBundleComponents(editing.cosmetic, itemsById);
            const selectedByType = new Map<CosmeticItemType, CosmeticDefinition>();
            for (const piece of selectedPieces) {
              if (piece.type !== "bundle") selectedByType.set(piece.type, piece);
            }
            const setSlotPiece = (slotType: CosmeticItemType, nextId: string) => {
              const filtered = selectedIds.filter((id) => {
                const def = itemsById.get(id);
                return def && def.type !== slotType;
              });
              const next = nextId ? [...filtered, nextId] : filtered;
              patch({ bundleItems: next });
            };
            const availableSlots = COSMETIC_ITEM_TYPES.filter((slotType) => (itemsByType.get(slotType)?.length ?? 0) > 0);
            return (
              <div style={{ marginTop: 12 }}>
                <h3>Composition de l’ensemble ({selectedPieces.length} pièce{selectedPieces.length > 1 ? "s" : ""} · 2 minimum)</h3>
                <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start", marginBottom: 12 }}>
                  <div style={{ display: "grid", gap: 6, justifyItems: "center" }}>
                    <CosmeticBundlePreview
                      items={selectedPieces}
                      customImageUrl={editing.cosmetic.imageUrl}
                      preferComposite
                      title={editing.cosmetic.name || "Aperçu ensemble"}
                      rarity={editing.cosmetic.rarity}
                      size="lg"
                    />
                    <span className={styles.hint} style={{ fontSize: 11, textAlign: "center", maxWidth: 210 }}>
                      Aperçu composite automatique (représentation par défaut sans image personnalisée)
                    </span>
                  </div>
                  <div style={{ flex: "1 1 320px", display: "grid", gap: 8 }}>
                    {selectedPieces.length > 0 ? (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                        {selectedPieces.map((piece) => (
                          <span
                            key={piece.id}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                              padding: "4px 8px 4px 5px",
                              borderRadius: 9,
                              background: "#1c140e",
                              border: "1px solid #493722",
                              fontSize: 12,
                            }}
                          >
                            <CosmeticPieceThumb item={piece} size={24} />
                            <span>
                              <strong>{piece.name}</strong>
                              <small style={{ display: "block", opacity: 0.72, fontSize: 10 }}>{TYPE_LABELS[piece.type]}</small>
                            </span>
                            <button
                              type="button"
                              aria-label={`Retirer ${piece.name}`}
                              onClick={() => patch({ bundleItems: selectedIds.filter((id) => id !== piece.id) })}
                              style={{ background: "none", border: 0, color: "#ff8ba2", cursor: "pointer", fontWeight: 900, padding: "0 4px" }}
                            >
                              ✕
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className={styles.hint} style={{ margin: 0 }}>
                        Choisis au moins 2 éléments de types différents ci-dessous (ex. Dos de carte + Face de carte + Arche de main + Plateau).
                      </p>
                    )}

                    {availableSlots.length === 0 ? (
                      <p className={styles.hint}>
                        Catalogue vide : importe d’abord des cosmétiques unitaires depuis le bouton « Importer au catalogue ».
                      </p>
                    ) : (
                      <div className={styles.grid2} style={{ gap: 8 }}>
                        {availableSlots.map((slotType) => {
                          const options = itemsByType.get(slotType) ?? [];
                          const currentPiece = selectedByType.get(slotType);
                          return (
                            <label key={slotType} className={styles.field}>
                              <span>{TYPE_LABELS[slotType]}</span>
                              <select
                                aria-label={`Pièce ${TYPE_LABELS[slotType]}`}
                                value={currentPiece?.id ?? ""}
                                onChange={(e) => setSlotPiece(slotType, e.target.value)}
                              >
                                <option value="">— Aucun —</option>
                                {options.map((opt) => (
                                  <option key={opt.id} value={opt.id}>
                                    {opt.name} ({RARITY_LABELS[opt.rarity]}){opt.published ? "" : " [inactif]"}
                                  </option>
                                ))}
                              </select>
                            </label>
                          );
                        })}
                      </div>
                    )}
                    {err("bundleItems") && <span className={styles.fieldError}>{err("bundleItems")}</span>}
                  </div>
                </div>
              </div>
            );
          })()}
          {editing.cosmetic.type === "card_face" && (
            <div style={{ marginTop: 10 }}>
              <h3>Face des cartes à jouer (3 → 10)</h3>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
                {CARD_FACES.map((face) => {
                  const selected = editing.cosmetic.cardFace?.face === face.id;
                  return (
                    <button
                      key={face.id}
                      type="button"
                      onClick={() => patch({
                        cardFace: { face: face.id as CardFaceId, fourColor: editing.cosmetic.cardFace?.fourColor ?? false },
                        ...(editing.isNew && !editing.cosmetic.id ? { id: `face_${face.id}`.slice(0, 64) } : {}),
                        ...(!editing.cosmetic.name ? { name: face.name.slice(0, 40) } : {}),
                        ...(!editing.cosmetic.description ? { description: face.subtitle.slice(0, 160) } : {}),
                      })}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: 6,
                        padding: 8,
                        borderRadius: 10,
                        border: selected ? "2px solid #f2bb45" : "1px solid #3a2b1b",
                        background: selected ? "#2a1d0f" : "#140e09",
                        color: "inherit",
                        cursor: "pointer",
                      }}
                    >
                      <PlayCard
                        card={SAMPLE_PREVIEW_CARD}
                        faceOverride={face.id}
                        fourColorOverride={editing.cosmetic.cardFace?.fourColor ?? false}
                        w={48}
                      />
                      <span style={{ fontSize: 11, fontWeight: 700, maxWidth: 88, textAlign: "center" }}>{face.name}</span>
                    </button>
                  );
                })}
              </div>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={editing.cosmetic.cardFace?.fourColor ?? false}
                  onChange={(e) => patch({
                    cardFace: { face: editing.cosmetic.cardFace?.face ?? "acajou_ivoire", fourColor: e.target.checked },
                  })}
                />
                <span>Mode 4 couleurs (♦ bleu, ♣ vert)</span>
              </label>
              {err("cardFace") && <span className={styles.fieldError}>{err("cardFace")}</span>}
            </div>
          )}
          {editing.cosmetic.type === "power_border" && (
            <div style={{ marginTop: 10 }}>
              <h3>Bordure &amp; particules des cartes Pouvoir</h3>
              <div className={styles.grid3}>
                <label className={styles.field}>
                  <span>Style de bordure</span>
                  <select
                    value={editing.cosmetic.powerBorder?.border ?? "orfevre"}
                    onChange={(e) => {
                      const borderId = e.target.value as PowerBorderId;
                      const def = POWER_BORDERS.find((b) => b.id === borderId);
                      patch({
                        powerBorder: {
                          border: borderId,
                          particles: editing.cosmetic.powerBorder?.particles ?? "normal",
                          onPortrait: editing.cosmetic.powerBorder?.onPortrait ?? true,
                          textLayout: editing.cosmetic.powerBorder?.textLayout ?? "classique",
                        },
                        ...(editing.isNew && !editing.cosmetic.id ? { id: `bordure_${borderId}`.slice(0, 64) } : {}),
                        ...(!editing.cosmetic.name && def ? { name: def.name.slice(0, 40) } : {}),
                        ...(!editing.cosmetic.description && def ? { description: def.description.slice(0, 160) } : {}),
                      });
                    }}
                  >
                    {POWER_BORDERS.map((b) => (
                      <option key={b.id} value={b.id}>{b.name} ({b.badge})</option>
                    ))}
                  </select>
                </label>
                <label className={styles.field}>
                  <span>Particules</span>
                  <select
                    value={editing.cosmetic.powerBorder?.particles ?? "normal"}
                    onChange={(e) => patch({
                      powerBorder: {
                        border: editing.cosmetic.powerBorder?.border ?? "orfevre",
                        particles: e.target.value as PowerBorderParticlesMode,
                        onPortrait: editing.cosmetic.powerBorder?.onPortrait ?? true,
                        textLayout: editing.cosmetic.powerBorder?.textLayout ?? "classique",
                      },
                    })}
                  >
                    {POWER_BORDER_PARTICLE_MODES.map((m) => (
                      <option key={m} value={m}>{POWER_BORDER_PARTICLE_LABELS[m]}</option>
                    ))}
                  </select>
                </label>
                <label className={styles.field}>
                  <span>Mise en page du titre</span>
                  <select
                    value={editing.cosmetic.powerBorder?.textLayout ?? "classique"}
                    onChange={(e) => patch({
                      powerBorder: {
                        border: editing.cosmetic.powerBorder?.border ?? "orfevre",
                        particles: editing.cosmetic.powerBorder?.particles ?? "normal",
                        onPortrait: editing.cosmetic.powerBorder?.onPortrait ?? true,
                        textLayout: e.target.value as PowerCardTextLayout,
                      },
                    })}
                  >
                    {POWER_CARD_TEXT_LAYOUTS.map((l) => (
                      <option key={l.id} value={l.id}>{l.name}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label className={styles.check} style={{ marginTop: 8 }}>
                <input
                  type="checkbox"
                  checked={editing.cosmetic.powerBorder?.onPortrait ?? true}
                  onChange={(e) => patch({
                    powerBorder: {
                      border: editing.cosmetic.powerBorder?.border ?? "orfevre",
                      particles: editing.cosmetic.powerBorder?.particles ?? "normal",
                      onPortrait: e.target.checked,
                      textLayout: editing.cosmetic.powerBorder?.textLayout ?? "classique",
                    },
                  })}
                />
                <span>Afficher aussi la bordure sur les packs Portrait</span>
              </label>
              {err("powerBorder") && <span className={styles.fieldError}>{err("powerBorder")}</span>}
            </div>
          )}
          {COSMETIC_PACK_SCOPE[editing.cosmetic.type] && (() => {
            const scope = COSMETIC_PACK_SCOPE[editing.cosmetic.type]!;
            const packs = assetPacksForScope(scope);
            return (
              <div style={{ marginTop: 10 }}>
                <h3>{TYPE_LABELS[editing.cosmetic.type]} associé</h3>
                <label className={styles.field}>
                  <span>Pack d’assets ({packs.length} disponibles)</span>
                  <select
                    value={editing.cosmetic.assetPackId ?? ""}
                    onChange={(e) => {
                      const packId = e.target.value as AssetPackId;
                      const picked = packs.find((p) => p.id === packId);
                      const autoPreview = cosmeticPreviewUrl({ type: editing.cosmetic.type, assetPackId: packId });
                      const prefix = editing.cosmetic.type === "power_pack" ? "pack_pouvoir" : editing.cosmetic.type === "ui_pack" ? "theme_ui" : "pack_sys";
                      patch({
                        assetPackId: packId,
                        ...(autoPreview ? { imageUrl: autoPreview } : {}),
                        ...(editing.isNew && !editing.cosmetic.id ? { id: `${prefix}_${packId.replace(/[^a-z0-9]+/g, "_")}`.slice(0, 64) } : {}),
                        ...(!editing.cosmetic.name && picked ? { name: picked.name.slice(0, 40) } : {}),
                        ...(!editing.cosmetic.description && picked?.description ? { description: picked.description.slice(0, 160) } : {}),
                      });
                    }}
                  >
                    <option value="">— Choisir un pack —</option>
                    {packs.map((pack) => (
                      <option key={pack.id} value={pack.id}>{pack.name} ({pack.id})</option>
                    ))}
                  </select>
                </label>
                {err("assetPackId") && <span className={styles.fieldError}>{err("assetPackId")}</span>}
              </div>
            );
          })()}
          {editing.cosmetic.type === "anim_style" && (
            <>
              <h3>Style</h3>
              <AnimStyleEditor style={editing.cosmetic.style ?? {}} errorFor={err} onChange={(style) => patch({ style })} />
            </>
          )}
          {editing.cosmetic.type === "emote_pack" && (
            <>
              <h3>Émojis du pack (3 à 8 sélectionnés : {(editing.cosmetic.emotes ?? []).join(" ") || "aucun"})</h3>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                {ALLOWED_REACTION_EMOJIS.map((em) => {
                  const selectedList = editing.cosmetic.emotes ?? [];
                  const active = selectedList.includes(em);
                  return (
                    <button
                      key={em}
                      type="button"
                      className={styles.chip}
                      aria-pressed={active}
                      style={{ fontSize: 18, padding: "4px 10px" }}
                      onClick={() => {
                        const next = active
                          ? selectedList.filter((item) => item !== em)
                          : selectedList.length < 8
                            ? [...selectedList, em]
                            : selectedList;
                        patch({ emotes: next });
                      }}
                    >
                      {em}
                    </button>
                  );
                })}
              </div>
              {err("emotes") && <span className={styles.fieldError}>{err("emotes")}</span>}
            </>
          )}
          {editing.cosmetic.type !== "title" && (
            <>
              <h3>Image{["anim_style", "emote_pack", "card_face", "power_border", "power_pack", "ui_pack", "system_pack", "bundle"].includes(editing.cosmetic.type) ? " (facultatif)" : ""}</h3>
              {editorBuiltinGallery && (
                <div style={{ marginBottom: 10 }}>
                  <span className={styles.hint} style={{ display: "block", marginBottom: 6 }}>
                    Ou choisis un asset intégré ({editorBuiltinGallery.length} disponibles) :
                  </span>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {editorBuiltinGallery.map((asset) => {
                      const selected = editing.cosmetic.imageUrl === asset.imageUrl;
                      return (
                        <button
                          key={asset.id}
                          type="button"
                          title={`${asset.name} (${asset.mood})`}
                          onClick={() => patch({
                            imageUrl: asset.imageUrl,
                            ...(editing.isNew && !editing.cosmetic.id ? { id: asset.id } : {}),
                            ...(!editing.cosmetic.name ? { name: asset.name } : {}),
                            ...(!editing.cosmetic.description ? { description: asset.description } : {}),
                          })}
                          style={{
                            padding: 4,
                            borderRadius: 8,
                            border: selected ? "2px solid #ffcf40" : "1px solid #3a2b1b",
                            background: selected ? "#2a1d0f" : "#140e09",
                            cursor: "pointer",
                          }}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={asset.imageUrl}
                            alt={asset.name}
                            style={{
                              width: asset.type === "card_back" ? 36 : asset.type === "table_skin" ? 76 : 74,
                              height: asset.type === "card_back" ? 52 : asset.type === "table_skin" ? 48 : 30,
                              objectFit: asset.type === "table_skin" ? "cover" : "contain",
                              display: "block",
                              borderRadius: 4,
                            }}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <ImageField
                kind="cosmetic"
                label={
                  editing.cosmetic.type === "avatar_frame"
                    ? "Cadre (PNG transparent, carré)"
                    : editing.cosmetic.type === "card_back"
                      ? "Dos de carte (portrait 5:7)"
                      : editing.cosmetic.type === "anim_style"
                        ? "Vignette de la collection (carré)"
                        : editing.cosmetic.type === "hand_arc"
                          ? "Arche circulaire (PNG/WebP transparent, 520×190)"
                          : editing.cosmetic.type === "table_skin"
                            ? "Plateau de table (WebP/PNG/SVG ovale)"
                            : editing.cosmetic.type === "emote_pack"
                              ? "Vignette du pack d’émojis (facultatif)"
                              : editing.cosmetic.type === "bundle"
                                ? "Image clé de l’ensemble (facultatif — remplace l’aperçu composite en Boutique)"
                                : "Badge (carré)"
                }
                value={editing.cosmetic.imageUrl}
                error={err("imageUrl")}
                onChange={(imageUrl) => patch({ imageUrl })}
              />
              <span className={styles.hint}>Astuce : envoyez un PNG/WebP à fond transparent pour les cadres, badges et arches (converti en WebP en gardant la transparence).</span>
            </>
          )}
          </>
        )}
      </AdminModal>

      <AdminPanel title={`Catalogue des cosmétiques (${visible.length})`}>
        <div className={styles.filters}>
          {(["all", ...COSMETIC_TYPES] as const).map((key) => (
            <button key={key} type="button" className={styles.chip} aria-pressed={filter === key} onClick={() => setFilter(key)}>{key === "all" ? "Tous" : TYPE_LABELS[key]}</button>
          ))}
        </div>
        {items === null ? <p className={styles.empty}>Chargement…</p> : visible.length === 0 ? <p className={styles.empty}>Aucun cosmétique.</p> : (
          <div className={styles.library} style={{ gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", marginTop: 0 }}>
            {visible.map((item) => {
              const isDefault =
                (item.type === "card_back" && savedDefaults.cardBack?.cosmeticId === item.id) ||
                (item.type === "hand_arc" && savedDefaults.handArc?.cosmeticId === item.id) ||
                (item.type === "table_skin" && savedDefaults.tableSkin?.cosmeticId === item.id);
              const previewSrc = cosmeticPreviewUrl(item);
              const summary = cosmeticIdentitySummary(item, itemsById);
              return (
                <button key={item.id} type="button" onClick={() => setEditing({ cosmetic: item, isNew: false })} style={{ padding: 10, textAlign: "left", background: "#21180f", border: isDefault ? "1px solid #f2bb45" : "1px solid #3a2b1b", color: "inherit" }}>
                  {item.type === "bundle" ? (
                    <CosmeticBundlePreview
                      items={resolveBundleComponents(item, itemsById)}
                      customImageUrl={item.imageUrl}
                      title={item.name}
                      rarity={item.rarity}
                      size="sm"
                    />
                  ) : item.type === "card_face" && item.cardFace ? (
                    <div style={{ display: "grid", placeItems: "center", aspectRatio: "1", background: "radial-gradient(circle, #146a4f, #06271d)", borderRadius: 8, padding: 8 }}>
                      <PlayCard
                        card={SAMPLE_PREVIEW_CARD}
                        faceOverride={item.cardFace.face}
                        fourColorOverride={item.cardFace.fourColor}
                        w={54}
                      />
                    </div>
                  ) : previewSrc ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={previewSrc} alt="" style={{ aspectRatio: item.type === "card_back" || item.type === "power_pack" ? "5 / 7" : item.type === "hand_arc" ? "520 / 190" : item.type === "table_skin" ? "16 / 10" : "1", objectFit: item.type === "table_skin" || item.type === "power_pack" ? "cover" : "contain", background: "#0c0906", borderRadius: 8, width: "100%" }} />
                  ) : (
                    <div style={{ display: "grid", placeItems: "center", aspectRatio: "1", background: "#0c0906", borderRadius: 8, fontWeight: 900, color: RARITY_COLORS[item.rarity], padding: 8, textAlign: "center", fontSize: item.type === "emote_pack" ? 20 : 13 }}>
                      {item.type === "emote_pack" ? (item.emotes ?? []).join(" ") : item.type === "power_border" ? `❖ ${item.name}` : `« ${item.name} »`}
                    </div>
                  )}
                  <strong style={{ display: "block", marginTop: 6 }}>{item.name}</strong>
                  <span className={styles.hint} style={{ display: "block" }}>
                    {TYPE_LABELS[item.type]} · <span style={{ color: RARITY_COLORS[item.rarity] }}>{RARITY_LABELS[item.rarity]}</span>
                    {isDefault ? " · ★ par défaut" : ""}
                    {item.published ? "" : " · inactif"}
                  </span>
                  {summary !== TYPE_LABELS[item.type] && (
                    <span className={styles.hint} style={{ display: "block", fontSize: 11, opacity: 0.78 }}>{summary}</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </AdminPanel>
    </div>
  );
}
