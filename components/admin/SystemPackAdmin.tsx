"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState, type FormEvent } from "react";
import { assetPacksForScope, assetPackUrl, type AssetPackId } from "@/domain/assetPacks";
import { getImportedSystemPacks, SYSTEM_ASSETS, SYSTEM_ASSET_GROUPS, SYSTEM_PACK_LIMITS, systemAssetPath, type SystemAssetKey, type ImportedSystemPack, type SystemPackDetails } from "@/domain/systemAssetPacks";
import { useAssetPackSync } from "@/hooks/useAssetPackSync";
import { setAssetPacks, setSystemPacks } from "@/lib/assetPack";
import { generateSecureId } from "@/lib/cryptoUtils";
import { readSystemPackArchive, SYSTEM_PACK_ARCHIVE_LIMIT, type SystemPackImage } from "@/lib/systemPackArchive";
import { adminApi, adminErrorText, uploadSystemPackArchive, uploadSystemPackAsset } from "./adminApi";
import { adminHref, systemPackHref } from "./adminRoutes";
import { AdminModal, AdminPanel } from "./adminUi";
import { exportSystemPack, optimizeSystemPackImage, systemPackZip } from "./systemPackImages";
import styles from "./AdminConsole.module.css";
import packStyles from "./PowerPackAdmin.module.css";

type Pack = ReturnType<typeof assetPacksForScope>[number];
type Notice = { text: string; error?: boolean };
const EMPTY: SystemPackDetails = { name: "", description: "" };
const PREVIEWS: SystemAssetKey[] = ["economy/nkap", "books/book-rare", "tickets/ticket-or"];

function updatePack(pack: ImportedSystemPack) {
  const packs = getImportedSystemPacks();
  const current = packs.find(({ id }) => id === pack.id);
  if (current && current.updatedAt > pack.updatedAt) return;
  setSystemPacks(current ? packs.map((item) => item.id === pack.id ? pack : item) : [...packs, pack]);
}

function PackNotice({ notice, busy }: { notice: Notice | null; busy: string }) {
  return <>
    {notice && <div role={notice.error ? "alert" : "status"} className={`${styles.notice} ${notice.error ? styles.error : styles.ok}`}>{notice.text}</div>}
    {busy && <p role="status" className={styles.hint}>{busy}</p>}
  </>;
}

function PackFields({ details, onChange }: { details: SystemPackDetails; onChange: (value: SystemPackDetails) => void }) {
  return <div className={styles.grid2}>
    <label className={styles.field}><span>Nom du pack</span><input required minLength={2} maxLength={SYSTEM_PACK_LIMITS.name} value={details.name} onChange={(event) => onChange({ ...details, name: event.target.value })} /></label>
    <label className={styles.field}><span>Description</span><input maxLength={SYSTEM_PACK_LIMITS.description} value={details.description} onChange={(event) => onChange({ ...details, description: event.target.value })} /></label>
  </div>;
}

function Thumb({ pack, asset }: { pack: AssetPackId; asset: SystemAssetKey }) {
  return <div className={packStyles.thumb}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={assetPackUrl(systemAssetPath(asset, 128), pack)} alt="" loading="lazy" decoding="async" />
  </div>;
}

