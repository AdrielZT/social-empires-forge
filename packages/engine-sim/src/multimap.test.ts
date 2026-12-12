import { describe, expect, it } from "vitest";
import { SaveFileSchema, type GameItem, type MapState, type SaveFile } from "@sef/shared-types";
import {
  applyCommand,
  getActiveMap,
  getActiveMapName,
  resolveActiveMapIndex,
  type CommandExecutionContext
} from "./index.js";

function makeMap(id: number, overrides: Partial<MapState> = {}): MapState {
  return {
    id,
    expansions: [13],
    timestamp: 0,
    coins: 5000,
    xp: 0,
    level: 2,
    stone: 500,
    wood: 500,
    food: 500,
    race: id === 0 ? "h" : "t",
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
    store: {},
    ...overrides
  };
}

function makeMultiMapSave(defaultMap = 0): SaveFile {
  return {
    playerInfo: {
      pid: "multi_1",
      name: "Emperador Principal",
      pic: "",
      cash: 100,
      completed_tutorial: 0,
      default_map: defaultMap,
      map_names: ["Imperio Humano", "Campamento Troll"],
      world_id: 0,
      last_logged_in: 0,
      attacks_won: 0,
      attacks_lost: 0
    },
    maps: [
      makeMap(0, { coins: 1000, wood: 400, level: 5 }),
      makeMap(1, { coins: 2500, wood: 600, level: 3 })
    ],
    privateState: { mana: 30, potion: 1 }
  };
}

function makeHouseItem(): GameItem {
  return {
    id: 1,
    inStore: true,
    name: "House I",
    type: "b",
    cost: 30,
    costType: "w",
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
    subcatFunctional: 111,
    minLevel: 1,
    width: 2,
    height: 2,
    maxFrame: 1,
    giftable: true,
    imgName: "casa1",
    elevation: 1,
    unitCapacity: 0,
    attack: 0,
    defense: 0,
    life: 200,
    velocity: 0,
    attackRange: 0,
    attackInterval: 0,
    newItem: false,
    population: 4,
    giftLevel: 1,
    costUnitCash: 0,
    race: "h",
    flying: false,
    protect: 0,
    potion: 0,
    unitsLimit: 0,
    storeGroups: "",
    storeLevel: 0,
    onlyMobile: false
  };
}

function makeCtx(overrides: Partial<CommandExecutionContext> = {}): CommandExecutionContext {
  const house = makeHouseItem();
  return {
    itemsById: new Map([[house.id, house]]),
    levels: [
      { level: 1, name: "L1", exp_required: 0, reward_type: "c", reward_amount: 0 },
      { level: 2, name: "L2", exp_required: 10, reward_type: "c", reward_amount: 0 },
      { level: 3, name: "L3", exp_required: 60, reward_type: "c", reward_amount: 0 }
    ],
    expansionPrices: [],
    globals: {},
    nowSec: 1000,
    ...overrides
  };
}

describe("multimap helpers (resolveActiveMapIndex, getActiveMap, getActiveMapName)", () => {
  it("resolves default 0, playerInfo.default_map, explicit override, out-of-bounds fallback, and empty maps", () => {
    const save0 = makeMultiMapSave(0);
    expect(resolveActiveMapIndex(save0)).toBe(0);
    expect(getActiveMap(save0)).toBe(save0.maps[0]);
    expect(getActiveMapName(save0)).toBe("Imperio Humano");

    const save1 = makeMultiMapSave(1);
    expect(resolveActiveMapIndex(save1)).toBe(1);
    expect(getActiveMap(save1)).toBe(save1.maps[1]);
    expect(getActiveMapName(save1)).toBe("Campamento Troll");

    // Explicit valid index overrides default_map
    expect(resolveActiveMapIndex(save1, 0)).toBe(0);
    expect(getActiveMap(save1, 0)).toBe(save1.maps[0]);
    expect(getActiveMapName(save1, 0)).toBe("Imperio Humano");

    // Out-of-bounds explicit index falls back to default_map (or 0 if default_map is invalid)
    expect(resolveActiveMapIndex(save1, 99)).toBe(1);
    expect(resolveActiveMapIndex(save1, -1)).toBe(1);
    const badDefault = makeMultiMapSave(99);
    expect(resolveActiveMapIndex(badDefault)).toBe(0);

    // Fallback name when map_names entry is blank
    save1.playerInfo.map_names[1] = "   ";
    expect(getActiveMapName(save1, 1)).toBe("Emperador Principal");

    // Empty maps array
    const emptySave = makeMultiMapSave(0);
    emptySave.maps = [];
    expect(resolveActiveMapIndex(emptySave)).toBe(-1);
    expect(getActiveMap(emptySave)).toBeUndefined();
    expect(getActiveMapName(emptySave)).toBe("Emperador Principal");
  });
});

