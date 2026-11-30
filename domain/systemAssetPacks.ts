export const SYSTEM_PACKS_DOC = "system_packs";
export const SYSTEM_PACK_LIMITS = { packs: 30, name: 40, description: 160 } as const;

export const SYSTEM_ASSET_GROUPS = {
  economy: { label: "Économie", items: {
    nkap: "Nkap", "nkap-stack": "Pile de nkap", cauri: "Cauri", "cauris-pouch": "Bourse de cauris",
    "energy-flask": "Fiole d’énergie", "loyalty-wheel": "Roue de fidélité",
    "pack-quartier": "Pack Quartier", "pack-mboa": "Pack Mboa", "pack-chefferie": "Pack Chefferie",
  } },
  tickets: { label: "Tickets", items: { "ticket-bronze": "Ticket Bronze", "ticket-argent": "Ticket Argent", "ticket-or": "Ticket Or" } },
  books: { label: "Livres et cartes", items: {
    "book-normal": "Livre normal", "book-rare": "Livre rare", "book-exceptionnel": "Livre exceptionnel", "card-back": "Dos de carte",
  } },
  ranks: { label: "Rangs", items: {
    "rank-braise": "Braise", "rank-mboa": "Mboa", "rank-tambour": "Tambour", "rank-notable": "Notable",
    "rank-chef-table": "Chef de table", "rank-legende-237": "Légende 237", "rank-ancetre": "Ancêtre",
  } },
} as const;

type Groups = typeof SYSTEM_ASSET_GROUPS;
export type SystemAssetGroup = keyof Groups;
export type SystemAssetKey = { [Group in SystemAssetGroup]: `${Group}/${keyof Groups[Group]["items"] & string}` }[SystemAssetGroup];
export type SystemAssetSize = 64 | 128 | 256 | 512;
export type ImportedSystemPackId = `system-${string}`;

export const SYSTEM_ASSETS = (Object.entries(SYSTEM_ASSET_GROUPS) as [SystemAssetGroup, Groups[SystemAssetGroup]][])
  .flatMap(([group, { items }]) => Object.entries(items).map(([id, label]) => ({ key: `${group}/${id}` as SystemAssetKey, group, label })));
const assetKeys = new Set<string>(SYSTEM_ASSETS.map(({ key }) => key));

export interface SystemPackDetails { name: string; description: string }
export interface ImportedSystemPack extends SystemPackDetails {
  id: ImportedSystemPackId;
  scopes: readonly ["system"];
  /** Base de l’URL immuable. Le suffixe dépend de la taille demandée. */
  assets: Partial<Record<SystemAssetKey, string>>;
  createdAt: number;
  updatedAt: number;
}

let importedSystemPacks: readonly ImportedSystemPack[] = [];

export function getImportedSystemPacks(): readonly ImportedSystemPack[] { return importedSystemPacks; }
export function setImportedSystemPacks(packs: readonly ImportedSystemPack[]) { importedSystemPacks = packs; }

export function isSystemAssetKey(value: unknown): value is SystemAssetKey {
  return typeof value === "string" && assetKeys.has(value);
}

export function isImportedSystemPackId(value: unknown): value is ImportedSystemPackId {
  return typeof value === "string" && /^system-[a-z0-9-]{2,48}$/.test(value);
}

export function systemAssetSuffix(size: SystemAssetSize) { return size === 512 ? ".webp" : `-${size}.webp`; }

export function systemAssetPath(key: SystemAssetKey, size: SystemAssetSize = 512) {
  return `/assets/njambo/${key}${systemAssetSuffix(size)}`;
}

export function systemPackIdFor(name: string, used: readonly string[]): ImportedSystemPackId {
  const slug = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  const base = slug.length >= 2 ? `system-${slug}` as const : "system-pack";
  let id: ImportedSystemPackId = base;
  for (let index = 2; used.includes(id); index++) id = `${base}-${index}`;
  return id;
}

export function readImportedSystemPacks(input: unknown): ImportedSystemPack[] {
  const list = (input as { packs?: unknown } | null)?.packs;
  if (!Array.isArray(list)) return [];
  const packs: ImportedSystemPack[] = [];
  for (const value of list.slice(0, SYSTEM_PACK_LIMITS.packs)) {
    if (!value || typeof value !== "object" || !isImportedSystemPackId(value.id) || packs.some(({ id }) => id === value.id)) continue;
    const name = typeof value.name === "string" ? value.name.trim().slice(0, SYSTEM_PACK_LIMITS.name) : "";
    if (name.length < 2) continue;
    const assets: ImportedSystemPack["assets"] = {};
    for (const { key } of SYSTEM_ASSETS) {
      const url: unknown = value.assets?.[key];
      if (typeof url === "string" && url.length <= 400 && /^https?:\/\/[^\s"'<>]+\/uploads\/system-packs\/[a-f0-9]{24}\/[a-f0-9]{24}$/.test(url)) assets[key] = url;
    }
    packs.push({
      id: value.id, name, assets, scopes: ["system"],
      description: typeof value.description === "string" ? value.description.trim().slice(0, SYSTEM_PACK_LIMITS.description) : "",
      createdAt: Number(value.createdAt) || 0, updatedAt: Number(value.updatedAt) || 0,
    });
  }
  return packs;
}
