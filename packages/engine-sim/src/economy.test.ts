import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { GameItem, MapState, SaveFile } from "@sef/shared-types";
import {
  BLACKSMITH_DISCOUNT_SUBCATS,
  BUILDING_BLACKSMITH_IDS,
  BUILDING_UNIVERSITY_IDS,
  SUBCAT_BUILDING_TOWNHALL,
  UNIVERSITY_DISCOUNT_SUBCATS,
  applyCommand,
  computeEffectiveItemCost,
  computeMapPopulation,
  countOwnedHouses,
  countOwnedItemInstances,
  getTownHallHouseLimit,
  isPlayerOwnedItem,
  type CommandExecutionContext
} from "./index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GAME_DATA_DIR = path.resolve(__dirname, "../../game-data/data");

function makeItem(partial: Partial<GameItem> & { id: number; name: string; type: "b" | "u" }): GameItem {
  return {
    inStore: true,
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
    subcatFunctional: partial.type === "b" ? 111 : 78,
    minLevel: 1,
    width: 1,
    height: 1,
    maxFrame: 2,
    giftable: true,
    imgName: "test",
    elevation: 1,
    unitCapacity: 0,
    attack: 0,
    defense: 1,
    life: 100,
    velocity: 3,
    attackRange: 1,
    attackInterval: 20,
    newItem: false,
    population: partial.type === "b" ? 0 : 1,
    giftLevel: 1,
    costUnitCash: 0,
    race: "h",
    flying: false,
    protect: 0,
    potion: 1,
    unitsLimit: 0,
    storeGroups: "",
    storeLevel: 0,
    onlyMobile: false,
    ...partial
  };
}

function makeMap(id = 0, overrides: Partial<MapState> = {}): MapState {
  return {
    id,
    expansions: [13],
    timestamp: 0,
    coins: 10_000,
    xp: 0,
    level: 20,
    stone: 10_000,
    wood: 10_000,
    food: 10_000,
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
    store: {},
    ...overrides
  };
}

function makeSave(mapOverrides: Partial<MapState> = {}, mapsExtra: MapState[] = []): SaveFile {
  return {
    playerInfo: {
      pid: "econ_test_1",
      name: "Economy Tester",
      pic: "",
      cash: 100,
      completed_tutorial: 1,
      default_map: 0,
      map_names: ["Human Empire", ...mapsExtra.map((_, i) => `Map ${i + 1}`)],
      world_id: 0,
      last_logged_in: 0,
      attacks_won: 0,
      attacks_lost: 0
    },
    maps: [makeMap(0, mapOverrides), ...mapsExtra],
    privateState: { mana: 50, potion: 1 }
  };
}

function makeCtx(items: GameItem[], overrides: Partial<CommandExecutionContext> = {}): CommandExecutionContext {
  return {
    itemsById: new Map(items.map((it) => [it.id, it])),
    levels: [{ level: 1, name: "L1", exp_required: 0, reward_type: "c", reward_amount: 0 }],
    expansionPrices: [],
    globals: { FOOD_PER_GOLD_INTRAINING: 0.25 },
    nowSec: 1000,
    ...overrides
  };
}