describe("applyCommand multimap isolation & activeMapIndex precedence", () => {
  it("honors save.playerInfo.default_map when activeMapIndex is omitted", () => {
    const save = makeMultiMapSave(1);
    const res = applyCommand(save, { cmd: "buy", args: [1, 46, 46, 0] }, makeCtx());

    expect(res.ok).toBe(true);
    expect(save.maps[0]!.wood).toBe(400);
    expect(save.maps[0]!.items).toHaveLength(0);
    expect(save.maps[1]!.wood).toBe(570);
    expect(save.maps[1]!.items).toHaveLength(1);
  });

  it("overrides target map via ctx.activeMapIndex and 4th arg without touching other maps", () => {
    const save = makeMultiMapSave(0);

    const ctxRes = applyCommand(save, { cmd: "buy", args: [1, 46, 46, 0] }, makeCtx({ activeMapIndex: 1 }));
    expect(ctxRes.ok).toBe(true);
    expect(save.maps[0]!.items).toHaveLength(0);
    expect(save.maps[1]!.items).toHaveLength(1);
    expect(save.maps[1]!.wood).toBe(570);

    // 4th parameter takes precedence over ctx.activeMapIndex
    const argRes = applyCommand(save, { cmd: "buy", args: [1, 48, 48, 0] }, makeCtx({ activeMapIndex: 1 }), 0);
    expect(argRes.ok).toBe(true);
    expect(save.maps[0]!.items).toHaveLength(1);
    expect(save.maps[0]!.wood).toBe(370);
    expect(save.maps[1]!.items).toHaveLength(1);
  });

  it("rejects explicit out-of-bounds activeMapIndex without mutating maps[0]", () => {
    const save = makeMultiMapSave(0);
    const resCtx = applyCommand(save, { cmd: "buy", args: [1, 46, 46, 0] }, makeCtx({ activeMapIndex: 5 }));
    expect(resCtx.ok).toBe(false);
    expect(resCtx.error).toContain("Invalid active map index");

    const resArg = applyCommand(save, { cmd: "buy", args: [1, 46, 46, 0] }, makeCtx(), -1);
    expect(resArg.ok).toBe(false);
    expect(resArg.error).toContain("Invalid active map index");

    expect(save.maps[0]!.items).toHaveLength(0);
    expect(save.maps[0]!.wood).toBe(400);
  });
});

describe("name_map and switch_map commands", () => {
  it("renames map 0 (updating playerInfo.name) vs map > 0 without sparse holes and validates args[1]", () => {
    const save = makeMultiMapSave(0);
    save.playerInfo.map_names = [];
    save.maps.push(makeMap(2));

    // Renaming map 2 via explicit args[1] pads map_names[0..1] cleanly and preserves playerInfo.name
    const renameMap2 = applyCommand(save, { cmd: "name_map", args: ["Fortaleza Infernal", 2] }, makeCtx());
    expect(renameMap2.ok).toBe(true);
    expect(save.playerInfo.name).toBe("Emperador Principal");
    expect(save.playerInfo.map_names).toEqual(["Emperador Principal", "My Empire 1", "Fortaleza Infernal"]);
    expect(() => SaveFileSchema.parse(save)).not.toThrow();

    // Renaming active map 1 via ctx.activeMapIndex preserves playerInfo.name
    const renameMap1 = applyCommand(save, { cmd: "name_map", args: ["Aldea Troll"] }, makeCtx({ activeMapIndex: 1 }));
    expect(renameMap1.ok).toBe(true);
    expect(save.playerInfo.name).toBe("Emperador Principal");
    expect(save.playerInfo.map_names[1]).toBe("Aldea Troll");

    // Renaming map 0 updates both map_names[0] and playerInfo.name
    const renameMap0 = applyCommand(save, { cmd: "name_map", args: ["Imperio Dorado"] }, makeCtx({ activeMapIndex: 0 }));
    expect(renameMap0.ok).toBe(true);
    expect(save.playerInfo.name).toBe("Imperio Dorado");
    expect(save.playerInfo.map_names[0]).toBe("Imperio Dorado");

    // Rejects out-of-bounds target index
    const badRename = applyCommand(save, { cmd: "name_map", args: ["Invalido", 99] }, makeCtx());
    expect(badRename.ok).toBe(false);
  });

  it("switches default_map via switch_map, emits map_switched, is idempotent, and rejects invalid args", () => {
    const save = makeMultiMapSave(0);

    const sw1 = applyCommand(save, { cmd: "switch_map", args: [1] }, makeCtx());
    expect(sw1.ok).toBe(true);
    expect(save.playerInfo.default_map).toBe(1);
    expect(sw1.events).toContainEqual({ type: "map_switched", mapIndex: 1 });

    // Idempotent repeat switch to 1
    const sw1Again = applyCommand(save, { cmd: "switch_map", args: [1] }, makeCtx());
    expect(sw1Again.ok).toBe(true);
    expect(save.playerInfo.default_map).toBe(1);
    expect(sw1Again.events).toContainEqual({ type: "map_switched", mapIndex: 1 });

    // Rejects invalid arguments without modifying default_map
    for (const badArg of [undefined, null, "", "   ", true, false, 1.5, -1, 2, "abc"]) {
      const badRes = applyCommand(save, { cmd: "switch_map", args: [badArg] }, makeCtx());
      expect(badRes.ok).toBe(false);
      expect(save.playerInfo.default_map).toBe(1);
    }
  });
});