function PackList({ active, unavailable }: { active: AssetPackId; unavailable: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const attempt = useRef<{ signature: string; key: string; zip: Blob } | null>(null);
  const [details, setDetails] = useState<SystemPackDetails | null>(null);
  const [archive, setArchive] = useState<{ fileName: string; images: SystemPackImage[] } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState("");
  const imported = getImportedSystemPacks();
  const full = imported.length >= SYSTEM_PACK_LIMITS.packs;

  async function readArchive(file: File) {
    setBusy("Lecture du ZIP…");
    setNotice(null);
    setDetails(null);
    setArchive(null);
    attempt.current = null;
    try {
      if (file.size > SYSTEM_PACK_ARCHIVE_LIMIT) throw new Error("Le ZIP dépasse la taille maximale autorisée.");
      const parsed = await readSystemPackArchive(new Uint8Array(await file.arrayBuffer()));
      setDetails(parsed.details ?? { ...EMPTY, name: file.name.replace(/\.zip$/i, "").slice(0, SYSTEM_PACK_LIMITS.name) });
      setArchive({ fileName: file.name, images: parsed.images });
    } catch (error) {
      setNotice({ text: adminErrorText(error), error: true });
    } finally {
      setBusy("");
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!details || busy || full) return;
    setBusy(archive ? "Préparation du pack…" : "Création du pack…");
    setNotice(null);
    const value = { name: details.name.trim(), description: details.description.trim() };
    try {
      if (value.name.length < 2) throw new Error("Le nom du pack doit contenir au moins deux caractères.");
      if (archive) {
        const signature = JSON.stringify(value);
        if (attempt.current?.signature !== signature) {
          const images: SystemPackImage[] = [];
          for (const { key, data } of archive.images) {
            setBusy(`Optimisation des images ${images.length + 1}/${archive.images.length}…`);
            const webp = new TextDecoder().decode(data.subarray(8, 12)) === "WEBP";
            try {
              const image = await optimizeSystemPackImage(new Blob([Uint8Array.from(data)], { type: webp ? "image/webp" : "" }));
              images.push({ key, data: new Uint8Array(await image.arrayBuffer()) });
            } catch (error) {
              throw new Error(`${key} – ${adminErrorText(error)}`);
            }
          }
          attempt.current = { signature, key: generateSecureId(), zip: systemPackZip(value, images) };
        }
        setBusy("Import du pack…");
      }
      const request = archive ? attempt.current : null;
      const { pack } = request ? await uploadSystemPackArchive(request.zip, request.key) : await adminApi.saveSystemPack(value);
      updatePack(pack);
      router.push(systemPackHref(pack.id));
    } catch (error) {
      setNotice({ text: adminErrorText(error), error: true });
    } finally {
      setBusy("");
    }
  }

  return <>
    <div className={styles.pageHead}><div><h1>Packs d’assets système</h1><p>Monnaies, énergie, tickets, livres, rangs et illustrations de la boutique.</p></div></div>
    <PackNotice notice={notice ?? (unavailable ? { error: true, text: "Impossible de charger les packs système importés." } : null)} busy={busy} />
    <AdminPanel title="Importer ou créer un pack">
      <div className={styles.row}>
        <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={Boolean(busy) || full} onClick={() => input.current?.click()}>Importer un ZIP</button>
        <button type="button" className={styles.btn} disabled={Boolean(busy) || full} onClick={() => { setDetails(EMPTY); setArchive(null); setNotice(null); }}>Créer un pack</button>
        <input ref={input} type="file" accept=".zip,application/zip" hidden onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void readArchive(file);
        }} />
      </div>
      <p className={styles.hint}>Choisissez un ZIP exporté par Njambo ou un ZIP d’images PNG, JPEG ou WebP portant le nom des assets, par exemple <code>economy/nkap.webp</code>.</p>
      {full && <p className={styles.hint}>La limite de {SYSTEM_PACK_LIMITS.packs} packs importés est atteinte.</p>}
    </AdminPanel>

    <AdminModal
      open={Boolean(details)}
      onClose={() => { setDetails(null); setArchive(null); }}
      preventClose={Boolean(busy)}
      size="md"
      title={archive ? "Importer le pack système depuis un ZIP" : "Créer un pack d’assets système"}
      subtitle={archive ? `${archive.fileName} · ${archive.images.length} image(s)` : undefined}
    >
      {details && <form className={packStyles.form} style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }} onSubmit={(event) => void save(event)}>
        <PackFields details={details} onChange={setDetails} />
        <div className={styles.row} style={{ justifyContent: "flex-end" }}>
          <button type="button" className={styles.btn} disabled={Boolean(busy)} onClick={() => { setDetails(null); setArchive(null); }}>Annuler</button>
          <button type="submit" className={`${styles.btn} ${styles.primary}`} disabled={Boolean(busy) || full}>{archive ? "Importer le pack" : "Enregistrer le pack"}</button>
        </div>
      </form>}
    </AdminModal>

    <AdminPanel title="Packs disponibles">
      <div className={packStyles.packGrid}>
        {assetPacksForScope("system").map((pack) => {
          const custom = imported.find(({ id }) => id === pack.id);
          const count = custom ? Object.keys(custom.assets).length : SYSTEM_ASSETS.length;
          return <article key={pack.id} className={packStyles.packTile} data-active={active === pack.id}>
            <div className={packStyles.previewStrip}>{PREVIEWS.map((asset) => <Thumb key={asset} pack={pack.id} asset={asset} />)}</div>
            <div><strong>{pack.name}</strong>{pack.id === active && <span className={packStyles.active}> Actif</span>}</div>
            <span className={styles.hint}>{count}/{SYSTEM_ASSETS.length} assets</span>
            <Link className={styles.btn} href={systemPackHref(pack.id)} aria-label={`Ouvrir le pack ${pack.name}`}>Ouvrir le pack</Link>
          </article>;
        })}
      </div>
    </AdminPanel>
  </>;
}

