/* Packs d'assets actifs (choisis dans l'admin, runtime_config/asset_pack) :
   un pour les assets système, un pour l'interface, un pour les cartes Pouvoir.
   Les packs Pouvoir importés depuis l'admin (runtime_config/power_packs) sont
   suivis aussi : un pack importé n'est reconnu qu'une fois sa définition reçue.
   Les packs sont connus dès le
   chargement grâce aux derniers packs vus (localStorage), puis suivis en temps
   réel. Un changement s'applique tout de suite aux écrans affichés : appeler
   sysAsset au rendu, jamais dans une constante de module (sinon l'image reste
   figée sur le pack du chargement ; seules les listes de préchargement le sont). */

import { useSyncExternalStore } from "react";
import {
  ASSET_PACK_SCOPES,
  DEFAULT_ASSET_PACKS,
  crispAssetUrl,
  isAssetPackForScope,
  powerPackSmallUrl,
  powerPackThumbUrl,
  readAssetPacks,
  readImportedPowerPacks,
  resolveAssetUrl,
  setImportedPowerPacks,
  type AssetPackSelection,
  type ImportedPowerPack,
} from "@/domain/assetPacks";
import { readImportedSystemPacks, setImportedSystemPacks, type ImportedSystemPack } from "@/domain/systemAssetPacks";

const STORAGE_KEY: Record<keyof AssetPackSelection, string> = { system: "njambo-asset-pack", interface: "njambo-ui-pack", powers: "njambo-power-pack" };
const IMPORTED_STORAGE_KEY = "njambo-power-packs";
const SYSTEM_STORAGE_KEY = "njambo-system-packs";

/** Assets référencés depuis les feuilles de style (variables CSS). */
const CSS_ASSETS: Record<string, string> = {
  "--nj-sys-card-back-64": "/assets/njambo/books/card-back-64.webp",
  "--nj-sys-card-back-128": "/assets/njambo/books/card-back-128.webp",
  "--nj-sys-loyalty-wheel": "/assets/njambo/economy/loyalty-wheel.webp",
  "--nj-ui-frame-dark": "/assets/njambo/ui/buttons/dark-frame.webp",
  "--nj-ui-frame-gold": "/assets/njambo/ui/buttons/gold-frame.webp",
  "--nj-ui-frame-teal": "/assets/njambo/ui/buttons/teal-frame.webp",
  "--nj-ui-frame-pink": "/assets/njambo/ui/buttons/pink-frame.webp",
  "--nj-ui-frame-ghost": "/assets/njambo/ui/buttons/ghost-frame.webp",
  "--nj-ui-icon-plate": "/assets/njambo/ui/buttons/icon-plate-128.webp",
};

let globalSelection: AssetPackSelection = DEFAULT_ASSET_PACKS;
let playerOverrides: Partial<AssetPackSelection> = {};
let current: AssetPackSelection = DEFAULT_ASSET_PACKS;
const listeners = new Set<() => void>();
const globalListeners = new Set<() => void>();
let started = false;
/** Dernier document runtime_config/asset_pack reçu : relu quand la liste des packs importés change. */
let lastPackDoc: { data: unknown } | null = null;
/** Empreinte JSON des derniers packs importés appliqués : évite 2 recalculs `:root` + re-rendus au boot si rien n'a changé. */
let lastImportedPacksJson: string | null = null;
let lastSystemPacksJson: string | null = null;
/** Cache des valeurs CSS déjà posées sur :root : n'écrit dans documentElement.style qu'en cas de changement réel. */
const appliedCssValues = new Map<string, string>();

function resolveEffectiveSelection(): AssetPackSelection {
  return {
    system: playerOverrides.system && isAssetPackForScope(playerOverrides.system, "system")
      ? playerOverrides.system
      : globalSelection.system,
    interface: playerOverrides.interface && isAssetPackForScope(playerOverrides.interface, "interface")
      ? playerOverrides.interface
      : globalSelection.interface,
    powers: playerOverrides.powers && isAssetPackForScope(playerOverrides.powers, "powers")
      ? playerOverrides.powers
      : globalSelection.powers,
  };
}

