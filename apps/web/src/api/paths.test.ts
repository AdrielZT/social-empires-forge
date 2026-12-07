import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BASE_URL,
  isThumbsIndexLoaded,
  loadThumbsIndex,
  resolveThumbKind,
  setThumbsIndex,
  thumbUrl,
  thumbsIndexUrl
} from "./paths.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("@sef/web paths — manifest-driven thumb resolution", () => {
  beforeEach(() => {
    setThumbsIndex(null);
  });

  it("contains zero hardcoded asset stem lists in apps/web/src/api/paths.ts", () => {
    const src = fs.readFileSync(path.join(__dirname, "paths.ts"), "utf-8");
    expect(src).not.toMatch(/\bPNG_THUMB_STEMS\b/);
    expect(src).not.toMatch(/\bSPRITE_FALLBACK_THUMBS\b/);
    expect(src).not.toMatch(/\bNO_THUMB_OR_SPRITE\b/);
  });

  it("uses safe default resolution before thumbs-index.json is loaded", () => {
    expect(isThumbsIndexLoaded()).toBe(false);
    expect(resolveThumbKind("")).toBe("fallback");
    expect(resolveThumbKind("casa1")).toBe("thumb");
    expect(thumbUrl("casa1")).toBe(`${BASE_URL}assets/ui/thumbs/casa1.jpg`);
  });

  it("resolves jpg/png/webp thumbs, sprite fallbacks, and missing items cleanly from manifest", () => {
    setThumbsIndex({
      version: "1.4.07",
      thumbs: {
        jpg: ["casa1", "caballero"],
        png: ["thor_altar"],
        webp: ["custom_badge"]
      },
      spriteFallbacks: ["1254_eggphoenix", "terrenodesierto"]
    });

    expect(isThumbsIndexLoaded()).toBe(true);
    expect(resolveThumbKind("casa1")).toBe("thumb");
    expect(thumbUrl("casa1")).toBe(`${BASE_URL}assets/ui/thumbs/casa1.jpg`);

    expect(resolveThumbKind("thor_altar")).toBe("thumb");
    expect(thumbUrl("thor_altar")).toBe(`${BASE_URL}assets/ui/thumbs/thor_altar.png`);

    expect(resolveThumbKind("custom_badge")).toBe("thumb");
    expect(thumbUrl("custom_badge")).toBe(`${BASE_URL}assets/ui/thumbs/custom_badge.webp`);

    expect(resolveThumbKind("1254_eggphoenix")).toBe("sprite");
    expect(resolveThumbKind("terrenodesierto")).toBe("sprite");

    expect(resolveThumbKind("1210_miniportal")).toBe("fallback");
    expect(resolveThumbKind("")).toBe("fallback");
  });

  it("loads and deduplicates thumbs-index.json via fetch", async () => {
    const payload = {
      version: "1.4.07",
      thumbs: {
        png: ["thor_altar"],
        jpg: ["casa1"]
      },
      spriteFallbacks: ["terreno"]
    };

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      expect(String(input)).toBe(thumbsIndexUrl());
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    });

    const [ok1, ok2] = await Promise.all([loadThumbsIndex(fetchMock), loadThumbsIndex(fetchMock)]);
    expect(ok1).toBe(true);
    expect(ok2).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(isThumbsIndexLoaded()).toBe(true);
    expect(resolveThumbKind("thor_altar")).toBe("thumb");
    expect(thumbUrl("thor_altar")).toBe(`${BASE_URL}assets/ui/thumbs/thor_altar.png`);
    expect(resolveThumbKind("terreno")).toBe("sprite");
    expect(resolveThumbKind("unknown_item")).toBe("fallback");

    // Subsequent call returns true immediately without hitting fetch again
    expect(await loadThumbsIndex(fetchMock)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("handles 404, malformed JSON, and network rejection gracefully and allows retry", async () => {
    const notFoundFetch = vi.fn<typeof fetch>(async () => new Response("Not Found", { status: 404 }));
    expect(await loadThumbsIndex(notFoundFetch)).toBe(false);
    expect(isThumbsIndexLoaded()).toBe(false);

    const malformedFetch = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ invalid: true }), { status: 200 })
    );
    expect(await loadThumbsIndex(malformedFetch)).toBe(false);
    expect(isThumbsIndexLoaded()).toBe(false);

    const networkErrorFetch = vi.fn<typeof fetch>(async () => {
      throw new Error("offline");
    });
    expect(await loadThumbsIndex(networkErrorFetch)).toBe(false);
    expect(isThumbsIndexLoaded()).toBe(false);

    // Retry succeeds when endpoint recovers
    const okFetch = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify({ version: "1.4.07", thumbs: { jpg: ["casa1"] }, spriteFallbacks: [] }), {
          status: 200
        })
    );
    expect(await loadThumbsIndex(okFetch)).toBe(true);
    expect(isThumbsIndexLoaded()).toBe(true);
    expect(resolveThumbKind("casa1")).toBe("thumb");
  });
});
