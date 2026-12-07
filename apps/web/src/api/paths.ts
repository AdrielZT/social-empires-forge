const rawBase = import.meta.env?.BASE_URL || "/";

export const BASE_URL = rawBase.endsWith("/") ? rawBase : `${rawBase}/`;
export const IS_STATIC_MODE = import.meta.env?.VITE_STATIC_MODE === "true";

export type ThumbResolutionKind = "thumb" | "sprite" | "fallback";

export interface ThumbsIndex {
  version?: string;
  thumbs: Record<string, string[]>;
  spriteFallbacks: string[];
}

let thumbExtByStem: Map<string, string> | null = null;
let spriteFallbackStems: Set<string> | null = null;
let thumbsIndexLoadPromise: Promise<boolean> | null = null;

export function thumbsIndexUrl(): string {
  return `${BASE_URL}assets/thumbs-index.json`;
}

export function isThumbsIndexLoaded(): boolean {
  return thumbExtByStem !== null;
}

export function setThumbsIndex(index: ThumbsIndex | null): void {
  if (index === null) {
    thumbExtByStem = null;
    spriteFallbackStems = null;
    thumbsIndexLoadPromise = null;
    return;
  }

  const nextMap = new Map<string, string>();
  for (const [rawExt, stems] of Object.entries(index.thumbs)) {
    const ext = rawExt.toLowerCase();
    if (!Array.isArray(stems)) continue;
    for (const stem of stems) {
      if (typeof stem === "string" && stem.length > 0 && !nextMap.has(stem)) {
        nextMap.set(stem, ext);
      }
    }
  }

  const nextFallbacks = new Set<string>();
  for (const stem of index.spriteFallbacks) {
    if (typeof stem === "string" && stem.length > 0 && !nextMap.has(stem)) {
      nextFallbacks.add(stem);
    }
  }

  thumbExtByStem = nextMap;
  spriteFallbackStems = nextFallbacks;
}

function isValidThumbsIndex(value: unknown): value is ThumbsIndex {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (!record.thumbs || typeof record.thumbs !== "object" || Array.isArray(record.thumbs)) return false;
  if (!Array.isArray(record.spriteFallbacks)) return false;
  return true;
}

export async function loadThumbsIndex(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  if (thumbExtByStem !== null) return true;
  if (thumbsIndexLoadPromise) return thumbsIndexLoadPromise;

  let currentPromise: Promise<boolean> | null = null;
  currentPromise = (async (): Promise<boolean> => {
    try {
      const res = await fetchImpl(thumbsIndexUrl());
      if (!res.ok) {
        if (thumbsIndexLoadPromise === currentPromise) thumbsIndexLoadPromise = null;
        return false;
      }
      const raw: unknown = await res.json();
      if (!isValidThumbsIndex(raw)) {
        if (thumbsIndexLoadPromise === currentPromise) thumbsIndexLoadPromise = null;
        return false;
      }
      if (thumbsIndexLoadPromise !== currentPromise) return false;
      setThumbsIndex(raw);
      return true;
    } catch {
      if (thumbsIndexLoadPromise === currentPromise) thumbsIndexLoadPromise = null;
      return false;
    }
  })();

  thumbsIndexLoadPromise = currentPromise;
  return currentPromise;
}

export function resolveThumbKind(imgName: string): ThumbResolutionKind {
  if (!imgName) return "fallback";
  if (!thumbExtByStem) return "thumb";
  if (thumbExtByStem.has(imgName)) return "thumb";
  if (spriteFallbackStems?.has(imgName)) return "sprite";
  return "fallback";
}

export function assetsBaseUrl(): string {
  return `${BASE_URL}assets`;
}

export function audioBaseUrl(): string {
  return `${BASE_URL}assets/audio`;
}

export function dataUrl(relPath: string): string {
  return `${BASE_URL}game-data/${relPath.replace(/^\/+/, "")}`;
}

export function thumbUrl(imgName: string): string {
  const ext = thumbExtByStem?.get(imgName) ?? "jpg";
  return `${BASE_URL}assets/ui/thumbs/${encodeURIComponent(imgName)}.${ext}`;
}

export function spriteAtlasUrl(imgName: string): string {
  return `${BASE_URL}assets/sprites/${encodeURIComponent(imgName)}.atlas.json`;
}
