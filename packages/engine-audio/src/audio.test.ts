import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AUDIO_PREFS_STORAGE_KEY,
  AudioManager,
  DEFAULT_AUDIO_PREFERENCES,
  MUSIC_TRACK_FILES,
  SFX_NAMES,
  loadAudioPreferences,
  resolveContextualMusicTrack,
  saveAudioPreferences,
  type StorageLike
} from "./index.js";

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      data.set(key, value);
    }
  };
}

function createFakeAudioContextClass() {
  const startedSources: unknown[] = [];

  class FakeGainNode {
    gain = {
      value: 1,
      setValueAtTime: vi.fn((val: number) => {
        this.gain.value = val;
      })
    };
    connect = vi.fn();
  }

  class FakeBufferSource {
    buffer: unknown = null;
    onended: (() => void) | null = null;
    connect = vi.fn();
    start = vi.fn(() => {
      startedSources.push(this);
    });
  }

  class FakeAudioContext {
    state: AudioContextState = "running";
    currentTime = 0;
    destination = {};
    createGain = vi.fn(() => new FakeGainNode());
    createBufferSource = vi.fn(() => new FakeBufferSource());
    decodeAudioData = vi.fn(async (arr: ArrayBuffer) => ({ byteLength: arr.byteLength }) as unknown as AudioBuffer);
    resume = vi.fn(async () => undefined);
    close = vi.fn(async () => undefined);
  }

  return { FakeAudioContext, startedSources };
}