describe("B3-01: Blacksmith & University canonical 1.4.07 discounts", () => {
  it("uses Blacksmith (22) for Footmen/Mounted/Archers (78,79,80) and University (25) for Siege (81)", () => {
    expect(BUILDING_BLACKSMITH_IDS.has(22)).toBe(true);
    expect(BUILDING_BLACKSMITH_IDS.has(18)).toBe(false);
    expect(BUILDING_UNIVERSITY_IDS.has(25)).toBe(true);
    expect([...BLACKSMITH_DISCOUNT_SUBCATS].sort((a, b) => a - b)).toEqual([78, 79, 80]);
    expect([...UNIVERSITY_DISCOUNT_SUBCATS]).toEqual([81]);

    const footman = makeItem({ id: 509, name: "Spearman", type: "u", cost: 100, subcatFunctional: 78 });
    const mounted = makeItem({ id: 512, name: "Light Knight", type: "u", cost: 200, subcatFunctional: 79 });
    const archer = makeItem({ id: 516, name: "Light Archer", type: "u", cost: 100, subcatFunctional: 80 });
    const siege = makeItem({ id: 519, name: "Ram", type: "u", cost: 300, subcatFunctional: 81 });
    const healer = makeItem({ id: 502, name: "Healer", type: "u", cost: 100, subcatFunctional: 72 });
    const sheep = makeItem({ id: 505, name: "Sheep", type: "u", cost: 100, subcatFunctional: 75 });
    const buildingWithUnitSubcat = makeItem({ id: 900, name: "Fake Building", type: "b", cost: 100, subcatFunctional: 78 });

    expect(computeEffectiveItemCost(footman, { hasBlacksmith: true })).toBe(90);
    expect(computeEffectiveItemCost(mounted, { hasBlacksmith: true })).toBe(180);
    expect(computeEffectiveItemCost(archer, { hasBlacksmith: true })).toBe(90);
    expect(computeEffectiveItemCost(healer, { hasBlacksmith: true })).toBe(100);
    expect(computeEffectiveItemCost(siege, { hasBlacksmith: true })).toBe(300);
    expect(computeEffectiveItemCost(buildingWithUnitSubcat, { hasBlacksmith: true })).toBe(100);

    expect(computeEffectiveItemCost(siege, { hasUniversity: true })).toBe(270);
    expect(computeEffectiveItemCost(sheep, { hasUniversity: true })).toBe(100);
    expect(computeEffectiveItemCost(footman, { hasUniversity: true })).toBe(100);
  });

  it("applies 10% discount in buy and push_queue_unit only for Blacksmith (22) and University (25), never Stone Mine III (18)", () => {
    const stoneMine3 = makeItem({ id: 18, name: "Stone Mine III", type: "b" });
    const blacksmith = makeItem({ id: 22, name: "Blacksmith", type: "b", subcatFunctional: 131, unitsLimit: 1 });
    const university = makeItem({ id: 25, name: "University", type: "b", subcatFunctional: 134, unitsLimit: 1 });
    const barracks = makeItem({ id: 28, name: "Barracks", type: "b", subcatFunctional: 311 });
    const footman = makeItem({ id: 509, name: "Spearman", type: "u", cost: 100, costType: "g", subcatFunctional: 78, population: 1 });
    const healer = makeItem({ id: 502, name: "Healer", type: "u", cost: 100, costType: "g", subcatFunctional: 72, population: 1 });
    const catapult = makeItem({ id: 521, name: "Catapult", type: "u", cost: 200, costType: "w", subcatFunctional: 81, population: 2 });

    const ctx = makeCtx([stoneMine3, blacksmith, university, barracks, footman, healer, catapult]);

    // Stone Mine III (18) must NOT trigger Blacksmith discount
    const saveWithMine = makeSave({
      coins: 1000,
      wood: 1000,
      food: 1000,
      items: [
        [18, 45, 45, 0, 0, 0, [], {}],
        [28, 48, 48, 0, 0, 0, [], {}]
      ]
    });
    expect(applyCommand(saveWithMine, { cmd: "buy", args: [509, 50, 50, 0] }, ctx).ok).toBe(true);
    expect(saveWithMine.maps[0]!.coins).toBe(900); // full 100 cost

    // Blacksmith (22) grants 10% discount to footman (78) via buy and push_queue_unit, but NOT to healer (72)
    const saveWithBlacksmith = makeSave({
      coins: 1000,
      wood: 1000,
      food: 1000,
      items: [
        [22, 45, 45, 0, 0, 0, [], {}],
        [28, 48, 48, 0, 0, 0, [], {}]
      ]
    });
    expect(applyCommand(saveWithBlacksmith, { cmd: "buy", args: [509, 50, 50, 0] }, ctx).ok).toBe(true);
    expect(saveWithBlacksmith.maps[0]!.coins).toBe(910); // 100 -> 90

    expect(applyCommand(saveWithBlacksmith, { cmd: "push_queue_unit", args: [48, 48, 28, 509] }, ctx).ok).toBe(true);
    expect(saveWithBlacksmith.maps[0]!.coins).toBe(820); // 100 -> 90

    expect(applyCommand(saveWithBlacksmith, { cmd: "push_queue_unit", args: [48, 48, 28, 502] }, ctx).ok).toBe(true);
    expect(saveWithBlacksmith.maps[0]!.coins).toBe(720); // healer pays full 100

    // University (25) grants 10% discount to siege (81) via buy and push_queue_unit
    const saveWithUniversity = makeSave({
      coins: 1000,
      wood: 1000,
      food: 1000,
      items: [
        [25, 45, 45, 0, 0, 0, [], {}],
        [28, 48, 48, 0, 0, 0, [], {}]
      ]
    });
    expect(applyCommand(saveWithUniversity, { cmd: "buy", args: [521, 50, 50, 0] }, ctx).ok).toBe(true);
    expect(saveWithUniversity.maps[0]!.wood).toBe(820); // 200 -> 180

    expect(applyCommand(saveWithUniversity, { cmd: "push_queue_unit", args: [48, 48, 28, 521] }, ctx).ok).toBe(true);
    expect(saveWithUniversity.maps[0]!.wood).toBe(640); // 200 -> 180
  });
});

