import { assetPackUrl, type AssetPackId } from "@/domain/assetPacks";
import { SYSTEM_ASSETS, systemAssetPath, type ImportedSystemPack, type SystemPackDetails } from "@/domain/systemAssetPacks";
import { createSystemPackArchive, SYSTEM_ARCHIVE_IMAGE_LIMIT, type SystemPackImage } from "@/lib/systemPackArchive";

export async function optimizeSystemPackImage(file: Blob) {
  const image = await createImageBitmap(file).catch(() => { throw new Error("Image illisible."); });
  try {
    if (file.type === "image/webp" && image.width === 512 && image.height === 512 && file.size <= SYSTEM_ARCHIVE_IMAGE_LIMIT) return file;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Le navigateur ne peut pas convertir l’image.");
    ctx.imageSmoothingQuality = "high";
    const ratio = 512 / Math.max(image.width, image.height);
    const width = image.width * ratio;
    const height = image.height * ratio;
    ctx.drawImage(image, (512 - width) / 2, (512 - height) / 2, width, height);
    for (const quality of [0.87, 0.72, 0.56, 0.4, 0.24]) {
      const webp = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
      if (webp?.type !== "image/webp") throw new Error("Le navigateur ne peut pas produire une image WebP.");
      if (webp.size <= SYSTEM_ARCHIVE_IMAGE_LIMIT) return webp;
    }
    throw new Error("L’image est trop détaillée pour le budget du pack.");
  } finally {
    image.close();
  }
}

export function systemPackZip(details: SystemPackDetails, images: readonly SystemPackImage[]) {
  return new Blob([Uint8Array.from(createSystemPackArchive(details, images))], { type: "application/zip" });
}

export async function exportSystemPack(pack: SystemPackDetails & { id: AssetPackId }, imported?: ImportedSystemPack, name = pack.name) {
  const images: SystemPackImage[] = [];
  for (const { key, label } of SYSTEM_ASSETS) {
    if (imported && !imported.assets[key]) continue;
    try {
      const response = await fetch(assetPackUrl(systemAssetPath(key), pack.id));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const image = await optimizeSystemPackImage(await response.blob());
      images.push({ key, data: new Uint8Array(await image.arrayBuffer()) });
    } catch (error) {
      throw new Error(`${label} – ${error instanceof Error ? error.message : "Image indisponible"}`);
    }
  }
  return systemPackZip({ name, description: pack.description }, images);
}
