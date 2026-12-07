import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { AssetManifestSchema, SpriteAtlasMetadataSchema, type GameItem } from "@sef/shared-types";
import { GAME_DATA_DIR, GENERATED_ASSETS_DIR, UPSTREAM_DIR } from "./paths.js";

const REQUIRED_TERRAINS = [
  "terreno",
  "terrenodesierto",
  "terrenohielo",
  "terrenomar2",
  "terrenomineral",
  "terrenonubes",
  "terrenoselva",
  "islandbigboss3"
];

const THUMB_EXT_ORDER = ["jpg", "png", "jpeg", "webp"] as const;

export interface ThumbsIndex {
  version: string;
  thumbs: Record<string, string[]>;
  spriteFallbacks: string[];
}

function sha256(filePath: string): string {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function resolveVersionFromManifest(generatedAssetsDir: string): string {
  const manifestPath = path.join(generatedAssetsDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) return "1.4.07";
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf-8")) as { version?: unknown };
    return typeof parsed.version === "string" && parsed.version.length > 0 ? parsed.version : "1.4.07";
  } catch {
    return "1.4.07";
  }
}

function scanValidSpriteIds(generatedAssetsDir: string): string[] {
  const spritesDir = path.join(generatedAssetsDir, "sprites");
  if (!fs.existsSync(spritesDir)) return [];

  const validIds: string[] = [];
  const atlasJsonFiles = fs.readdirSync(spritesDir).filter((f) => f.endsWith(".atlas.json")).sort();
  for (const fn of atlasJsonFiles) {
    const id = fn.replace(/\.atlas\.json$/, "");
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(spritesDir, fn), "utf-8")) as { atlasImage?: unknown };
      if (typeof raw.atlasImage !== "string" || raw.atlasImage.length === 0) continue;
      const imgFull = path.join(generatedAssetsDir, raw.atlasImage);
      if (fs.existsSync(imgFull) && fs.statSync(imgFull).size > 0) {
        validIds.push(id);
      }
    } catch {
      // Skip malformed atlas metadata files
    }
  }
  return validIds;
}

export function buildThumbsIndex(
  generatedAssetsDir: string,
  options?: { version?: string; validSpriteIds?: Iterable<string> }
): ThumbsIndex {
  const thumbsDir = path.join(generatedAssetsDir, "ui", "thumbs");
  const thumbExtByStem = new Map<string, string>();

  if (fs.existsSync(thumbsDir)) {
    for (const fn of fs.readdirSync(thumbsDir).sort()) {
      const dot = fn.lastIndexOf(".");
      if (dot <= 0) continue;
      const stem = fn.slice(0, dot);
      const ext = fn.slice(dot + 1).toLowerCase();
      const nextRank = THUMB_EXT_ORDER.indexOf(ext as (typeof THUMB_EXT_ORDER)[number]);
      if (nextRank < 0) continue;

      const existingExt = thumbExtByStem.get(stem);
      if (!existingExt) {
        thumbExtByStem.set(stem, ext);
      } else {
        const prevRank = THUMB_EXT_ORDER.indexOf(existingExt as (typeof THUMB_EXT_ORDER)[number]);
        if (nextRank < prevRank) {
          thumbExtByStem.set(stem, ext);
        }
      }
    }
  }

  const grouped = new Map<string, string[]>();
  for (const [stem, ext] of thumbExtByStem) {
    const list = grouped.get(ext) ?? [];
    list.push(stem);
    grouped.set(ext, list);
  }

  const thumbs: Record<string, string[]> = {};
  for (const ext of Array.from(grouped.keys()).sort()) {
    const list = grouped.get(ext);
    if (list && list.length > 0) {
      thumbs[ext] = list.sort();
    }
  }

  const spriteIds = options?.validSpriteIds
    ? Array.from(new Set(options.validSpriteIds)).sort()
    : scanValidSpriteIds(generatedAssetsDir);
  const spriteFallbacks = spriteIds.filter((id) => !thumbExtByStem.has(id)).sort();

  return {
    version: options?.version ?? resolveVersionFromManifest(generatedAssetsDir),
    thumbs,
    spriteFallbacks
  };
}

