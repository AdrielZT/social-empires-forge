import { describe, expect, it } from "vitest";
import type { GameItem, SaveFile } from "@sef/shared-types";
import { applyCommand, type CommandExecutionContext } from "./index.js";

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

function makeTestItem(overrides: Partial<GameItem> & { id: number; type: "b" | "u" }): GameItem {
  return {
    inStore: true,
    name: `Item ${overrides.id}`,
    cost: 100,
    costType: "g",
    xp: 10,
    groups: "",
    trains: 0,
    upgradesTo: 0,
    displayOrder: 1,
    activation: 0,
    expiration: 0,
    collect: 0,
    collectType: "g",
    collectXp: 0,
    categoryId: 1,
    subcategoryId: 1,
    subcatFunctional: overrides.type === "b" ? 111 : 78,
    minLevel: 1,
    width: 1,
    height: 1,
    maxFrame: 1,
    giftable: true,
    imgName: `item_${overrides.id}`,
    elevation: 1,
    unitCapacity: 0,
    attack: 0,
    defense: 0,
    life: 100,
    velocity: 0,
    attackRange: 0,
    attackInterval: 0,
    newItem: false,
    population: 0,
    giftLevel: 1,
    costUnitCash: 0,
    race: "h",
    flying: false,
    protect: 0,
    potion: 0,
    unitsLimit: 0,
    storeGroups: "",
    storeLevel: 0,
    onlyMobile: false,
    ...overrides
  };
}

