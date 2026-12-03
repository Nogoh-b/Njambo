"use client";

import { useMemo, useState } from "react";
import {
  DEFAULT_TABLE_EXPERIENCE_CONFIG,
  TABLE_EXPERIENCE_LIMITS,
  TABLE_EXPERIENCE_MODES,
  TABLE_EXPERIENCE_MOTIONS,
  TABLE_EXPERIENCE_PRESETS,
  TABLE_FEATURE_IDS,
  TABLE_FEATURE_META,
  TABLE_LAYOUT_META,
  TABLE_LAYOUT_VARIANTS,
  applyTableExperiencePreset,
  getTableExperienceValidationError,
  resolveTableFeatures,
  type TableExperienceConfig,
  type TableExperienceMode,
  type TableExperienceMotion,
  type TableExperienceMotionInput,
  type TableFeatureGroup,
  type TableFeatureId,
  type TableFeatureRule,
  type TableLayoutVariant,
} from "@/domain/tableExperience";
import { BUILTIN_TABLE_SKINS, type BuiltinTableCosmeticAsset } from "@/config/tableCosmeticAssets";
import { useAuth } from "@/contexts/AuthContext";
import { useDefaultCosmetics } from "@/hooks/useDefaultCosmetics";
import {
  applyTableExperienceSnapshot,
  retryTableExperienceSubscription,
  useTableExperience,
} from "@/hooks/useTableExperience";
import { backendCallable } from "@/lib/backendCallable";
import { generateSecureId } from "@/lib/cryptoUtils";
import { adminApi, adminErrorText } from "./adminApi";
import { AdminPanel } from "./adminUi";
import styles from "./AdminConsole.module.css";

const MODE_LABELS: Record<TableExperienceMode, string> = {
  bot: "IA",
  friends: "Amis",
  online: "Online",
  event: "Évén.",
};

const MOTION_LABELS: Record<TableExperienceMotion, string> = {
  lite: "Lite (tous)",
  balanced: "Balanced",
  full: "Full (60 fps)",
};

const GROUP_LABELS: Record<TableFeatureGroup | "all", string> = {
  all: "Toutes",
  visual: "Visuel",
  emotes: "Émojis",
  chat: "Chat",
  ambiance: "Ambiance",
};