describe("@sef/engine-audio — Catalog, Contextual Music, Persistence & 404 Caching", () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalFetch = globalThis.fetch;
  const originalAudio = (globalThis as { Audio?: unknown }).Audio;
  const originalLocalStorage = (globalThis as { localStorage?: unknown }).localStorage;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
    globalThis.fetch = originalFetch;
    if (originalAudio === undefined) {
      delete (globalThis as { Audio?: unknown }).Audio;
    } else {
      (globalThis as { Audio?: unknown }).Audio = originalAudio;
    }
    if (originalLocalStorage === undefined) {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    } else {
      (globalThis as { localStorage?: unknown }).localStorage = originalLocalStorage;
    }
  });

  it("registers all 35 extracted SFX (including the 13 previously missing) and all 7 music tracks", () => {
    const entries = Object.entries(SFX_NAMES);
    expect(entries).toHaveLength(35);

    const uniqueValues = new Set<string>(Object.values(SFX_NAMES));
    expect(uniqueValues.size).toBe(35);

    const previouslyMissing = [
      "Aguila1Sound",
      "BallSound",
      "Barco2Sound",
      "CatapMuerteSound",
      "RockdrillerSound",
      "ThreeHeaded_Beam",
      "ThreeHeaded_Dead",
      "ThreeHeaded_EnergyBalls",
      "ThreeHeaded_GroarBig",
      "ThreeHeaded_GroarSmall",
      "ThreeHeaded_Move",
      "ThreeHeaded_Poison",
      "ThreeHeaded_Whirlwind"
    ];
    for (const sfx of previouslyMissing) {
      expect(uniqueValues.has(sfx)).toBe(true);
    }

    expect(Object.keys(MUSIC_TRACK_FILES).sort()).toEqual([
      "assault",
      "battle",
      "quest",
      "ship",
      "survival",
      "trollcamp",
      "village"
    ]);
  });

  it("resolves contextual music across all 7 tracks without hardcoding quest IDs", () => {
    // 1. Calm home village
    expect(resolveContextualMusicTrack({ mode: "village", biome: "terreno", mapRace: "h" })).toBe("village");

    // 2. Active village combat triggers battle
    expect(resolveContextualMusicTrack({ mode: "village", biome: "terreno", inCombat: true })).toBe("battle");

    // 3. PvP & Survival
    expect(resolveContextualMusicTrack({ mode: "pvp", biome: "terreno" })).toBe("assault");
    expect(resolveContextualMusicTrack({ mode: "survival", biome: "terrenodesierto" })).toBe("survival");

    // 4. Standard quest
    expect(
      resolveContextualMusicTrack({
        mode: "quest",
        biome: "terreno",
        mapRace: "h",
        trollEnemyCount: 1,
        totalCombatEnemies: 30,
        navalItemCount: 0
      })
    ).toBe("quest");

    // 5. Troll camp quest (majority troll enemies or troll race map) & troll village/visit
    expect(
      resolveContextualMusicTrack({
        mode: "quest",
        biome: "terreno",
        trollEnemyCount: 10,
        totalCombatEnemies: 11
      })
    ).toBe("trollcamp");
    expect(resolveContextualMusicTrack({ mode: "village", biome: "terreno", mapRace: "t" })).toBe("trollcamp");
    expect(resolveContextualMusicTrack({ mode: "visit", biome: "terreno", mapRace: "t" })).toBe("trollcamp");

    // 6. Ship / sea theme in terrenomar2 biome or Atlantis/naval quest (>= 3 naval items),
    // but a single decorative boat does not override standard quest music
    expect(resolveContextualMusicTrack({ mode: "village", biome: "terrenomar2", mapRace: "h" })).toBe("ship");
    expect(resolveContextualMusicTrack({ mode: "visit", biome: "terrenomar2", mapRace: "h" })).toBe("ship");
    expect(resolveContextualMusicTrack({ mode: "quest", biome: "terrenomar2" })).toBe("ship");
    expect(
      resolveContextualMusicTrack({
        mode: "quest",
        biome: "terreno",
        navalItemCount: 775,
        trollEnemyCount: 2,
        totalCombatEnemies: 114
      })
    ).toBe("ship");
    expect(
      resolveContextualMusicTrack({
        mode: "quest",
        biome: "terreno",
        navalItemCount: 1,
        trollEnemyCount: 0,
        totalCombatEnemies: 50
      })
    ).toBe("quest");
  });

  it("persists and restores mute/volume preferences in localStorage with clamping and corrupt-data fallbacks", () => {
    const storage = createMemoryStorage();

    const manager1 = new AudioManager("/assets/audio", { storage });
    expect(manager1.getState()).toMatchObject(DEFAULT_AUDIO_PREFERENCES);

    manager1.setMusicEnabled(false);
    manager1.setSfxEnabled(false);
    manager1.setMusicVolume(1.8);
    manager1.setSfxVolume(-0.4);
    manager1.setMusicVolume(Number.NaN);
    manager1.setSfxVolume(Number.POSITIVE_INFINITY);

    expect(manager1.getState()).toMatchObject({
      musicEnabled: false,
      sfxEnabled: false,
      musicVolume: 1,
      sfxVolume: 0
    });

    const rawSaved = storage.getItem(AUDIO_PREFS_STORAGE_KEY);
    expect(rawSaved).not.toBeNull();

    // New AudioManager instance restores persisted preferences
    const manager2 = new AudioManager("/assets/audio", { storage });
    expect(manager2.getState()).toMatchObject({
      musicEnabled: false,
      sfxEnabled: false,
      musicVolume: 1,
      sfxVolume: 0
    });

    // Implicit globalThis.localStorage fallback works when options.storage is omitted
    (globalThis as { localStorage?: unknown }).localStorage = storage;
    saveAudioPreferences({ musicEnabled: true, sfxEnabled: false, musicVolume: 0.25, sfxVolume: 0.5 });
    expect(loadAudioPreferences()).toEqual({
      musicEnabled: true,
      sfxEnabled: false,
      musicVolume: 0.25,
      sfxVolume: 0.5
    });

    // Corrupt JSON and invalid types fall back cleanly
    const corruptStorage = createMemoryStorage({ [AUDIO_PREFS_STORAGE_KEY]: "{not-valid-json" });
    expect(loadAudioPreferences(corruptStorage)).toEqual(DEFAULT_AUDIO_PREFERENCES);

    const partialInvalidStorage = createMemoryStorage({
      [AUDIO_PREFS_STORAGE_KEY]: JSON.stringify({
        musicEnabled: "yes",
        sfxEnabled: false,
        musicVolume: Number.NaN,
        sfxVolume: 0.35
      })
    });
    expect(loadAudioPreferences(partialInvalidStorage)).toEqual({
      musicEnabled: DEFAULT_AUDIO_PREFERENCES.musicEnabled,
      sfxEnabled: false,
      musicVolume: DEFAULT_AUDIO_PREFERENCES.musicVolume,
      sfxVolume: 0.35
    });

    // Throwing storage never crashes AudioManager or helpers
    const brokenStorage: StorageLike = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      }
    };
    expect(loadAudioPreferences(brokenStorage)).toEqual(DEFAULT_AUDIO_PREFERENCES);
    expect(() => {
      const m = new AudioManager("/assets/audio", { storage: brokenStorage });
      m.setMusicEnabled(false);
      m.setSfxVolume(0.2);
    }).not.toThrow();
  });

  it("caches 404/410 missing SFX without re-fetching, retries transient failures, and skips fetch when muted", async () => {
    const { FakeAudioContext, startedSources } = createFakeAudioContextClass();
    (globalThis as { window?: unknown }).window = { AudioContext: FakeAudioContext };

    let nowMs = 100;
    vi.spyOn(performance, "now").mockImplementation(() => nowMs);

    const fetchMock = vi.fn<typeof fetch>();
    globalThis.fetch = fetchMock;

    const manager = new AudioManager("/assets/audio", { storage: null });

    // 1. Permanent 404 should only be fetched once across repeated playSfx calls
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await manager.playSfx("MissingSound");
    expect(manager.isSfxMissing("MissingSound")).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    nowMs += 200;
    await manager.playSfx("MissingSound");
    nowMs += 200;
    await manager.playSfx("MissingSound");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 2. Transient 503 and network errors should NOT mark SFX as missing; subsequent call retries and plays
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    nowMs += 200;
    await manager.playSfx("FlakySound");
    expect(manager.isSfxMissing("FlakySound")).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(startedSources).toHaveLength(0);

    fetchMock.mockRejectedValueOnce(new Error("Network error"));
    nowMs += 200;
    await manager.playSfx("FlakySound");
    expect(manager.isSfxMissing("FlakySound")).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(startedSources).toHaveLength(0);

    fetchMock.mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }));
    nowMs += 200;
    await manager.playSfx("FlakySound");
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(startedSources).toHaveLength(1);

    // 3. When SFX is muted (including via persisted prefs), playSfx performs zero fetches
    const mutedStorage = createMemoryStorage({
      [AUDIO_PREFS_STORAGE_KEY]: JSON.stringify({
        musicEnabled: true,
        sfxEnabled: false,
        musicVolume: 0.45,
        sfxVolume: 0.7
      })
    });
    const mutedManager = new AudioManager("/assets/audio", { storage: mutedStorage });
    nowMs += 200;
    await mutedManager.playSfx("ButtonClickSound");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