describe("B3-01: computeMapPopulation & race/animal/garrison/queue rules", () => {
  it("excludes enemies and wild animals, includes shared wonders, garrison, and training queues per map race", () => {
    const house = makeItem({ id: 1, name: "House I", type: "b", subcatFunctional: 111, population: 3, race: "h" });
    const farm = makeItem({ id: 10, name: "Farm", type: "b", subcatFunctional: 122, population: 0, race: "h" });
    const barracks = makeItem({ id: 28, name: "Barracks", type: "b", subcatFunctional: 311, population: 0, race: "h" });
    const wonder = makeItem({ id: 261, name: "Wonder", type: "b", subcatFunctional: 511, population: 25, race: "a" });
    const trollCave = makeItem({ id: 135, name: "Troll Cave", type: "b", subcatFunctional: 111, population: 2, race: "t" });
    const knight = makeItem({ id: 512, name: "Light Knight", type: "u", subcatFunctional: 79, population: 2, race: "h" });
    const villager = makeItem({ id: 500, name: "Villager", type: "u", subcatFunctional: 71, population: 1, race: "h" });
    const troll = makeItem({ id: 525, name: "Small Troll", type: "u", subcatFunctional: 78, population: 1, race: "t" });
    const skeleton = makeItem({ id: 558, name: "Skeleton", type: "u", subcatFunctional: 78, population: 2, race: "e" });
    const cow = makeItem({ id: 504, name: "Cow", type: "u", subcatFunctional: 74, population: 1, race: "n" });
    const wolf = makeItem({ id: 523, name: "Wolf", type: "u", subcatFunctional: 82, population: 1, race: "n" });
    const sharedUnit = makeItem({ id: 543, name: "Eagle", type: "u", subcatFunctional: 86, population: 1, race: "a" });

    const itemsById = new Map<number, GameItem>(
      [house, farm, barracks, wonder, trollCave, knight, villager, troll, skeleton, cow, wolf, sharedUnit].map((i) => [
        i.id,
        i
      ])
    );

    expect(isPlayerOwnedItem(villager, "h")).toBe(true);
    expect(isPlayerOwnedItem(sharedUnit, "h")).toBe(true);
    expect(isPlayerOwnedItem(troll, "h")).toBe(false);
    expect(isPlayerOwnedItem(skeleton, "h")).toBe(false);
    expect(isPlayerOwnedItem(cow, "h")).toBe(false);
    expect(isPlayerOwnedItem(wolf, "t")).toBe(false);
    expect(isPlayerOwnedItem(troll, "t")).toBe(true);

    const humanMap = makeMap(0, {
      race: "h",
      increasedPopulation: 5,
      items: [
        [1, 45, 45, 0, 0, 0, [], {}],                     // +3 max
        [261, 46, 46, 0, 0, 0, [], {}],                   // +25 max (race="a")
        [135, 47, 47, 0, 0, 0, [], {}],                   // ignored troll cave
        [10, 48, 48, 0, 0, 0, [500, 525], {}],            // +1 used (villager; troll ignored)
        [28, 49, 49, 0, 0, 0, [], { queue: [512, 543] }], // +3 used (knight 2 + eagle 1)
        [512, 50, 50, 4, 0, 0, [], {}],                   // +2 used
        [525, 51, 51, 4, 0, 0, [], {}],                   // ignored enemy troll
        [558, 52, 52, 4, 0, 0, [], {}],                   // ignored enemy skeleton
        [504, 53, 53, 4, 0, 0, [], {}],                   // ignored cow
        [523, 54, 54, 4, 0, 0, [], {}]                    // ignored wolf
      ]
    });
    expect(computeMapPopulation(humanMap, itemsById)).toEqual({
      used: 6, // 1 garrison + 3 queue + 2 map
      max: 43  // 10 base + 5 increased + 3 house + 25 wonder
    });

    const trollMap = makeMap(1, {
      race: "t",
      items: [
        [135, 45, 45, 0, 0, 0, [], {}], // +2 max
        [525, 46, 46, 4, 0, 0, [], {}], // +1 used
        [512, 47, 47, 4, 0, 0, [], {}], // ignored human knight
        [523, 48, 48, 4, 0, 0, [], {}]  // ignored wolf
      ]
    });
    expect(computeMapPopulation(trollMap, itemsById)).toEqual({
      used: 1,
      max: 12
    });
  });

  it("matches canonical initial1407.json population (6/24) excluding 18 enemy trolls and 2 troll caves", () => {
    const rawItems = JSON.parse(fs.readFileSync(path.join(GAME_DATA_DIR, "items.json"), "utf8")) as GameItem[];
    const itemsById = new Map(rawItems.map((it) => [it.id, it]));
    const initial1407 = JSON.parse(
      fs.readFileSync(path.join(GAME_DATA_DIR, "maps/initial1407.json"), "utf8")
    ) as SaveFile;

    const pop = computeMapPopulation(initial1407.maps[0]!, itemsById);
    expect(pop).toEqual({ used: 6, max: 24 });
  });
});

