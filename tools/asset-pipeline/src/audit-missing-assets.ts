import fs from "node:fs";
import path from "node:path";
import type { GameItem, SpriteAtlasMetadata } from "@sef/shared-types";
import { GAME_DATA_DIR, GENERATED_ASSETS_DIR, REPO_ROOT, UPSTREAM_DIR } from "./paths.js";

const THUMB_EXT_ORDER = ["jpg", "png", "jpeg", "webp"] as const;

interface ThumbsIndexFile {
  version?: string;
  thumbs?: Record<string, string[]>;
  spriteFallbacks?: string[];
}

function walkJsonFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJsonFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".json")) out.push(full);
  }
  return out.sort();
}

function main(): void {
  const spritesDir = path.join(GENERATED_ASSETS_DIR, "sprites");
  const thumbsDir = path.join(GENERATED_ASSETS_DIR, "ui", "thumbs");
  const thumbsIndexPath = path.join(GENERATED_ASSETS_DIR, "thumbs-index.json");
  const itemsPath = path.join(GAME_DATA_DIR, "items.json");
  const mapsDir = path.join(GAME_DATA_DIR, "maps");
  const pathsTsPath = path.join(REPO_ROOT, "apps", "web", "src", "api", "paths.ts");

  if (!fs.existsSync(spritesDir) || !fs.existsSync(itemsPath)) {
    throw new Error("Missing assets/generated/sprites or packages/game-data/data/items.json");
  }

  const upstreamSpritesDir = path.join(UPSTREAM_DIR, "assets", "buildingsprites");
  const upstreamSwfStems = new Set<string>();
  if (fs.existsSync(upstreamSpritesDir)) {
    for (const fn of fs.readdirSync(upstreamSpritesDir)) {
      if (fn.endsWith(".swf")) upstreamSwfStems.add(fn.slice(0, -4));
    }
  }

  const items = JSON.parse(fs.readFileSync(itemsPath, "utf-8")) as GameItem[];
  const itemsById = new Map<number, GameItem>(items.map((it) => [it.id, it]));
  const itemsByImg = new Map<string, GameItem[]>();
  for (const it of items) {
    if (!it.imgName) continue;
    const list = itemsByImg.get(it.imgName) ?? [];
    list.push(it);
    itemsByImg.set(it.imgName, list);
  }

  // Index generated sprites (.atlas.json + .webp)
  const validSprites = new Map<string, SpriteAtlasMetadata>();
  const brokenAtlases: { id: string; reason: string }[] = [];
  for (const fn of fs.readdirSync(spritesDir).sort()) {
    if (!fn.endsWith(".atlas.json")) continue;
    const id = fn.replace(/\.atlas\.json$/, "");
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(spritesDir, fn), "utf-8")) as SpriteAtlasMetadata;
      const webpFull = path.join(GENERATED_ASSETS_DIR, meta.atlasImage);
      if (!fs.existsSync(webpFull) || fs.statSync(webpFull).size === 0) {
        brokenAtlases.push({ id, reason: "missing_or_empty_webp" });
        continue;
      }
      validSprites.set(id, meta);
    } catch (err) {
      brokenAtlases.push({ id, reason: String(err) });
    }
  }

  // Index generated thumbnails (same precedence as verify-manifest.ts / prepare-pages.mjs)
  const thumbsExt = new Map<string, string>();
  if (fs.existsSync(thumbsDir)) {
    for (const fn of fs.readdirSync(thumbsDir).sort()) {
      const dot = fn.lastIndexOf(".");
      if (dot <= 0) continue;
      const stem = fn.slice(0, dot);
      const ext = fn.slice(dot + 1).toLowerCase();
      const nextRank = THUMB_EXT_ORDER.indexOf(ext as (typeof THUMB_EXT_ORDER)[number]);
      if (nextRank < 0) continue;
      const existingExt = thumbsExt.get(stem);
      if (!existingExt) {
        thumbsExt.set(stem, ext);
      } else {
        const prevRank = THUMB_EXT_ORDER.indexOf(existingExt as (typeof THUMB_EXT_ORDER)[number]);
        if (nextRank < prevRank) thumbsExt.set(stem, ext);
      }
    }
  }

  const pathsSrc = fs.readFileSync(pathsTsPath, "utf-8");
  const hardcodedSetsInPathsTs = ["PNG_THUMB_STEMS", "SPRITE_FALLBACK_THUMBS", "NO_THUMB_OR_SPRITE"].filter((sym) =>
    new RegExp(`\\b${sym}\\b`).test(pathsSrc)
  );

  const manifestMissing = !fs.existsSync(thumbsIndexPath);
  const manifestThumbExt = new Map<string, string>();
  const manifestSpriteFallback = new Set<string>();
  if (!manifestMissing) {
    const rawIndex = JSON.parse(fs.readFileSync(thumbsIndexPath, "utf-8")) as ThumbsIndexFile;
    if (rawIndex.thumbs && typeof rawIndex.thumbs === "object") {
      for (const [ext, stems] of Object.entries(rawIndex.thumbs)) {
        if (!Array.isArray(stems)) continue;
        for (const stem of stems) {
          if (typeof stem === "string" && !manifestThumbExt.has(stem)) {
            manifestThumbExt.set(stem, ext.toLowerCase());
          }
        }
      }
    }
    if (Array.isArray(rawIndex.spriteFallbacks)) {
      for (const stem of rawIndex.spriteFallbacks) {
        if (typeof stem === "string") manifestSpriteFallback.add(stem);
      }
    }
  }

  // 1. Cross-check catalog items against generated sprites and thumbs
  const recoverableMissingWebSprites: { id: number; type: string; imgName: string; name: string; hasThumb: boolean }[] = [];
  const deprecatedOrNoUpstreamSwf: { id: number; type: string; imgName: string; name: string; hasThumb: boolean }[] = [];
  const expectedUpstreamMissing: { id: number; type: string; imgName: string; name: string }[] = [];
  const mobileOnlyMissingSprites: number[] = [];

  for (const it of items) {
    if (!it.imgName) continue;
    if (validSprites.has(it.imgName)) continue;
    if (it.onlyMobile) {
      mobileOnlyMissingSprites.push(it.id);
      continue;
    }

    if (upstreamSwfStems.size > 0) {
      const isDeprecatedOrNoSwf =
        !it.inStore &&
        (it.name.includes("(Erase)") ||
          (it.id >= 49987 && it.id <= 50030) ||
          !upstreamSwfStems.has(it.imgName));
      if (isDeprecatedOrNoSwf) {
        deprecatedOrNoUpstreamSwf.push({
          id: it.id,
          type: it.type,
          imgName: it.imgName,
          name: it.name,
          hasThumb: thumbsExt.has(it.imgName)
        });
      } else {
        recoverableMissingWebSprites.push({
          id: it.id,
          type: it.type,
          imgName: it.imgName,
          name: it.name,
          hasThumb: thumbsExt.has(it.imgName)
        });
      }
    } else if (!it.inStore && !thumbsExt.has(it.imgName)) {
      expectedUpstreamMissing.push({ id: it.id, type: it.type, imgName: it.imgName, name: it.name });
    } else if (!it.inStore && (it.name.includes("(Erase)") || (it.id >= 49987 && it.id <= 50030))) {
      deprecatedOrNoUpstreamSwf.push({
        id: it.id,
        type: it.type,
        imgName: it.imgName,
        name: it.name,
        hasThumb: thumbsExt.has(it.imgName)
      });
    } else {
      recoverableMissingWebSprites.push({
        id: it.id,
        type: it.type,
        imgName: it.imgName,
        name: it.name,
        hasThumb: thumbsExt.has(it.imgName)
      });
    }
  }

  // 2. Cross-check all map JSONs
  const mapItemsMissingSprite: { itemId: number; imgName: string; maps: string[] }[] = [];
  const missingByItemId = new Map<number, { imgName: string; maps: Set<string> }>();
  for (const mp of walkJsonFiles(mapsDir)) {
    const raw = JSON.parse(fs.readFileSync(mp, "utf-8")) as {
      items?: unknown[];
      maps?: { items?: unknown[] }[];
    };
    const arr = Array.isArray(raw.maps) ? (raw.maps[0]?.items ?? []) : (raw.items ?? []);
    const relMap = path.relative(mapsDir, mp);
    for (const row of arr) {
      if (!Array.isArray(row) || row.length === 0) continue;
      const iid = Number(row[0]);
      const it = itemsById.get(iid);
      if (!it || !validSprites.has(it.imgName)) {
        const entry = missingByItemId.get(iid) ?? {
          imgName: it?.imgName ?? "<unknown>",
          maps: new Set<string>()
        };
        entry.maps.add(relMap);
        missingByItemId.set(iid, entry);
      }
    }
  }
  for (const [itemId, info] of missingByItemId) {
    mapItemsMissingSprite.push({ itemId, imgName: info.imgName, maps: Array.from(info.maps).sort() });
  }

  // 3. Cross-check thumbs-index.json against disk and ensure paths.ts has no hardcoded sets
  const wrongThumbExt = Array.from(thumbsExt.entries())
    .filter(([stem, ext]) => manifestThumbExt.get(stem) !== ext)
    .map(([stem]) => stem)
    .sort();
  const staleThumbEntry = Array.from(manifestThumbExt.keys())
    .filter((stem) => !thumbsExt.has(stem))
    .sort();
  const missingSpriteFallback = Array.from(validSprites.keys())
    .filter((s) => !thumbsExt.has(s) && !manifestSpriteFallback.has(s))
    .sort();
  const staleSpriteFallback = Array.from(manifestSpriteFallback)
    .filter((s) => thumbsExt.has(s) || !validSprites.has(s))
    .sort();

  // 4. Atlas quality checks (packScale, composite 640 clip, tiny loop buildings, unit f1 vs f6)
  const missingPackScale: string[] = [];
  const compositeNear640: { id: string; maxOrigDim: number }[] = [];
  const tinyLoopBuildings: { id: string; widthTiles: number; origW: number; origH: number }[] = [];
  const brokenUnitIdle: { id: string; reason: string }[] = [];

  for (const [id, meta] of validSprites) {
    if (typeof meta.packScale !== "number" || meta.packScale <= 0) {
      missingPackScale.push(id);
    }
    const ps = meta.packScale && meta.packScale > 0 ? meta.packScale : 1;

    let maxCompOrig = 0;
    for (const [fk, fr] of Object.entries(meta.frames)) {
      if (fk.startsWith("c_")) {
        maxCompOrig = Math.max(maxCompOrig, fr.w / ps, fr.h / ps);
      }
    }
    if (maxCompOrig >= 638 && maxCompOrig <= 642) {
      compositeNear640.push({ id, maxOrigDim: Math.round(maxCompOrig) });
    }

    const linkedItems = itemsByImg.get(id) ?? [];
    const isBuilding = linkedItems.some((i) => i.type === "b");
    const isUnit = linkedItems.some((i) => i.type === "u");

    if (isBuilding && meta.animMode === "loop") {
      const f1 = meta.animations.f1?.frames ?? [];
      const fr0 = f1[0] ? meta.frames[f1[0]] : undefined;
      const wTiles = Math.max(...linkedItems.filter((i) => i.type === "b").map((i) => i.width), 1);
      if (fr0 && wTiles >= 2 && fr0.w / ps < wTiles * 108 * 0.45) {
        tinyLoopBuildings.push({
          id,
          widthTiles: wTiles,
          origW: Math.round(fr0.w / ps),
          origH: Math.round(fr0.h / ps)
        });
      }
    }

    if (isUnit) {
      const f1 = meta.animations.f1?.frames ?? [];
      const f6 = meta.animations.f6?.frames ?? [];
      if (f1.length === 0) {
        brokenUnitIdle.push({ id, reason: "missing_f1" });
      } else if (f6.length > 0) {
        const fr1 = meta.frames[f1[0]!];
        const fr6 = meta.frames[f6[0]!];
        if (fr1 && fr6) {
          const m1 = Math.max(fr1.w, fr1.h);
          const m6 = Math.max(fr6.w, fr6.h);
          if (m6 > 0 && m1 / m6 < 0.58) {
            brokenUnitIdle.push({ id, reason: `tiny_f1(${fr1.w}x${fr1.h}_vs_${fr6.w}x${fr6.h})` });
          }
        }
      }
    }
  }

  const pathsMismatchCount =
    (manifestMissing ? 1 : 0) +
    hardcodedSetsInPathsTs.length +
    wrongThumbExt.length +
    staleThumbEntry.length +
    missingSpriteFallback.length +
    staleSpriteFallback.length;

  const report = {
    totals: {
      catalogItems: items.length,
      validSprites: validSprites.size,
      thumbs: thumbsExt.size,
      brokenAtlases: brokenAtlases.length,
      expectedUpstreamMissing: expectedUpstreamMissing.length,
      deprecatedOrNoUpstreamSwf: deprecatedOrNoUpstreamSwf.length,
      mobileOnlyMissingSprites: mobileOnlyMissingSprites.length
    },
    recoverableMissingWebSprites,
    deprecatedOrNoUpstreamSwf,
    mapItemsMissingSprite,
    pathsMismatches: {
      manifestMissing,
      hardcodedSetsInPathsTs,
      wrongThumbExt,
      staleThumbEntry,
      missingSpriteFallback,
      staleSpriteFallback
    },
    atlasQuality: {
      missingPackScaleCount: missingPackScale.length,
      missingPackScaleSample: missingPackScale.slice(0, 20),
      compositeNear640Count: compositeNear640.length,
      compositeNear640Sample: compositeNear640.slice(0, 20),
      tinyLoopBuildings,
      brokenUnitIdle
    }
  };

  const reportPath = path.join(GENERATED_ASSETS_DIR, "assets-audit-report.json");
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

  console.log("[audit-missing-assets] Summary:", {
    validSprites: validSprites.size,
    thumbs: thumbsExt.size,
    brokenAtlases: brokenAtlases.length,
    recoverableMissingWebSprites: recoverableMissingWebSprites.length,
    deprecatedOrNoUpstreamSwf: deprecatedOrNoUpstreamSwf.length,
    mapItemsMissingSprite: mapItemsMissingSprite.length,
    pathsMismatches: pathsMismatchCount,
    missingPackScale: missingPackScale.length,
    compositeNear640: compositeNear640.length,
    tinyLoopBuildings: tinyLoopBuildings.length,
    brokenUnitIdle: brokenUnitIdle.length
  });

  if (manifestMissing) {
    console.error("[audit-missing-assets] Missing assets/generated/thumbs-index.json. Run 'pnpm assets:verify' first.");
  }
  if (hardcodedSetsInPathsTs.length > 0) {
    console.error("[audit-missing-assets] Hardcoded sets still present in apps/web/src/api/paths.ts:", hardcodedSetsInPathsTs);
  }
  if (recoverableMissingWebSprites.length > 0) {
    console.error("[audit-missing-assets] Recoverable missing web sprites:", recoverableMissingWebSprites);
  }
  if (mapItemsMissingSprite.length > 0) {
    console.error("[audit-missing-assets] Map items missing sprites:", mapItemsMissingSprite);
  }
  if (tinyLoopBuildings.length > 0) {
    console.warn("[audit-missing-assets] Tiny loop buildings:", tinyLoopBuildings);
  }
  if (brokenUnitIdle.length > 0) {
    console.error("[audit-missing-assets] Units with missing/tiny idle f1:", brokenUnitIdle);
  }

  if (
    manifestMissing ||
    hardcodedSetsInPathsTs.length > 0 ||
    brokenAtlases.length > 0 ||
    recoverableMissingWebSprites.length > 0 ||
    mapItemsMissingSprite.length > 0 ||
    pathsMismatchCount > 0 ||
    missingPackScale.length > 0 ||
    brokenUnitIdle.length > 0
  ) {
    process.exit(1);
  }
}

main();