export function writeThumbsIndex(
  generatedAssetsDir: string,
  options?: { version?: string; validSpriteIds?: Iterable<string> }
): ThumbsIndex {
  const index = buildThumbsIndex(generatedAssetsDir, options);
  const outPath = path.join(generatedAssetsDir, "thumbs-index.json");
  fs.mkdirSync(generatedAssetsDir, { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(index));
  return index;
}

function main(): void {
  const spritesDir = path.join(GENERATED_ASSETS_DIR, "sprites");
  const audioIndexPath = path.join(GENERATED_ASSETS_DIR, "audio", "audio-index.json");
  const itemsPath = path.join(GAME_DATA_DIR, "items.json");

  if (!fs.existsSync(spritesDir) || !fs.existsSync(audioIndexPath) || !fs.existsSync(itemsPath)) {
    throw new Error("Missing generated assets or compiled data. Run 'pnpm assets:pipeline' first.");
  }

  const upstreamCommit = fs.existsSync(UPSTREAM_DIR)
    ? execFileSync("git", ["-C", UPSTREAM_DIR, "rev-parse", "--short", "HEAD"], { encoding: "utf-8" }).trim()
    : "unknown";

  const audioIndex = JSON.parse(fs.readFileSync(audioIndexPath, "utf-8")) as {
    sfx: Record<string, { path: string; sha256: string }>;
    music: Record<string, { path: string; sha256: string }>;
  };

  const sprites: Record<string, { atlasJson: string; atlasImage: string; sha256: string; sourceType: "bitmap" | "vector" | "terrain" | "fx" }> = {};
  const atlasJsonFiles = fs.readdirSync(spritesDir).filter((f) => f.endsWith(".atlas.json")).sort();

  for (const fn of atlasJsonFiles) {
    const id = fn.replace(/\.atlas\.json$/, "");
    const jsonPath = path.join(spritesDir, fn);
    const parsed = SpriteAtlasMetadataSchema.parse(JSON.parse(fs.readFileSync(jsonPath, "utf-8")));
    const imgFull = path.join(GENERATED_ASSETS_DIR, parsed.atlasImage);
    if (!fs.existsSync(imgFull) || fs.statSync(imgFull).size === 0) {
      throw new Error(`Atlas image missing for ${id}: ${imgFull}`);
    }
    const sourceType = REQUIRED_TERRAINS.includes(id) ? "terrain" : "bitmap";
    sprites[id] = {
      atlasJson: `sprites/${fn}`,
      atlasImage: parsed.atlasImage,
      sha256: sha256(imgFull),
      sourceType
    };
  }

  const manifest = AssetManifestSchema.parse({
    version: "1.4.07",
    upstreamCommit,
    generatedAt: new Date().toISOString(),
    sprites,
    audio: audioIndex,
    ui: {
      thumbsDir: "ui/thumbs",
      imagesDir: "ui/images_new",
      externalizedDir: "ui/externalized"
    }
  });

  // Verify coverage assertions
  const missingTerrains = REQUIRED_TERRAINS.filter((t) => !manifest.sprites[t]);
  if (missingTerrains.length > 0) {
    throw new Error(`Missing required terrain sprites: ${missingTerrains.join(", ")}`);
  }

  const sfxCount = Object.keys(manifest.audio.sfx).length;
  const musicCount = Object.keys(manifest.audio.music).length;
  if (sfxCount < 35 || musicCount < 7) {
    throw new Error(`Audio incomplete: sfx=${sfxCount} (expected >=35), music=${musicCount} (expected >=7)`);
  }

  const items = JSON.parse(fs.readFileSync(itemsPath, "utf-8")) as GameItem[];
  const webStoreItems = items.filter((i) => i.inStore && !i.onlyMobile && i.imgName);
  const missingWebStoreSprites = webStoreItems.filter((i) => !manifest.sprites[i.imgName]);

  const manifestPath = path.join(GENERATED_ASSETS_DIR, "manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));

  const thumbsIndex = writeThumbsIndex(GENERATED_ASSETS_DIR, {
    version: manifest.version,
    validSpriteIds: Object.keys(manifest.sprites)
  });
  const thumbsTotal = Object.values(thumbsIndex.thumbs).reduce((acc, list) => acc + list.length, 0);

  console.log("[verify-manifest] Manifest written & validated:", {
    sprites: Object.keys(manifest.sprites).length,
    terrainsOk: `${REQUIRED_TERRAINS.length}/${REQUIRED_TERRAINS.length}`,
    sfx: sfxCount,
    music: musicCount,
    thumbs: thumbsTotal,
    spriteFallbacks: thumbsIndex.spriteFallbacks.length,
    webStoreItems: webStoreItems.length,
    missingWebStoreSprites: missingWebStoreSprites.length
  });

  if (missingWebStoreSprites.length > 0) {
    console.warn(
      "[verify-manifest] Warning: missing store sprites:",
      missingWebStoreSprites.slice(0, 15).map((i) => `${i.id}:${i.imgName}`)
    );
  }
}

function isMainEntrypoint(): boolean {
  if (!process.argv[1]) return false;
  const argPath = path.resolve(process.argv[1]);
  const selfPath = path.resolve(fileURLToPath(import.meta.url));
  return process.platform === "win32"
    ? argPath.toLowerCase() === selfPath.toLowerCase()
    : argPath === selfPath;
}

if (isMainEntrypoint()) {
  main();
}
