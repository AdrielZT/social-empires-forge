import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { buildThumbsIndex, writeThumbsIndex } from "./verify-manifest.js";

const SRC_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SRC_DIR, "../../..");

interface PreparePagesModule {
  buildThumbsIndex: (generatedAssetsDir: string) => {
    version: string;
    thumbs: Record<string, string[]>;
    spriteFallbacks: string[];
  };
  syncThumbsIndex: (
    generatedAssetsDir: string,
    distDir?: string
  ) => {
    version: string;
    thumbs: Record<string, string[]>;
    spriteFallbacks: string[];
  } | null;
}

function createFakeAssetsFixture(baseDir: string): void {
  const thumbsDir = path.join(baseDir, "ui", "thumbs");
  const spritesDir = path.join(baseDir, "sprites");
  fs.mkdirSync(thumbsDir, { recursive: true });
  fs.mkdirSync(spritesDir, { recursive: true });

  fs.writeFileSync(path.join(baseDir, "manifest.json"), JSON.stringify({ version: "1.4.07" }));

  // Thumbnails with multiple extensions, precedence check, and non-image noise
  fs.writeFileSync(path.join(thumbsDir, "casa1.jpg"), "jpg");
  fs.writeFileSync(path.join(thumbsDir, "thor_altar.png"), "png");
  fs.writeFileSync(path.join(thumbsDir, "banner.webp"), "webp");
  fs.writeFileSync(path.join(thumbsDir, "dup_item.png"), "png");
  fs.writeFileSync(path.join(thumbsDir, "dup_item.jpg"), "jpg");
  fs.writeFileSync(path.join(thumbsDir, ".DS_Store"), "noise");
  fs.writeFileSync(path.join(thumbsDir, "notes.txt"), "noise");

  // Valid sprite that ALSO has a thumb -> must NOT appear in spriteFallbacks
  fs.writeFileSync(path.join(spritesDir, "casa1.atlas.json"), JSON.stringify({ atlasImage: "sprites/casa1.webp" }));
  fs.writeFileSync(path.join(spritesDir, "casa1.webp"), "webp-bytes");

  // Valid sprite WITHOUT thumb -> MUST appear in spriteFallbacks
  fs.writeFileSync(
    path.join(spritesDir, "1254_eggphoenix.atlas.json"),
    JSON.stringify({ atlasImage: "sprites/1254_eggphoenix.webp" })
  );
  fs.writeFileSync(path.join(spritesDir, "1254_eggphoenix.webp"), "webp-bytes");

  // Valid sprite with non-matching atlasImage filename -> MUST appear in spriteFallbacks
  fs.writeFileSync(
    path.join(spritesDir, "terrenodesierto.atlas.json"),
    JSON.stringify({ atlasImage: "sprites/terreno_custom.webp" })
  );
  fs.writeFileSync(path.join(spritesDir, "terreno_custom.webp"), "webp-bytes");

  // Sprite with missing .webp -> MUST be excluded
  fs.writeFileSync(
    path.join(spritesDir, "broken_missing.atlas.json"),
    JSON.stringify({ atlasImage: "sprites/broken_missing.webp" })
  );

  // Sprite with empty 0-byte .webp -> MUST be excluded
  fs.writeFileSync(
    path.join(spritesDir, "broken_empty.atlas.json"),
    JSON.stringify({ atlasImage: "sprites/broken_empty.webp" })
  );
  fs.writeFileSync(path.join(spritesDir, "broken_empty.webp"), "");
}

describe("@sef/asset-pipeline — compact thumbs-index.json generation", () => {
  it("builds deterministic thumbs-index.json excluding thumbs from spriteFallbacks and broken atlases", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sef_thumbs_verify_"));
    try {
      const assetsDir = path.join(tmpDir, "assets-generated");
      createFakeAssetsFixture(assetsDir);

      const written = writeThumbsIndex(assetsDir);
      const onDisk = JSON.parse(fs.readFileSync(path.join(assetsDir, "thumbs-index.json"), "utf-8"));

      expect(written).toEqual({
        version: "1.4.07",
        thumbs: {
          jpg: ["casa1", "dup_item"],
          png: ["thor_altar"],
          webp: ["banner"]
        },
        spriteFallbacks: ["1254_eggphoenix", "terrenodesierto"]
      });
      expect(onDisk).toEqual(written);
      expect(buildThumbsIndex(assetsDir, { validSpriteIds: ["casa1", "extra_sprite"] })).toEqual({
        version: "1.4.07",
        thumbs: {
          jpg: ["casa1", "dup_item"],
          png: ["thor_altar"],
          webp: ["banner"]
        },
        spriteFallbacks: ["extra_sprite"]
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("matches scripts/prepare-pages.mjs output and syncs thumbs-index.json to both generated and dist/assets", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sef_thumbs_pages_"));
    try {
      const assetsDir = path.join(tmpDir, "generated");
      const distDir = path.join(tmpDir, "web-dist");
      createFakeAssetsFixture(assetsDir);

      const preparePagesUrl = pathToFileURL(path.join(REPO_ROOT, "scripts", "prepare-pages.mjs")).href;
      const preparePages = (await import(preparePagesUrl)) as PreparePagesModule;

      const expected = buildThumbsIndex(assetsDir);
      const fromPages = preparePages.buildThumbsIndex(assetsDir);
      expect(fromPages).toEqual(expected);

      const synced = preparePages.syncThumbsIndex(assetsDir, distDir);
      expect(synced).toEqual(expected);

      const generatedFile = path.join(assetsDir, "thumbs-index.json");
      const distFile = path.join(distDir, "assets", "thumbs-index.json");
      expect(fs.existsSync(generatedFile)).toBe(true);
      expect(fs.existsSync(distFile)).toBe(true);
      expect(JSON.parse(fs.readFileSync(distFile, "utf-8"))).toEqual(expected);

      // Does not throw if generated assets directory is absent
      expect(preparePages.syncThumbsIndex(path.join(tmpDir, "missing-assets"), distDir)).toBeNull();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
