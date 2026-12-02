"use client";

/* Section « Cartes de pouvoir » : catalogue, création, édition (identité,
   cible, effet, animation, économie), publication versionnée, archivage et
   interrupteur d'urgence. Validation en direct par validatePowerCard. Le
   panneau de l'assistant IA (✦) s'ouvre sur le catalogue, sur une carte de
   la liste ou sur la carte en cours d'édition, qu'il recharge quand
   l'assistant écrit son brouillon. */

import { PowerSandbox } from "./PowerSandbox";
import { PowerArtPackPanel } from "./AssetPackPanel";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ChangelogAdminSection } from "@/domain";
import {
  POWER_BORDERS,
  POWER_BORDER_PARTICLE_LABELS,
  POWER_BORDER_PARTICLE_MODES,
  type PowerBorderId,
  type PowerBorderParticlesMode,
} from "@/domain/powerBorders";
import { PowerCardView } from "@/components/power/PowerCardView";
import { CODE_POWER_MODULES } from "@/config/powers";
import { NJAMBO_ICON_NAMES } from "@/components/ui/Art";
import type { PowerModule, PowerScript } from "@/engine/power/types";
import { POWER_ANIM_TAGS, POWER_BOOSTER_TIERS, POWER_CATEGORIES, POWER_RARITIES, POWER_TARGET_MODES, POWER_TONES, validatePowerCard } from "@/engine/power/validate";
import type { PowerCardDef } from "@/types/game";
import { adminApi, adminErrorText, issuesFromError, type AdminPowerCardRow } from "./adminApi";
import { AdminModal, AdminPanel } from "./adminUi";
import { AssistantButton, AssistantDrawer, useAssistantDrawer } from "./assistant/AssistantDrawer";
import type { AssistantChange } from "./assistant/useAssistant";
import { ImageField } from "./ImageField";
import { SoundField } from "./SoundField";
import { AnimV2Choice } from "./anim/AnimV2Choice";
import { StepsEditor, TargetEditor } from "./PowerScriptEditor";
import { BOOSTER_TIER_LABELS, CATEGORY_LABELS, RARITY_LABELS, TARGET_MODE_LABELS, TONE_LABELS, blankPowerCard } from "./powerLabels";
import styles from "./AdminConsole.module.css";

type Card = Pick<PowerModule, "def" | "script" | "dev">;

/** JSON à clés triées : la base (jsonb) réordonne les champs, l'ordre ne doit pas compter dans une comparaison. */
const stableJson = (value: unknown): string => JSON.stringify(value, (_key, item: unknown) => (item && typeof item === "object" && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
  : item));
type Tab = "identity" | "target" | "effect" | "animation" | "economy" | "sandbox";

const TABS: Array<{ key: Tab; label: string; prefixes: string[] }> = [
  { key: "identity", label: "Identité", prefixes: ["def.id", "def.name", "def.description", "def.activationTitle", "def.activationText", "def.category", "def.rarity", "def.icon", "def.tone", "def.art", "def.border", "def.borderParticles", "def.targetMode", "def.animTags", "def.sound", "script.id"] },
  { key: "target", label: "Cible", prefixes: ["script.target", "script.conditions"] },
  { key: "effect", label: "Effet", prefixes: ["script.steps"] },
  { key: "animation", label: "Animation", prefixes: ["def.animV2"] },
  { key: "economy", label: "Économie", prefixes: ["def.costCauris", "def.costNkap", "def.boosterTier"] },
  { key: "sandbox", label: "Bac à sable", prefixes: [] },
];

const ANIM_TAG_LABELS: Record<string, string> = {
  hand_self_mutate: "Main du lanceur modifiée", hand_self_recommend: "Conseil dans la main", hand_self_boost: "Carte renforcée",
  hand_target_reveal: "Main adverse révélée", hand_target_restrict: "Main adverse bridée", deposit_from_hand: "Main → dépôt",
  hand_from_deposit: "Dépôt → main", hand_swap_players: "Échange entre joueurs", timer_self: "Minuteur du lanceur",
  timer_target: "Minuteur de la cible", timer_all_opponents: "Minuteur des adversaires", pot_bonus: "Pot",
  future_block: "Blocage futur", result_economy: "Économie de fin de manche",
};

type DraftRef = { kind: "motif" | "power_card"; id: string };

