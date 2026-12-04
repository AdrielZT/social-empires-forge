import { describe, expect, it } from "vitest";
import type { SaveFile } from "@sef/shared-types";
import { applyCommand } from "./index.js";

const EXPANSION_PRICES = [
  { coins: 4000, cash: 20 },
  { coins: 40000, cash: 25 },
  { coins: 80000, cash: 30 },
  { coins: 100000, cash: 35 },
  { coins: 150000, cash: 40 },
  { coins: 300000, cash: 45 },
  { coins: 400000, cash: 50 },
  { coins: 500000, cash: 60 }
];

function makeSave(expansions: number[] = [13], coins = 10_000_000): SaveFile {
  return {
    playerInfo: {
      pid: "test_exp",
      name: "Test Emperor",
      pic: "",
      cash: 1000,
      completed_tutorial: 0,
      default_map: 0,
      map_names: ["Test Empire"],
      world_id: 0,
      last_logged_in: 0,
      attacks_won: 0,
      attacks_lost: 0
    },
    maps: [
      {
        id: 0,
        expansions,
        timestamp: 0,
        coins,
        xp: 0,
        level: 1,
        stone: 0,
        wood: 0,
        food: 0,
        race: "h",
        skin: 0,
        idCurrentTreasure: 0,
        timestampLastTreasure: 0,
        resourcesTraded: {},
        receivedAssists: {},
        increasedPopulation: 0,
        questTimes: {},
        lastQuestTimes: {},
        items: [],
        warehousedUnits: [],
        store: {}
      }
    ],
    privateState: { mana: 0, potion: 0 }
  } as SaveFile;
}

const ctx = {
  itemsById: new Map(),
  levels: [],
  expansionPrices: EXPANSION_PRICES,
  globals: {},
  nowSec: 1000
};

describe("expand command — only the central 3x3 ring is purchasable", () => {
  it("rejects every decorative outer-border expansion without charging", () => {
    const outer = [1, 2, 3, 4, 5, 6, 10, 11, 15, 16, 20, 21, 22, 23, 24, 25];
    for (const expId of outer) {
      const save = makeSave();
      const res = applyCommand(save, { cmd: "expand", args: [expId, 0] }, ctx);
      expect(res.ok, `expansion ${expId} must be rejected`).toBe(false);
      expect(save.maps[0]!.expansions).toEqual([13]);
      expect(save.maps[0]!.coins).toBe(10_000_000);
    }
  });

  it("accepts all 8 central ring expansions, including diagonal corners 7, 9, 17, 19", () => {
    const ring = [7, 8, 9, 12, 14, 17, 18, 19];
    for (const expId of ring) {
      const save = makeSave();
      const res = applyCommand(save, { cmd: "expand", args: [expId, 0] }, ctx);
      expect(res.ok, `expansion ${expId} must be purchasable`).toBe(true);
      expect(save.maps[0]!.expansions).toContain(expId);
      expect(save.maps[0]!.coins).toBe(10_000_000 - 4000);
    }
  });

  it("charges the price tier by owned count and fills the whole 3x3 block", () => {
    const save = makeSave();
    const ring = [7, 8, 9, 12, 14, 17, 18, 19];
    let spent = 0;
    ring.forEach((expId, i) => {
      const res = applyCommand(save, { cmd: "expand", args: [expId, 0] }, ctx);
      expect(res.ok).toBe(true);
      spent += EXPANSION_PRICES[i]!.coins;
    });
    expect(save.maps[0]!.coins).toBe(10_000_000 - spent);
    expect([...save.maps[0]!.expansions].sort((a, b) => a - b)).toEqual([7, 8, 9, 12, 13, 14, 17, 18, 19]);
  });
});
