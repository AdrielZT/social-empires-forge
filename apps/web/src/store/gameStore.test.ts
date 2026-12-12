import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import type { GameItem, MapState, SaveFile } from "@sef/shared-types";
import { computeResourcesFromSave, getActiveMap, useGameStore } from "./gameStore.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_SRC_DIR = path.resolve(__dirname, "..");

function makeItem(
  id: number,
  type: "b" | "u",
  population: number,
  race: GameItem["race"] = "h",
  subcatFunctional?: number
): GameItem {
  return {
    id,
    inStore: true,
    name: type === "b" ? `Building ${id}` : `Unit ${id}`,
    type,
    cost: 50,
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
    subcatFunctional: subcatFunctional ?? (type === "b" ? 111 : 78),
    minLevel: 1,
    width: 2,
    height: 2,
    maxFrame: 1,
    giftable: true,
    imgName: type === "b" ? "casa1" : "caballero",
    elevation: 1,
    unitCapacity: 0,
    attack: type === "u" ? 10 : 0,
    defense: 0,
    life: 100,
    velocity: type === "u" ? 4 : 0,
    attackRange: 1,
    attackInterval: 30,
    newItem: false,
    population,
    giftLevel: 1,
    costUnitCash: 0,
    race,
    flying: false,
    protect: 0,
    potion: 0,
    unitsLimit: 0,
    storeGroups: "",
    storeLevel: 0,
    onlyMobile: false
  };
}

