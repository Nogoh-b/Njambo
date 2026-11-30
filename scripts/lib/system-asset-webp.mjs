import { readFileSync } from "node:fs";

export const systemAssetEncoding = JSON.parse(readFileSync(new URL("../../domain/systemAssetEncoding.json", import.meta.url), "utf8"));
export const isSystemAsset = (name) => /^(economy|tickets|books|ranks)\//.test(name);

export async function encodeSystemAsset(image, size) {
  const variant = systemAssetEncoding.find((entry) => entry.size === size);
  if (!variant) throw new Error(`Taille d’asset système inconnue (${size}).`);
  for (let quality = variant.quality; quality > 0; quality -= 8) {
    const alphaQuality = quality >= 56 ? 100 : quality >= 32 ? 70 : 50;
    const data = await image.webp({ quality, alphaQuality, smartSubsample: true }).toBuffer();
    if (data.length <= variant.budget) return data;
  }
  throw new Error(`L’asset ${size} px dépasse ${variant.budget} octets.`);
}