function makeSave(expansions: number[] = [13], coins = 10_000_000, cash = 1000): SaveFile {
  return {
    playerInfo: {
      pid: "test_exp",
      name: "Test Emperor",
      pic: "",
      cash,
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

const ctx: CommandExecutionContext = {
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

  it("rejects already owned expansions without charging, duplicating, or granting XP", () => {
    const save = makeSave([13], 10_000, 100);
    const res13 = applyCommand(save, { cmd: "expand", args: [13, 0] }, ctx);
    expect(res13.ok).toBe(false);
    expect(save.maps[0]!.expansions).toEqual([13]);
    expect(save.maps[0]!.coins).toBe(10_000);
    expect(save.playerInfo.cash).toBe(100);
    expect(save.maps[0]!.xp).toBe(0);

    const buy7 = applyCommand(save, { cmd: "expand", args: [7, 0] }, ctx);
    expect(buy7.ok).toBe(true);
    const rebuy7 = applyCommand(save, { cmd: "expand", args: [7, 1] }, ctx);
    expect(rebuy7.ok).toBe(false);
    expect(save.maps[0]!.expansions).toEqual([13, 7]);
    expect(save.maps[0]!.coins).toBe(6000);
    expect(save.playerInfo.cash).toBe(100);
    expect(save.maps[0]!.xp).toBe(50);
  });

  it("allows free central expansions in adminMode while still rejecting outer border and owned plots", () => {
    const adminCtx: CommandExecutionContext = { ...ctx, adminMode: true };
    const save = makeSave([13], 0, 0);

    const buyGold = applyCommand(save, { cmd: "expand", args: [7, 0] }, adminCtx);
    expect(buyGold.ok).toBe(true);
    expect(save.maps[0]!.expansions).toContain(7);
    expect(save.maps[0]!.coins).toBe(0);

    const buyCash = applyCommand(save, { cmd: "expand", args: [8, 1] }, adminCtx);
    expect(buyCash.ok).toBe(true);
    expect(save.maps[0]!.expansions).toContain(8);
    expect(save.playerInfo.cash).toBe(0);

    const outerRes = applyCommand(save, { cmd: "expand", args: [1, 0] }, adminCtx);
    expect(outerRes.ok).toBe(false);

    const ownedRes = applyCommand(save, { cmd: "expand", args: [13, 0] }, adminCtx);
    expect(ownedRes.ok).toBe(false);
    expect(save.maps[0]!.expansions).toEqual([13, 7, 8]);
  });

  it("prices expansion tier using ownedPlayableCount even with legacy duplicates or outer IDs", () => {
    const save = makeSave([1, 13, 13], 100_000, 100);
    const res = applyCommand(save, { cmd: "expand", args: [7, 0] }, ctx);
    expect(res.ok).toBe(true);
    // Only 1 unique playable expansion (13) -> tier index 0 -> 4,000 coins (not 80,000)
    expect(save.maps[0]!.coins).toBe(100_000 - 4000);
  });
});

describe("move command — territory and building collision validations", () => {
  const castle3x3 = makeTestItem({ id: 100, type: "b", width: 3, height: 3, subcatFunctional: 111 });
  const house2x2 = makeTestItem({ id: 101, type: "b", width: 2, height: 2, subcatFunctional: 111 });
  const farm2x2 = makeTestItem({ id: 102, type: "b", width: 2, height: 2, subcatFunctional: 122 });
  const soldier1x1 = makeTestItem({ id: 508, type: "u", width: 1, height: 1, subcatFunctional: 78 });
  const moveCtx: CommandExecutionContext = {
    ...ctx,
    itemsById: new Map([
      [castle3x3.id, castle3x3],
      [house2x2.id, house2x2],
      [farm2x2.id, farm2x2],
      [soldier1x1.id, soldier1x1]
    ])
  };

  it("rejects moving outside owned territory or out of map bounds and validates multi-tile footprints", () => {
    const save = makeSave([13]);
    save.maps[0]!.items.push([100, 50, 50, 0, 100, 0, [], {}]);

    // Unowned expansion 7 (tiles 40..59 are owned; 25,25 is in exp 7)
    expect(applyCommand(save, { cmd: "move", args: [50, 50, 100, 25, 25] }, moveCtx).ok).toBe(false);
    // Out of map bounds
    expect(applyCommand(save, { cmd: "move", args: [50, 50, 100, -1, 50] }, moveCtx).ok).toBe(false);
    expect(applyCommand(save, { cmd: "move", args: [50, 50, 100, 100, 50] }, moveCtx).ok).toBe(false);

    // 3x3 at (41, 50) occupies x=39..41, spilling into exp 12
    expect(applyCommand(save, { cmd: "move", args: [50, 50, 100, 41, 50] }, moveCtx).ok).toBe(false);
    expect(save.maps[0]!.items[0]![1]).toBe(50);
    expect(save.maps[0]!.items[0]![2]).toBe(50);

    // Once exp 12 is owned, (41, 50) is valid
    save.maps[0]!.expansions.push(12);
    const okMove = applyCommand(save, { cmd: "move", args: [50, 50, 100, 41, 50] }, moveCtx);
    expect(okMove.ok).toBe(true);
    expect(save.maps[0]!.items[0]![1]).toBe(41);
    expect(save.maps[0]!.items[0]![2]).toBe(50);
  });

  it("rejects moving a building onto another building or farm, but allows overlapping own prior footprint or units", () => {
    const save = makeSave([13]);
    save.maps[0]!.items.push(
      [100, 50, 50, 0, 100, 0, [], {}], // 3x3 at (48..50, 48..50)
      [101, 45, 45, 0, 100, 0, [], {}], // 2x2 solid at (44..45, 44..45)
      [102, 55, 55, 0, 100, 0, [], {}], // 2x2 farm at (54..55, 54..55)
      [508, 52, 50, 0, 100, 0, [], {}]  // unit at (52, 50)
    );

    // Moving castle onto solid house (46, 46 occupies 44..46 -> collides with 44..45)
    expect(applyCommand(save, { cmd: "move", args: [50, 50, 100, 46, 46] }, moveCtx).ok).toBe(false);
    // Moving castle onto farm (55, 55 occupies 53..55 -> collides with farm 54..55)
    expect(applyCommand(save, { cmd: "move", args: [50, 50, 100, 55, 55] }, moveCtx).ok).toBe(false);

    // Moving castle overlapping its own prior footprint (50,50 -> 51,50) and onto unit tile (52,50 -> allowed)
    const selfOverlap = applyCommand(save, { cmd: "move", args: [50, 50, 100, 51, 50] }, moveCtx);
    expect(selfOverlap.ok).toBe(true);
    const ontoUnit = applyCommand(save, { cmd: "move", args: [51, 50, 100, 53, 50] }, moveCtx);
    expect(ontoUnit.ok).toBe(true);
    expect(save.maps[0]!.items[0]![1]).toBe(53);
    expect(save.maps[0]!.items[0]![2]).toBe(50);
  });

  it("allows moving a unit onto a farm but rejects moving it onto a solid building", () => {
    const save = makeSave([13]);
    save.maps[0]!.items.push(
      [101, 45, 45, 0, 100, 0, [], {}], // 2x2 solid at (44..45, 44..45)
      [102, 55, 55, 0, 100, 0, [], {}], // 2x2 farm at (54..55, 54..55)
      [508, 50, 50, 0, 100, 0, [], {}]  // unit at (50, 50)
    );

    expect(applyCommand(save, { cmd: "move", args: [50, 50, 508, 45, 45] }, moveCtx).ok).toBe(false);
    const ontoFarm = applyCommand(save, { cmd: "move", args: [50, 50, 508, 55, 55] }, moveCtx);
    expect(ontoFarm.ok).toBe(true);
    expect(save.maps[0]!.items[2]![1]).toBe(55);
    expect(save.maps[0]!.items[2]![2]).toBe(55);
  });

  it("validates move territory and collisions against explicit activeMapIndex in multi-map saves", () => {
    const save = makeSave([13]);
    save.maps.push({
      ...save.maps[0]!,
      id: 1,
      expansions: [7, 13],
      items: [
        [100, 25, 25, 0, 100, 0, [], {}], // in exp 7 of map 1
        [101, 28, 28, 0, 100, 0, [], {}]  // 2x2 solid at (27..28, 27..28)
      ]
    });

    // Exp 8 (tiles 40..59, 20..39) is NOT owned on map 1
    expect(applyCommand(save, { cmd: "move", args: [25, 25, 100, 45, 25] }, moveCtx, 1).ok).toBe(false);
    // Collides with house on map 1 at (28, 28)
    expect(applyCommand(save, { cmd: "move", args: [25, 25, 100, 29, 29] }, moveCtx, 1).ok).toBe(false);
    // Free tile inside exp 7 on map 1
    const okMap1 = applyCommand(save, { cmd: "move", args: [25, 25, 100, 24, 24] }, moveCtx, 1);
    expect(okMap1.ok).toBe(true);
    expect(save.maps[1]!.items[0]![1]).toBe(24);
    expect(save.maps[1]!.items[0]![2]).toBe(24);
  });
});

