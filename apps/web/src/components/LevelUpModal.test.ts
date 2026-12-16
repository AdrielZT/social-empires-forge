import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { GameItem, LevelDef, MagicSpellDef } from "@sef/shared-types";
import {
  LEVEL_UP_PAGE_SIZE,
  buildLevelUpUnlockEntries,
  computeXpBarProgress,
  formatXpTooltip,
  getLevelUpUnlockedItems,
  getLevelUpUnlockedSpells,
  paginateLevelUpEntries
} from "./LevelUpModal.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "../../../../packages/game-data/data");

const realItems = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "items.json"), "utf-8")) as GameItem[];
const realMagics = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "magics.json"), "utf-8")) as MagicSpellDef[];
const realLevels = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "levels.json"), "utf-8")) as LevelDef[];

describe("@sef/web B3-08 — LevelUpModal unlocks, spells, pagination & level 100 XP bar", () => {
  it("returns all unlocked store items for a level without truncating at 8, prioritizing buildings before units", () => {
    const lvl8Human = getLevelUpUnlockedItems(realItems, 8, "h");
    expect(lvl8Human).toHaveLength(12);
    expect(lvl8Human.length).toBeGreaterThan(LEVEL_UP_PAGE_SIZE);

    const firstUnitIdx = lvl8Human.findIndex((it) => it.type === "u");
    if (firstUnitIdx !== -1) {
      expect(lvl8Human.slice(0, firstUnitIdx).every((it) => it.type === "b")).toBe(true);
      expect(lvl8Human.slice(firstUnitIdx).every((it) => it.type === "u")).toBe(true);
    }

    // Respects active map race while allowing shared "a" and "n" items
    const lvl1Human = getLevelUpUnlockedItems(realItems, 1, "h");
    const lvl1TrollReal = getLevelUpUnlockedItems(realItems, 1, "t");
    expect(lvl1Human.some((it) => it.race === "h")).toBe(true);
    expect(lvl1Human.some((it) => it.race === "t")).toBe(false);
    expect(lvl1TrollReal.some((it) => it.race === "h")).toBe(false);

    const syntheticTrollItem: GameItem = { ...lvl1Human[0]!, id: 999901, race: "t", minLevel: 1 };
    const withTrollStore = [...realItems, syntheticTrollItem];
    expect(getLevelUpUnlockedItems(withTrollStore, 1, "t").some((it) => it.id === 999901)).toBe(true);
    expect(getLevelUpUnlockedItems(withTrollStore, 1, "h").some((it) => it.id === 999901)).toBe(false);
  });

  it("extracts magic spells unlocked at exact minLevel sorted by id", () => {
    expect(getLevelUpUnlockedSpells(realMagics, 10)).toEqual([]);

    const lvl35 = getLevelUpUnlockedSpells(realMagics, 35);
    expect(lvl35.map((m) => [m.id, m.name])).toEqual([[2, "Fire Havoc"]]);

    const lvl38 = getLevelUpUnlockedSpells(realMagics, 38);
    expect(lvl38.map((m) => [m.id, m.name])).toEqual([
      [7, "Hell Abyss"],
      [9, "Ether Shield"]
    ]);

    const lvl43 = getLevelUpUnlockedSpells(realMagics, 43);
    expect(lvl43.map((m) => [m.id, m.name])).toEqual([
      [4, "Deadly Frostbite"],
      [8, "Poisonous Flood"]
    ]);

    const lvl53 = getLevelUpUnlockedSpells(realMagics, 53);
    expect(lvl53.map((m) => [m.id, m.name])).toEqual([[12, "Summon Dragon"]]);
  });

  it("combines items and spells and paginates safely in chunks of 8", () => {
    // Level 8: 12 items -> 2 pages (8 + 4)
    const lvl8Entries = buildLevelUpUnlockEntries(realItems, realMagics, 8, "h");
    expect(lvl8Entries).toHaveLength(12);
    const page0 = paginateLevelUpEntries(lvl8Entries, 0);
    const page1 = paginateLevelUpEntries(lvl8Entries, 1);
    expect(page0.page).toBe(0);
    expect(page0.totalPages).toBe(2);
    expect(page0.items).toHaveLength(8);
    expect(page1.page).toBe(1);
    expect(page1.totalPages).toBe(2);
    expect(page1.items).toHaveLength(4);

    // Out-of-bounds clamping
    expect(paginateLevelUpEntries(lvl8Entries, -5).page).toBe(0);
    expect(paginateLevelUpEntries(lvl8Entries, 99).page).toBe(1);
    expect(paginateLevelUpEntries([], 3)).toEqual({ page: 0, totalPages: 1, items: [] });

    // Level 35: 6 items + 1 spell (Fire Havoc) = 7 entries on 1 page, items first then spell
    const lvl35Entries = buildLevelUpUnlockEntries(realItems, realMagics, 35, "h");
    expect(lvl35Entries).toHaveLength(7);
    expect(lvl35Entries.slice(0, 6).every((e) => e.kind === "item")).toBe(true);
    expect(lvl35Entries[6]).toMatchObject({ kind: "spell", spell: { id: 2, name: "Fire Havoc" } });

    // Level 43: 0 store items + 2 spells -> still non-empty with 2 spell entries
    const lvl43Entries = buildLevelUpUnlockEntries(realItems, realMagics, 43, "h");
    expect(lvl43Entries).toHaveLength(2);
    expect(lvl43Entries.every((e) => e.kind === "spell")).toBe(true);
  });

  it("computes XP bar progress cleanly across levels 1..100 and caps level 100 at 100% max level", () => {
    expect(realLevels).toHaveLength(100);

    // Level 1 at 0 XP
    const l1Start = computeXpBarProgress(1, 0, realLevels);
    expect(l1Start).toEqual({ curLvlXp: 0, nextLvlXp: 29, xpPct: 0, isMaxLevel: false });
    expect(formatXpTooltip(0, l1Start, "es")).toBe(`0 / ${(29).toLocaleString()} XP`);

    // Level 1 halfway
    const l1Mid = computeXpBarProgress(1, 15, realLevels);
    expect(l1Mid).toEqual({ curLvlXp: 0, nextLvlXp: 29, xpPct: 52, isMaxLevel: false });

    // Level 99 boundary
    const l99 = computeXpBarProgress(99, 9494470, realLevels);
    expect(l99).toEqual({
      curLvlXp: 9494470,
      nextLvlXp: 2016089205,
      xpPct: 0,
      isMaxLevel: false
    });

    // Level 100 exact threshold -> must stay at 100% Max Level, never drop to 0% or invent curLvlXp + 100
    const l100Exact = computeXpBarProgress(100, 2016089205, realLevels);
    expect(l100Exact).toEqual({
      curLvlXp: 2016089205,
      nextLvlXp: null,
      xpPct: 100,
      isMaxLevel: true
    });
    expect(formatXpTooltip(2016089205, l100Exact, "es")).toBe(
      `Nivel Máx. · ${(2016089205).toLocaleString()} XP`
    );
    expect(formatXpTooltip(2016089205, l100Exact, "en")).toBe(
      `Max Level · ${(2016089205).toLocaleString()} XP`
    );

    // Level 100 with overflow XP and level > 100
    const l100Overflow = computeXpBarProgress(100, 2500000000, realLevels);
    expect(l100Overflow).toEqual({
      curLvlXp: 2016089205,
      nextLvlXp: null,
      xpPct: 100,
      isMaxLevel: true
    });
    expect(computeXpBarProgress(105, 2500000000, realLevels)).toEqual(l100Overflow);

    // Empty levels catalog during initial load -> safe fallback without NaN
    const loadingFallback = computeXpBarProgress(1, 40, []);
    expect(loadingFallback).toEqual({ curLvlXp: 0, nextLvlXp: 100, xpPct: 40, isMaxLevel: false });
    expect(Number.isNaN(loadingFallback.xpPct)).toBe(false);
  });

  it("wires pagination, spell cards, and max-level XP bar into LevelUpModal.tsx and App.tsx", () => {
    const modalSrc = fs.readFileSync(path.join(__dirname, "LevelUpModal.tsx"), "utf-8");
    const appSrc = fs.readFileSync(path.join(__dirname, "../App.tsx"), "utf-8");

    expect(modalSrc).not.toMatch(/matched\.slice\(0,\s*8\)/);
    expect(modalSrc).toMatch(/data-testid="level-up-pagination"/);
    expect(modalSrc).toMatch(/data-testid=\{`level-up-spell-\$\{spell\.id\}`\}/);
    expect(appSrc).toMatch(/computeXpBarProgress/);
    expect(appSrc).toMatch(/formatXpTooltip/);
    expect(appSrc).toMatch(/data-testid="hud-xp-bar"/);
  });
});
