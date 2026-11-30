import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import express, { type Express, type Request } from "express";
import { HttpsError } from "firebase-functions/v2/https";
import sharp from "sharp";
import encoding from "../../domain/systemAssetEncoding.json";
import { isImportedSystemPackId, isSystemAssetKey, type ImportedSystemPack } from "../../domain/systemAssetPacks";
import { requireAdmin } from "../../functions/src/core";
import { loadSystemPacks, recordSystemPackAsset, saveSystemPack } from "../../functions/src/systemPackCommands";
import { readSystemPackArchive, SYSTEM_PACK_UPLOAD_LIMIT } from "../../lib/systemPackArchive";
import { buildCallableRequest } from "./auth";
import { sendError } from "./httpError";
import { publicBase, sniffImage, uploadDir } from "./uploads";

const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex").slice(0, 24);

export async function renderSystemPackImage(input: Buffer) {
  if (!sniffImage(input)) throw new HttpsError("invalid-argument", "NOT_AN_IMAGE");
  const files = [];
  for (const { size, budget, quality: preferred } of encoding) {
    let data: Buffer;
    try {
      const image = sharp(input, { limitInputPixels: 40_000_000 }).rotate().resize(size, size, {
        fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 },
      });
      let quality = preferred;
      data = await image.webp({ quality, alphaQuality: 100, smartSubsample: true }).toBuffer();
      while (data.length > budget && quality > 8) {
        quality -= 8;
        const alphaQuality = quality >= 56 ? 100 : quality >= 32 ? 70 : 50;
        data = await image.webp({ quality, alphaQuality, smartSubsample: true }).toBuffer();
      }
    } catch {
      throw new HttpsError("invalid-argument", "UNREADABLE_IMAGE");
    }
    if (data.length > budget) throw new HttpsError("invalid-argument", "IMAGE_TOO_DETAILED");
    files.push({ suffix: size === 512 ? ".webp" : `-${size}.webp`, data });
  }
  const hash = createHash("sha256").update(input).update("system-webp-1").digest("hex").slice(0, 24);
  return { hash, files };
}

async function writeImage(req: Request, folder: string, image: Awaited<ReturnType<typeof renderSystemPackImage>>) {
  const directory = join(uploadDir(), "system-packs", folder);
  await mkdir(directory, { recursive: true });
  for (const { suffix, data } of image.files) {
    const temp = join(directory, `.${randomUUID()}.tmp`);
    try {
      await writeFile(temp, data, { flag: "wx" });
      await rename(temp, join(directory, `${image.hash}${suffix}`));
    } catch (error) {
      await rm(temp, { force: true }).catch(() => {});
      throw error;
    }
  }
  return `${publicBase(req)}/uploads/system-packs/${folder}/${image.hash}`;
}

export function mountSystemPackUploads(app: Express) {
  const raw = express.raw({ type: () => true, limit: SYSTEM_PACK_UPLOAD_LIMIT });
  app.post("/admin/system-pack-asset", raw, async (req, res) => {
    try {
      const uid = requireAdmin(await buildCallableRequest(req.header("authorization"), {}));
      const id = req.query.pack;
      const key = req.query.asset;
      if (!isImportedSystemPackId(id)) throw new HttpsError("invalid-argument", "SYSTEM_PACK_UNKNOWN");
      if (!isSystemAssetKey(key)) throw new HttpsError("invalid-argument", "SYSTEM_ASSET_UNKNOWN");
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new HttpsError("invalid-argument", "EMPTY_FILE");
      if (!(await loadSystemPacks()).some((pack) => pack.id === id)) throw new HttpsError("not-found", "SYSTEM_PACK_UNKNOWN");
      const url = await writeImage(req, digest(id), await renderSystemPackImage(req.body));
      res.json(await recordSystemPackAsset(uid, id, key, url));
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/admin/system-pack-import", raw, async (req, res) => {
    try {
      const uid = requireAdmin(await buildCallableRequest(req.header("authorization"), {}));
      const key = req.header("Idempotency-Key");
      if (!key || key.length < 8 || key.length > 160) throw new HttpsError("invalid-argument", "INVALID_IDEMPOTENCY_KEY");
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new HttpsError("invalid-argument", "EMPTY_FILE");
      const { details, images } = await readSystemPackArchive(req.body, true).catch((error: Error) => {
        throw new HttpsError("invalid-argument", error.message);
      });
      if (!details) throw new HttpsError("invalid-argument", "SYSTEM_PACK_MANIFEST_REQUIRED");
      const prepared = [];
      for (const { key: asset, data } of images) {
        const source = Buffer.from(data);
        try {
          if (sniffImage(source) !== "webp") throw new HttpsError("invalid-argument", "NOT_AN_IMAGE");
          prepared.push({ asset, image: await renderSystemPackImage(source) });
        } catch (error) {
          if (error instanceof HttpsError) throw new HttpsError("invalid-argument", `${asset} – ${error.message}`);
          throw error;
        }
      }
      const assets: ImportedSystemPack["assets"] = {};
      const folder = digest(`${uid}:${key}:${digest(req.body)}`);
      for (const { asset, image } of prepared) assets[asset] = await writeImage(req, folder, image);
      res.status(201).json(await saveSystemPack(uid, key, details, { assets }));
    } catch (error) {
      sendError(res, error);
    }
  });

  app.use(["/admin/system-pack-asset", "/admin/system-pack-import"], ((error, _req, res, next) => {
    if (error?.type === "entity.too.large") { res.status(413).json({ code: "invalid-argument", message: "FILE_TOO_LARGE" }); return; }
    next(error);
  }) as express.ErrorRequestHandler);
}
