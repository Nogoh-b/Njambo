import { describe, expect, it } from "vitest";
import { normalizeStoredSettings } from "../lib/settingsStorage";
import { authorizeTarget, parentCheckFor } from "../server/src/realtime/authz";
import {
  DEFAULT_TABLE_EXPERIENCE_CONFIG,
  DEFAULT_TABLE_LAYOUT_CONFIG,
  TABLE_EXPERIENCE_PRESETS,
  TABLE_FEATURE_IDS,
  TABLE_LAYOUT_META,
  TABLE_LAYOUT_VARIANTS,
  applyTableExperiencePreset,
  getEmotesForPack,
  getTableExperienceValidationError,
  isAllowedReactionEmoji,
  normalizeTableExperienceConfig,
  resolveTableFeatures,
  stableRolloutBucket,
  validateTableExperienceConfig,
} from "../domain/tableExperience";

describe("expérience de table (config modulaire)", () => {
  it("est totalement désactivée par défaut et reste tolérante aux documents vides", () => {
    expect(DEFAULT_TABLE_EXPERIENCE_CONFIG.masterEnabled).toBe(false);
    expect(normalizeTableExperienceConfig(undefined)).toEqual(DEFAULT_TABLE_EXPERIENCE_CONFIG);
    expect(normalizeTableExperienceConfig(null)).toEqual(DEFAULT_TABLE_EXPERIENCE_CONFIG);
    expect(validateTableExperienceConfig(DEFAULT_TABLE_EXPERIENCE_CONFIG)).toBe(true);

    const resolved = resolveTableFeatures(DEFAULT_TABLE_EXPERIENCE_CONFIG, {
      mode: "online",
      uid: "player-1",
      motionLevel: "full",
    });
    expect(resolved.anyEnabled).toBe(false);
    for (const id of TABLE_FEATURE_IDS) {
      expect(resolved[id]).toBe(false);
    }
  });

  it("l'interrupteur général coupe tout immédiatement même si les fonctions sont cochées", () => {
    const preset10 = applyTableExperiencePreset(DEFAULT_TABLE_EXPERIENCE_CONFIG, "iter_10");
    expect(preset10.masterEnabled).toBe(true);
    const killed = { ...preset10, masterEnabled: false };
    const resolved = resolveTableFeatures(killed, {
      mode: "online",
      uid: "player-1",
      motionLevel: "full",
    });
    expect(resolved.anyEnabled).toBe(false);
    expect(resolved.skinTextures).toBe(false);
    expect(resolved.emoteThrow).toBe(false);
  });

  it("applique les 10 préréglages d'itérations et produit une config toujours valide", () => {
    expect(TABLE_EXPERIENCE_PRESETS).toHaveLength(10);
    for (const preset of TABLE_EXPERIENCE_PRESETS) {
      const applied = applyTableExperiencePreset(DEFAULT_TABLE_EXPERIENCE_CONFIG, preset.id);
      expect(validateTableExperienceConfig(applied)).toBe(true);
      expect(applied.masterEnabled).toBe(true);
      expect(applied.activePresetId).toBe(preset.id);
      for (const id of TABLE_FEATURE_IDS) {
        expect(applied.features[id].enabled).toBe(preset.enabledFeatures.includes(id));
      }
    }

    const cleared = applyTableExperiencePreset(
      applyTableExperiencePreset(DEFAULT_TABLE_EXPERIENCE_CONFIG, "iter_10"),
      "none",
    );
    expect(cleared.masterEnabled).toBe(false);
    expect(cleared.activePresetId).toBe("none");
  });

  it("filtre par mode de jeu, niveau d'animation et préférence sociale joueur", () => {
    const config = applyTableExperiencePreset(DEFAULT_TABLE_EXPERIENCE_CONFIG, "iter_6");

    // Mode bot : skinTextures et parallax25D actifs en full, mais emoteThrow (multi seulement) inactif
    const botFull = resolveTableFeatures(config, {
      mode: "bot",
      uid: "u1",
      motionLevel: "full",
    });
    expect(botFull.skinTextures).toBe(true);
    expect(botFull.parallax25D).toBe(true);
    expect(botFull.emoteThrow).toBe(false);

    // En mode lite (petit téléphone), parallax25D (full) et chargedThrow (balanced) sont coupés automatiquement
    const onlineLite = resolveTableFeatures(config, {
      mode: "online",
      uid: "u1",
      motionLevel: "lite",
    });
    expect(onlineLite.skinTextures).toBe(true);
    expect(onlineLite.emoteThrow).toBe(true);
    expect(onlineLite.tableChat).toBe(true);
    expect(onlineLite.parallax25D).toBe(false);
    expect(onlineLite.chargedThrow).toBe(false);
    expect(onlineLite.chipStack).toBe(false);

    // En mode animations coupées ("off"), seuls les éléments statiques/texte (skinTextures, tableChat) restent
    const onlineOff = resolveTableFeatures(config, {
      mode: "online",
      uid: "u1",
      motionLevel: "off",
    });
    expect(onlineOff.skinTextures).toBe(true);
    expect(onlineOff.tableChat).toBe(true);
    expect(onlineOff.emoteThrow).toBe(false);
    expect(onlineOff.parallax25D).toBe(false);

    // Si le joueur coupe le social dans ses réglages, chat et émojis s'éteignent mais le plateau reste
    const socialMuted = resolveTableFeatures(config, {
      mode: "online",
      uid: "u1",
      motionLevel: "full",
      playerSocialEnabled: false,
    });
    expect(socialMuted.skinTextures).toBe(true);
    expect(socialMuted.chipStack).toBe(true);
    expect(socialMuted.emoteThrow).toBe(false);
    expect(socialMuted.tableChat).toBe(false);
    expect(socialMuted.chargedThrow).toBe(false);
  });

  it("gère le déploiement progressif (rolloutPct) et le contournement testeurs à 0 %", () => {
    const base = applyTableExperiencePreset(DEFAULT_TABLE_EXPERIENCE_CONFIG, "iter_1");
    const config = {
      ...base,
      testerUids: ["admin_brice"],
      features: {
        ...base.features,
        emoteThrow: { ...base.features.emoteThrow, rolloutPct: 0 },
        tableChat: { ...base.features.tableChat, rolloutPct: 50 },
      },
    };

    // À 0 % : seul le testeur voit emoteThrow
    expect(resolveTableFeatures(config, { mode: "online", uid: "admin_brice", motionLevel: "full" }).emoteThrow).toBe(true);
    expect(resolveTableFeatures(config, { mode: "online", uid: "random_user", motionLevel: "full" }).emoteThrow).toBe(false);
    expect(resolveTableFeatures(config, { mode: "online", uid: null, motionLevel: "full" }).tableChat).toBe(false);

    // Hash déterministe 0..99 cohérent avec rolloutPct = 50
    const bucketA = stableRolloutBucket("user_alpha", "tableChat");
    expect(bucketA).toBeGreaterThanOrEqual(0);
    expect(bucketA).toBeLessThan(100);
    expect(stableRolloutBucket("user_alpha", "tableChat")).toBe(bucketA);
    expect(resolveTableFeatures(config, { mode: "online", uid: "user_alpha", motionLevel: "full" }).tableChat).toBe(bucketA < 50);
  });

  it("rejette les configurations invalides ou hors limites", () => {
    expect(validateTableExperienceConfig(null)).toBe(false);
    expect(validateTableExperienceConfig({ ...DEFAULT_TABLE_EXPERIENCE_CONFIG, masterEnabled: "oui" })).toBe(false);
    expect(validateTableExperienceConfig({
      ...DEFAULT_TABLE_EXPERIENCE_CONFIG,
      features: {
        ...DEFAULT_TABLE_EXPERIENCE_CONFIG.features,
        emoteThrow: { ...DEFAULT_TABLE_EXPERIENCE_CONFIG.features.emoteThrow, rolloutPct: 101 },
      },
    })).toBe(false);
    expect(validateTableExperienceConfig({
      ...DEFAULT_TABLE_EXPERIENCE_CONFIG,
      chat: { ...DEFAULT_TABLE_EXPERIENCE_CONFIG.chat, quickPhrases: [] },
    })).toBe(false);
    expect(validateTableExperienceConfig({
      ...DEFAULT_TABLE_EXPERIENCE_CONFIG,
      chat: { ...DEFAULT_TABLE_EXPERIENCE_CONFIG.chat, maxLength: 500 },
    })).toBe(false);
    expect(validateTableExperienceConfig({
      ...DEFAULT_TABLE_EXPERIENCE_CONFIG,
      emotes: { ...DEFAULT_TABLE_EXPERIENCE_CONFIG.emotes, defaultPackId: "BAD PACK!" },
    })).toBe(false);
    expect(validateTableExperienceConfig({
      ...DEFAULT_TABLE_EXPERIENCE_CONFIG,
      hype: { ...DEFAULT_TABLE_EXPERIENCE_CONFIG.hype, overdriveAt: 15 },
    })).toBe(false);
    expect(getTableExperienceValidationError(DEFAULT_TABLE_EXPERIENCE_CONFIG)).toBeNull();
    expect(
      getTableExperienceValidationError({
        ...DEFAULT_TABLE_EXPERIENCE_CONFIG,
        emotes: { ...DEFAULT_TABLE_EXPERIENCE_CONFIG.emotes, defaultPackId: "BAD PACK!" },
      }),
    ).toContain("Pack d’émojis");
  });

  it("valide la liste blanche des émojis autorisés et résout les packs", () => {
    expect(isAllowedReactionEmoji("🌶️")).toBe(true);
    expect(isAllowedReactionEmoji("👍")).toBe(true);
    expect(isAllowedReactionEmoji("hack")).toBe(false);
    expect(isAllowedReactionEmoji("")).toBe(false);
    expect(getEmotesForPack("pack_chefferie")).toContain("👑");
    expect(getEmotesForPack("pack_inconnu")).toEqual(getEmotesForPack("pack_quartier"));
  });

  it("persiste la préférence joueur tableSocialOn et autorise rooms/{id}/chat aux membres", () => {
    expect(normalizeStoredSettings({}).tableSocialOn).toBe(true);
    expect(normalizeStoredSettings({ tableSocialOn: false }).tableSocialOn).toBe(false);

    const chatTarget = { kind: "query" as const, path: "rooms/room_42/chat" };
    expect(authorizeTarget({ uid: null, admin: false }, chatTarget)).toEqual({ kind: "deny" });
    expect(authorizeTarget({ uid: "u1", admin: false }, chatTarget)).toEqual({ kind: "allow" });
    const check = parentCheckFor({ uid: "u1", admin: false }, chatTarget);
    expect(check?.path).toBe("rooms/room_42");
    expect(check?.predicate({ playerUids: ["u1", "u2"] })).toBe(true);
    expect(check?.predicate({ playerUids: ["u2"] })).toBe(false);
  });

  it("gère les 6 dispositions temps réel de la table (actuelle + 5 itérations) et la taille des mains adverses", () => {
    expect(TABLE_LAYOUT_VARIANTS).toHaveLength(6);
    expect(DEFAULT_TABLE_EXPERIENCE_CONFIG.layout).toEqual(DEFAULT_TABLE_LAYOUT_CONFIG);
    expect(DEFAULT_TABLE_LAYOUT_CONFIG).toEqual({ variant: "classic", opponentHandScalePct: 75 });

    for (const variant of TABLE_LAYOUT_VARIANTS) {
      expect(TABLE_LAYOUT_META[variant].id).toBe(variant);
      const next = {
        ...DEFAULT_TABLE_EXPERIENCE_CONFIG,
        layout: { variant, opponentHandScalePct: 80 },
      };
      expect(validateTableExperienceConfig(next)).toBe(true);
      expect(normalizeTableExperienceConfig(next).layout).toEqual({ variant, opponentHandScalePct: 80 });
    }

    // Rétrocompatibilité : un document ancien sans champ `layout` reste valide et normalisé en `classic`
    const legacy = { ...DEFAULT_TABLE_EXPERIENCE_CONFIG } as Record<string, unknown>;
    delete legacy.layout;
    expect(validateTableExperienceConfig(legacy)).toBe(true);
    expect(normalizeTableExperienceConfig(legacy).layout).toEqual(DEFAULT_TABLE_LAYOUT_CONFIG);

    // Validation stricte des valeurs invalides
    expect(
      validateTableExperienceConfig({
        ...DEFAULT_TABLE_EXPERIENCE_CONFIG,
        layout: { variant: "inconnue", opponentHandScalePct: 75 },
      }),
    ).toBe(false);
    expect(
      validateTableExperienceConfig({
        ...DEFAULT_TABLE_EXPERIENCE_CONFIG,
        layout: { variant: "perspective_25d", opponentHandScalePct: 30 },
      }),
    ).toBe(false);
    expect(
      getTableExperienceValidationError({
        ...DEFAULT_TABLE_EXPERIENCE_CONFIG,
        layout: { variant: "perspective_25d", opponentHandScalePct: 120 },
      }),
    ).toContain("Taille des mains adverses");
  });
});
