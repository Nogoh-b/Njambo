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
          <section className={styles.panel}>
            <div className={styles.row} style={{ justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <h2 style={{ marginBottom: 4 }}>Interrupteur général (Kill Switch)</h2>
                <p className={styles.hint} style={{ margin: 0 }}>
                  Coupé par défaut : la table existante reste strictement identique tant que tu n’actives pas cette case.
                </p>
              </div>
              <div className={styles.row}>
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    data-testid="table-exp-master"
                    checked={value.masterEnabled}
                    onChange={(e) => updateConfig({ ...value, masterEnabled: e.target.checked })}
                  />
                  Activer l’expérience de table
                </label>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.small} ${styles.danger}`}
                  onClick={() => updateConfig(applyTableExperiencePreset(value, "none"))}
                >
                  Tout couper
                </button>
              </div>
            </div>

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
          </section>

          {/* ── 1 bis. Plateau de table par défaut (accès rapide) ── */}
          <section className={styles.panel}>
            <div className={styles.row} style={{ justifyContent: "space-between", marginBottom: 10 }}>
              <div>
                <h2 style={{ marginBottom: 4 }}>Plateau de table par défaut</h2>
                <p className={styles.hint} style={{ margin: 0 }}>
                  Appliqué immédiatement à la table dès que « Plateaux texturés » est activé (modifie le même réglage que Cosmétiques).
                </p>
              </div>
              {!value.features.skinTextures.enabled && (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.small}`}
                  onClick={() => updateFeature("skinTextures", { enabled: true })}
                >
                  Activer « Plateaux texturés »
                </button>
              )}
            </div>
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
          </section>

          {/* ── 2. Les 10 préréglages d'itérations ── */}
          <section className={styles.panel}>
            <h2>Préréglages des 10 itérations</h2>
            <p className={styles.hint} style={{ marginTop: -6, marginBottom: 12 }}>
              Clique une itération pour pré-remplir les interrupteurs d’un coup, puis affine fonction par fonction si besoin.
            </p>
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
          </section>

          {/* ── 3. Testeurs privés & simulateur de résolution ── */}
          <section className={styles.panel}>
            <h2>Déploiement progressif, testeurs &amp; aperçu en direct</h2>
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
          </section>

          {/* ── 4. Interrupteurs fonction par fonction ── */}
          <section className={styles.panel}>
            <div className={styles.row} style={{ justifyContent: "space-between", marginBottom: 10 }}>
              <h2 style={{ margin: 0 }}>Réglage fin par fonctionnalité ({enabledCount}/{TABLE_FEATURE_IDS.length})</h2>
              <div className={styles.filters} style={{ marginBottom: 0 }}>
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
          </section>

          {/* ── 5. Paramètres Chat, Émojis et Hype ── */}
          <section className={styles.panel}>
            <h2>Chat, anti-spam émojis &amp; Hype</h2>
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
          </section>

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