function PackDetail({ pack, imported, active, asset }: { pack: Pack; imported?: ImportedSystemPack; active: boolean; asset?: SystemAssetKey }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const copyAttempt = useRef<{ key: string; zip: Blob } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState<SystemPackDetails | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const selected = SYSTEM_ASSETS.find(({ key }) => key === asset);
  const canCopy = getImportedSystemPacks().length < SYSTEM_PACK_LIMITS.packs;

  async function run(label: string, action: () => Promise<void>) {
    if (busy) return;
    setNotice(null);
    setBusy(label);
    try { await action(); } catch (error) { setNotice({ text: adminErrorText(error), error: true }); } finally { setBusy(""); }
  }

  function duplicate() {
    return run("Création de la copie…", async () => {
      const name = `${pack.name.slice(0, SYSTEM_PACK_LIMITS.name - 8)} (copie)`;
      copyAttempt.current ??= { key: generateSecureId(), zip: await exportSystemPack(pack, undefined, name) };
      const { pack: copy } = await uploadSystemPackArchive(copyAttempt.current.zip, copyAttempt.current.key);
      updatePack(copy);
      router.push(systemPackHref(copy.id, asset));
    });
  }

  function download(blob: Blob) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `njambo-${pack.id}.zip`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice({ text: `ZIP exporté (${Math.ceil(blob.size / 1000)} Ko).` });
  }

  if (selected) return <>
    <Link className={packStyles.back} href={systemPackHref(pack.id)}>← {pack.name}</Link>
    <div className={styles.pageHead}><div><h1>{selected.label}</h1><p>{SYSTEM_ASSET_GROUPS[selected.group].label}</p></div></div>
    <PackNotice notice={notice} busy={busy} />
    <AdminPanel title="Image de l’asset">
      <div className={packStyles.editor}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={packStyles.art} src={assetPackUrl(systemAssetPath(selected.key), pack.id)} alt={selected.label} />
        <div>
          <p className={styles.hint}>Fichier du pack <code>{selected.key}.webp</code></p>
          {imported ? <>
            {!imported.assets[selected.key] && <p className={styles.hint}>Le jeu affiche l’image classique pour cet asset.</p>}
            <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={Boolean(busy)} onClick={() => input.current?.click()}>{imported.assets[selected.key] ? "Remplacer l’image" : "Ajouter une image"}</button>
            <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void run("Enregistrement…", async () => {
                const image = await optimizeSystemPackImage(file);
                const { pack: saved } = await uploadSystemPackAsset(imported.id, selected.key, image);
                updatePack(saved);
                setNotice({ text: "Image enregistrée." });
              });
            }} />
            <p className={styles.hint}>Formats acceptés PNG, JPEG et WebP. La transparence des images est conservée.</p>
          </> : <button type="button" className={styles.btn} disabled={!canCopy || Boolean(busy)} onClick={() => void duplicate()}>Dupliquer pour modifier</button>}
        </div>
      </div>
    </AdminPanel>
  </>;

  return <>
    <Link className={packStyles.back} href={adminHref("systemPacks")}>← Tous les packs</Link>
    <div className={styles.pageHead}><div><h1>{pack.name}</h1>{pack.description && <p>{pack.description}</p>}</div></div>
    <PackNotice notice={notice} busy={busy} />
    <AdminPanel title="Actions du pack">
      <div className={styles.row}>
        <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={active || Boolean(busy)} onClick={() => void run("Activation…", async () => {
          await adminApi.saveAssetPack(pack.id, "system");
          setAssetPacks({ system: pack.id });
          setNotice({ text: "Pack système activé pour tous les joueurs." });
        })}>{active ? "Pack actif" : "Activer le pack"}</button>
        <button type="button" className={styles.btn} disabled={Boolean(busy)} onClick={() => void run("Préparation du ZIP…", async () => download(await exportSystemPack(pack, imported)))}>Exporter le ZIP</button>
        {imported ? <>
          <button type="button" className={styles.btn} disabled={Boolean(busy)} onClick={() => setEditing({ name: pack.name, description: pack.description })}>Modifier le pack</button>
          <button type="button" className={`${styles.btn} ${styles.danger}`} disabled={active || Boolean(busy)} onClick={() => setConfirmDelete(true)}>Supprimer</button>
        </> : <button type="button" className={styles.btn} disabled={!canCopy || Boolean(busy)} onClick={() => void duplicate()}>Dupliquer pour modifier</button>}
      </div>
    </AdminPanel>

    <AdminModal
      open={Boolean(editing && imported)}
      onClose={() => setEditing(null)}
      preventClose={Boolean(busy)}
      size="md"
      title={`Modifier le pack « ${pack.name} »`}
    >
      {editing && imported && <form className={packStyles.form} style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }} onSubmit={(event) => {
        event.preventDefault();
        void run("Enregistrement…", async () => {
          const { pack: saved } = await adminApi.saveSystemPack({ id: imported.id, ...editing });
          updatePack(saved);
          setEditing(null);
          setNotice({ text: "Pack mis à jour." });
        });
      }}>
        <PackFields details={editing} onChange={setEditing} />
        <div className={styles.row} style={{ justifyContent: "flex-end" }}>
          <button type="button" className={styles.btn} onClick={() => setEditing(null)}>Annuler</button>
          <button type="submit" className={`${styles.btn} ${styles.primary}`} disabled={Boolean(busy)}>Enregistrer</button>
        </div>
      </form>}
    </AdminModal>

    <AdminModal
      open={Boolean(confirmDelete && imported)}
      onClose={() => setConfirmDelete(false)}
      preventClose={Boolean(busy)}
      size="md"
      title={`Supprimer le pack « ${pack.name} » ?`}
      footer={
        imported ? (
          <>
            <button type="button" className={styles.btn} onClick={() => setConfirmDelete(false)}>Annuler</button>
            <button type="button" className={`${styles.btn} ${styles.danger}`} disabled={active || Boolean(busy)} onClick={() => void run("Suppression…", async () => {
              await adminApi.deleteSystemPack(imported.id);
              setSystemPacks(getImportedSystemPacks().filter(({ id }) => id !== imported.id));
              router.replace(adminHref("systemPacks"));
            })}>Confirmer la suppression</button>
          </>
        ) : undefined
      }
    >
      <p style={{ margin: 0 }}>Cette action supprime définitivement ce pack système importé.</p>
    </AdminModal>

    {Object.entries(SYSTEM_ASSET_GROUPS).map(([group, { label }]) => <AdminPanel key={group} title={label}>
      <div className={packStyles.cardGrid}>
        {SYSTEM_ASSETS.filter((item) => item.group === group).map(({ key, label }) => <Link key={key} className={packStyles.cardTile} href={systemPackHref(pack.id, key)}>
          <Thumb pack={pack.id} asset={key} />
          <strong>{label}</strong>
          {imported && !imported.assets[key] && <span className={styles.hint}>Image classique</span>}
        </Link>)}
      </div>
    </AdminPanel>)}
  </>;
}

export function SystemPackAdmin({ packId, asset }: { packId?: string; asset?: SystemAssetKey }) {
  const [sync, setSync] = useState<"loading" | "ready" | "error">("loading");
  const onReady = useCallback((error?: unknown) => setSync(error ? "error" : "ready"), []);
  const active = useAssetPackSync(undefined, onReady).system;
  if (!packId) return <PackList active={active} unavailable={sync === "error"} />;
  const pack = assetPacksForScope("system").find(({ id }) => id === packId);
  if (!pack) return <>
    <Link className={packStyles.back} href={adminHref("systemPacks")}>← Tous les packs</Link>
    <div className={styles.pageHead}><h1>{sync === "loading" ? "Chargement du pack…" : sync === "error" ? "Chargement impossible" : "Pack introuvable"}</h1></div>
  </>;
  const imported = getImportedSystemPacks().find(({ id }) => id === packId);
  return <PackDetail pack={pack} active={packId === active} imported={imported} asset={asset} />;
}