function parseLines(raw: string): string[] {
  return raw
    .split(/[\n,]+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function parsePhrases(raw: string): string[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/** Mini schéma vectoriel lisible de chaque disposition de table pour le sélecteur admin. */
function LayoutThumbnail({ variant, active }: { variant: TableLayoutVariant; active: boolean }) {
  const accent = active ? "#ffe573" : "rgba(255, 214, 96, 0.58)";
  const felt = active ? "#1a7a5c" : "#125842";
  const card = "#fff7e2";
  const opp = "#7c52a8";
  return (
    <svg
      viewBox="0 0 160 96"
      aria-hidden="true"
      style={{
        width: "100%",
        aspectRatio: "16 / 10",
        borderRadius: 6,
        display: "block",
        marginBottom: 6,
        background: "radial-gradient(ellipse at 50% 45%, #12362b, #05120e)",
        border: `1px solid ${active ? "#ffe573" : "rgba(255,214,96,0.24)"}`,
      }}
    >
      {variant === "classic" && (
        <>
          <rect x="24" y="14" width="112" height="62" rx="31" fill={felt} stroke={accent} strokeWidth="2.2" />
          <rect x="74" y="37" width="12" height="16" rx="2" fill={opp} stroke={accent} strokeWidth="0.9" />
          <rect x="10" y="34" width="12" height="22" rx="2" fill={opp} opacity="0.8" />
          <rect x="138" y="34" width="12" height="22" rx="2" fill={opp} opacity="0.8" />
          <rect x="64" y="74" width="32" height="16" rx="3" fill={card} />
        </>
      )}
      {variant === "squircle_rail" && (
        <>
          <rect x="12" y="12" width="136" height="58" rx="14" fill={felt} stroke={accent} strokeWidth="2.2" />
          <rect x="24" y="17" width="24" height="11" rx="2" fill={opp} stroke={accent} strokeWidth="0.8" />
          <rect x="112" y="17" width="24" height="11" rx="2" fill={opp} stroke={accent} strokeWidth="0.8" />
          <rect x="74" y="33" width="12" height="15" rx="2" fill={opp} stroke={accent} strokeWidth="0.8" />
          <rect x="12" y="75" width="32" height="12" rx="6" fill="#0d221c" stroke={accent} strokeWidth="1" />
          <rect x="60" y="72" width="40" height="18" rx="3" fill={card} />
          <rect x="116" y="75" width="32" height="12" rx="4" fill={opp} stroke={accent} strokeWidth="1" />
        </>
      )}
      {variant === "diamond_sabot" && (
        <>
          <rect x="14" y="18" width="132" height="54" rx="20" fill={felt} stroke={accent} strokeWidth="2.2" />
          <circle cx="80" cy="45" r="20" fill="none" stroke={accent} strokeDasharray="3 3" strokeWidth="1.2" />
          <rect x="22" y="36" width="12" height="18" rx="2.5" fill="#4f2410" stroke={accent} strokeWidth="1" />
          <rect x="68" y="38" width="10" height="13" rx="2" fill={card} />
          <rect x="82" y="38" width="10" height="13" rx="2" fill={card} />
          <rect x="28" y="8" width="24" height="11" rx="2" fill={opp} stroke={accent} strokeWidth="0.8" />
          <rect x="68" y="8" width="24" height="11" rx="2" fill={opp} stroke={accent} strokeWidth="0.8" />
          <rect x="108" y="8" width="24" height="11" rx="2" fill={opp} stroke={accent} strokeWidth="0.8" />
          <rect x="60" y="74" width="40" height="16" rx="3" fill={card} />
        </>
      )}
      {variant === "thumb_console" && (
        <>
          <rect x="20" y="6" width="28" height="11" rx="2" fill={opp} stroke={accent} strokeWidth="0.8" />
          <rect x="66" y="6" width="28" height="11" rx="2" fill={opp} stroke={accent} strokeWidth="0.8" />
          <rect x="112" y="6" width="28" height="11" rx="2" fill={opp} stroke={accent} strokeWidth="0.8" />
          <rect x="12" y="21" width="136" height="43" rx="12" fill={felt} stroke={accent} strokeWidth="2" />
          <rect x="74" y="35" width="12" height="15" rx="2" fill={opp} stroke={accent} strokeWidth="0.8" />
          <path d="M 6 68 Q 80 65 154 68 L 154 94 L 6 94 Z" fill="#2c1409" stroke={accent} strokeWidth="1.5" />
          <rect x="58" y="71" width="44" height="19" rx="3" fill={card} />
          <rect x="14" y="75" width="26" height="11" rx="5" fill="#0d221c" stroke={accent} strokeWidth="0.9" />
          <rect x="120" y="75" width="26" height="11" rx="3" fill={opp} stroke={accent} strokeWidth="0.9" />
        </>
      )}
      {variant === "octo_pro" && (
        <>
          <polygon
            points="20,10 100,10 110,20 110,64 100,74 20,74 10,64 10,20"
            fill={felt}
            stroke={accent}
            strokeWidth="2.2"
          />
          <rect x="20" y="15" width="20" height="10" rx="2" fill={opp} stroke={accent} strokeWidth="0.8" />
          <rect x="80" y="15" width="20" height="10" rx="2" fill={opp} stroke={accent} strokeWidth="0.8" />
          <rect x="54" y="35" width="11" height="14" rx="2" fill={opp} stroke={accent} strokeWidth="0.8" />
          <rect x="42" y="74" width="36" height="16" rx="3" fill={card} />
          <rect x="116" y="6" width="38" height="84" rx="6" fill="#0b1b16" stroke={accent} strokeWidth="1.3" />
          <rect x="121" y="13" width="28" height="14" rx="3" fill="#18382e" />
          <rect x="121" y="32" width="28" height="10" rx="2" fill={opp} />
          <rect x="121" y="45" width="28" height="10" rx="2" fill="#144b3d" />
          <rect x="121" y="64" width="28" height="18" rx="3" fill="#0f251e" />
        </>
      )}
      {variant === "perspective_25d" && (
        <>
          <polygon
            points="28,16 132,16 148,70 12,70"
            fill={felt}
            stroke={accent}
            strokeWidth="2.2"
          />
          <rect x="36" y="10" width="22" height="11" rx="2" fill={opp} stroke={accent} strokeWidth="0.8" />
          <rect x="102" y="10" width="22" height="11" rx="2" fill={opp} stroke={accent} strokeWidth="0.8" />
          <rect x="74" y="34" width="12" height="15" rx="2" fill={opp} stroke={accent} strokeWidth="0.8" />
          <path d="M 16 94 A 72 42 0 0 1 144 94" fill="none" stroke={accent} strokeWidth="2.4" />
          <rect x="56" y="70" width="48" height="20" rx="3" fill={card} />
          <rect x="14" y="76" width="24" height="11" rx="5" fill="#0d221c" stroke={accent} strokeWidth="0.9" />
          <rect x="122" y="74" width="24" height="13" rx="3" fill={opp} stroke={accent} strokeWidth="0.9" />
        </>
      )}
    </svg>
  );
}

export function TableExperienceAdmin() {
  const { user } = useAuth();
  const { config, loading, error } = useTableExperience();
  const { defaults: defaultCosmetics, defaultTableSkinUrl } = useDefaultCosmetics();
  const [draft, setDraft] = useState<TableExperienceConfig | null>(null);
  const [testerText, setTesterText] = useState<string | null>(null);
  const [phrasesText, setPhrasesText] = useState<string | null>(null);
  const [groupFilter, setGroupFilter] = useState<TableFeatureGroup | "all">("all");
  const [busy, setBusy] = useState(false);
  const [skinBusy, setSkinBusy] = useState(false);
  const [layoutBusy, setLayoutBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  // Simulateur en direct pour vérifier ce qu'un joueur précis verra
  const [simMode, setSimMode] = useState<TableExperienceMode>("bot");
  const [simMotion, setSimMotion] = useState<TableExperienceMotionInput>("full");
  const [simUid, setSimUid] = useState<string>("");
  const [simSocial, setSimSocial] = useState(true);

  const value = draft ?? config;
  const effectiveTesterText = testerText ?? value.testerUids.join("\n");
  const effectivePhrasesText = phrasesText ?? value.chat.quickPhrases.join("\n");

  const enabledCount = useMemo(
    () => TABLE_FEATURE_IDS.filter((id) => value.features[id].enabled).length,
    [value.features],
  );

  const enabledMissingBotCount = useMemo(
    () => TABLE_FEATURE_IDS.filter((id) => value.features[id].enabled && !value.features[id].modes.includes("bot")).length,
    [value.features],
  );

  const filteredIds = useMemo(
    () =>
      groupFilter === "all"
        ? TABLE_FEATURE_IDS
        : TABLE_FEATURE_IDS.filter((id) => TABLE_FEATURE_META[id].group === groupFilter),
    [groupFilter],
  );

  const validationError = useMemo(() => getTableExperienceValidationError(value), [value]);
  const isValid = validationError === null;

  const simResolved = useMemo(
    () =>
      resolveTableFeatures(value, {
        mode: simMode,
        uid: simUid.trim() || user?.uid || "joueur_demo",
        motionLevel: simMotion,
        playerSocialEnabled: simSocial,
      }),
    [value, simMode, simUid, user?.uid, simMotion, simSocial],
  );

  const simActiveIds = useMemo(
    () => TABLE_FEATURE_IDS.filter((id) => simResolved[id]),
    [simResolved],
  );

  const updateConfig = (next: TableExperienceConfig) => {
    setDraft(next);
    setNotice(null);
  };

  const updateFeature = (id: TableFeatureId, patch: Partial<TableFeatureRule>) => {
    updateConfig({
      ...value,
      activePresetId: "custom",
      features: {
        ...value.features,
        [id]: { ...value.features[id], ...patch },
      },
    });
  };

  const toggleFeatureMode = (id: TableFeatureId, mode: TableExperienceMode) => {
    const current = value.features[id].modes;
    const nextModes = current.includes(mode)
      ? current.filter((m) => m !== mode)
      : [...current, mode];
    updateFeature(id, { modes: nextModes });
  };

  const setAllRollout = (pct: number) => {
    const nextFeatures = { ...value.features };
    for (const id of TABLE_FEATURE_IDS) {
      nextFeatures[id] = { ...nextFeatures[id], rolloutPct: pct };
    }
    updateConfig({ ...value, features: nextFeatures });
  };

  const setBotModeOnAll = (includeBot: boolean) => {
    const nextFeatures = { ...value.features };
    for (const id of TABLE_FEATURE_IDS) {
      const rule = nextFeatures[id];
      if (includeBot) {
        nextFeatures[id] = {
          ...rule,
          modes: rule.modes.includes("bot") ? rule.modes : ["bot", ...rule.modes],
        };
      } else if (TABLE_FEATURE_META[id].social || id === "hypeMeter") {
        nextFeatures[id] = {
          ...rule,
          modes: rule.modes.filter((mode) => mode !== "bot"),
        };
      }
    }
    updateConfig({ ...value, activePresetId: "custom", features: nextFeatures });
  };

  const setAllMinMotion = (minMotion: TableExperienceMotion) => {
    const nextFeatures = { ...value.features };
    for (const id of TABLE_FEATURE_IDS) {
      nextFeatures[id] = { ...nextFeatures[id], minMotion };
    }
    updateConfig({ ...value, activePresetId: "custom", features: nextFeatures });
  };

  const selectQuickTableSkin = async (asset: BuiltinTableCosmeticAsset) => {
    setSkinBusy(true);
    setNotice(null);
    try {
      await adminApi.saveCosmeticDefaults({
        cardBack: defaultCosmetics.cardBack ?? null,
        handArc: defaultCosmetics.handArc ?? null,
        tableSkin: asset.isCoreDefault ? null : { imageUrl: asset.imageUrl, name: asset.name },
      });
      setNotice({
        kind: "ok",
        text: `Plateau par défaut changé pour « ${asset.name} » (visible dès que « Plateaux texturés » est actif).`,
      });
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    } finally {
      setSkinBusy(false);
    }
  };

  /** Change la disposition (ou la taille des mains adverses) et diffuse en temps réel à toutes les tables. */
  const applyLayoutRealtime = async (patch: Partial<TableExperienceConfig["layout"]>) => {
    const nextLayout = { ...value.layout, ...patch };
    const nextToSave: TableExperienceConfig = { ...config, layout: nextLayout };
    setLayoutBusy(true);
    setNotice(null);
    try {
      const call = backendCallable<
        { idempotencyKey: string; config: TableExperienceConfig },
        { config?: TableExperienceConfig }
      >("saveTableExperienceConfig");
      const res = await call({ idempotencyKey: `table_layout_${generateSecureId(24)}`, config: nextToSave });
      const saved = res?.data?.config ?? nextToSave;
      applyTableExperienceSnapshot(saved);
      setDraft((prev) => (prev ? { ...prev, layout: saved.layout } : null));
      const meta = TABLE_LAYOUT_META[saved.layout.variant];
      setNotice({
        kind: "ok",
        text: `Disposition « ${meta.name} » appliquée en temps réel (mains adverses : ${saved.layout.opponentHandScalePct} %).`,
      });
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    } finally {
      setLayoutBusy(false);
    }
  };

  const addMyUidAsTester = () => {
    const myUid = user?.uid?.trim();
    if (!myUid) return;
    if (value.testerUids.includes(myUid)) return;
    const nextUids = [...value.testerUids, myUid].slice(0, TABLE_EXPERIENCE_LIMITS.maxTesterUids);
    setTesterText(nextUids.join("\n"));
    updateConfig({ ...value, testerUids: nextUids });
  };

  const discard = () => {
    setDraft(null);
    setTesterText(null);
    setPhrasesText(null);
    setNotice(null);
  };

  const save = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const call = backendCallable<
        { idempotencyKey: string; config: TableExperienceConfig },
        { config?: TableExperienceConfig }
      >("saveTableExperienceConfig");
      const res = await call({ idempotencyKey: `table_exp_${generateSecureId(24)}`, config: value });
      applyTableExperienceSnapshot(res?.data?.config ?? value);
      setNotice({
        kind: "ok",
        text: value.masterEnabled
          ? `Configuration enregistrée (${enabledCount} fonction(s) cochée(s)). Active en temps réel sans redéploiement.`
          : "Configuration enregistrée. Interrupteur général coupé : la table actuelle reste inchangée pour tous les joueurs.",
      });
      setDraft(null);
      setTesterText(null);
      setPhrasesText(null);
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className={styles.pageHead}>
        <div>
          <h1>Expérience de table</h1>
          <p>
            Pilote les 10 itérations de refonte (plateaux, chat, lancers d’émojis, Hype) par mode, par pourcentage de joueurs et par niveau de performance.
          </p>
        </div>
        <div className={styles.row}>
          <span className={`${styles.status} ${value.masterEnabled ? styles.status_live : styles.status_draft}`}>
            {value.masterEnabled ? `ACTIF · ${enabledCount}/${TABLE_FEATURE_IDS.length}` : "ÉTEINT · TABLE ACTUELLE"}
          </span>
          {draft && (
            <button type="button" className={styles.btn} onClick={discard} disabled={busy}>
              Annuler
            </button>
          )}
          <button
            type="button"
            className={`${styles.btn} ${styles.primary}`}
            disabled={busy || !draft || !isValid}
            onClick={() => void save()}
          >
            {busy ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </div>

      {notice && (
        <div className={`${styles.notice} ${notice.kind === "ok" ? styles.ok : styles.error}`} role="status">
          {notice.text}
        </div>
      )}

      {!loading && !error && validationError && (
        <div className={`${styles.notice} ${styles.error}`} role="alert">
          Impossible d’enregistrer : {validationError}
        </div>
      )}

      {loading ? (
        <p>Chargement…</p>
      ) : error ? (
        <div className={`${styles.notice} ${styles.error}`} role="alert">
          <p style={{ margin: "0 0 8px" }}>
            Impossible de charger la configuration d’expérience de table (serveur indisponible ou session expirée).
          </p>
          <button type="button" className={`${styles.btn} ${styles.small}`} onClick={() => retryTableExperienceSubscription()}>
            Réessayer
          </button>
        </div>
      ) : (
        <>
          {/* ── 1. Interrupteur général d'urgence ── */}
          <AdminPanel
            title="Interrupteur général (Kill Switch)"
            subtitle="Coupé par défaut : la table existante reste strictement identique tant que tu n’actives pas cette case."
            actions={
              <button
                type="button"
                className={`${styles.btn} ${styles.small} ${styles.danger}`}
                onClick={() => updateConfig(applyTableExperiencePreset(value, "none"))}
              >
                Tout couper
              </button>
            }
          >
            <label className={styles.check}>
              <input
                type="checkbox"
                data-testid="table-exp-master"
                checked={value.masterEnabled}
                onChange={(e) => updateConfig({ ...value, masterEnabled: e.target.checked })}
              />
              Activer l’expérience de table
            </label>

            {value.masterEnabled && enabledMissingBotCount > 0 && (
              <div
                className={styles.row}
                style={{
                  marginTop: 12,
                  padding: "9px 12px",
                  borderRadius: 10,
                  background: "#f2bb4514",
                  border: "1px solid #f2bb4555",
                  justifyContent: "space-between",
                }}
              >
                <span style={{ fontSize: 12.5, color: "#ffe7a8" }}>
                  <strong>Note test solo IA :</strong> {enabledMissingBotCount} fonction(s) cochée(s) (chat, émojis, Hype…) sont réservées au multijoueur. Active le mode <strong>IA</strong> pour les voir dans « Contre l’IA ».
                </span>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.small} ${styles.primary}`}
                  onClick={() => setBotModeOnAll(true)}
                >
                  + Activer aussi contre l’IA (solo)
                </button>
              </div>
            )}
          </AdminPanel>

          {/* ── 1 bis. Disposition de la table en temps réel (Actuelle + 5 itérations) ── */}
          <AdminPanel
            title="Disposition de la table (Temps réel)"
            subtitle="Change l’agencement des joueurs, du tapis et des commandes sans redéploiement — actif immédiatement même si les 10 briques FX ci-dessous sont éteintes."
            actions={
              <span className={`${styles.status} ${value.layout.variant === "classic" ? styles.status_draft : styles.status_live}`}>
                {TABLE_LAYOUT_META[value.layout.variant].tag} · {TABLE_LAYOUT_META[value.layout.variant].surfaceHint}
              </span>
            }
          >
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(195px, 1fr))", gap: 10 }}>
              {TABLE_LAYOUT_VARIANTS.map((variant) => {
                const meta = TABLE_LAYOUT_META[variant];
                const isActive = value.layout.variant === variant;
                return (
                  <button
                    key={variant}
                    type="button"
                    disabled={layoutBusy}
                    aria-pressed={isActive}
                    data-testid={`table-layout-${variant}`}
                    onClick={() => void applyLayoutRealtime({ variant })}
                    className={styles.stageCard}
                    style={{
                      marginTop: 0,
                      padding: 10,
                      textAlign: "left",
                      cursor: layoutBusy ? "wait" : "pointer",
                      borderColor: isActive ? "var(--gold)" : undefined,
                      background: isActive ? "#f2bb4518" : undefined,
                    }}
                  >
                    <LayoutThumbnail variant={variant} active={isActive} />
                    <div className={styles.row} style={{ justifyContent: "space-between", gap: 6, marginBottom: 4 }}>
                      <strong style={{ fontSize: 12, color: isActive ? "var(--gold)" : "var(--ink)" }}>
                        {meta.iteration === 0 ? meta.name : `${meta.iteration}. ${meta.name}`}
                      </strong>
                    </div>
                    <p className={styles.hint} style={{ margin: "0 0 6px", color: "var(--muted)", fontSize: 11.5, lineHeight: 1.35 }}>
                      {meta.summary}
                    </p>
                    <small className={styles.hint} style={{ color: isActive ? "var(--gold)" : undefined }}>
                      {isActive ? "Actif en direct maintenant" : `Cliquer pour basculer (${meta.surfaceHint})`}
                    </small>
                  </button>
                );
              })}
            </div>

            <div
              className={styles.row}
              style={{
                marginTop: 12,
                padding: "10px 12px",
                borderRadius: 10,
                border: "1px solid rgba(255, 214, 96, 0.24)",
                background: "rgba(255, 255, 255, 0.03)",
                justifyContent: "space-between",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12.5 }}>
                <span>
                  <strong>Taille des mains adverses</strong>{" "}
                  <small className={styles.hint}>(toujours visibles sur les 5 nouvelles dispositions)</small>
                </span>
                <input
                  type="range"
                  aria-label="Taille des mains adverses (%)"
                  min={TABLE_EXPERIENCE_LIMITS.opponentHandScalePct.min}
                  max={TABLE_EXPERIENCE_LIMITS.opponentHandScalePct.max}
                  step={5}
                  value={value.layout.opponentHandScalePct}
                  onChange={(e) => {
                    const pct = Number(e.target.value);
                    updateConfig({ ...value, layout: { ...value.layout, opponentHandScalePct: pct } });
                  }}
                />
                <strong style={{ minWidth: 42, fontVariantNumeric: "tabular-nums", color: "var(--gold)" }}>
                  {value.layout.opponentHandScalePct} %
                </strong>
              </label>

              <div className={styles.row} style={{ gap: 6 }}>
                {[65, 75, 85, 100].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    disabled={layoutBusy}
                    className={styles.chip}
                    aria-pressed={value.layout.opponentHandScalePct === pct}
                    onClick={() => void applyLayoutRealtime({ opponentHandScalePct: pct })}
                  >
                    {pct} %
                  </button>
                ))}
                <button
                  type="button"
                  disabled={layoutBusy || value.layout.opponentHandScalePct === config.layout.opponentHandScalePct}
                  className={`${styles.btn} ${styles.small} ${styles.primary}`}
                  onClick={() => void applyLayoutRealtime({ opponentHandScalePct: value.layout.opponentHandScalePct })}
                >
                  {layoutBusy ? "Envoi…" : "Appliquer en direct"}
                </button>
              </div>
            </div>
          </AdminPanel>

          {/* ── 1 ter. Plateau de table par défaut (accès rapide) ── */}
          <AdminPanel
            title="Plateau de table par défaut"
            subtitle="Appliqué immédiatement à la table dès que « Plateaux texturés » est activé (modifie le même réglage que Cosmétiques)."
            actions={
              !value.features.skinTextures.enabled ? (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.small}`}
                  onClick={() => updateFeature("skinTextures", { enabled: true })}
                >
                  Activer « Plateaux texturés »
                </button>
              ) : undefined
            }
          >
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10 }}>
              {BUILTIN_TABLE_SKINS.map((asset) => {
                const isActive = asset.isCoreDefault
                  ? !defaultCosmetics.tableSkin?.imageUrl
                  : defaultTableSkinUrl === asset.imageUrl;
                return (
                  <button
                    key={asset.id}
                    type="button"
                    disabled={skinBusy}
                    aria-pressed={isActive}
                    onClick={() => void selectQuickTableSkin(asset)}
                    className={styles.stageCard}
                    style={{
                      marginTop: 0,
                      padding: 8,
                      textAlign: "left",
                      cursor: skinBusy ? "wait" : "pointer",
                      borderColor: isActive ? "var(--gold)" : undefined,
                      background: isActive ? "#f2bb4518" : undefined,
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={asset.imageUrl}
                      alt={asset.name}
                      style={{
                        width: "100%",
                        aspectRatio: "16 / 10",
                        objectFit: "cover",
                        borderRadius: 6,
                        display: "block",
                        marginBottom: 6,
                        border: "1px solid rgba(255,214,96,0.28)",
                      }}
                    />
                    <strong style={{ display: "block", fontSize: 12, color: isActive ? "var(--gold)" : "var(--ink)" }}>
                      {asset.name}
                    </strong>
                    <small className={styles.hint}>{isActive ? "Actif maintenant" : "Cliquer pour appliquer"}</small>
                  </button>
                );
              })}
            </div>
          </AdminPanel>

          {/* ── 2. Les 10 préréglages d'itérations ── */}
          <AdminPanel
            title="Préréglages des 10 itérations"
            subtitle="Clique une itération pour pré-remplir les interrupteurs d’un coup, puis affine fonction par fonction si besoin."
          >
            <div className={styles.grid2}>
              {TABLE_EXPERIENCE_PRESETS.map((preset) => {
                const selected = value.activePresetId === preset.id && value.masterEnabled;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => updateConfig(applyTableExperiencePreset(value, preset.id))}
                    className={styles.stageCard}
                    style={{
                      marginTop: 0,
                      textAlign: "left",
                      cursor: "pointer",
                      borderColor: selected ? "var(--gold)" : undefined,
                      background: selected ? "#f2bb4518" : undefined,
                    }}
                  >
                    <div className={styles.row} style={{ justifyContent: "space-between", marginBottom: 6 }}>
                      <strong style={{ color: selected ? "var(--gold)" : "var(--ink)" }}>
                        {preset.iteration}. {preset.name}
                      </strong>
                      <span className={`${styles.status} ${preset.iteration >= 6 ? styles.status_scheduled : styles.status_draft}`}>
                        {preset.tag}
                      </span>
                    </div>
                    <p className={styles.hint} style={{ margin: "0 0 6px", color: "var(--muted)" }}>
                      {preset.summary}
                    </p>
                    <small className={styles.hint}>{preset.enabledFeatures.length} fonction(s) activée(s)</small>
                  </button>
                );
              })}
            </div>
          </AdminPanel>

          {/* ── 3. Testeurs privés & simulateur de résolution ── */}
          <AdminPanel title="Déploiement progressif, testeurs & aperçu en direct">
            <div className={styles.grid2}>
              <div className={styles.field}>
                <span>UIDs testeurs (contournent un déploiement à 0 %)</span>
                <textarea
                  value={effectiveTesterText}
                  placeholder="Un UID par ligne (ex. ton propre UID pour tester seul en prod)"
                  onChange={(e) => {
                    const nextRaw = e.target.value;
                    setTesterText(nextRaw);
                    updateConfig({ ...value, testerUids: parseLines(nextRaw) });
                  }}
                />
                <div className={styles.row}>
                  {user?.uid && (
                    <button type="button" className={`${styles.btn} ${styles.small}`} onClick={addMyUidAsTester}>
                      + Ajouter mon UID ({user.uid.slice(0, 8)}…)
                    </button>
                  )}
                  <button type="button" className={`${styles.btn} ${styles.small}`} onClick={() => setAllRollout(0)}>
                    Mettre tout à 0 % (testeurs seuls)
                  </button>
                  <button type="button" className={`${styles.btn} ${styles.small}`} onClick={() => setAllRollout(100)}>
                    Mettre tout à 100 %
                  </button>
                  <button type="button" className={`${styles.btn} ${styles.small}`} onClick={() => setBotModeOnAll(true)}>
                    + Activer contre l’IA (solo)
                  </button>
                  <button type="button" className={`${styles.btn} ${styles.small}`} onClick={() => setBotModeOnAll(false)}>
                    Multijoueur seul (sans IA)
                  </button>
                  <button type="button" className={`${styles.btn} ${styles.small}`} onClick={() => setAllMinMotion("lite")}>
                    Compatible Lite (tous écrans)
                  </button>
                </div>
              </div>

              <div className={styles.stageCard} style={{ marginTop: 0 }}>
                <strong style={{ display: "block", marginBottom: 8 }}>Simulateur de table</strong>
                <div className={styles.grid2} style={{ gap: 8 }}>
                  <label className={styles.field}>
                    <span>Mode</span>
                    <select value={simMode} onChange={(e) => setSimMode(e.target.value as TableExperienceMode)}>
                      {TABLE_EXPERIENCE_MODES.map((m) => (
                        <option key={m} value={m}>{MODE_LABELS[m]}</option>
                      ))}
                    </select>
                  </label>
                  <label className={styles.field}>
                    <span>Animation appareil</span>
                    <select value={simMotion} onChange={(e) => setSimMotion(e.target.value as TableExperienceMotionInput)}>
                      <option value="full">Full (60 fps)</option>
                      <option value="balanced">Balanced</option>
                      <option value="lite">Lite (téléphone)</option>
                      <option value="off">Off (sans anim.)</option>
                    </select>
                  </label>
                  <label className={styles.field}>
                    <span>UID simulé</span>
                    <input
                      type="text"
                      value={simUid}
                      placeholder={user?.uid ?? "joueur_demo"}
                      onChange={(e) => setSimUid(e.target.value)}
                    />
                  </label>
                  <label className={styles.check} style={{ alignSelf: "end", paddingBottom: 8 }}>
                    <input type="checkbox" checked={simSocial} onChange={(e) => setSimSocial(e.target.checked)} />
                    Social joueur actif
                  </label>
                </div>
                <p className={styles.hint} style={{ margin: "10px 0 6px" }}>
                  Résultat : <strong style={{ color: simActiveIds.length > 0 ? "var(--ok)" : "var(--muted)" }}>
                    {simActiveIds.length} fonction(s) active(s)
                  </strong>
                </p>
                <div className={styles.row} style={{ gap: 5 }}>
                  {simActiveIds.length === 0 ? (
                    <span className={styles.hint}>Table actuelle (aucune brique active pour ce profil).</span>
                  ) : (
                    simActiveIds.map((id) => (
                      <span key={id} className={`${styles.status} ${styles.status_live}`}>
                        {TABLE_FEATURE_META[id].label}
                      </span>
                    ))
                  )}
                </div>
              </div>
            </div>
          </AdminPanel>

          {/* ── 4. Interrupteurs fonction par fonction ── */}
          <AdminPanel title={`Réglage fin par fonctionnalité (${enabledCount}/${TABLE_FEATURE_IDS.length})`}>
            <div className={styles.filters} style={{ marginBottom: 12 }}>
              {(["all", "visual", "emotes", "chat", "ambiance"] as const).map((group) => (
                <button
                  key={group}
                  type="button"
                  className={styles.chip}
                  aria-pressed={groupFilter === group}
                  onClick={() => setGroupFilter(group)}
                >
                  {GROUP_LABELS[group]}
                </button>
              ))}
            </div>

            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Fonction</th>
                    <th>Modes actifs</th>
                    <th>Déploiement</th>
                    <th>Anim. min.</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredIds.map((id) => {
                    const meta = TABLE_FEATURE_META[id];
                    const rule = value.features[id];
                    return (
                      <tr key={id}>
                        <td>
                          <label className={styles.check}>
                            <input
                              type="checkbox"
                              checked={rule.enabled}
                              onChange={(e) => updateFeature(id, { enabled: e.target.checked })}
                            />
                            <span>
                              <strong>{meta.label}</strong>{" "}
                              <small className={styles.hint}>(It. {meta.iteration})</small>
                            </span>
                          </label>
                          <div className={styles.hint} style={{ paddingLeft: 24, marginTop: 2 }}>
                            {meta.description}
                          </div>
                        </td>
                        <td>
                          <div className={styles.row} style={{ gap: 4 }}>
                            {TABLE_EXPERIENCE_MODES.map((mode) => {
                              const active = rule.modes.includes(mode);
                              return (
                                <button
                                  key={mode}
                                  type="button"
                                  className={styles.chip}
                                  style={{ padding: "3px 8px", fontSize: 11 }}
                                  aria-pressed={active}
                                  onClick={() => toggleFeatureMode(id, mode)}
                                >
                                  {MODE_LABELS[mode]}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <input
                            type="number"
                            aria-label={`Déploiement ${meta.label} (%)`}
                            min={0}
                            max={100}
                            step={5}
                            value={rule.rolloutPct}
                            onChange={(e) =>
                              updateFeature(id, {
                                rolloutPct: Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))),
                              })
                            }
                            className={styles.inlineSelect}
                            style={{ width: 68 }}
                          />{" "}
                          <span className={styles.hint}>%</span>
                        </td>
                        <td>
                          <select
                            aria-label={`Niveau d'animation minimum pour ${meta.label}`}
                            value={rule.minMotion}
                            onChange={(e) => updateFeature(id, { minMotion: e.target.value as TableExperienceMotion })}
                            className={styles.inlineSelect}
                          >
                            {TABLE_EXPERIENCE_MOTIONS.map((m) => (
                              <option key={m} value={m}>{MOTION_LABELS[m]}</option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </AdminPanel>

          {/* ── 5. Paramètres Chat, Émojis et Hype ── */}
          <AdminPanel title="Chat, anti-spam émojis & Hype">
            <div className={styles.grid3}>
              <div className={styles.stageCard} style={{ marginTop: 0 }}>
                <strong style={{ display: "block", marginBottom: 10 }}>Chat de table</strong>
                <label className={styles.check} style={{ marginBottom: 10 }}>
                  <input
                    type="checkbox"
                    checked={value.chat.allowFreeText}
                    onChange={(e) =>
                      updateConfig({ ...value, chat: { ...value.chat, allowFreeText: e.target.checked } })
                    }
                  />
                  Autoriser le texte libre
                </label>
                <small className={styles.hint} style={{ display: "block", marginBottom: 10 }}>
                  Décoché = phrases rapides uniquement (aucune modération à gérer).
                </small>
                <label className={styles.field} style={{ marginBottom: 8 }}>
                  <span>Longueur max ({TABLE_EXPERIENCE_LIMITS.chatMaxLength.min}–{TABLE_EXPERIENCE_LIMITS.chatMaxLength.max})</span>
                  <input
                    type="number"
                    min={TABLE_EXPERIENCE_LIMITS.chatMaxLength.min}
                    max={TABLE_EXPERIENCE_LIMITS.chatMaxLength.max}
                    value={value.chat.maxLength}
                    onChange={(e) =>
                      updateConfig({ ...value, chat: { ...value.chat, maxLength: Number(e.target.value) } })
                    }
                  />
                </label>
                <label className={styles.field} style={{ marginBottom: 8 }}>
                  <span>Délai entre messages (ms)</span>
                  <input
                    type="number"
                    min={TABLE_EXPERIENCE_LIMITS.chatCooldownMs.min}
                    max={TABLE_EXPERIENCE_LIMITS.chatCooldownMs.max}
                    step={100}
                    value={value.chat.cooldownMs}
                    onChange={(e) =>
                      updateConfig({ ...value, chat: { ...value.chat, cooldownMs: Number(e.target.value) } })
                    }
                  />
                </label>
                <label className={styles.field}>
                  <span>Phrases rapides (1 par ligne, max {TABLE_EXPERIENCE_LIMITS.quickPhrasesMax})</span>
                  <textarea
                    value={effectivePhrasesText}
                    onChange={(e) => {
                      const nextRaw = e.target.value;
                      setPhrasesText(nextRaw);
                      updateConfig({ ...value, chat: { ...value.chat, quickPhrases: parsePhrases(nextRaw) } });
                    }}
                  />
                </label>
              </div>

              <div className={styles.stageCard} style={{ marginTop: 0 }}>
                <strong style={{ display: "block", marginBottom: 10 }}>Anti-spam émojis</strong>
                <label className={styles.field} style={{ marginBottom: 8 }}>
                  <span>Délai entre 2 lancers (ms)</span>
                  <input
                    type="number"
                    min={TABLE_EXPERIENCE_LIMITS.emoteCooldownMs.min}
                    max={TABLE_EXPERIENCE_LIMITS.emoteCooldownMs.max}
                    step={100}
                    value={value.emotes.cooldownMs}
                    onChange={(e) =>
                      updateConfig({ ...value, emotes: { ...value.emotes, cooldownMs: Number(e.target.value) } })
                    }
                  />
                  <small className={styles.hint}>
                    {TABLE_EXPERIENCE_LIMITS.emoteCooldownMs.min} à {TABLE_EXPERIENCE_LIMITS.emoteCooldownMs.max} ms.
                  </small>
                </label>
                <label className={styles.field} style={{ marginBottom: 8 }}>
                  <span>Plafond par minute</span>
                  <input
                    type="number"
                    min={TABLE_EXPERIENCE_LIMITS.emoteMaxPerMinute.min}
                    max={TABLE_EXPERIENCE_LIMITS.emoteMaxPerMinute.max}
                    value={value.emotes.maxPerMinute}
                    onChange={(e) =>
                      updateConfig({ ...value, emotes: { ...value.emotes, maxPerMinute: Number(e.target.value) } })
                    }
                  />
                </label>
                <label className={styles.field}>
                  <span>Pack d’émojis par défaut</span>
                  <input
                    type="text"
                    value={value.emotes.defaultPackId}
                    onChange={(e) =>
                      updateConfig({ ...value, emotes: { ...value.emotes, defaultPackId: e.target.value.trim() } })
                    }
                  />
                  <small className={styles.hint}>Identifiant cosmétique (ex. pack_quartier, pack_chefferie).</small>
                </label>
              </div>

              <div className={styles.stageCard} style={{ marginTop: 0 }}>
                <strong style={{ display: "block", marginBottom: 10 }}>Thermomètre de Hype</strong>
                <label className={styles.field} style={{ marginBottom: 8 }}>
                  <span>Seuil Overdrive / Rafale ×3 (%)</span>
                  <input
                    type="number"
                    min={TABLE_EXPERIENCE_LIMITS.hypeOverdriveAt.min}
                    max={TABLE_EXPERIENCE_LIMITS.hypeOverdriveAt.max}
                    value={value.hype.overdriveAt}
                    onChange={(e) =>
                      updateConfig({ ...value, hype: { ...value.hype, overdriveAt: Number(e.target.value) } })
                    }
                  />
                  <small className={styles.hint}>
                    {TABLE_EXPERIENCE_LIMITS.hypeOverdriveAt.min} à {TABLE_EXPERIENCE_LIMITS.hypeOverdriveAt.max} %.
                  </small>
                </label>
                <label className={styles.field}>
                  <span>Refroidissement par seconde</span>
                  <input
                    type="number"
                    min={TABLE_EXPERIENCE_LIMITS.hypeDecayPerSec.min}
                    max={TABLE_EXPERIENCE_LIMITS.hypeDecayPerSec.max}
                    value={value.hype.decayPerSec}
                    onChange={(e) =>
                      updateConfig({ ...value, hype: { ...value.hype, decayPerSec: Number(e.target.value) } })
                    }
                  />
                  <small className={styles.hint}>0 = ne redescend pas durant la manche.</small>
                </label>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.small}`}
                  style={{ marginTop: 12 }}
                  onClick={() => {
                    setTesterText("");
                    setPhrasesText(DEFAULT_TABLE_EXPERIENCE_CONFIG.chat.quickPhrases.join("\n"));
                    updateConfig(DEFAULT_TABLE_EXPERIENCE_CONFIG);
                  }}
                >
                  Réinitialiser les valeurs par défaut
                </button>
              </div>
            </div>
          </AdminPanel>

          <div className={styles.row} style={{ marginTop: 14 }}>
            <button
              type="button"
              className={`${styles.btn} ${styles.primary}`}
              disabled={busy || !draft || !isValid}
              onClick={() => void save()}
            >
              {busy ? "Enregistrement…" : "Enregistrer"}
            </button>
            {validationError && (
              <span className={styles.fieldError}>
                {validationError}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
