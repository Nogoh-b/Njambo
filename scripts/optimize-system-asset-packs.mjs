import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { encodeSystemAsset, systemAssetEncoding } from "./lib/system-asset-webp.mjs";

const base = path.join(process.cwd(), "public", "assets", "njambo");
const builtin = (await fs.readdir(path.join(base, "packs"), { withFileTypes: true }))
  .filter((entry) => entry.isDirectory()).map(({ name }) => path.join(base, "packs", name));
let before = 0;
let after = 0;
let changed = 0;

for (const pack of [...builtin, base]) {
  for (const group of ["economy", "tickets", "books", "ranks"]) {
    const folder = path.join(pack, group);
    for (const name of await fs.readdir(folder)) {
      if (!name.endsWith(".webp")) continue;
      const file = path.join(folder, name);
      const { size: bytes } = await fs.stat(file);
      const size = Number(name.match(/-(64|128|256)\.webp$/)?.[1] ?? 512);
      const variant = systemAssetEncoding.find((item) => item.size === size);
      before += bytes;
      if (bytes <= variant.budget) { after += bytes; continue; }
      const source = await fs.readFile(file);
      const result = await encodeSystemAsset(sharp(source), size).catch((error) => { throw new Error(`${file} – ${error.message}`); });
      await fs.writeFile(file, result);
      after += result.length;
      changed++;
    }
  }
}
console.log(`${changed} WebP optimisés · ${(before / 1e6).toFixed(2)} → ${(after / 1e6).toFixed(2)} Mo`);
