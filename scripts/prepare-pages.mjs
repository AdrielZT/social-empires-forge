import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const basePath = process.env.VITE_BASE_PATH ?? "/social-empires-forge/";
const webDistDir = path.join(REPO_ROOT, "apps", "web", "dist");
const gameDataSrcDir = path.join(REPO_ROOT, "packages", "game-data", "data");
const gameDataDestDir = path.join(webDistDir, "game-data");

function buildMapsIndex(mapsDir) {
  if (!fs.existsSync(mapsDir)) return [];
  const entries = [];

  for (const fn of fs.readdirSync(mapsDir).sort()) {
    if (!fn.endsWith(".json")) continue;
    const stem = fn.replace(/\.json$/, "");
    entries.push({ key: stem, category: "village", label: stem, file: `maps/${fn}` });
  }

  const friendDir = path.join(mapsDir, "friend_static");
  if (fs.existsSync(friendDir)) {
    for (const fn of fs.readdirSync(friendDir).sort()) {
      if (!fn.endsWith(".json")) continue;
      const stem = fn.replace(/\.save\.json$/, "").replace(/\.json$/, "");
      entries.push({
        key: `friend/${stem}`,
        category: "friend",
        label: `Amigo: ${stem}`,
        file: `maps/friend_static/${fn}`
      });
    }
  }

  const questsDir = path.join(mapsDir, "quests");
  const quests1407Dir = path.join(mapsDir, "quests_1407");
  if (fs.existsSync(questsDir)) {
    for (const fn of fs.readdirSync(questsDir).sort()) {
      if (!fn.endsWith(".json")) continue;
      const stem = fn.replace(/\.save\.json$/, "").replace(/\.json$/, "");
      const override1407 = path.join(quests1407Dir, `${stem}.save.json`);
      const file = fs.existsSync(override1407) ? `maps/quests_1407/${stem}.save.json` : `maps/quests/${fn}`;
      entries.push({
        key: `quest/${stem}`,
        category: "quest",
        label: `Quest ${stem}`,
        file
      });
    }
  }

  return entries;
}

const THUMB_EXT_ORDER = ["jpg", "png", "jpeg", "webp"];

function resolveManifestVersion(generatedAssetsDir) {
  const manifestPath = path.join(generatedAssetsDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) return "1.4.07";
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
    return typeof parsed?.version === "string" && parsed.version.length > 0 ? parsed.version : "1.4.07";
  } catch {
    return "1.4.07";
  }
}

export function buildThumbsIndex(generatedAssetsDir) {
  const thumbsDir = path.join(generatedAssetsDir, "ui", "thumbs");
  const spritesDir = path.join(generatedAssetsDir, "sprites");
  const thumbExtByStem = new Map();

  if (fs.existsSync(thumbsDir)) {
    for (const fn of fs.readdirSync(thumbsDir).sort()) {
      const dot = fn.lastIndexOf(".");
      if (dot <= 0) continue;
      const stem = fn.slice(0, dot);
      const ext = fn.slice(dot + 1).toLowerCase();
      const nextRank = THUMB_EXT_ORDER.indexOf(ext);
      if (nextRank < 0) continue;

      const existingExt = thumbExtByStem.get(stem);
      if (!existingExt) {
        thumbExtByStem.set(stem, ext);
      } else {
        const prevRank = THUMB_EXT_ORDER.indexOf(existingExt);
        if (nextRank < prevRank) {
          thumbExtByStem.set(stem, ext);
        }
      }
    }
  }

  const grouped = new Map();
  for (const [stem, ext] of thumbExtByStem) {
    let list = grouped.get(ext);
    if (!list) {
      list = [];
      grouped.set(ext, list);
    }
    list.push(stem);
  }

  const thumbs = {};
  for (const ext of Array.from(grouped.keys()).sort()) {
    const list = grouped.get(ext);
    if (list && list.length > 0) {
      thumbs[ext] = list.sort();
    }
  }

  const spriteFallbackSet = new Set();
  if (fs.existsSync(spritesDir)) {
    for (const fn of fs.readdirSync(spritesDir).sort()) {
      if (!fn.endsWith(".atlas.json")) continue;
      const id = fn.replace(/\.atlas\.json$/, "");
      if (thumbExtByStem.has(id)) continue;

      const defaultWebp = path.join(spritesDir, `${id}.webp`);
      let hasValidImage = false;
      try {
        if (fs.existsSync(defaultWebp) && fs.statSync(defaultWebp).size > 0) {
          hasValidImage = true;
        } else {
          const parsed = JSON.parse(fs.readFileSync(path.join(spritesDir, fn), "utf-8"));
          if (parsed && typeof parsed.atlasImage === "string" && parsed.atlasImage.length > 0) {
            const imgPath = path.join(generatedAssetsDir, parsed.atlasImage);
            if (fs.existsSync(imgPath) && fs.statSync(imgPath).size > 0) {
              hasValidImage = true;
            }
          }
        }
      } catch {
        hasValidImage = false;
      }

      if (hasValidImage) {
        spriteFallbackSet.add(id);
      }
    }
  }

  return {
    version: resolveManifestVersion(generatedAssetsDir),
    thumbs,
    spriteFallbacks: Array.from(spriteFallbackSet).sort()
  };
}

