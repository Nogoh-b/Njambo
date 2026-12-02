"use client";

/* Profil & Ma collection → « Mes objets » + « Mon identité & Cosmétiques » :
   objets récupérés (packs, livres, pass énergie, tickets) + identité personnelle
   complète (faces de cartes, dos, arches, plateaux, bordures pouvoir, packs
   d'illustrations/interface/système, émojis, cadres, badges, titres, styles). */

import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  COSMETIC_TYPE_FOR_SLOT,
  COSMETIC_TYPE_LABELS,
  cosmeticSlotFor,
  countStoredCollectionItems,
  isBundleFullyEquipped,
  resolveBundleComponents,
  type CosmeticDefinition,
  type CosmeticSlot,
  type PlayerCosmetics,
} from "@/domain";
import { PlayCard } from "@/components/cards/PlayCard";
import { CosmeticBundlePreview, CosmeticPieceThumb } from "@/components/cosmetics/CosmeticBundlePreview";
import { useEconomy } from "@/contexts/EconomyContext";
import { useCosmeticIdentityConfig } from "@/hooks/useCosmeticIdentityConfig";
import { useDefaultCosmetics } from "@/hooks/useDefaultCosmetics";
import { useGlobalAssetPacks } from "@/lib/assetPack";
import { useGlobalCardFaceConfig } from "@/lib/cardFaceStore";
import { cosmeticIdentitySummary, cosmeticPreviewUrl } from "@/lib/cosmeticVisuals";
import { useGlobalPowerBorderConfig } from "@/lib/powerBorderStore";
import { useMotionProfile } from "@/lib/motion";
import { backendCallable } from "@/lib/backendCallable";
import { CollectionItems } from "./CollectionItems";
import styles from "./CosmeticCollection.module.css";

type CollectionSection = "items" | "cosmetics";
type CollectionTabKey = "bundles" | CosmeticSlot;

const ALL_SLOTS: Array<{ slot: CosmeticSlot; label: string; empty: string }> = [
  { slot: "cardFace", label: "Face carte", empty: "Face globale (défaut)" },
  { slot: "cardBack", label: "Dos de carte", empty: "Dos global (défaut)" },
  { slot: "tableSkin", label: "Plateau", empty: "Plateau global (défaut)" },
  { slot: "handArc", label: "Arche", empty: "Arche globale (défaut)" },
  { slot: "powerBorder", label: "Bordure Pouvoir", empty: "Bordure globale (défaut)" },
  { slot: "powerPack", label: "Pack Pouvoir", empty: "Style global (défaut)" },
  { slot: "uiPack", label: "Interface", empty: "Interface globale (défaut)" },
  { slot: "systemPack", label: "Pack Système", empty: "Système global (défaut)" },
  { slot: "emotePack", label: "Émojis", empty: "Pack par défaut" },
  { slot: "avatarFrame", label: "Cadre", empty: "Sans cadre" },
  { slot: "badge", label: "Badge", empty: "Sans badge" },
  { slot: "title", label: "Titre", empty: "Sans titre" },
  { slot: "animStyle", label: "Style anim", empty: "Style classique" },
];

const RARITY_LABELS: Record<CosmeticDefinition["rarity"], string> = {
  commun: "Commun",
  rare: "Rare",
  epique: "Épique",
  legendaire: "Légendaire",
};

const PREVIEW_CARD = { id: "id-10H", rank: "10", value: 10, suit: "♥", color: "#c1292e" } as const;