describe("B3-01: Authoritative population, unitsLimit, and TOWNHALL_HOUSE_LIMIT command validations", () => {
  it("enforces population cap across buy, buy_cash, push_queue_unit/pop_queue_unit, push_unit, and storage placement", () => {
    const house = makeItem({ id: 1, name: "House I", type: "b", subcatFunctional: 111, population: 3, cost: 30, costType: "w" });
    const barracks = makeItem({ id: 28, name: "Barracks", type: "b", subcatFunctional: 311 });
    const farm = makeItem({ id: 10, name: "Farm", type: "b", subcatFunctional: 122 });
    const knight = makeItem({ id: 512, name: "Light Knight", type: "u", subcatFunctional: 79, population: 2, cost: 100 });
    const colossus = makeItem({
      id: 764,
      name: "Colossus",
      type: "u",
      subcatFunctional: 80,
      population: 5,
      cost: 500,
      costUnitCash: 10
    });
    const heavyHero = makeItem({ id: 880, name: "Titan", type: "u", subcatFunctional: 80, population: 6, cost: 200 });

    const ctx = makeCtx([house, barracks, farm, knight, colossus, heavyHero]);

    // Base max = 10; 4 knights = 8 used -> 1 knight (2 pop) hits exact cap 10/10
    const save = makeSave({
      coins: 5000,
      food: 5000,
      items: [
        [28, 46, 46, 0, 0, 0, [], {}],
        [10, 47, 47, 0, 0, 0, [], {}],
        [512, 48, 48, 4, 0, 0, [], {}],
        [512, 49, 49, 4, 0, 0, [], {}],
        [512, 50, 50, 4, 0, 0, [], {}],
        [512, 51, 51, 4, 0, 0, [], {}]
      ]
    });

    // Training batch push_queue_unit + pop_queue_unit to exact cap (10/10) succeeds without double counting
    expect(applyCommand(save, { cmd: "push_queue_unit", args: [46, 46, 28, 512] }, ctx).ok).toBe(true);
    expect(computeMapPopulation(save.maps[0]!, ctx.itemsById)).toEqual({ used: 10, max: 10 });
    expect(applyCommand(save, { cmd: "pop_queue_unit", args: [46, 46, 28, 52, 52] }, ctx).ok).toBe(true);
    expect(computeMapPopulation(save.maps[0]!, ctx.itemsById)).toEqual({ used: 10, max: 10 });

    // At 10/10: buy, buy_cash, and push_queue_unit fail without charging resources
    const prevCoins = save.maps[0]!.coins;
    const prevFood = save.maps[0]!.food;
    const prevCash = save.playerInfo.cash;

    const overBuy = applyCommand(save, { cmd: "buy", args: [512, 53, 53, 0] }, ctx);
    expect(overBuy.ok).toBe(false);
    expect(overBuy.error).toContain("Population limit");

    const overBuyCash = applyCommand(save, { cmd: "buy_cash", args: [764, 53, 53, 0] }, ctx);
    expect(overBuyCash.ok).toBe(false);
    expect(overBuyCash.error).toContain("Population limit");

    const overTrain = applyCommand(save, { cmd: "push_queue_unit", args: [46, 46, 28, 512] }, ctx);
    expect(overTrain.ok).toBe(false);
    expect(overTrain.error).toContain("Population limit");
    expect(save.maps[0]!.coins).toBe(prevCoins);
    expect(save.maps[0]!.food).toBe(prevFood);
    expect(save.playerInfo.cash).toBe(prevCash);

    // Garrisoning a knight into a farm STILL counts toward popUsed (cannot bypass 10/10 cap)
    expect(applyCommand(save, { cmd: "push_unit", args: [47, 47, 10, 512, 48, 48] }, ctx).ok).toBe(true);
    expect(computeMapPopulation(save.maps[0]!, ctx.itemsById)).toEqual({ used: 10, max: 10 });
    expect(applyCommand(save, { cmd: "buy", args: [512, 53, 53, 0] }, ctx).ok).toBe(false);

    // Storing a unit frees population; placing back from store or warehouse respects pop cap
    expect(applyCommand(save, { cmd: "store_item", args: [49, 49, 512] }, ctx).ok).toBe(true);
    expect(computeMapPopulation(save.maps[0]!, ctx.itemsById)).toEqual({ used: 8, max: 10 });
    save.maps[0]!.warehousedUnits.push(880); // 6 pop > remaining 2 cap
    const overWarehouse = applyCommand(save, { cmd: "place_warehoused_item", args: [880, 54, 54] }, ctx);
    expect(overWarehouse.ok).toBe(false);
    expect(save.maps[0]!.warehousedUnits).toEqual([880]);

    // Placing stored 2-pop knight succeeds (10/10); another stored heavy unit fails cleanly
    expect(applyCommand(save, { cmd: "place_stored_item", args: [512, 49, 49, 4] }, ctx).ok).toBe(true);
    save.maps[0]!.store["512"] = 1;
    const overStored = applyCommand(save, { cmd: "place_stored_item", args: [512, 55, 55, 4] }, ctx);
    expect(overStored.ok).toBe(false);
    expect(save.maps[0]!.store["512"]).toBe(1);

    // Build a house (+3 max -> 13), queue a knight, then sell the house (back to 10 max, 12 used):
    // pop_queue_unit must refuse WITHOUT shifting the unit out of queue!
    expect(applyCommand(save, { cmd: "buy", args: [1, 44, 44, 0] }, ctx).ok).toBe(true);
    expect(applyCommand(save, { cmd: "push_queue_unit", args: [46, 46, 28, 512] }, ctx).ok).toBe(true);
    expect(applyCommand(save, { cmd: "sell", args: [44, 44, 1] }, ctx).ok).toBe(true);
    const blockedPop = applyCommand(save, { cmd: "pop_queue_unit", args: [46, 46, 28, 52, 52] }, ctx);
    expect(blockedPop.ok).toBe(false);
    expect(blockedPop.error).toContain("Population limit");
    expect((save.maps[0]!.items[0]![7].queue as number[])).toEqual([512]);

    // Admin Mode bypasses population cap
    const adminCtx = makeCtx([house, barracks, farm, knight, colossus, heavyHero], { adminMode: true });
    expect(applyCommand(save, { cmd: "buy", args: [512, 56, 56, 0] }, adminCtx).ok).toBe(true);
  });

  it("enforces unitsLimit across map, garrison, queue, and storage (allowing return from storage), isolated per map", () => {
    const blacksmith = makeItem({ id: 22, name: "Blacksmith", type: "b", subcatFunctional: 131, unitsLimit: 1, cost: 200 });
    const barracks = makeItem({ id: 28, name: "Barracks", type: "b", subcatFunctional: 311 });
    const healer = makeItem({
      id: 502,
      name: "Healer",
      type: "u",
      subcatFunctional: 72,
      population: 1,
      unitsLimit: 2,
      cost: 100
    });
    const ctx = makeCtx([blacksmith, barracks, healer]);

    const save = makeSave(
      {
        coins: 5000,
        food: 5000,
        items: [[28, 46, 46, 0, 0, 0, [], {}]]
      },
      [
        makeMap(1, {
          race: "h",
          coins: 5000,
          food: 5000,
          items: [[28, 46, 46, 0, 0, 0, [], {}]]
        })
      ]
    );

    // Building unitsLimit=1: first buy succeeds, second fails, storing & buying fails, placing stored back succeeds
    expect(applyCommand(save, { cmd: "buy", args: [22, 48, 48, 0] }, ctx).ok).toBe(true);
    const secondSmith = applyCommand(save, { cmd: "buy", args: [22, 50, 50, 0] }, ctx);
    expect(secondSmith.ok).toBe(false);
    expect(secondSmith.error).toContain("Unit limit (1)");

    expect(applyCommand(save, { cmd: "store_item", args: [48, 48, 22] }, ctx).ok).toBe(true);
    expect(countOwnedItemInstances(save.maps[0]!, 22, { includeStorage: true })).toBe(1);
    expect(applyCommand(save, { cmd: "buy", args: [22, 50, 50, 0] }, ctx).ok).toBe(false);
    expect(applyCommand(save, { cmd: "place_stored_item", args: [22, 48, 48, 0] }, ctx).ok).toBe(true);

    // Multimap isolation: map 1 can still buy its own Blacksmith
    expect(applyCommand(save, { cmd: "buy", args: [22, 48, 48, 0] }, ctx, 1).ok).toBe(true);

    // Unit unitsLimit=2: 1 bought + 1 queued -> 3rd via buy or queue is blocked
    expect(applyCommand(save, { cmd: "buy", args: [502, 51, 51, 0] }, ctx).ok).toBe(true);
    expect(applyCommand(save, { cmd: "push_queue_unit", args: [46, 46, 28, 502] }, ctx).ok).toBe(true);
    expect(applyCommand(save, { cmd: "push_queue_unit", args: [46, 46, 28, 502] }, ctx).ok).toBe(false);
    expect(applyCommand(save, { cmd: "buy", args: [502, 52, 52, 0] }, ctx).ok).toBe(false);
    // Dequeueing the 2nd healer succeeds (count == 2 <= 2)
    expect(applyCommand(save, { cmd: "pop_queue_unit", args: [46, 46, 28, 52, 52] }, ctx).ok).toBe(true);

    // Admin Mode bypasses unitsLimit
    const adminCtx = makeCtx([blacksmith, barracks, healer], { adminMode: true });
    expect(applyCommand(save, { cmd: "buy", args: [22, 54, 54, 0] }, adminCtx).ok).toBe(true);
  });

  it("enforces TOWNHALL_HOUSE_LIMIT per Town Hall tier and unlocks more houses after upgrading Town Hall", () => {
    const th1 = makeItem({ id: 26, name: "Town Hall", type: "b", subcatFunctional: 135, upgradesTo: 139, population: 5 });
    const th2 = makeItem({ id: 139, name: "Town Hall II", type: "b", subcatFunctional: 135, cost: 500, population: 5 });
    const trollHall = makeItem({ id: 289, name: "Troll Hall I", type: "b", subcatFunctional: 135, race: "t", population: 5 });
    const house = makeItem({ id: 1, name: "House I", type: "b", subcatFunctional: 111, cost: 30, costType: "w", population: 3 });

    const globals = { TOWNHALL_HOUSE_LIMIT: { "26": 2, "139": 3, "289": 2 } };
    const ctx = makeCtx([th1, th2, trollHall, house], { globals });

    // Human map with Town Hall I (limit 2) and an enemy Troll Hall (ignored)
    const save = makeSave({
      coins: 5000,
      wood: 5000,
      items: [
        [26, 45, 45, 0, 0, 0, [], {}],
        [289, 58, 58, 0, 0, 0, [], {}]
      ]
    });

    expect(getTownHallHouseLimit(save.maps[0]!, ctx.itemsById, globals)).toBe(2);
    expect(applyCommand(save, { cmd: "buy", args: [1, 47, 47, 0] }, ctx).ok).toBe(true);
    expect(applyCommand(save, { cmd: "buy", args: [1, 49, 49, 0] }, ctx).ok).toBe(true);
    expect(countOwnedHouses(save.maps[0]!, ctx.itemsById)).toBe(2);

    // 3rd house blocked by Town Hall I limit (2)
    const blockedHouse = applyCommand(save, { cmd: "buy", args: [1, 51, 51, 0] }, ctx);
    expect(blockedHouse.ok).toBe(false);
    expect(blockedHouse.error).toContain("House limit (2)");

    // Also blocks placing a stored 3rd house onto map
    save.maps[0]!.store["1"] = 1;
    expect(applyCommand(save, { cmd: "place_stored_item", args: [1, 51, 51, 0] }, ctx).ok).toBe(false);

    // Upgrade Town Hall I -> Town Hall II (limit 3) -> 3rd house succeeds
    expect(applyCommand(save, { cmd: "upgrade", args: [45, 45, 26] }, ctx).ok).toBe(true);
    expect(getTownHallHouseLimit(save.maps[0]!, ctx.itemsById, globals)).toBe(3);
    expect(applyCommand(save, { cmd: "buy", args: [1, 51, 51, 0] }, ctx).ok).toBe(true);
    expect(countOwnedHouses(save.maps[0]!, ctx.itemsById)).toBe(3);

    // 4th house blocked unless in Admin Mode or TOWNHALL_HOUSE_LIMIT is absent
    expect(applyCommand(save, { cmd: "buy", args: [1, 53, 53, 0] }, ctx).ok).toBe(false);
    const adminCtx = makeCtx([th1, th2, trollHall, house], { globals, adminMode: true });
    expect(applyCommand(save, { cmd: "buy", args: [1, 53, 53, 0] }, adminCtx).ok).toBe(true);

    const noGlobalCtx = makeCtx([th1, th2, trollHall, house], { globals: {} });
    expect(getTownHallHouseLimit(save.maps[0]!, noGlobalCtx.itemsById, noGlobalCtx.globals)).toBeNull();
    expect(applyCommand(save, { cmd: "buy", args: [1, 55, 55, 0] }, noGlobalCtx).ok).toBe(true);
  });
});

