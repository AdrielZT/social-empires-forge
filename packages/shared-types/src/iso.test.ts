import { describe, expect, it } from "vitest";
import {
  expansionIdToBounds,
  getPurchasableExpansionIds,
  INITIAL_EXPANSION_ID,
  isPlayableExpansion,
  isPurchasableExpansion,
  PLAYABLE_EXPANSION_IDS,
  screenToTile,
  tileToExpansionId,
  tileToScreen
} from "./iso.js";

describe("isometric math", () => {
  it("round-trips tile <-> screen coordinates accurately", () => {
    const coords: readonly [number, number][] = [
      [0, 0],
      [50, 50],
      [44, 52],
      [99, 12]
    ];
    for (const [tx, ty] of coords) {
      const s = tileToScreen(tx, ty);
      const back = screenToTile(s.x, s.y);
      expect(back.tx).toBeCloseTo(tx, 6);
      expect(back.ty).toBeCloseTo(ty, 6);
    }
  });

  it("maps center tiles (40..59, 40..59) to initial expansion 13", () => {
    const bounds = expansionIdToBounds(INITIAL_EXPANSION_ID);
    expect(bounds).toEqual({ minTx: 40, minTy: 40, maxTx: 59, maxTy: 59 });
    expect(tileToExpansionId(40, 40)).toBe(13);
    expect(tileToExpansionId(59, 59)).toBe(13);
    expect(tileToExpansionId(0, 0)).toBe(1);
    expect(tileToExpansionId(99, 99)).toBe(25);
    expect(tileToExpansionId(-1, 50)).toBe(-1);
  });

  it("limits playable territory to the central 3x3 block and excludes the decorative outer ring", () => {
    expect(PLAYABLE_EXPANSION_IDS).toEqual([7, 8, 9, 12, 13, 14, 17, 18, 19]);
    for (const outer of [1, 2, 3, 4, 5, 6, 10, 11, 15, 16, 20, 21, 22, 23, 24, 25]) {
      expect(isPlayableExpansion(outer)).toBe(false);
    }
    expect(isPlayableExpansion(0)).toBe(false);
    expect(isPlayableExpansion(26)).toBe(false);
    expect(isPlayableExpansion(7.5)).toBe(false);
  });

  it("offers every unowned central plot for sale, including diagonal corners", () => {
    expect(getPurchasableExpansionIds([13])).toEqual([7, 8, 9, 12, 14, 17, 18, 19]);
    expect(getPurchasableExpansionIds([13, 18, 14])).toEqual([7, 8, 9, 12, 17, 19]);
    expect(getPurchasableExpansionIds([...PLAYABLE_EXPANSION_IDS])).toEqual([]);
    expect(isPurchasableExpansion(19, [13])).toBe(true);
    expect(isPurchasableExpansion(13, [13])).toBe(false);
    expect(isPurchasableExpansion(1, [13])).toBe(false);
  });
});