export function CosmeticCollection({
  onClose,
  initialSection = "items",
  hideSectionSwitch = false,
}: {
  onClose?: () => void;
  initialSection?: CollectionSection;
  hideSectionSwitch?: boolean;
}) {
  const { inventory } = useEconomy();
  const { defaults: defaultCosmetics, defaultCardBackUrl, defaultHandArcUrl, defaultTableSkinUrl } = useDefaultCosmetics();
  const identityConfig = useCosmeticIdentityConfig();
  const globalCardFace = useGlobalCardFaceConfig();
  const globalPowerBorder = useGlobalPowerBorderConfig();
  const globalPacks = useGlobalAssetPacks();
  const motionProfile = useMotionProfile();

  const [section, setSection] = useState<CollectionSection>(initialSection);
  const [owned, setOwned] = useState<CosmeticDefinition[] | null>(null);
  const [equipped, setEquipped] = useState<PlayerCosmetics>({});
  const [selectedTab, setSelectedTab] = useState<CollectionTabKey>("cardFace");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const storedCounts = useMemo(() => countStoredCollectionItems(inventory), [inventory]);
  const animateOn = motionProfile.allowEntranceCascade;

  const ownedById = useMemo(() => {
    const map = new Map<string, CosmeticDefinition>();
    for (const item of owned ?? []) map.set(item.id, item);
    return map;
  }, [owned]);

  const ownedBundles = useMemo(
    () => (owned ?? []).filter((item) => item.type === "bundle"),
    [owned],
  );

  const visibleSlots = useMemo(() => {
    if (!identityConfig.enabled) return [];
    return ALL_SLOTS.filter((entry) => identityConfig.enabledTypes.includes(COSMETIC_TYPE_FOR_SLOT[entry.slot]));
  }, [identityConfig]);

  // Si l'onglet actif n'est plus autorisé par l'admin, bascule sur le premier onglet actif.
  const activeTab: CollectionTabKey =
    selectedTab === "bundles" && ownedBundles.length > 0
      ? "bundles"
      : visibleSlots.some((entry) => entry.slot === selectedTab)
        ? (selectedTab as CosmeticSlot)
        : (ownedBundles.length > 0 ? "bundles" : (visibleSlots[0]?.slot ?? "cardBack"));
  const activeSlot: CosmeticSlot = activeTab === "bundles" ? (visibleSlots[0]?.slot ?? "cardBack") : activeTab;

  const load = useCallback(async () => {
    try {
      const result = await backendCallable<Record<string, unknown>, { owned: CosmeticDefinition[]; equipped: PlayerCosmetics }>("getCosmeticCollection")({});
      setOwned(result.data.owned);
      setEquipped(result.data.equipped);
    } catch {
      setError("Collection indisponible pour le moment.");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const equip = async (cosmeticId: string | null, itemName?: string) => {
    setBusy(cosmeticId ?? "none");
    setError(null);
    setNotice(null);
    try {
      const result = await backendCallable<Record<string, unknown>, { equipped: PlayerCosmetics }>("equipCosmetic")({
        slot: activeSlot,
        cosmeticId,
      });
      setEquipped(result.data.equipped);
      setNotice(
        cosmeticId
          ? `« ${itemName ?? "Cosmétique"} » activé comme ton identité personnelle !`
          : "Emplacement remis sur le style par défaut du jeu.",
      );
    } catch {
      setError("Impossible d’équiper ce cosmétique pour le moment.");
    } finally {
      setBusy(null);
    }
  };

  const equipBundle = async (bundle: CosmeticDefinition, unequip: boolean) => {
    setBusy(bundle.id);
    setError(null);
    setNotice(null);
    try {
      const result = await backendCallable<Record<string, unknown>, { equipped: PlayerCosmetics; appliedCount?: number }>("equipCosmetic")({
        bundleId: bundle.id,
        unequip,
      });
      setEquipped(result.data.equipped);
      const count = result.data.appliedCount ?? bundle.bundleItems?.length ?? 0;
      setNotice(
        unequip
          ? `Ensemble « ${bundle.name} » retiré (${count} emplacement${count > 1 ? "s" : ""} remis par défaut).`
          : `Ensemble « ${bundle.name} » équipé sur ${count} emplacement${count > 1 ? "s" : ""} !`,
      );
    } catch {
      setError("Impossible d’appliquer cet ensemble cosmétique pour le moment.");
    } finally {
      setBusy(null);
    }
  };

  const items = (owned ?? []).filter((item) => cosmeticSlotFor(item.type) === activeSlot);
  const current = equipped[activeSlot]?.id ?? null;

  const activeIdentityEntries = useMemo(() => {
    return visibleSlots
      .map((entry) => ({ entry, item: equipped[entry.slot] }))
      .filter((x): x is { entry: (typeof ALL_SLOTS)[number]; item: NonNullable<PlayerCosmetics[CosmeticSlot]> } => Boolean(x.item));
  }, [visibleSlots, equipped]);

  const emptyLabel =
    activeSlot === "cardBack" && defaultCosmetics.cardBack?.name
      ? `${defaultCosmetics.cardBack.name} (défaut)`
      : activeSlot === "handArc" && defaultCosmetics.handArc?.name
        ? `${defaultCosmetics.handArc.name} (défaut)`
        : activeSlot === "tableSkin" && defaultCosmetics.tableSkin?.name
          ? `${defaultCosmetics.tableSkin.name} (défaut)`
          : visibleSlots.find((entry) => entry.slot === activeSlot)?.empty ?? "Par défaut";

  return (
    <div className={styles.wrap}>
      {!hideSectionSwitch && (
        <div className={styles.sectionSwitch} role="tablist" aria-label="Sections de ma collection">
          <button
            data-nj-skin="none"
            type="button"
            role="tab"
            aria-selected={section === "items"}
            className={styles.sectionBtn}
            onClick={() => setSection("items")}
          >
            <span>Mes objets</span>
            <span className={styles.count}>{storedCounts.total}</span>
          </button>
          <button
            data-nj-skin="none"
            type="button"
            role="tab"
            aria-selected={section === "cosmetics"}
            className={styles.sectionBtn}
            onClick={() => setSection("cosmetics")}
          >
            <span>Mon identité</span>
            {owned !== null && <span className={styles.count}>{owned.length}</span>}
          </button>
        </div>
      )}

      <AnimatePresence mode="wait" initial={false}>
        {section === "items" && !hideSectionSwitch ? (
          <motion.div
            key="sec-items"
            className={styles.sectionBody}
            initial={animateOn ? { opacity: 0, y: 8 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={animateOn ? { opacity: 0, y: -6 } : undefined}
            transition={{ duration: 0.18 }}
          >
            <CollectionItems compact onNavigateAway={onClose} />
          </motion.div>
        ) : (
          <motion.div
            key="sec-cosmetics"
            className={styles.sectionBody}
            initial={animateOn ? { opacity: 0, y: 8 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={animateOn ? { opacity: 0, y: -6 } : undefined}
            transition={{ duration: 0.18 }}
          >
            {!identityConfig.enabled || visibleSlots.length === 0 ? (
              <p className={styles.hint}>
                La personnalisation d’identité cosmétique est actuellement désactivée par l’administration.
              </p>
            ) : (
              <>
                {identityConfig.showIdentityCard && (
                  <div className={styles.identityCard}>
                    <div className={styles.identityHead}>
                      <strong>✦ Mon identité personnelle</strong>
                      <span>
                        {activeIdentityEntries.length} / {visibleSlots.length} aspect{activeIdentityEntries.length > 1 ? "s" : ""} actif{activeIdentityEntries.length > 1 ? "s" : ""}
                      </span>
                    </div>
                    {activeIdentityEntries.length === 0 ? (
                      <span style={{ fontSize: 12, color: "#cdbf9f" }}>
                        Tu utilises les visuels par défaut du Ter. Récupère des assets (cartes, plateaux, bordures, thèmes…) en Boutique ou en Événement, puis active-les ci-dessous pour forger ton identité !
                      </span>
                    ) : (
                      <div className={styles.identityChips}>
                        {activeIdentityEntries.map(({ entry, item }) => (
                          <button
                            key={entry.slot}
                            data-nj-skin="none"
                            type="button"
                            className={styles.identityChip}
                            onClick={() => setSelectedTab(entry.slot)}
                          >
                            <span>{entry.label} :</span>
                            <strong>{item.name}</strong>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className={styles.tabs} role="tablist">
                  {ownedBundles.length > 0 && (
                    <button
                      data-nj-skin="none"
                      type="button"
                      role="tab"
                      aria-selected={activeTab === "bundles"}
                      className={`${styles.tab} ${styles.bundleTab}`}
                      onClick={() => { setSelectedTab("bundles"); setNotice(null); }}
                    >
                      <span>✦ Ensembles</span>
                      <span className={styles.count}>{ownedBundles.length}</span>
                    </button>
                  )}
                  {visibleSlots.map((entry) => {
                    const count = (owned ?? []).filter((item) => cosmeticSlotFor(item.type) === entry.slot).length;
                    const isEquipped = Boolean(equipped[entry.slot]);
                    return (
                      <button
                        key={entry.slot}
                        data-nj-skin="none"
                        type="button"
                        role="tab"
                        aria-selected={activeTab === entry.slot}
                        className={styles.tab}
                        onClick={() => { setSelectedTab(entry.slot); setNotice(null); }}
                      >
                        <span>{isEquipped ? "✦ " : ""}{entry.label}</span>
                        {count > 0 && <span className={styles.count}>{count}</span>}
                      </button>
                    );
                  })}
                </div>

                {error && <p className={styles.error} role="alert">{error}</p>}
                {notice && <p className={styles.okNotice} role="status">{notice}</p>}

                {owned === null ? (
                  <p className={styles.hint}>Chargement de ton identité cosmétique…</p>
                ) : activeTab === "bundles" ? (
                  <div className={styles.bundleGrid}>
                    {ownedBundles.map((bundle) => {
                      const pieces = resolveBundleComponents(bundle, ownedById);
                      const fullyActive = isBundleFullyEquipped(bundle, equipped, ownedById, identityConfig);
                      const isBusy = busy === bundle.id;
                      return (
                        <article
                          key={bundle.id}
                          className={`${styles.bundleCard} ${styles[`rarity_${bundle.rarity}`]}${fullyActive ? ` ${styles.bundleCardActive}` : ""}`}
                        >
                          <div className={styles.bundleTop}>
                            <CosmeticBundlePreview
                              items={pieces}
                              customImageUrl={bundle.imageUrl}
                              preferComposite
                              title={bundle.name}
                              rarity={bundle.rarity}
                              size="md"
                            />
                            <div className={styles.bundleHeadCopy}>
                              <div className={styles.bundleMetaRow}>
                                <span className={styles.bundleRarityPill}>{RARITY_LABELS[bundle.rarity]}</span>
                                {fullyActive && <span className={styles.bundleActivePill}>★ Actif</span>}
                              </div>
                              <strong>{bundle.name}</strong>
                              {bundle.description && <p>{bundle.description}</p>}
                            </div>
                          </div>

                          <div className={styles.bundlePiecesList}>
                            {pieces.map((piece) => {
                              const pieceSlot = cosmeticSlotFor(piece.type);
                              const pieceActive = Boolean(pieceSlot && equipped[pieceSlot]?.id === piece.id);
                              return (
                                <button
                                  key={piece.id}
                                  data-nj-skin="none"
                                  type="button"
                                  className={`${styles.bundlePieceChip}${pieceActive ? ` ${styles.bundlePieceActive}` : ""}`}
                                  onClick={() => { if (pieceSlot) setSelectedTab(pieceSlot); }}
                                  title={`Ouvrir l'onglet ${COSMETIC_TYPE_LABELS[piece.type]}`}
                                >
                                  <CosmeticPieceThumb item={piece} size={22} />
                                  <span>
                                    <small>{COSMETIC_TYPE_LABELS[piece.type]}</small>
                                    <b>{piece.name}</b>
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          <button
                            data-nj-skin="none"
                            type="button"
                            disabled={Boolean(busy)}
                            className={`${styles.bundleEquipBtn}${fullyActive ? ` ${styles.bundleUnequipBtn}` : ""}`}
                            onClick={() => void equipBundle(bundle, fullyActive)}
                          >
                            {isBusy
                              ? "Application…"
                              : fullyActive
                                ? "Retirer l’ensemble"
                                : `Tout équiper (${pieces.length} pièce${pieces.length > 1 ? "s" : ""})`}
                          </button>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div className={styles.grid}>
                    <button
                      data-nj-skin="none"
                      type="button"
                      aria-pressed={!current}
                      className={styles.item}
                      disabled={Boolean(busy)}
                      onClick={() => void equip(null)}
                    >
                      {activeSlot === "cardFace" ? (
                        <span className={styles.thumbFace}>
                          <PlayCard
                            card={PREVIEW_CARD}
                            faceOverride={globalCardFace.face}
                            fourColorOverride={globalCardFace.fourColor}
                            w={44}
                          />
                        </span>
                      ) : activeSlot === "powerBorder" ? (
                        <span className={styles.thumbBorder}>❖ {globalPowerBorder.border}</span>
                      ) : activeSlot === "powerPack" ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          className={`${styles.thumb} ${styles.thumbCard}`}
                          src={cosmeticPreviewUrl({ type: "power_pack", assetPackId: globalPacks.powers }) ?? defaultCardBackUrl}
                          alt=""
                        />
                      ) : activeSlot === "uiPack" ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          className={styles.thumb}
                          src={cosmeticPreviewUrl({ type: "ui_pack", assetPackId: globalPacks.interface }) ?? defaultCardBackUrl}
                          alt=""
                        />
                      ) : activeSlot === "systemPack" ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          className={styles.thumb}
                          src={cosmeticPreviewUrl({ type: "system_pack", assetPackId: globalPacks.system }) ?? defaultCardBackUrl}
                          alt=""
                        />
                      ) : activeSlot === "handArc" ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className={`${styles.thumb} ${styles.thumbArc}`} src={defaultHandArcUrl} alt="" />
                      ) : activeSlot === "cardBack" ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className={`${styles.thumb} ${styles.thumbCard}`} src={defaultCardBackUrl} alt="" />
                      ) : activeSlot === "tableSkin" ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className={`${styles.thumb} ${styles.thumbArc}`} src={defaultTableSkinUrl ?? "/assets/njambo/table-oval.webp"} alt="" />
                      ) : activeSlot === "emotePack" ? (
                        <span className={`${styles.thumb} ${styles.thumbTitle}`} aria-hidden="true">🌶️🔥😂</span>
                      ) : (
                        <span className={styles.thumb} aria-hidden="true">∅</span>
                      )}
                      <strong>{emptyLabel}</strong>
                      <small>{!current ? "Actif" : "Par défaut"}</small>
                    </button>

                    {items.map((item) => {
                      const previewUrl = cosmeticPreviewUrl(item);
                      const isEquipped = current === item.id;
                      return (
                        <button
                          key={item.id}
                          data-nj-skin="none"
                          type="button"
                          aria-pressed={isEquipped}
                          className={`${styles.item} ${styles[`rarity_${item.rarity}`]}`}
                          disabled={Boolean(busy)}
                          onClick={() => void equip(item.id, item.name)}
                        >
                          {item.type === "card_face" && item.cardFace ? (
                            <span className={styles.thumbFace}>
                              <PlayCard
                                card={PREVIEW_CARD}
                                faceOverride={item.cardFace.face}
                                fourColorOverride={item.cardFace.fourColor}
                                w={44}
                              />
                            </span>
                          ) : item.type === "power_border" ? (
                            <span className={styles.thumbBorder}>❖ {item.name}</span>
                          ) : previewUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element -- cosmétique ou pack d'assets
                            <img
                              className={`${styles.thumb} ${item.type === "card_back" || item.type === "power_pack" ? styles.thumbCard : item.type === "hand_arc" || item.type === "table_skin" ? styles.thumbArc : ""}`}
                              src={previewUrl}
                              alt=""
                            />
                          ) : (
                            <span className={`${styles.thumb} ${styles.thumbTitle}`}>
                              {item.type === "anim_style"
                                ? "✦"
                                : item.type === "emote_pack"
                                  ? (item.emotes ?? []).slice(0, 6).join(" ")
                                  : `« ${item.name} »`}
                            </span>
                          )}
                          <strong>{item.name}</strong>
                          <small>
                            {RARITY_LABELS[item.rarity]}
                            {isEquipped ? " · ★ mon identité" : ""}
                          </small>
                          {item.type === "card_face" || item.type === "power_border" ? (
                            <small style={{ opacity: 0.72, fontWeight: 600 }}>{cosmeticIdentitySummary(item)}</small>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                )}

                {owned !== null && activeTab !== "bundles" && items.length === 0 && (
                  <p className={styles.hint}>
                    Aucun cosmétique de cette catégorie pour l’instant. Récupère-en dans la <strong>Boutique</strong> ou lors des <strong>Événements du Ter</strong> pour personnaliser ton identité !
                  </p>
                )}
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