describe("B3-02: Storage store_item and place_stored_item", () => {
  it("stores an upgradeable building and places it back free of resource cost or XP while deleting empty store key", () => {
    const house1 = makeItem({
      id: 1,
      name: "House I",
      type: "b",
      subcatFunctional: 111,
      width: 2,
      height: 2,
      cost: 120,
      costType: "w",
      xp: 25,
      upgradesTo: 2
    });
    const house2 = makeItem({ id: 2, name: "House II", type: "b", subcatFunctional: 111, width: 2, height: 2 });
    const ctx = makeCtx([house1, house2]);
    const save = makeSave({
      coins: 500,
      wood: 400,
      stone: 300,
      food: 200,
      xp: 10,
      items: [[1, 46, 46, 0, 100, 0, [], {}]]
    });

    const stored = applyCommand(save, { cmd: "store_item", args: [46, 46, 1] }, ctx);
    expect(stored.ok).toBe(true);
    expect(save.maps[0]!.items).toHaveLength(0);
    expect(save.maps[0]!.store["1"]).toBe(1);

    const coinsBefore = save.maps[0]!.coins;
    const woodBefore = save.maps[0]!.wood;
    const stoneBefore = save.maps[0]!.stone;
    const foodBefore = save.maps[0]!.food;
    const cashBefore = save.playerInfo.cash;
    const xpBefore = save.maps[0]!.xp;

    const placed = applyCommand(save, { cmd: "place_stored_item", args: [1, 48, 48, 0] }, ctx);
    expect(placed.ok).toBe(true);
    expect(save.maps[0]!.items).toHaveLength(1);
    expect(save.maps[0]!.items[0]![0]).toBe(1);
    expect(save.maps[0]!.items[0]![1]).toBe(48);
    expect(save.maps[0]!.items[0]![2]).toBe(48);
    expect("1" in save.maps[0]!.store).toBe(false);

    expect(save.maps[0]!.coins).toBe(coinsBefore);
    expect(save.maps[0]!.wood).toBe(woodBefore);
    expect(save.maps[0]!.stone).toBe(stoneBefore);
    expect(save.maps[0]!.food).toBe(foodBefore);
    expect(save.playerInfo.cash).toBe(cashBefore);
    expect(save.maps[0]!.xp).toBe(xpBefore);
  });

  it("places stored non-store high-minLevel items with zero resources at level 1 and decrements store count", () => {
    const specialDragon = makeItem({
      id: 999,
      name: "Mythic Event Dragon",
      type: "u",
      inStore: false,
      minLevel: 99,
      cost: 500,
      costType: "c",
      population: 1,
      xp: 900
    });
    const ctx = makeCtx([specialDragon]);
    const save = makeSave({
      level: 1,
      coins: 0,
      wood: 0,
      stone: 0,
      food: 0,
      xp: 0,
      store: { "999": 2 }
    });
    save.playerInfo.cash = 0;

    const placed = applyCommand(save, { cmd: "place_stored_item", args: [999, 50, 50, 4] }, ctx);
    expect(placed.ok).toBe(true);
    expect(save.maps[0]!.store["999"]).toBe(1);
    expect(save.maps[0]!.items).toHaveLength(1);
    expect(save.maps[0]!.items[0]![0]).toBe(999);
    expect(save.maps[0]!.xp).toBe(0);
    expect(save.playerInfo.cash).toBe(0);
  });

  it("validates owned territory footprint and building collisions in place_stored_item while allowing units on farms", () => {
    const house2x2 = makeItem({ id: 1, name: "House I", type: "b", subcatFunctional: 111, width: 2, height: 2 });
    const barracks = makeItem({ id: 28, name: "Barracks", type: "b", subcatFunctional: 311, width: 2, height: 2 });
    const farm = makeItem({ id: 10, name: "Farm", type: "b", subcatFunctional: 122, width: 2, height: 2 });
    const knight = makeItem({ id: 508, name: "Knight", type: "u", subcatFunctional: 78, width: 1, height: 1, population: 1 });
    const ctx = makeCtx([house2x2, barracks, farm, knight]);

    const save = makeSave({
      expansions: [13], // tiles [40..59] x [40..59]
      items: [
        [28, 46, 46, 0, 0, 0, [], {}], // occupies [45..46] x [45..46]
        [10, 52, 52, 0, 0, 0, [], {}]  // farm occupies [51..52] x [51..52]
      ],
      store: { "1": 1, "508": 2 }
    });

    // Outside owned expansion altogether
    const outside = applyCommand(save, { cmd: "place_stored_item", args: [1, 10, 10, 0] }, ctx);
    expect(outside.ok).toBe(false);
    expect(outside.error).toContain("outside owned territory");
    expect(save.maps[0]!.store["1"]).toBe(1);

    // Multi-tile building whose anchor (40,40) is inside expansion 13, but footprint [39..40] spills outside
    const spillover = applyCommand(save, { cmd: "place_stored_item", args: [1, 40, 40, 0] }, ctx);
    expect(spillover.ok).toBe(false);
    expect(spillover.error).toContain("outside owned territory");
    expect(save.maps[0]!.store["1"]).toBe(1);

    // Collision with solid building
    const collideSolid = applyCommand(save, { cmd: "place_stored_item", args: [1, 47, 47, 0] }, ctx);
    expect(collideSolid.ok).toBe(false);
    expect(collideSolid.error).toContain("occupied by another building");
    expect(save.maps[0]!.store["1"]).toBe(1);

    // Unit on solid building fails without consuming store
    const unitOnSolid = applyCommand(save, { cmd: "place_stored_item", args: [508, 46, 46, 4] }, ctx);
    expect(unitOnSolid.ok).toBe(false);
    expect(save.maps[0]!.store["508"]).toBe(2);

    // Unit on farm succeeds and decrements store
    const unitOnFarm = applyCommand(save, { cmd: "place_stored_item", args: [508, 52, 52, 4] }, ctx);
    expect(unitOnFarm.ok).toBe(true);
    expect(save.maps[0]!.store["508"]).toBe(1);
  });

  it("blocks storing the Town Hall in store_item", () => {
    const townHall = makeItem({
      id: 26,
      name: "Town Hall",
      type: "b",
      subcatFunctional: SUBCAT_BUILDING_TOWNHALL,
      width: 4,
      height: 4
    });
    const ctx = makeCtx([townHall]);
    const save = makeSave({
      items: [[26, 50, 50, 0, 0, 0, [], {}]]
    });

    const res = applyCommand(save, { cmd: "store_item", args: [50, 50, 26] }, ctx);
    expect(res.ok).toBe(false);
    expect(res.error).toContain("Town Hall");
    expect(save.maps[0]!.items).toHaveLength(1);
    expect(save.maps[0]!.store).toEqual({});
  });

  it("isolates store_item and place_stored_item to activeMapIndex without mutating maps[0]", () => {
    const house = makeItem({ id: 1, name: "House I", type: "b", subcatFunctional: 111, width: 2, height: 2, upgradesTo: 2 });
    const ctx = makeCtx([house]);
    const save = makeSave(
      {
        items: [[1, 45, 45, 0, 0, 0, [], {}]],
        store: {}
      },
      [
        makeMap(1, {
          items: [[1, 48, 48, 0, 0, 0, [], {}]],
          store: {}
        })
      ]
    );

    const stored = applyCommand(save, { cmd: "store_item", args: [48, 48, 1] }, ctx, 1);
    expect(stored.ok).toBe(true);
    expect(save.maps[0]!.items).toHaveLength(1);
    expect(save.maps[0]!.store).toEqual({});
    expect(save.maps[1]!.items).toHaveLength(0);
    expect(save.maps[1]!.store["1"]).toBe(1);

    const placed = applyCommand(save, { cmd: "place_stored_item", args: [1, 52, 52, 0] }, ctx, 1);
    expect(placed.ok).toBe(true);
    expect(save.maps[0]!.items).toHaveLength(1);
    expect(save.maps[1]!.items).toHaveLength(1);
    expect(save.maps[1]!.items[0]![1]).toBe(52);
    expect("1" in save.maps[1]!.store).toBe(false);
  });
});