function applyCss(selection: AssetPackSelection) {
  if (typeof document === "undefined") return;
  const root = document.documentElement.style;
  for (const [name, path] of Object.entries(CSS_ASSETS)) {
    const nextValue = `url("${resolveAssetUrl(crispAssetUrl(path), selection)}")`;
    if (appliedCssValues.get(name) === nextValue) continue;
    appliedCssValues.set(name, nextValue);
    root.setProperty(name, nextValue);
  }
}

function recomputeCurrent(forceNotify = false) {
  const next = resolveEffectiveSelection();
  const changed = ASSET_PACK_SCOPES.some((scope) => next[scope] !== current[scope]);
  if (!changed && !forceNotify) return;
  current = next;
  applyCss(current);
  listeners.forEach((listener) => listener());
}

/** Applique les packs reçus du serveur (appelé par useAssetPackSync) ou choisis dans l'admin. */
export function setAssetPacks(next: Partial<AssetPackSelection>) {
  const merged = { ...globalSelection, ...next };
  if (ASSET_PACK_SCOPES.every((scope) => merged[scope] === globalSelection[scope])) return;
  globalSelection = merged;
  for (const scope of ASSET_PACK_SCOPES) {
    try { localStorage.setItem(STORAGE_KEY[scope], globalSelection[scope]); } catch { /* stockage indisponible */ }
  }
  globalListeners.forEach((listener) => listener());
  recomputeCurrent();
}

/** Surcharges personnelles équipées par le joueur (par scope : system, interface, powers). */
export function setPlayerAssetPackOverrides(next: Partial<AssetPackSelection>) {
  const clean: Partial<AssetPackSelection> = {};
  for (const scope of ASSET_PACK_SCOPES) {
    const val = next[scope];
    if (val) clean[scope] = val;
  }
  const same = ASSET_PACK_SCOPES.every((scope) => clean[scope] === playerOverrides[scope]);
  if (same) return;
  playerOverrides = clean;
  recomputeCurrent();
}

/** Applique le document runtime_config/asset_pack reçu du serveur. */
export function applyAssetPackDoc(data: unknown) {
  lastPackDoc = { data };
  setAssetPacks(readAssetPacks(data));
}

/** Applique la liste des packs Pouvoir importés (runtime_config/power_packs). */
export function setImportedPacks(packs: readonly ImportedPowerPack[]) {
  const serialized = JSON.stringify({ packs });
  if (serialized === lastImportedPacksJson) return;
  lastImportedPacksJson = serialized;
  setImportedPowerPacks(packs);
  try { localStorage.setItem(IMPORTED_STORAGE_KEY, serialized); } catch { /* stockage indisponible */ }
  refreshPackSelection();
}

export function setSystemPacks(packs: readonly ImportedSystemPack[]) {
  const serialized = JSON.stringify({ packs });
  if (serialized === lastSystemPacksJson) return;
  lastSystemPacksJson = serialized;
  setImportedSystemPacks(packs);
  try { localStorage.setItem(SYSTEM_STORAGE_KEY, serialized); } catch { /* stockage indisponible */ }
  refreshPackSelection();
}

