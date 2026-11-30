import { SYSTEM_ASSETS, SYSTEM_PACK_LIMITS, isSystemAssetKey, type SystemAssetKey, type SystemPackDetails } from "../domain/systemAssetPacks";
import { createZip, readZip } from "./audio/audioZip";

export const SYSTEM_PACK_UPLOAD_LIMIT = 3 * 1024 * 1024;
export const SYSTEM_PACK_ARCHIVE_LIMIT = 64 * 1024 * 1024;
export const SYSTEM_ARCHIVE_IMAGE_LIMIT = 110_000;
const FORMAT = "njambo-system-pack";

export interface SystemPackImage { key: SystemAssetKey; data: Uint8Array }

function imageKey(path: string): SystemAssetKey | undefined {
  if (!/\.(png|jpe?g|webp)$/i.test(path)) return;
  const segments = path.toLowerCase().replace(/\.[^.]+$/, "").split("/");
  const key = segments.slice(-2).join("/");
  if (isSystemAssetKey(key)) return key;
  return SYSTEM_ASSETS.find((asset) => asset.key.split("/")[1] === segments.at(-1))?.key;
}

export function createSystemPackArchive(details: SystemPackDetails, images: readonly SystemPackImage[]) {
  const manifest = new TextEncoder().encode(JSON.stringify({ format: FORMAT, version: 1, name: details.name, description: details.description }));
  return createZip([{ name: "manifest.json", data: manifest }, ...images.map(({ key, data }) => ({ name: `${key}.webp`, data }))]);
}

export async function readSystemPackArchive(bytes: Uint8Array, upload = false): Promise<{ details: SystemPackDetails | null; images: SystemPackImage[] }> {
  const maxBytes = upload ? SYSTEM_PACK_UPLOAD_LIMIT : SYSTEM_PACK_ARCHIVE_LIMIT;
  if (bytes.length > maxBytes) throw new Error("Le ZIP dépasse la taille maximale autorisée.");
  const files = await readZip(bytes, { entries: 180, totalBytes: maxBytes, entryBytes: upload ? SYSTEM_ARCHIVE_IMAGE_LIMIT : 12 * 1024 * 1024 });
  let details: SystemPackDetails | null = null;
  const manifests = [...files].filter(([path]) => upload ? path === "manifest.json" : path.split("/").at(-1) === "manifest.json");
  if (manifests.length) {
    try {
      const data = manifests[0][1];
      if (manifests.length !== 1 || data.length > 4096) throw new Error();
      const value = JSON.parse(new TextDecoder().decode(data));
      if (value?.format !== FORMAT || value.version !== 1 || typeof value.name !== "string" || typeof value.description !== "string") throw new Error();
      details = { name: value.name.trim(), description: value.description.trim() };
      if (details.name.length < 2 || details.name.length > SYSTEM_PACK_LIMITS.name || details.description.length > SYSTEM_PACK_LIMITS.description) throw new Error();
    } catch {
      throw new Error("Le manifeste du pack système est invalide ou utilise une version inconnue.");
    }
  }

  const images = new Map<SystemAssetKey, SystemPackImage>();
  for (const [path, data] of files) {
    const key = imageKey(path);
    if (!key) continue;
    if (!data.length || (upload && path !== `${key}.webp`)) throw new Error(`Image invalide pour ${key}.`);
    if (images.has(key)) throw new Error(`Plusieurs images correspondent à ${key}.`);
    images.set(key, { key, data });
  }
  if (!details && (upload || !images.size)) throw new Error("Choisissez un ZIP de pack système ou des images nommées d’après les assets du jeu.");
  return { details, images: [...images.values()] };
}
