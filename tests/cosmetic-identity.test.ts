import { describe, expect, it } from "vitest";
import {
  COSMETIC_SLOT,
  COSMETIC_TYPES,
  DEFAULT_COSMETIC_IDENTITY_CONFIG,
  DEFAULT_ECONOMY,
  allCosmeticIdsInOffer,
  applyRewardToInventory,
  cosmeticSlotFor,
  equippedCopy,
  filterPlayerCosmeticsByConfig,
  isBundleFullyEquipped,
  isCosmeticTypeEnabled,
  primaryCosmeticReward,
  readCosmeticIdentityConfig,
  readPlayerCosmetics,
  resolveBundleComponents,
  validateCosmetic,
  validateCosmeticBundleItems,
  validateCosmeticIdentityConfig,
  validateShopOffer,
  type CosmeticDefinition,
} from "../domain";
import { buildAllImportableCosmetics, cosmeticIdentitySummary, suggestedCosmeticPrices } from "../lib/cosmeticVisuals";
import {
  getCardFaceConfig,
  getGlobalCardFaceConfig,
  setCardFaceConfig,
  setPlayerCardFaceOverride,
} from "../lib/cardFaceStore";
import {
  getGlobalPowerBorderConfig,
  getPowerBorderConfig,
  setPlayerPowerBorderOverride,
  setPowerBorderConfig,
} from "../lib/powerBorderStore";
import {
  currentAssetPacks,
  setAssetPacks,
  setPlayerAssetPackOverrides,
} from "../lib/assetPack";

