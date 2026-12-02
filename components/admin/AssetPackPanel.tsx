"use client";

/* Choix des packs d'assets utilisés dans tout le jeu, en trois réglages
   indépendants : assets système (monnaies, énergie, roue, packs boutique,
   tickets, livres, rangs) et interface (icônes, navigation, cadres de boutons,
   cartes de modes de jeu), et illustrations des cartes Pouvoir. */

import { useState } from "react";
import Link from "next/link";
import { assetPackUrl, assetPacksForScope, type AssetPackId } from "@/domain/assetPacks";
import { setAssetPacks, useGlobalAssetPacks } from "@/lib/assetPack";
import { useAssetPackSync } from "@/hooks/useAssetPackSync";
import { adminApi, adminErrorText } from "./adminApi";
import { adminHref } from "./adminRoutes";
import { AdminPanel } from "./adminUi";
import { PowerBorderPanel } from "./PowerBorderPanel";
import styles from "./AdminConsole.module.css";

const INTERFACE_PREVIEW = [
      "/assets/njambo/ui/icons/home-128.webp",
      "/assets/njambo/ui/icons/trophy-128.webp",
      "/assets/njambo/ui/icons/settings-128.webp",
      "/assets/njambo/ui/icons/friends-128.webp",
      "/assets/njambo/ui/icons/star-128.webp",
      "/assets/njambo/ui/buttons/icon-plate-128.webp",
];

function InterfacePackSection({ active }: { active: AssetPackId }) {
  const scope = "interface";
  const [saving, setSaving] = useState<AssetPackId | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function activate(pack: AssetPackId) {
    setSaving(pack);
    setMessage(null);
    try {
      await adminApi.saveAssetPack(pack, scope);
      setAssetPacks({ [scope]: pack });
      const name = assetPacksForScope(scope).find((item) => item.id === pack)?.name ?? pack;
      setMessage({ kind: "ok", text: `« ${name} » activé pour tous les joueurs. Il s'affiche tout de suite sur tous les écrans, sans relancer le jeu.` });
    } catch (error) {
      setMessage({ kind: "error", text: `Activation impossible : ${adminErrorText(error)}` });
    } finally {
      setSaving(null);
    }
  }

  return (
    <AdminPanel
      title="Pack d’interface"
      subtitle="Icônes, navigation, cadres de boutons et cartes des modes de jeu."
    >
      {message && <div className={`${styles.notice} ${styles[message.kind]}`}>{message.text}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 12 }}>
        {assetPacksForScope(scope).map((pack) => {
          const isActive = pack.id === active;
          return (
            <div
              key={pack.id}
              style={{
                display: "flex", flexDirection: "column", gap: 10, padding: 12, borderRadius: 10, background: "#1b140d",
                border: isActive ? "2px solid #f2bb45" : "1px solid #352719",
              }}
            >
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, background: "#0c0906", borderRadius: 8, padding: 6 }}>
                {INTERFACE_PREVIEW.map((path) => {
                  const thumbnail = assetPackUrl(path, pack.id, scope);
                  return (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={path} src={thumbnail} alt="" loading="lazy" width={64} height={64} style={{ width: "100%", height: "auto" }} />
                  );
                })}
              </div>
              <div>
                <strong>{pack.name}</strong>{isActive && <span style={{ color: "#f2bb45", marginLeft: 8 }}>● actif</span>}
                <div className={styles.hint}>{pack.description}</div>
              </div>
              <button
                type="button"
                className={`${styles.btn} ${isActive ? "" : styles.primary}`}
                disabled={isActive || saving !== null}
                onClick={() => void activate(pack.id)}
              >
                {saving === pack.id ? "Activation…" : isActive ? "Pack utilisé" : "Utiliser ce pack"}
              </button>
            </div>
          );
        })}
      </div>
    </AdminPanel>
  );
}

export function AssetPackPanel() {
  useAssetPackSync();
  const active = useGlobalAssetPacks();
  const systemName = assetPacksForScope("system").find(({ id }) => id === active.system)?.name;
  return (
    <>
      <AdminPanel
        title="Pack d’assets système"
        badge={systemName ? <span className={styles.hint}>Actif · {systemName}</span> : undefined}
        actions={<Link className={`${styles.btn} ${styles.small}`} href={adminHref("systemPacks")}>Gérer les packs d’assets système</Link>}
      >
        <p className={styles.hint} style={{ margin: 0 }}>
          Monnaies, énergie, roue de fidélité, packs boutique, tickets, livres et rangs utilisés dans tout le jeu.
        </p>
      </AdminPanel>
      <InterfacePackSection active={active.interface} />
      <PowerPackLink active={active.powers} />
      <PowerBorderPanel />
    </>
  );
}

function PowerPackLink({ active }: { active: AssetPackId }) {
  const name = assetPacksForScope("powers").find((pack) => pack.id === active)?.name;
  return (
    <AdminPanel
      title="Packs de cartes Pouvoir"
      badge={name ? <span className={styles.hint}>Actif · {name}</span> : undefined}
      actions={<Link className={`${styles.btn} ${styles.small}`} href={adminHref("packs")}>Gérer les packs de cartes</Link>}
    >
      <p className={styles.hint} style={{ margin: 0 }}>
        Illustrations utilisées sur l’ensemble des cartes de pouvoir du jeu.
      </p>
    </AdminPanel>
  );
}

export function PowerArtPackPanel() {
  useAssetPackSync();
  const active = useGlobalAssetPacks();
  return (
    <>
      <PowerPackLink active={active.powers} />
      <PowerBorderPanel />
    </>
  );
}