export function PowerCardsAdmin({ onOpenSection }: { onOpenSection?(section: ChangelogAdminSection): void } = {}) {
  const [rows, setRows] = useState<AdminPowerCardRow[] | null>(null);
  const [assistantOpen, setAssistantOpen] = useAssistantDrawer();
  /** Carte de la liste sur laquelle le panneau est ouvert (null : tout le catalogue). */
  const [assistantCard, setAssistantCard] = useState<{ id: string; label?: string } | null>(null);
  const [seeded, setSeeded] = useState(true);
  const [filter, setFilter] = useState<string>("all");
  const [editing, setEditing] = useState<{ card: Card; isNew: boolean; published: boolean; revision: number } | null>(null);
  const [askCardId, setAskCardId] = useState<{ mode: "new" } | { mode: "duplicate"; from: string; fromName?: string } | null>(null);
  const [draftCardId, setDraftCardId] = useState("");
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await adminApi.powerCards();
      setRows(result.cards);
      setSeeded(result.seeded);
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const act = async (action: () => Promise<string>) => {
    setBusy(true);
    setNotice(null);
    try { setNotice({ kind: "ok", text: await action() }); await load(); } catch (cause) { setNotice({ kind: "error", text: adminErrorText(cause) }); } finally { setBusy(false); }
  };

  const open = async (cardId: string) => {
    setBusy(true);
    try {
      const detail = await adminApi.powerCard(cardId);
      if (!detail.working) throw new Error("Carte vide");
      setEditing({ card: { def: detail.working.def, script: detail.working.script, dev: detail.working.dev }, isNew: false, published: detail.published, revision: detail.revision });
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    } finally {
      setBusy(false);
    }
  };

  const openDraft = (draft: DraftRef) => {
    if (draft.kind === "motif") onOpenSection?.("animations");
    else void open(draft.id);
  };

  const assistantChanged = (changes: AssistantChange[]) => {
    if (changes.some((change) => change.kind === "power_card")) void load();
  };

  const visible = (rows ?? []).filter((row) => filter === "all"
    || (filter === "archived" ? row.def?.archived : filter === "disabled" ? row.def?.disabled : filter === "draft" ? row.hasDraft || !row.published : row.def?.category === filter));

  const cleanDraftCardId = draftCardId.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_");
  const cardIdTaken = Boolean(cleanDraftCardId && (rows ?? []).some((row) => row.id === cleanDraftCardId));
  const cardIdError = !cleanDraftCardId
    ? null
    : !/^[a-z0-9_]{3,64}$/.test(cleanDraftCardId)
      ? "3 à 64 caractères : a-z, 0-9 ou _."
      : cardIdTaken
        ? "Identifiant déjà utilisé."
        : null;

  const confirmCardId = () => {
    if (!askCardId || !cleanDraftCardId || cardIdError) return;
    const req = askCardId;
    setAskCardId(null);
    setDraftCardId("");
    if (req.mode === "new") {
      setEditing({ card: blankPowerCard(cleanDraftCardId), isNew: true, published: false, revision: 0 });
    } else {
      void act(async () => {
        await adminApi.duplicatePowerCard(req.from, cleanDraftCardId);
        await open(cleanDraftCardId);
        return `Copie « ${cleanDraftCardId} » créée en brouillon.`;
      });
    }
  };

  return (
    <div className={assistantOpen ? styles.withAssistantFluid : undefined}>
      <div className={styles.pageHead}>
        <div><h1>Cartes de pouvoir</h1><p>Crée et règle les cartes sans toucher au code : identité, cible, effet (briques), animation, prix.</p></div>
        <div className={styles.row}>
        <AssistantButton title="Questions sur tout le catalogue" onClick={() => { setAssistantCard(null); setAssistantOpen(true); }} />
        <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={!seeded} onClick={() => { setDraftCardId(""); setAskCardId({ mode: "new" }); }}>+ Nouvelle carte</button>
        </div>
      </div>
      {notice && <div className={`${styles.notice} ${styles[notice.kind]}`}>{notice.text}</div>}
      <PowerArtPackPanel />
      {!seeded && (
        <AdminPanel title="Première mise en route">
          <p className={styles.hint}>Les 21 cartes du jeu sont encore dans le code. Copie-les en base pour pouvoir les modifier ici (rien n’est écrasé, le jeu continue de fonctionner pendant l’opération).</p>
          <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={busy} onClick={() => void act(async () => {
            const result = await adminApi.seedPowerCards();
            return `${result.created} cartes migrées ; catalogue publié (${result.published} cartes).`;
          })}>Migrer les 21 cartes en base</button>
        </AdminPanel>
      )}
      <AdminPanel title={`Catalogue des cartes de pouvoir (${visible.length})`}>
        <div className={styles.filters}>
          {[["all", "Toutes"], ...POWER_CATEGORIES.map((category) => [category, CATEGORY_LABELS[category]]), ["draft", "Brouillons"], ["archived", "Archivées"], ["disabled", "Coupées"]].map(([key, label]) => (
            <button key={key} type="button" className={styles.chip} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>
          ))}
        </div>
        {rows === null ? <p className={styles.empty}>Chargement…</p> : visible.length === 0 ? <p className={styles.empty}>Aucune carte.</p> : (
          <div className={styles.library} style={{ gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", marginTop: 0 }}>
            {visible.map((row) => (
              <div key={row.id} style={{ display: "grid", gap: 6, padding: 8, borderRadius: 12, background: "#21180f", border: "1px solid #3a2b1b" }}>
                {row.def && <PowerCardView card={row.def} compact />}
                <div className={styles.row} style={{ gap: 4 }}>
                  {!row.published && <span className={`${styles.status} ${styles.status_draft}`}>Jamais publiée</span>}
                  {row.hasDraft && row.published && <span className={`${styles.status} ${styles.status_scheduled}`}>Brouillon</span>}
                  {row.def?.archived && <span className={`${styles.status} ${styles.status_ended}`}>Archivée</span>}
                  {row.def?.disabled && <span className={`${styles.status} ${styles.status_archived}`}>Coupée</span>}
                  {row.dev && <span className={`${styles.status} ${styles.status_draft}`}>Test</span>}
                  {row.issues.length > 0 && <span className={`${styles.status} ${styles.status_archived}`}>{row.issues.length} erreur(s)</span>}
                </div>
                <span className={styles.hint}><code>{row.id}</code>{row.revision ? ` · rév. ${row.revision}` : ""}</span>
                <div className={styles.row} style={{ gap: 4 }}>
                  <button type="button" className={`${styles.btn} ${styles.small} ${styles.primary}`} disabled={busy} onClick={() => void open(row.id)}>Modifier</button>
                  <button type="button" className={`${styles.btn} ${styles.small}`} data-testid={`ask-card-${row.id}`} title="Demander à l'assistant IA sur cette carte"
                    onClick={() => { setAssistantCard({ id: row.id, label: row.def?.name }); setAssistantOpen(true); }}>✦</button>
                  <button type="button" className={`${styles.btn} ${styles.small}`} disabled={busy} onClick={() => { setDraftCardId(`${row.id}_copie`); setAskCardId({ mode: "duplicate", from: row.id, fromName: row.def?.name }); }}>Dupliquer</button>
                  {row.published && (
                    <>
                      <button type="button" className={`${styles.btn} ${styles.small}`} disabled={busy} onClick={() => void act(async () => {
                        await adminApi.setPowerCardStatus(row.id, { archived: !row.def?.archived });
                        return row.def?.archived ? "Carte remise en boutique et dans les livres." : "Carte archivée : retirée de la boutique et des livres, toujours jouable par ses possesseurs.";
                      })}>{row.def?.archived ? "Désarchiver" : "Archiver"}</button>
                      <button type="button" className={`${styles.btn} ${styles.small} ${styles.danger}`} disabled={busy} onClick={() => {
                        if (row.def?.disabled || window.confirm(`Couper « ${row.def?.name} » pour TOUS les joueurs, immédiatement ?`)) void act(async () => {
                          await adminApi.setPowerCardStatus(row.id, { disabled: !row.def?.disabled });
                          return row.def?.disabled ? "Carte réactivée." : "Carte coupée : son activation est refusée pour tous.";
                        });
                      }}>{row.def?.disabled ? "Réactiver" : "Couper"}</button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </AdminPanel>

      <AdminModal
        open={Boolean(askCardId)}
        onClose={() => setAskCardId(null)}
        size="md"
        title={askCardId?.mode === "duplicate" ? `Dupliquer « ${askCardId.fromName ?? askCardId.from} »` : "Nouvelle carte de pouvoir"}
        footer={
          <>
            <button type="button" className={styles.btn} onClick={() => setAskCardId(null)}>Annuler</button>
            <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={!cleanDraftCardId || Boolean(cardIdError)} onClick={confirmCardId}>Continuer</button>
          </>
        }
      >
        <form onSubmit={(e) => { e.preventDefault(); confirmCardId(); }}>
          <label className={`${styles.field} ${cardIdError ? styles.invalid : ""}`}>
            <span>Identifiant (définitif)</span>
            <input autoFocus value={draftCardId} placeholder="ex. vent_du_mboa" onChange={(e) => setDraftCardId(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"))} />
            {cardIdError ? <span className={styles.fieldError}>{cardIdError}</span> : <span className={styles.hint}>3 à 64 caractères (a-z, 0-9, _). Non modifiable ensuite.</span>}
          </label>
        </form>
      </AdminModal>

      <AdminModal
        open={Boolean(editing)}
        onClose={() => { setEditing(null); void load(); }}
        size="full"
        title={editing ? (editing.isNew ? `Nouvelle carte — ${editing.card.def.id}` : `Modifier « ${editing.card.def.name} »`) : ""}
        subtitle={editing ? `Identifiant : ${editing.card.def.id}${editing.published ? ` · en ligne rév. ${editing.revision}` : " · jamais publiée"}` : undefined}
      >
        {editing && (
          <PowerCardEditor
            key={editing.card.def.id + (editing.isNew ? ":new" : "")}
            initial={editing.card}
            isNew={editing.isNew}
            published={editing.published}
            revision={editing.revision}
            onClose={() => { setEditing(null); void load(); }}
            onPublished={(revision) => setEditing((current) => (current ? { ...current, isNew: false, published: true, revision } : current))}
            onStatus={(published, revision) => setEditing((current) => (current ? { ...current, published, revision } : current))}
            assistantOpen={assistantOpen}
            onAssistant={setAssistantOpen}
            onOpenDraft={(draft) => (draft.kind === "power_card" && draft.id !== editing.card.def.id ? void open(draft.id) : openDraft(draft))}
            onOpenSection={onOpenSection}
          />
        )}
      </AdminModal>

      {!editing && assistantOpen && (
        <AssistantDrawer
          context={assistantCard ? { kind: "power_card", id: assistantCard.id, ...(assistantCard.label ? { label: assistantCard.label } : {}) } : { kind: "power_catalog" }}
          onChanged={assistantChanged}
          onOpenDraft={openDraft}
          onOpenSection={onOpenSection}
          onClose={() => setAssistantOpen(false)}
        />
      )}
    </div>
  );
}

export function PowerCardEditor({ initial, isNew, published, revision, onClose, onPublished, onStatus, assistantOpen = false, onAssistant, onOpenDraft, onOpenSection }: {
  initial: Card; isNew: boolean; published: boolean; revision: number; onClose: () => void; onPublished: (revision: number) => void;
  /** Statut relu après une action de l'assistant (brouillon, publication confirmée). */
  onStatus?(published: boolean, revision: number): void;
  assistantOpen?: boolean;
  onAssistant?(open: boolean): void;
  onOpenDraft?(draft: DraftRef): void;
  onOpenSection?(section: ChangelogAdminSection): void;
}) {
  const [card, setCard] = useState<Card>(initial);
  const [saved, setSaved] = useState(() => (isNew ? "" : JSON.stringify(initial)));
  const [tab, setTab] = useState<Tab>("identity");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [serverIssues, setServerIssues] = useState<Array<{ path: string; message: string }>>([]);
  /** Version écrite par l'assistant pendant que l'admin avait des modifications non enregistrées. */
  const [assistantVersion, setAssistantVersion] = useState<Card | null>(null);
  const issues = useMemo(() => validatePowerCard(card), [card]);
  const dirty = JSON.stringify(card) !== saved;
  const errorFor = useCallback((path: string) => issues.find((issue) => issue.path === path)?.message, [issues]);
  const issueCount = useCallback((prefix: string) => issues.filter((issue) => issue.path === prefix || issue.path.startsWith(`${prefix}.`)).length, [issues]);
  const tabCount = (key: Tab) => {
    const prefixes = TABS.find((entry) => entry.key === key)?.prefixes ?? [];
    if (key === "sandbox") return 0;
    if (key === "animation") return issues.filter((issue) => /^script\.steps\.\d+\.(anim|choreo)/.test(issue.path)).length;
    return issues.filter((issue) => prefixes.some((prefix) => issue.path === prefix || issue.path.startsWith(`${prefix}.`))
      && !(key === "effect" && /^script\.steps\.\d+\.(anim|choreo)/.test(issue.path))).length;
  };
  const def = card.def;
  const patchDef = (next: Partial<PowerCardDef>) => setCard((current) => ({ ...current, def: { ...current.def, ...next } }));
  const setScript = (script: PowerScript) => setCard((current) => ({ ...current, script }));

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setNotice(null);
    setServerIssues([]);
    try { setNotice({ kind: "ok", text: await action() }); } catch (cause) { setServerIssues(issuesFromError(cause)); setNotice({ kind: "error", text: adminErrorText(cause) }); } finally { setBusy(false); }
  };
  const save = () => run(async () => {
    const result = await adminApi.savePowerCardDraft(card);
    setSaved(JSON.stringify(card));
    return result.issues.length ? `Brouillon enregistré — ${result.issues.length} point(s) à corriger avant publication.` : "Brouillon enregistré — prêt à publier.";
  });
  const publish = () => run(async () => {
    if (dirty) { await adminApi.savePowerCardDraft(card); setSaved(JSON.stringify(card)); }
    const result = await adminApi.publishPowerCard(def.id);
    onPublished(result.revision);
    return `Révision ${result.revision} publiée : les nouvelles parties l'utilisent (les parties en cours gardent leur version).`;
  });

  /** Mise en scène écrite dans le code (script + textes d'activation), quand elle diffère de l'écran :
   *  prototypes à essayer dans le bac à sable avant publication. Prix, rareté, visuel… restent ceux de l'admin. */
  const codeModule = (CODE_POWER_MODULES as Partial<Record<string, PowerModule>>)[def.id];
  const codePresentation = codeModule ? {
    activationTitle: codeModule.def.activationTitle,
    activationText: codeModule.def.activationText,
    activationTextOthers: codeModule.def.activationTextOthers,
  } : null;
  const codeVersion = codeModule && codePresentation && (stableJson(codeModule.script) !== stableJson(card.script)
    || (Object.keys(codePresentation) as (keyof typeof codePresentation)[]).some((key) => codePresentation[key] !== def[key]))
    ? { script: codeModule.script, presentation: codePresentation } : null;
  const loadVersion = (next: Card) => {
    setCard(next);
    setSaved(JSON.stringify(next));
    setAssistantVersion(null);
  };
  /** L'assistant a écrit le brouillon de cette carte ou l'a fait publier : on relit la carte. */
  const assistantChanged = async (changes: AssistantChange[]) => {
    if (!changes.some((change) => change.kind === "power_card" && change.id === def.id)) return;
    try {
      const detail = await adminApi.powerCard(def.id);
      onStatus?.(detail.published, detail.revision);
      if (!detail.working) return;
      const next: Card = { def: detail.working.def, script: detail.working.script, dev: detail.working.dev };
      if (dirty) { setAssistantVersion(next); return; }
      loadVersion(next);
      setNotice({ kind: "ok", text: "L'assistant a modifié cette carte : sa version est chargée (essaie-la dans le bac à sable)." });
    } catch (cause) {
      setNotice({ kind: "error", text: adminErrorText(cause) });
    }
  };

  const numberField = (label: string, key: "costCauris" | "costNkap") => (
    <label className={`${styles.field} ${errorFor(`def.${key}`) ? styles.invalid : ""}`}>
      <span>{label}</span>
      <input type="number" min={0} value={def[key]} onChange={(e) => patchDef({ [key]: Math.max(0, Math.round(Number(e.target.value) || 0)) } as Partial<PowerCardDef>)} />
      {errorFor(`def.${key}`) && <span className={styles.fieldError}>{errorFor(`def.${key}`)}</span>}
    </label>
  );
  const text = (label: string, key: "name" | "activationTitle" | "activationText" | "description", max: number, area = false) => (
    <label className={`${styles.field} ${area ? styles.full : ""} ${errorFor(`def.${key}`) ? styles.invalid : ""}`}>
      <span>{label} ({def[key].length}/{max})</span>
      {area ? <textarea value={def[key]} maxLength={max} onChange={(e) => patchDef({ [key]: e.target.value } as Partial<PowerCardDef>)} />
        : <input value={def[key]} maxLength={max} onChange={(e) => patchDef({ [key]: e.target.value } as Partial<PowerCardDef>)} />}
      {errorFor(`def.${key}`) && <span className={styles.fieldError}>{errorFor(`def.${key}`)}</span>}
    </label>
  );

  return (
    <div className={assistantOpen ? styles.withAssistantFluid : undefined}>
      <div className={styles.editorHead}>
        <button type="button" className={styles.btn} onClick={() => { if (!dirty || window.confirm("Quitter sans enregistrer ?")) onClose(); }}>← Cartes</button>
        <h1>{def.name}</h1>
        <span className={styles.hint}><code>{def.id}</code>{published ? ` · en ligne rév. ${revision}` : " · jamais publiée"}</span>
        <span className={styles.spacer} />
        {dirty && <span className={styles.hint}>Modifications non enregistrées</span>}
        {codeVersion && <button type="button" className={styles.btn} data-testid="load-code-version" title="Charge l'effet, l'animation et les textes d'activation écrits dans le code (config/powers), sans rien enregistrer : à essayer dans le bac à sable. Prix, rareté et visuel ne changent pas." onClick={() => { if (!dirty || window.confirm("Remplacer tes modifications non enregistrées par la version du code ?")) setCard({ ...card, def: { ...def, ...codeVersion.presentation }, script: codeVersion.script }); }}>Version du code</button>}
        <button type="button" className={styles.btn} disabled={busy || !dirty} onClick={() => void save()}>Enregistrer le brouillon</button>
        <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={busy || issues.length > 0} title={issues.length ? "Corrige les erreurs d'abord" : undefined} onClick={() => void publish()}>Publier</button>
        {onAssistant && !assistantOpen && <AssistantButton label="✦ Demander à l'assistant" title="Expliquer, vérifier ou modifier cette carte avec l'assistant IA" onClick={() => onAssistant(true)} />}
      </div>
      {notice && <div className={`${styles.notice} ${styles[notice.kind]}`}>{notice.text}</div>}
      {assistantVersion && (
        <div className={`${styles.notice} ${styles.ok}`} data-testid="assistant-version">
          L&apos;assistant a enregistré un brouillon de cette carte pendant que tu la modifiais.
          <div className={styles.row} style={{ marginTop: 6, gap: 6 }}>
            <button type="button" className={`${styles.btn} ${styles.small} ${styles.primary}`} onClick={() => loadVersion(assistantVersion)}>Charger sa version</button>
            <button type="button" className={`${styles.btn} ${styles.small}`} onClick={() => setAssistantVersion(null)}>Garder la mienne</button>
            <span className={styles.hint}>Charger sa version remplace tes modifications non enregistrées.</span>
          </div>
        </div>
      )}
      {serverIssues.length > 0 && <div className={`${styles.notice} ${styles.error}`}><ul className={styles.issues}>{serverIssues.map((issue) => <li key={issue.path + issue.message}><code>{issue.path}</code> — {issue.message}</li>)}</ul></div>}

      <div className={styles.previewWrap}>
        <div style={{ flex: "1 1 520px", minWidth: 0 }}>
          <div className={styles.tabs} role="tablist">
            {TABS.map((entry) => {
              const count = tabCount(entry.key);
              return <button key={entry.key} type="button" role="tab" aria-selected={tab === entry.key} className={styles.tab} onClick={() => setTab(entry.key)}>{entry.label}{count > 0 && <span className={styles.badge}>{count}</span>}</button>;
            })}
          </div>

          {tab === "identity" && (
            <AdminPanel title="Identité, visuel & son">
              <div className={styles.grid2}>
                {text("Nom", "name", 40)}
                <label className={styles.field}><span>Catégorie</span><select value={def.category} onChange={(e) => patchDef({ category: e.target.value as PowerCardDef["category"] })}>{POWER_CATEGORIES.map((key) => <option key={key} value={key}>{CATEGORY_LABELS[key]}</option>)}</select></label>
                <label className={styles.field}><span>Rareté</span><select value={def.rarity} onChange={(e) => patchDef({ rarity: e.target.value as PowerCardDef["rarity"] })}>{POWER_RARITIES.map((key) => <option key={key} value={key}>{RARITY_LABELS[key]}</option>)}</select></label>
                <label className={styles.field}><span>Teinte</span><select value={def.tone} onChange={(e) => patchDef({ tone: e.target.value as PowerCardDef["tone"] })}>{POWER_TONES.map((key) => <option key={key} value={key}>{TONE_LABELS[key]}</option>)}</select></label>
                <label className={styles.field}><span>Icône</span><select value={def.icon} onChange={(e) => patchDef({ icon: e.target.value })}>{[...new Set([def.icon, ...NJAMBO_ICON_NAMES])].map((key) => <option key={key} value={key}>{key}</option>)}</select></label>
                <label className={`${styles.field} ${errorFor("def.border") ? styles.invalid : ""}`}>
                  <span>Bordure de la carte</span>
                  <select
                    value={def.border ?? ""}
                    onChange={(e) => patchDef({ border: (e.target.value || undefined) as PowerBorderId | undefined })}
                  >
                    <option value="">Bordure globale (réglage général)</option>
                    {POWER_BORDERS.map((item) => (
                      <option key={item.id} value={item.id}>{item.name} ({item.badge})</option>
                    ))}
                  </select>
                  {errorFor("def.border") && <span className={styles.fieldError}>{errorFor("def.border")}</span>}
                </label>
                <label className={`${styles.field} ${errorFor("def.borderParticles") ? styles.invalid : ""}`}>
                  <span>Particules de la carte</span>
                  <select
                    value={def.borderParticles ?? ""}
                    onChange={(e) => patchDef({ borderParticles: (e.target.value || undefined) as PowerBorderParticlesMode | undefined })}
                  >
                    <option value="">Réglage global</option>
                    {POWER_BORDER_PARTICLE_MODES.map((mode) => (
                      <option key={mode} value={mode}>{POWER_BORDER_PARTICLE_LABELS[mode]}</option>
                    ))}
                  </select>
                  {errorFor("def.borderParticles") && <span className={styles.fieldError}>{errorFor("def.borderParticles")}</span>}
                </label>
                <label className={styles.field}><span>Affichage de la cible (boutique)</span><select value={def.targetMode} onChange={(e) => patchDef({ targetMode: e.target.value as PowerCardDef["targetMode"] })}>{POWER_TARGET_MODES.map((key) => <option key={key} value={key}>{TARGET_MODE_LABELS[key]}</option>)}</select></label>
                {text("Titre d'activation (en grand)", "activationTitle", 24)}
                {text("Texte d'activation", "activationText", 80)}
                <label className={`${styles.field} ${errorFor("def.activationTextOthers") ? styles.invalid : ""}`}>
                  <span>Texte vu par les autres joueurs ({(def.activationTextOthers ?? "").length}/80)</span>
                  <input value={def.activationTextOthers ?? ""} maxLength={80} placeholder="Vide : même texte pour tous" onChange={(e) => patchDef({ activationTextOthers: e.target.value || undefined })} />
                  <small className={styles.hint}>{"{activator}"} = nom du joueur qui lance la carte.</small>
                  {errorFor("def.activationTextOthers") && <span className={styles.fieldError}>{errorFor("def.activationTextOthers")}</span>}
                </label>
                {text("Description", "description", 200, true)}
              </div>
              <h3>Visuel</h3>
              <ImageField kind="power" label="Illustration de la carte (portrait)" value={def.art} error={errorFor("def.art")} onChange={(art) => patchDef({ art: art ?? "" })} />
              <h3>Son d’activation</h3>
              <SoundField label="Joué chez tous les joueurs quand la carte est activée" value={def.sound?.ref} volume={def.sound?.volume ?? 1} error={errorFor("def.sound.ref") ?? errorFor("def.sound.volume")}
                onChange={(ref) => patchDef({ sound: ref ? { ref, ...(def.sound?.volume !== undefined ? { volume: def.sound.volume } : {}) } : undefined })}
                onVolume={(volume) => def.sound && patchDef({ sound: { ...def.sound, volume } })} />
              <h3>Éléments touchés (filtres et repères)</h3>
              <div className={styles.row}>
                {POWER_ANIM_TAGS.map((tag) => (
                  <label key={tag} className={styles.check}><input type="checkbox" checked={def.animTags.includes(tag)} onChange={(e) => patchDef({ animTags: e.target.checked ? [...def.animTags, tag] : def.animTags.filter((item) => item !== tag) })} />{ANIM_TAG_LABELS[tag]}</label>
                ))}
              </div>
            </AdminPanel>
          )}
          {tab === "target" && <AdminPanel title="Cible & conditions"><TargetEditor script={card.script} onChange={setScript} errorFor={errorFor} /></AdminPanel>}
          {tab === "effect" && <AdminPanel title="Étapes d’effet" subtitle="Chaque étape s’exécute dans l’ordre. Les briques modifient réellement la partie (côté serveur)."><StepsEditor mode="effect" script={card.script} onChange={setScript} errorFor={errorFor} issueCount={issueCount} /></AdminPanel>}
          {tab === "animation" && <AnimV2Choice card={card} error={errorFor("def.animV2")} onChange={(animV2) => patchDef({ animV2 })} />}
          {tab === "animation" && <AdminPanel title="Chorégraphie & étapes d’animation" subtitle="Mise en scène de chaque étape, rejouée chez tous les joueurs. Pour aller plus loin, ajoute une chorégraphie spatiale à l’étape (repères, trajectoires, effets par élément)."><StepsEditor mode="animation" script={card.script} onChange={setScript} errorFor={errorFor} issueCount={issueCount} tone={def.tone} /></AdminPanel>}
          {tab === "economy" && (
            <AdminPanel title="Économie & diffusion">
              <div className={styles.grid2}>
                {numberField("Prix en Koris", "costCauris")}
                {numberField("Prix en Nkap", "costNkap")}
                <label className={styles.field}><span>Palier de livre</span><select value={def.boosterTier ?? ""} onChange={(e) => patchDef({ boosterTier: (e.target.value || undefined) as PowerCardDef["boosterTier"] })}><option value="">Selon la rareté</option>{POWER_BOOSTER_TIERS.map((key) => <option key={key} value={key}>{BOOSTER_TIER_LABELS[key]}</option>)}</select></label>
              </div>
              <div className={styles.row} style={{ marginTop: 10 }}>
                <label className={styles.check}><input type="checkbox" checked={def.inShop !== false} onChange={(e) => patchDef({ inShop: e.target.checked ? undefined : false })} />Vendue en boutique</label>
                <label className={styles.check}><input type="checkbox" checked={def.inBoosters !== false} onChange={(e) => patchDef({ inBoosters: e.target.checked ? undefined : false })} />Peut tomber dans les livres</label>
                <label className={styles.check}><input type="checkbox" checked={Boolean(card.dev)} onChange={(e) => setCard((current) => ({ ...current, dev: e.target.checked || undefined }))} />Carte de test (jamais proposée aux joueurs)</label>
              </div>
            </AdminPanel>
          )}

          {tab === "sandbox" && <PowerSandbox card={card} hasIssues={issues.length > 0} />}

          {issues.length > 0 && (
            <AdminPanel title={`À corriger avant publication (${issues.length})`}>
              <ul className={styles.issues}>{issues.map((issue) => <li key={issue.path + issue.message}><code>{issue.path}</code> — {issue.message}</li>)}</ul>
            </AdminPanel>
          )}
        </div>
        <aside style={{ flex: "0 0 220px", position: "sticky", top: 16 }}>
          <span className={styles.hint}>Aperçu</span>
          <div style={{ marginTop: 6 }}><PowerCardView card={def} /></div>
        </aside>
      </div>

      {assistantOpen && onAssistant && (
        <AssistantDrawer
          context={{ kind: "power_card", id: def.id, label: def.name }}
          working={dirty || isNew ? card : null}
          onChanged={(changes) => void assistantChanged(changes)}
          onOpenDraft={(draft) => {
            if (draft.kind === "power_card" && draft.id === def.id) void assistantChanged([draft]);
            else if (!dirty || window.confirm("Quitter cette carte sans enregistrer tes modifications ?")) onOpenDraft?.(draft);
          }}
          onOpenSection={onOpenSection}
          onClose={() => onAssistant(false)}
        />
      )}
    </div>
  );
}