function makeMap(id: number, overrides: Partial<MapState> = {}): MapState {
  return {
    id,
    expansions: [13],
    timestamp: 0,
    coins: 5000,
    xp: 0,
    level: 1,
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

function makeMultiMapSave(overrides: Partial<SaveFile> & { defaultMap?: number; pid?: string } = {}): SaveFile {
  const { defaultMap = 0, pid = "multi_web_1", ...rest } = overrides;
  return {
    playerInfo: {
      pid,
      name: "Emperador Principal",
      pic: "",
      cash: 120,
      completed_tutorial: 0,
      default_map: defaultMap,
      map_names: ["Imperio Humano", "Campamento Troll"],
      world_id: 0,
      last_logged_in: 0,
      attacks_won: 0,
      attacks_lost: 0
    },
    maps: [
      makeMap(0, {
        coins: 1100,
        wood: 220,
        stone: 330,
        food: 440,
        level: 4,
        xp: 180,
        race: "h",
        skin: 0,
        expansions: [13, 14],
        increasedPopulation: 2,
        items: [
          [1, 46, 46, 0, 0, 0, [], {}],
          [10, 48, 48, 4, 0, 0, [], {}]
        ]
      }),
      makeMap(1, {
        coins: 9900,
        wood: 880,
        stone: 770,
        food: 660,
        level: 9,
        xp: 750,
        race: "t",
        skin: 2,
        expansions: [13, 12, 18],
        increasedPopulation: 5,
        items: [
          [201, 50, 50, 0, 0, 0, [], {}],
          [210, 52, 52, 4, 0, 0, [], {}],
          [210, 54, 54, 4, 0, 0, [], {}]
        ]
      })
    ],
    privateState: { mana: 42 },
    ...rest
  };
}

const ITEMS_BY_ID = new Map<number, GameItem>([
  [1, makeItem(1, "b", 4, "h")],
  [2, makeItem(2, "b", 8, "h")],
  [10, makeItem(10, "u", 3, "h")],
  [201, makeItem(201, "b", 8, "t")],
  [210, makeItem(210, "u", 3, "t")]
]);

describe("@sef/web gameStore — multimap selector & activeMapIndex", () => {
  beforeEach(() => {
    useGameStore.setState({
      itemsById: ITEMS_BY_ID,
      activeSave: null,
      activeMapIndex: 0,
      activeBiome: "terreno",
      expansions: [13],
      resources: {
        coins: 0,
        wood: 0,
        stone: 0,
        food: 0,
        cash: 0,
        mana: 25,
        level: 1,
        xp: 0,
        population: 0,
        maxPopulation: 10
      }
    });
  });

  it("getActiveMap handles null/undefined, default 0, playerInfo.default_map, explicit index, invalid bounds, and empty maps", () => {
    expect(getActiveMap(null)).toBeUndefined();
    expect(getActiveMap(undefined)).toBeUndefined();

    const saveDefault0 = makeMultiMapSave({ defaultMap: 0 });
    expect(getActiveMap(saveDefault0)).toBe(saveDefault0.maps[0]);
    expect(getActiveMap(saveDefault0, 1)).toBe(saveDefault0.maps[1]);

    const saveDefault1 = makeMultiMapSave({ defaultMap: 1 });
    expect(getActiveMap(saveDefault1)).toBe(saveDefault1.maps[1]);
    expect(getActiveMap(saveDefault1, 0)).toBe(saveDefault1.maps[0]);

    // Out-of-bounds / negative indices safely fall back to default_map (or 0)
    expect(getActiveMap(saveDefault1, 99)).toBe(saveDefault1.maps[1]);
    expect(getActiveMap(saveDefault1, -1)).toBe(saveDefault1.maps[1]);
    expect(getActiveMap(saveDefault0, 99)).toBe(saveDefault0.maps[0]);

    const emptySave = makeMultiMapSave({ maps: [] });
    expect(getActiveMap(emptySave)).toBeUndefined();
    expect(getActiveMap(emptySave, 0)).toBeUndefined();
  });

  it("computeResourcesFromSave isolates coins, wood, stone, food, level, xp, population, expansions, and biome per map", () => {
    const save = makeMultiMapSave({ defaultMap: 0 });

    const res0 = computeResourcesFromSave(save, ITEMS_BY_ID, 0);
    expect(res0.resources).toEqual({
      coins: 1100,
      wood: 220,
      stone: 330,
      food: 440,
      cash: 120,
      mana: 42,
      level: 4,
      xp: 180,
      population: 3,
      maxPopulation: 16 // 10 base + 2 increased + 4 house
    });
    expect(res0.expansions).toEqual([13, 14]);
    expect(res0.biome).toBe("terreno");

    const res1 = computeResourcesFromSave(save, ITEMS_BY_ID, 1);
    expect(res1.resources).toEqual({
      coins: 9900,
      wood: 880,
      stone: 770,
      food: 660,
      cash: 120,
      mana: 42,
      level: 9,
      xp: 750,
      population: 6, // two units of pop 3
      maxPopulation: 23 // 10 base + 5 increased + 8 building
    });
    expect(res1.expansions).toEqual([13, 12, 18]);
    expect(res1.biome).toBe("terrenohielo");

    const emptyRes = computeResourcesFromSave(makeMultiMapSave({ maps: [] }), ITEMS_BY_ID);
    expect(emptyRes).toEqual({
      resources: {
        coins: 0,
        wood: 0,
        stone: 0,
        food: 0,
        cash: 0,
        mana: 0,
        level: 1,
        xp: 0,
        population: 0,
        maxPopulation: 10
      },
      expansions: [13],
      biome: "terreno"
    });
  });

  it("computeResourcesFromSave excludes enemies/animals, counts garrisoned/queued player units, and honors map.race", () => {
    const richCatalog = new Map<number, GameItem>([
      [1, makeItem(1, "b", 3, "h", 111)],       // Human House (+3 max on human map)
      [10, makeItem(10, "b", 0, "h", 122)],     // Human Farm (garrison holder)
      [28, makeItem(28, "b", 0, "h", 311)],     // Barracks (training queue holder)
      [261, makeItem(261, "b", 25, "a", 511)],  // Shared Wonder (+25 max on any map)
      [135, makeItem(135, "b", 2, "t", 111)],   // Troll Cave (+2 max on troll map, ignored on human)
      [500, makeItem(500, "u", 1, "h", 71)],    // Villager (1 pop)
      [512, makeItem(512, "u", 2, "h", 79)],    // Light Knight (2 pop)
      [525, makeItem(525, "u", 1, "t", 78)],    // Small Troll (enemy on human, owned on troll)
      [558, makeItem(558, "u", 2, "e", 78)],    // Enemy Skeleton (always excluded)
      [504, makeItem(504, "u", 1, "n", 74)],    // Cow (animal subcat 74, excluded)
      [523, makeItem(523, "u", 1, "n", 82)]     // Wolf (animal subcat 82, excluded)
    ]);

    const save = makeMultiMapSave({
      maps: [
        makeMap(0, {
          race: "h",
          increasedPopulation: 0,
          items: [
            [1, 46, 46, 0, 0, 0, [], {}],
            [10, 48, 48, 0, 0, 0, [500, 525], {}],          // 1 villager + 1 enemy troll garrisoned -> only +1
            [28, 50, 50, 0, 0, 0, [], { queue: [512] }],    // 1 knight queued -> +2
            [261, 52, 52, 0, 0, 0, [], {}],                 // Shared Wonder -> +25 max
            [135, 54, 54, 0, 0, 0, [], {}],                 // Enemy Troll Cave -> ignored
            [500, 42, 42, 4, 0, 0, [], {}],                 // 1 villager on map -> +1
            [525, 43, 43, 4, 0, 0, [], {}],                 // Enemy Troll -> ignored
            [558, 44, 44, 4, 0, 0, [], {}],                 // Enemy Skeleton -> ignored
            [504, 45, 45, 4, 0, 0, [], {}],                 // Cow -> ignored
            [523, 47, 47, 4, 0, 0, [], {}]                  // Wolf -> ignored
          ]
        }),
        makeMap(1, {
          race: "t",
          increasedPopulation: 0,
          items: [
            [135, 46, 46, 0, 0, 0, [], {}],                 // Troll Cave -> +2 max
            [525, 48, 48, 4, 0, 0, [], {}],                 // Owned Small Troll -> +1 used
            [512, 50, 50, 4, 0, 0, [], {}],                 // Human Knight -> excluded on troll map
            [523, 52, 52, 4, 0, 0, [], {}]                  // Wolf -> excluded
          ]
        })
      ]
    });

    const humanRes = computeResourcesFromSave(save, richCatalog, 0);
    expect(humanRes.resources.population).toBe(4);      // 1 (map) + 1 (garrison) + 2 (queue)
    expect(humanRes.resources.maxPopulation).toBe(38);  // 10 + 3 (House) + 25 (Wonder)

    const trollRes = computeResourcesFromSave(save, richCatalog, 1);
    expect(trollRes.resources.population).toBe(1);      // 1 Small Troll
    expect(trollRes.resources.maxPopulation).toBe(12);  // 10 + 2 (Troll Cave)
  });

  it("useGameStore initializes activeMapIndex=0, honors default_map, switches maps, and handles save transitions safely", () => {
    expect(useGameStore.getState().activeMapIndex).toBe(0);

    // Loading a save whose default_map is 1 selects map 1 and syncs HUD metrics
    const saveDefault1 = makeMultiMapSave({ pid: "p_a", defaultMap: 1 });
    useGameStore.getState().setActiveSave(saveDefault1);
    expect(useGameStore.getState().activeMapIndex).toBe(1);
    expect(useGameStore.getState().resources.coins).toBe(9900);
    expect(useGameStore.getState().expansions).toEqual([13, 12, 18]);
    expect(useGameStore.getState().activeBiome).toBe("terrenohielo");

    // Switching explicitly to map 0 and back to map 1 updates HUD immediately
    useGameStore.getState().setActiveMapIndex(0);
    expect(useGameStore.getState().activeMapIndex).toBe(0);
    expect(useGameStore.getState().resources.coins).toBe(1100);
    expect(useGameStore.getState().expansions).toEqual([13, 14]);
    expect(useGameStore.getState().activeBiome).toBe("terreno");

    useGameStore.getState().setActiveMapIndex(1);
    expect(useGameStore.getState().activeMapIndex).toBe(1);
    expect(useGameStore.getState().resources.coins).toBe(9900);

    // Invalid map index falls back safely without corrupting the store
    useGameStore.getState().setActiveMapIndex(42);
    expect(useGameStore.getState().activeMapIndex).toBe(1);
    expect(useGameStore.getState().resources.coins).toBe(9900);

    // Same pid + unchanged default_map preserves current activeMapIndex (e.g. local inspection of map 0)
    useGameStore.getState().setActiveMapIndex(0);
    const updatedSameDefault = makeMultiMapSave({ pid: "p_a", defaultMap: 1 });
    updatedSameDefault.maps[0]!.coins = 1234;
    useGameStore.getState().setActiveSave(updatedSameDefault);
    expect(useGameStore.getState().activeMapIndex).toBe(0);
    expect(useGameStore.getState().resources.coins).toBe(1234);

    // Same pid + changed default_map (e.g. switch_map command) adopts the new default_map
    const switchedDefault = makeMultiMapSave({ pid: "p_a", defaultMap: 0 });
    useGameStore.getState().setActiveMapIndex(1);
    useGameStore.getState().setActiveSave(switchedDefault);
    expect(useGameStore.getState().activeMapIndex).toBe(0);
    expect(useGameStore.getState().resources.coins).toBe(1100);

    // Switching to another empire pid adopts that empire's default_map
    const otherSave = makeMultiMapSave({ pid: "p_b", defaultMap: 1 });
    useGameStore.getState().setActiveSave(otherSave);
    expect(useGameStore.getState().activeMapIndex).toBe(1);
    expect(useGameStore.getState().resources.coins).toBe(9900);

    // Explicit setActiveSave(save, index) overrides default_map
    useGameStore.getState().setActiveSave(otherSave, 0);
    expect(useGameStore.getState().activeMapIndex).toBe(0);
    expect(useGameStore.getState().resources.coins).toBe(1100);
  });

  it("contains zero hardcoded maps[0] accesses in the modified web source files", () => {
    const files = [
      "store/gameStore.ts",
      "engine/GameController.ts",
      "components/ShopModal.tsx",
      "components/LevelUpModal.tsx",
      "components/SystemsModal.tsx",
      "components/CollectionsModal.tsx"
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.join(WEB_SRC_DIR, rel), "utf-8");
      expect(src, `Expected zero maps[0] accesses in ${rel}`).not.toMatch(/\bmaps\[0\]/);
    }
  });
});

describe("@sef/web gameStore — B2-06 dead input/store code removal", () => {
  beforeEach(() => {
    useGameStore.setState({
      cursorTool: "normal",
      activeModal: null,
      placingItemId: null,
      movingEntityUid: null,
      castingMagicId: null
    });
  });

  it("removes boxSelectInVillage and setBoxSelectInVillage from store state", () => {
    const state = useGameStore.getState() as unknown as Record<string, unknown>;
    expect("boxSelectInVillage" in state).toBe(false);
    expect("setBoxSelectInVillage" in state).toBe(false);
  });

  it("setCursorTool updates cursorTool and clears active placement, move, and magic tools", () => {
    useGameStore.setState({
      placingItemId: 101,
      movingEntityUid: 7,
      castingMagicId: 3
    });

    useGameStore.getState().setCursorTool("box_select");
    expect(useGameStore.getState().cursorTool).toBe("box_select");
    expect(useGameStore.getState().placingItemId).toBeNull();
    expect(useGameStore.getState().movingEntityUid).toBeNull();
    expect(useGameStore.getState().castingMagicId).toBeNull();

    useGameStore.setState({
      placingItemId: 102,
      movingEntityUid: 8,
      castingMagicId: 4
    });

    useGameStore.getState().setCursorTool("bulldoze");
    expect(useGameStore.getState().cursorTool).toBe("bulldoze");
    expect(useGameStore.getState().placingItemId).toBeNull();
    expect(useGameStore.getState().movingEntityUid).toBeNull();
    expect(useGameStore.getState().castingMagicId).toBeNull();

    useGameStore.getState().setCursorTool("normal");
    expect(useGameStore.getState().cursorTool).toBe("normal");
  });

  it("setActiveModal supports all active modal variants and null", () => {
    const modals = ["shop", "worldMap", "systems", "collections", null] as const;
    for (const modal of modals) {
      useGameStore.getState().setActiveModal(modal);
      expect(useGameStore.getState().activeModal).toBe(modal);
    }
  });

  it("removes dead symbols from source files while preserving handleEntitySelect", () => {
    const gameStoreSrc = fs.readFileSync(path.join(WEB_SRC_DIR, "store/gameStore.ts"), "utf-8");
    const controllerSrc = fs.readFileSync(path.join(WEB_SRC_DIR, "engine/GameController.ts"), "utf-8");
    const isoRendererSrc = fs.readFileSync(
      path.resolve(WEB_SRC_DIR, "../../../packages/engine-render/src/IsoRenderer.ts"),
      "utf-8"
    );

    const deadPattern = /\b(onEntitySelect|boxSelectInVillage|setBoxSelectInVillage)\b/;
    expect(gameStoreSrc).not.toMatch(deadPattern);
    expect(controllerSrc).not.toMatch(deadPattern);
    expect(isoRendererSrc).not.toMatch(deadPattern);

    const activeModalMatch = gameStoreSrc.match(/export type ActiveModal = ([^;]+);/);
    expect(activeModalMatch).not.toBeNull();
    expect(activeModalMatch![1]).not.toContain('"empires"');

    expect(controllerSrc).toMatch(/\bhandleEntitySelect\b/);
  });
});

describe("@sef/web gameStore — B3-02 placingStoredItemId and storage UI wiring", () => {
  beforeEach(() => {
    useGameStore.setState({
      cursorTool: "normal",
      placingItemId: null,
      placingStoredItemId: null,
      movingEntityUid: null,
      castingMagicId: null
    });
  });

  it("initializes placingStoredItemId as null and enforces mutual exclusion across all placement/tool setters", () => {
    expect(useGameStore.getState().placingStoredItemId).toBeNull();

    useGameStore.setState({
      cursorTool: "bulldoze",
      placingItemId: 101,
      movingEntityUid: 12,
      castingMagicId: 4
    });

    useGameStore.getState().setPlacingStoredItemId(508);
    expect(useGameStore.getState().placingStoredItemId).toBe(508);
    expect(useGameStore.getState().placingItemId).toBeNull();
    expect(useGameStore.getState().movingEntityUid).toBeNull();
    expect(useGameStore.getState().castingMagicId).toBeNull();
    expect(useGameStore.getState().cursorTool).toBe("normal");

    useGameStore.getState().setPlacingItemId(105);
    expect(useGameStore.getState().placingItemId).toBe(105);
    expect(useGameStore.getState().placingStoredItemId).toBeNull();

    useGameStore.getState().setPlacingStoredItemId(508);
    useGameStore.getState().setMovingEntityUid(7);
    expect(useGameStore.getState().movingEntityUid).toBe(7);
    expect(useGameStore.getState().placingStoredItemId).toBeNull();

    useGameStore.getState().setPlacingStoredItemId(508);
    useGameStore.getState().setCastingMagicId(2);
    expect(useGameStore.getState().castingMagicId).toBe(2);
    expect(useGameStore.getState().placingStoredItemId).toBeNull();

    useGameStore.getState().setPlacingStoredItemId(508);
    useGameStore.getState().setCursorTool("box_select");
    expect(useGameStore.getState().cursorTool).toBe("box_select");
    expect(useGameStore.getState().placingStoredItemId).toBeNull();
  });

  it("wires SystemsModal storage Place to setPlacingStoredItemId, ExtendedPortrait Store beside Upgrade (except Town Hall), and GameController placeStoredItem", () => {
    const systemsSrc = fs.readFileSync(path.join(WEB_SRC_DIR, "components/SystemsModal.tsx"), "utf-8");
    const portraitSrc = fs.readFileSync(path.join(WEB_SRC_DIR, "components/ExtendedPortrait.tsx"), "utf-8");
    const controllerSrc = fs.readFileSync(path.join(WEB_SRC_DIR, "engine/GameController.ts"), "utf-8");
    const appSrc = fs.readFileSync(path.join(WEB_SRC_DIR, "App.tsx"), "utf-8");

    expect(systemsSrc).toMatch(/\bsetPlacingStoredItemId\b/);
    expect(systemsSrc).not.toMatch(/\bsetPlacingItemId\b/);

    expect(portraitSrc).toMatch(/\bSUBCAT_BUILDING_TOWNHALL\b/);
    expect(portraitSrc).toMatch(/data-testid="btn-upgrade-entity"/);
    expect(portraitSrc).toMatch(/data-testid="btn-store-entity"/);
    expect(portraitSrc).not.toMatch(/upgradeDef\s*\?\s*\(/);

    expect(controllerSrc).toMatch(/cmd:\s*"place_stored_item"/);
    expect(controllerSrc).toMatch(/storeSelected[\s\S]*SUBCAT_BUILDING_TOWNHALL/);

    expect(appSrc).toMatch(/setPlacingStoredItemId\(null\)/);
  });
});