function refreshPackSelection() {
  const previous = current;
  if (lastPackDoc) setAssetPacks(readAssetPacks(lastPackDoc.data));
  if (current !== previous) return;
  // Le pack actif (ou une surcharge joueur importée) a pu changer une image ou devenir valide.
  globalListeners.forEach((listener) => listener());
  recomputeCurrent(true);
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  try {
    const cached = localStorage.getItem(IMPORTED_STORAGE_KEY);
    const parsed = cached ? readImportedPowerPacks(JSON.parse(cached)) : [];
    lastImportedPacksJson = JSON.stringify({ packs: parsed });
    if (parsed.length) setImportedPowerPacks(parsed);
  } catch { /* cache absent ou illisible */ }
  try {
    const cached = localStorage.getItem(SYSTEM_STORAGE_KEY);
    const parsed = cached ? readImportedSystemPacks(JSON.parse(cached)) : [];
    lastSystemPacksJson = JSON.stringify({ packs: parsed });
    if (parsed.length) setImportedSystemPacks(parsed);
  } catch { /* cache absent ou illisible */ }
  const saved = { ...globalSelection };
  for (const scope of ASSET_PACK_SCOPES) {
    try {
      const value = localStorage.getItem(STORAGE_KEY[scope]);
      if (isAssetPackForScope(value, scope)) saved[scope] = value;
    } catch { /* stockage indisponible */ }
  }
  globalSelection = saved;
  current = resolveEffectiveSelection();

  window.addEventListener("storage", (event) => {
    if (event.key === IMPORTED_STORAGE_KEY || event.key === SYSTEM_STORAGE_KEY) {
      try {
        const data: unknown = event.newValue ? JSON.parse(event.newValue) : undefined;
        if (event.key === IMPORTED_STORAGE_KEY) setImportedPowerPacks(readImportedPowerPacks(data));
        else setImportedSystemPacks(readImportedSystemPacks(data));
        if (lastPackDoc) {
          globalSelection = { ...readAssetPacks(lastPackDoc.data) };
        } else {
          const scope = event.key === IMPORTED_STORAGE_KEY ? "powers" : "system";
          const savedPack = localStorage.getItem(STORAGE_KEY[scope]);
          globalSelection = {
            ...globalSelection,
            [scope]: isAssetPackForScope(savedPack, scope) ? savedPack : DEFAULT_ASSET_PACKS[scope],
          };
        }
        globalListeners.forEach((listener) => listener());
        recomputeCurrent(true);
      } catch { /* cache illisible */ }
      return;
    }
    for (const scope of ASSET_PACK_SCOPES) {
      if (event.key === STORAGE_KEY[scope]) {
        const value = event.newValue;
        const nextPack = isAssetPackForScope(value, scope) ? value : DEFAULT_ASSET_PACKS[scope];
        if (nextPack !== globalSelection[scope]) {
          globalSelection = { ...globalSelection, [scope]: nextPack };
          globalListeners.forEach((listener) => listener());
          recomputeCurrent();
        }
        return;
      }
    }
  });
}

start();

/** Chemin d'un asset (système ou interface) dans le pack actif, en déclinaison nette ; les autres chemins sont rendus tels quels. */
export function sysAsset(path: string): string {
  return resolveAssetUrl(crispAssetUrl(path), current);
}

export function powerCardImage(path: string, size: "thumb" | "small" | "full" = "full"): string {
  if (size === "small") return powerPackSmallUrl(path, current.powers);
  if (size === "thumb") return powerPackThumbUrl(path, current.powers);
  return sysAsset(path);
}

export function currentAssetPacks(): AssetPackSelection {
  return current;
}

function subscribe(listener: () => void) {
  start();
  listeners.add(listener);
  // Les variables CSS sont appliquées après l'hydratation de la racine.
  if (listeners.size === 1) applyCss(current);
  return () => { listeners.delete(listener); };
}

function subscribeGlobal(listener: () => void) {
  start();
  globalListeners.add(listener);
  return () => { globalListeners.delete(listener); };
}

/** Packs actifs (avec surcharges personnelles du joueur) ; à lire dans un composant joueur. */
export function useAssetPacks(): AssetPackSelection {
  return useSyncExternalStore(subscribe, () => current, () => DEFAULT_ASSET_PACKS);
}

/** Packs globaux choisis dans l'admin (sans surcharges personnelles d'un joueur). */
export function useGlobalAssetPacks(): AssetPackSelection {
  return useSyncExternalStore(subscribeGlobal, () => globalSelection, () => DEFAULT_ASSET_PACKS);
}