export function syncThumbsIndex(generatedAssetsDir, distDir = webDistDir) {
  if (!fs.existsSync(generatedAssetsDir)) {
    console.log(`[prepare-pages] Skipping thumbs-index.json (${generatedAssetsDir} not found)`);
    return null;
  }
  const index = buildThumbsIndex(generatedAssetsDir);
  const raw = JSON.stringify(index);
  fs.writeFileSync(path.join(generatedAssetsDir, "thumbs-index.json"), raw);

  const distAssetsDir = path.join(distDir, "assets");
  fs.mkdirSync(distAssetsDir, { recursive: true });
  fs.writeFileSync(path.join(distAssetsDir, "thumbs-index.json"), raw);
  return index;
}

function main() {
  console.log(`[prepare-pages] Building @sef/web in static mode (VITE_BASE_PATH=${basePath})...`);
  const pnpmBin = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  execFileSync(pnpmBin, ["--filter", "@sef/web", "build"], {
    cwd: REPO_ROOT,
    stdio: "inherit",
    env: {
      ...process.env,
      VITE_BASE_PATH: basePath,
      VITE_STATIC_MODE: "true"
    }
  });

  if (!fs.existsSync(gameDataSrcDir)) {
    throw new Error(`Missing compiled game data at ${gameDataSrcDir}`);
  }

  fs.rmSync(gameDataDestDir, { recursive: true, force: true });
  fs.cpSync(gameDataSrcDir, gameDataDestDir, { recursive: true });

  const mapsIndex = buildMapsIndex(path.join(gameDataSrcDir, "maps"));
  fs.writeFileSync(
    path.join(gameDataDestDir, "maps-index.json"),
    JSON.stringify({ maps: mapsIndex }, null, 2)
  );

  // Prevent GitHub Pages Jekyll from ignoring files/folders starting with underscore
  fs.writeFileSync(path.join(webDistDir, ".nojekyll"), "");

  const thumbsIndex = syncThumbsIndex(path.join(REPO_ROOT, "assets", "generated"), webDistDir);
  const thumbsCount = thumbsIndex
    ? Object.values(thumbsIndex.thumbs).reduce((acc, arr) => acc + arr.length, 0)
    : 0;

  console.log(
    `[prepare-pages] Copied game-data, indexed ${mapsIndex.length} maps` +
      (thumbsIndex ? `, synced thumbs-index.json (${thumbsCount} thumbs, ${thumbsIndex.spriteFallbacks.length} fallbacks)` : "") +
      ` into ${webDistDir}`
  );
}

function isMainEntrypoint() {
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