describe("identité cosmétique joueur complète (13 types administrables)", () => {
  it("valide et conserve les 5 nouveaux aspects cosmétiques (face, bordure, packs Pouvoir/UI/Système)", () => {
    expect(COSMETIC_TYPES).toEqual(
      expect.arrayContaining([
        "card_back",
        "card_face",
        "hand_arc",
        "table_skin",
        "power_border",
        "power_pack",
        "ui_pack",
        "system_pack",
        "emote_pack",
        "avatar_frame",
        "badge",
        "title",
        "anim_style",
      ]),
    );

    const samples: CosmeticDefinition[] = [
      {
        id: "face_acajou_ivoire",
        type: "card_face",
        name: "Tablette d’Acajou",
        rarity: "epique",
        published: true,
        cardFace: { face: "acajou_ivoire", fourColor: true },
      },
      {
        id: "bordure_kente",
        type: "power_border",
        name: "Kente Royal Tissé",
        rarity: "legendaire",
        published: true,
        powerBorder: { border: "kente", particles: "intense", onPortrait: true, textLayout: "plaque" },
      },
      {
        id: "pack_pouvoir_ndop",
        type: "power_pack",
        name: "Cartes · Ndop Mystique",
        rarity: "epique",
        published: true,
        assetPackId: "ndop-mystique",
      },
      {
        id: "theme_ui_email",
        type: "ui_pack",
        name: "Interface · Émail Royal",
        rarity: "epique",
        published: true,
        assetPackId: "email-royal",
      },
      {
        id: "pack_sys_soleil",
        type: "system_pack",
        name: "Système · Soleil d’or",
        rarity: "rare",
        published: true,
        assetPackId: "soleil",
      },
    ];

    const equipped: Record<string, unknown> = {};
    for (const sample of samples) {
      expect(validateCosmetic(sample), sample.id).toEqual([]);
      const slot = cosmeticSlotFor(sample.type);
      expect(slot).toBeTruthy();
      if (slot) equipped[slot] = equippedCopy(sample);
    }

    const parsed = readPlayerCosmetics(equipped);
    expect(parsed.cardFace?.cardFace).toEqual({ face: "acajou_ivoire", fourColor: true });
    expect(parsed.powerBorder?.powerBorder).toEqual({
      border: "kente",
      particles: "intense",
      onPortrait: true,
      textLayout: "plaque",
    });
    expect(parsed.powerPack?.assetPackId).toBe("ndop-mystique");
    expect(parsed.uiPack?.assetPackId).toBe("email-royal");
    expect(parsed.systemPack?.assetPackId).toBe("soleil");
    expect(cosmeticIdentitySummary(samples[0])).toContain("Tablette");
    expect(cosmeticIdentitySummary(samples[1])).toContain("Kente");
  });

  it("génère un catalogue importable complet et valide couvrant tous les assets cosmétiques intégrés", () => {
    const all = buildAllImportableCosmetics();
    expect(all.length).toBeGreaterThan(45);
    const types = new Set(all.map((item) => item.type));
    expect(types.has("card_back")).toBe(true);
    expect(types.has("hand_arc")).toBe(true);
    expect(types.has("table_skin")).toBe(true);
    expect(types.has("card_face")).toBe(true);
    expect(types.has("power_border")).toBe(true);
    expect(types.has("power_pack")).toBe(true);
    expect(types.has("ui_pack")).toBe(true);
    expect(types.has("system_pack")).toBe(true);

    for (const item of all) {
      expect(validateCosmetic(item), item.id).toEqual([]);
    }
  });

  it("filtre l'identité joueur selon la configuration admin cosmetics_identity", () => {
    expect(validateCosmeticIdentityConfig(DEFAULT_COSMETIC_IDENTITY_CONFIG)).toBeNull();
    expect(validateCosmeticIdentityConfig({ enabled: true, enabledTypes: ["inconnu"] })).toBeTruthy();

    const restricted = readCosmeticIdentityConfig({
      enabled: true,
      enabledTypes: ["card_face", "table_skin"],
      allowPersonalTableSkinAlways: true,
      showIdentityCard: true,
    });
    expect(isCosmeticTypeEnabled(restricted, "card_face")).toBe(true);
    expect(isCosmeticTypeEnabled(restricted, "power_border")).toBe(false);

    const player = readPlayerCosmetics({
      cardFace: { id: "face_salon_royal", name: "Salon Royal", rarity: "rare", cardFace: { face: "salon_royal", fourColor: false } },
      powerBorder: { id: "bordure_kente", name: "Kente", rarity: "legendaire", powerBorder: { border: "kente", particles: "normal", onPortrait: true, textLayout: "classique" } },
      tableSkin: { id: "table_maquis_neon", name: "Maquis", rarity: "epique", imageUrl: "/assets/njambo/table/skins/maquis-neon.svg" },
    });

    const filtered = filterPlayerCosmeticsByConfig(player, restricted);
    expect(filtered.cardFace?.id).toBe("face_salon_royal");
    expect(filtered.tableSkin?.id).toBe("table_maquis_neon");
    expect(filtered.powerBorder).toBeUndefined();

    const off = filterPlayerCosmeticsByConfig(player, { ...restricted, enabled: false });
    expect(off).toEqual({});
  });

  it("applique la surcharge personnelle sur les stores face, bordure et packs puis revient au réglage global", () => {
    setCardFaceConfig({ face: "classique", fourColor: false }, false);
    setPlayerCardFaceOverride({ face: "obsidienne_or", fourColor: true });
    expect(getCardFaceConfig()).toEqual({ face: "obsidienne_or", fourColor: true });
    expect(getGlobalCardFaceConfig()).toEqual({ face: "classique", fourColor: false });
    setPlayerCardFaceOverride(null);
    expect(getCardFaceConfig()).toEqual({ face: "classique", fourColor: false });

    setPowerBorderConfig({ border: "classique", particles: "normal", onPortrait: true, textLayout: "classique" }, false);
    setPlayerPowerBorderOverride({ border: "solaire", particles: "intense", onPortrait: true, textLayout: "plaque" });
    expect(getPowerBorderConfig().border).toBe("solaire");
    expect(getGlobalPowerBorderConfig().border).toBe("classique");
    setPlayerPowerBorderOverride(null);
    expect(getPowerBorderConfig().border).toBe("classique");

    setAssetPacks({ system: "classique", interface: "classique", powers: "classique" });
    setPlayerAssetPackOverrides({ powers: "ndop-mystique", interface: "email-royal", system: "soleil" });
    expect(currentAssetPacks()).toEqual({
      powers: "ndop-mystique",
      interface: "email-royal",
      system: "soleil",
    });
    setPlayerAssetPackOverrides({});
    expect(currentAssetPacks()).toEqual({
      powers: "classique",
      interface: "classique",
      system: "classique",
    });
  });

  it("valide une offre boutique Cosmétique multi-devises (Cauris, Nkap, XAF)", () => {
    const offer = {
      id: "cos_face_acajou_ivoire",
      type: "cosmetic" as const,
      title: "Tablette d’Acajou",
      description: "Face de cartes sculptée.",
      badge: "Face de carte",
      prices: suggestedCosmeticPrices("epique"),
      rewards: [{ type: "cosmetic" as const, cosmeticId: "face_acajou_ivoire", rarity: "epique" as const, name: "Tablette d’Acajou" }],
      published: true,
      revision: 1,
    };
    expect(validateShopOffer(offer)).toBeNull();
    expect(primaryCosmeticReward(offer)?.cosmeticId).toBe("face_acajou_ivoire");
    expect(validateShopOffer({ ...offer, rewards: [{ type: "nkap" as const, amount: 100 }] })).toBeTruthy();
  });

  it("valide, débloque et équipe un ensemble cosmétique (mélange dos + face + arche + plateau)", () => {
    expect(COSMETIC_TYPES).toContain("bundle");
    expect(cosmeticSlotFor("bundle")).toBeNull();
    expect(COSMETIC_SLOT.card_back).toBe("cardBack");

    const back: CosmeticDefinition = {
      id: "dos_royal_mboa",
      type: "card_back",
      name: "Dos Royal",
      imageUrl: "/assets/njambo/books/card-back-256.webp",
      rarity: "rare",
      published: true,
    };
    const face: CosmeticDefinition = {
      id: "face_acajou_mboa",
      type: "card_face",
      name: "Face Acajou",
      rarity: "epique",
      published: true,
      cardFace: { face: "acajou_ivoire", fourColor: false },
    };
    const arc: CosmeticDefinition = {
      id: "arche_soleil_mboa",
      type: "hand_arc",
      name: "Arche Soleil",
      imageUrl: "/assets/njambo/table/hand-arc-2a.webp",
      rarity: "epique",
      published: true,
    };
    const back2: CosmeticDefinition = {
      ...back,
      id: "dos_royal_2",
      name: "Dos Royal 2",
    };

    const bundle: CosmeticDefinition = {
      id: "set_royal_mboa",
      type: "bundle",
      name: "Set Royal du Mboa",
      description: "Dos, face et arche coordonnés.",
      rarity: "legendaire",
      published: true,
      bundleItems: [back.id, face.id, arc.id],
    };

    const catalog = new Map<string, CosmeticDefinition>([
      [back.id, back],
      [face.id, face],
      [arc.id, arc],
      [back2.id, back2],
      [bundle.id, bundle],
    ]);

    expect(validateCosmetic(bundle)).toEqual([]);
    expect(validateCosmeticBundleItems(bundle, catalog)).toEqual([]);
    // Refuse un ensemble avec moins de 2 pièces
    expect(validateCosmetic({ ...bundle, bundleItems: [back.id] }).length).toBeGreaterThan(0);
    // Refuse deux pièces du même type (ex. 2 dos de cartes)
    expect(validateCosmeticBundleItems({ ...bundle, bundleItems: [back.id, back2.id] }, catalog).length).toBeGreaterThan(0);
    // Refuse l'auto-référence et l'imbrication
    expect(validateCosmetic({ ...bundle, bundleItems: [back.id, bundle.id] }).length).toBeGreaterThan(0);

    // Résolution des pièces + résumé + prix d'ensemble
    const resolved = resolveBundleComponents(bundle, catalog);
    expect(resolved.map((p) => p.id)).toEqual([back.id, face.id, arc.id]);
    expect(cosmeticIdentitySummary(bundle, catalog)).toContain("3 pièces");
    expect(cosmeticIdentitySummary(bundle, catalog)).toContain("Dos de carte");
    const singleCauris = suggestedCosmeticPrices("epique", 1).find((p) => p.currency === "cauris")!.amount;
    const bundleCauris = suggestedCosmeticPrices("epique", 3).find((p) => p.currency === "cauris")!.amount;
    expect(bundleCauris).toBeGreaterThan(singleCauris);

    // Attribution de récompense : débloque l'ensemble ET toutes ses pièces, et compense en Koris si tout est déjà possédé
    const reward = {
      type: "cosmetic" as const,
      cosmeticId: bundle.id,
      rarity: bundle.rarity,
      name: bundle.name,
      bundleItems: bundle.bundleItems,
    };
    const firstGrant = applyRewardToInventory(DEFAULT_ECONOMY, { cosmetics: [back.id] }, reward, 1_000);
    expect(firstGrant.inventory.cosmetics).toEqual(expect.arrayContaining([bundle.id, back.id, face.id, arc.id]));
    expect(firstGrant.economy.cauris).toBe(DEFAULT_ECONOMY.cauris);

    const dupGrant = applyRewardToInventory(firstGrant.economy, firstGrant.inventory, reward, 2_000);
    expect(dupGrant.economy.cauris).toBeGreaterThan(firstGrant.economy.cauris);

    // Offre Boutique d'ensemble : validation + allCosmeticIdsInOffer
    const bundleOffer = {
      id: "cos_set_royal_mboa",
      type: "cosmetic" as const,
      title: bundle.name,
      description: bundle.description ?? "",
      badge: "Ensemble · 3 pièces",
      prices: suggestedCosmeticPrices(bundle.rarity, 3),
      rewards: [reward],
      published: true,
      revision: 1,
    };
    expect(validateShopOffer(bundleOffer)).toBeNull();
    expect(allCosmeticIdsInOffer(bundleOffer)).toEqual([bundle.id, back.id, face.id, arc.id]);

    // Détection d'équipement complet de l'ensemble
    const partialEquipped = readPlayerCosmetics({ cardBack: equippedCopy(back), cardFace: equippedCopy(face) });
    expect(isBundleFullyEquipped(bundle, partialEquipped, catalog)).toBe(false);
    const fullEquipped = readPlayerCosmetics({
      cardBack: equippedCopy(back),
      cardFace: equippedCopy(face),
      handArc: equippedCopy(arc),
    });
    expect(isBundleFullyEquipped(bundle, fullEquipped, catalog)).toBe(true);
  });
});
