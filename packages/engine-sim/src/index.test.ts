import { describe, expect, it } from "vitest";
import type { GameItem } from "@sef/shared-types";
import {
  applySoftUnitSeparation,
  canAfford,
  computeEffectiveItemCost,
  computeLevelFromXp,
  computeMarketPrice,
  computeSellRefund,
  computeSpiralFormation,
  computeSquareFormation,
  creditResource,
  debitResource,
  findNearestFreeTile,
  findPath,
  FixedStepClock,
  OccupancyGrid,
  SquadGroup,
  UnitOccupancyMap,
  type ResourceBag,
  type SeparableUnit
} from "./index.js";

function makeTestItem(partial: Partial<GameItem> & { id: number; name: string; type: "b" | "u" }): GameItem {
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
    subcatFunctional: 1,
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
    population: 1,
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

describe("FixedStepClock", () => {
  it("steps deterministically at 30 Hz and returns render interpolation alpha", () => {
    const clock = new FixedStepClock(1000 / 30);
    let ticks = 0;
    const alpha1 = clock.advance(50, () => {
      ticks += 1;
    });
    expect(ticks).toBe(1);
    expect(alpha1).toBeCloseTo(0.5, 4);

    const alpha2 = clock.advance(16.6667, () => {
      ticks += 1;
    });
    expect(ticks).toBe(2);
    expect(clock.currentTick).toBe(2);
    expect(alpha2).toBeCloseTo(0, 2);
  });

  it("clamps large frame spikes to maxFrameMs and ignores negative deltas", () => {
    const clock = new FixedStepClock(20, 50);
    let ticks = 0;
    const alphaNeg = clock.advance(-100, () => {
      ticks += 1;
    });
    expect(ticks).toBe(0);
    expect(alphaNeg).toBe(0);

    // 500ms spike clamped to 50ms -> 2 ticks of 20ms + 10ms remainder (alpha = 0.5)
    const alphaSpike = clock.advance(500, () => {
      ticks += 1;
    });
    expect(ticks).toBe(2);
    expect(alphaSpike).toBeCloseTo(0.5, 4);
  });
});

describe("OccupancyGrid", () => {
  it("tracks multi-tile footprints and prevents overlaps", () => {
    const grid = new OccupancyGrid();
    expect(grid.canPlace(50, 50, 3, 3)).toBe(true);
    grid.occupy(42, 50, 50, 3, 3);
    expect(grid.get(50, 50)).toBe(42);
    expect(grid.get(48, 48)).toBe(42);
    expect(grid.canPlace(49, 49, 2, 2)).toBe(false);
    expect(grid.canPlace(49, 49, 2, 2, 42)).toBe(true);
    grid.vacate(42, 50, 50, 3, 3);
    expect(grid.canPlace(49, 49, 2, 2)).toBe(true);
  });

  it("enforces map borders on negative-expanding footprints and guards vacate by entityId", () => {
    const grid = new OccupancyGrid(20, 20);
    expect(grid.get(-1, 0)).toBe(-1);
    expect(grid.get(20, 5)).toBe(-1);
    // 3x3 at (1, 1) expands to (-1..1, -1..1) -> out of bounds
    expect(grid.canPlace(1, 1, 3, 3)).toBe(false);
    expect(grid.canPlace(2, 2, 3, 3)).toBe(true);

    grid.occupy(10, 5, 5, 2, 2);
    // Vacating with wrong entityId must leave footprint intact
    grid.vacate(99, 5, 5, 2, 2);
    expect(grid.get(5, 5)).toBe(10);
    expect(grid.get(4, 4)).toBe(10);
  });
});

describe("economy/formulas", () => {
  it("validates, debits, and credits ResourceBag across all resource types without partial mutation", () => {
    const bag: ResourceBag = { coins: 100, wood: 50, stone: 30, food: 20, cash: 5, mana: 10 };
    expect(canAfford(bag, "g", 100)).toBe(true);
    expect(canAfford(bag, "c", 6)).toBe(false);
    expect(canAfford(bag, "", 999)).toBe(true);

    expect(debitResource(bag, "c", 6)).toBe(false);
    expect(bag.cash).toBe(5);

    expect(debitResource(bag, "w", 20)).toBe(true);
    expect(debitResource(bag, "s", 10)).toBe(true);
    expect(debitResource(bag, "f", 5)).toBe(true);
    creditResource(bag, "g", 40);
    creditResource(bag, "c", 2);
    expect(bag).toEqual({ coins: 140, wood: 30, stone: 20, food: 15, cash: 7, mana: 10 });
  });

  it("computes University siege discounts, sell refunds, XP levels, and clamped market steps", () => {
    const catapult = makeTestItem({ id: 600, name: "Catapult", type: "u", cost: 250, costType: "w", subcatFunctional: 75 });
    const premiumTower = makeTestItem({ id: 700, name: "Cash Tower", type: "b", cost: 25, costType: "c" });

    expect(computeEffectiveItemCost(catapult, { hasUniversity: true })).toBe(225);
    expect(computeEffectiveItemCost(catapult, { hasBlacksmith: true })).toBe(250);

    expect(computeSellRefund(catapult)).toEqual({ costType: "w", amount: 125 });
    expect(computeSellRefund(premiumTower)).toEqual({ costType: "g", amount: 0 });

    const levels = [{ exp_required: 0 }, { exp_required: 50 }, { exp_required: 150 }];
    expect(computeLevelFromXp(0, levels)).toBe(1);
    expect(computeLevelFromXp(49, levels)).toBe(1);
    expect(computeLevelFromXp(50, levels)).toBe(2);
    expect(computeLevelFromXp(500, levels)).toBe(3);

    expect(computeMarketPrice("s", 999, "buy")).toBe(computeMarketPrice("s", 200, "buy"));
    expect(computeMarketPrice("s", -999, "sell")).toBe(computeMarketPrice("s", -25, "sell"));
  });
});

describe("SquadManager & UnitOccupancyMap", () => {
  it("claims, moves, and releases unit tiles without overwriting another occupant", () => {
    const occ = new UnitOccupancyMap(20, 20);
    occ.claim(1, 5, 5);
    expect(occ.getOccupant(5, 5)).toBe(1);
    expect(occ.isTileFreeFor(5, 5)).toBe(false);
    expect(occ.isTileFreeFor(5, 5, 1)).toBe(true);
    expect(occ.isTileFreeFor(5, 5, undefined, new Set([1]))).toBe(true);

    // Unit 2 attempting to claim (5, 5) must NOT overwrite unit 1
    occ.claim(2, 6, 5);
    occ.claim(2, 5, 5);
    expect(occ.getOccupant(5, 5)).toBe(1);
    expect(occ.getOccupant(6, 5)).toBeUndefined();
    expect(occ.isSharingTile(2, 5, 5)).toBe(true);

    // Moving unit 1 releases (5, 5)
    occ.claim(1, 7, 5);
    expect(occ.getOccupant(5, 5)).toBeUndefined();
    expect(occ.getOccupant(7, 5)).toBe(1);
    occ.release(1);
    expect(occ.getOccupant(7, 5)).toBeUndefined();

    const squad = new SquadGroup(1, [10, 11], 99);
    squad.repositionCooldownTicks = 2;
    squad.tick();
    expect(squad.repositionCooldownTicks).toBe(1);
    squad.pop(10);
    expect(squad.isEmpty).toBe(false);
    squad.pop(11);
    expect(squad.isEmpty).toBe(true);
  });

  it("separates overlapping ground units deterministically without pushing into solid buildings", () => {
    const grid = new OccupancyGrid(20, 20);
    grid.occupy(77, 11, 10, 1, 1);

    const units: SeparableUnit[] = [
      { uid: 1, type: "u", alive: true, flying: false, tx: 10, ty: 10, path: [] },
      { uid: 2, type: "u", alive: true, flying: false, tx: 10, ty: 10, path: [] },
      { uid: 3, type: "u", alive: true, flying: true, tx: 10, ty: 10, path: [] }
    ];

    applySoftUnitSeparation(units, grid);
    const dist = Math.hypot(units[0]!.tx - units[1]!.tx, units[0]!.ty - units[1]!.ty);
    expect(dist).toBeGreaterThan(0);
    expect(units[2]!.tx).toBe(10);
    expect(units[2]!.ty).toBe(10);
    expect(grid.get(Math.round(units[0]!.tx), Math.round(units[0]!.ty))).toBe(0);
    expect(grid.get(Math.round(units[1]!.tx), Math.round(units[1]!.ty))).toBe(0);
  });
});

describe("Pathfinder helpers & corner-cutting rules", () => {
  it("prevents diagonal squeezing between blocked orthogonal corners and routes around occupied unit tiles", () => {
    const grid = new OccupancyGrid();
    // Diagonal pinch at (50, 49) and (49, 50) blocks direct diagonal (49, 49) -> (50, 50)
    grid.occupy(1, 50, 49, 1, 1);
    grid.occupy(2, 49, 50, 1, 1);

    const path = findPath(grid, { tx: 49, ty: 49 }, { tx: 50, ty: 50 });
    expect(path.length).toBeGreaterThan(1);
    expect(path[0]).not.toEqual({ tx: 50, ty: 50 });

    // Soft unit-occupancy penalty (+0.65/tile) steers around a 2-unit cluster (+1.30 > +0.828 diagonal detour)
    const openGrid = new OccupancyGrid();
    const occ = new UnitOccupancyMap();
    occ.claim(98, 11, 10);
    occ.claim(99, 12, 10);
    const detour = findPath(openGrid, { tx: 10, ty: 10 }, { tx: 13, ty: 10 }, { ignoreEntityId: 1, unitOccupancy: occ });
    expect(detour.some((p) => p.ty !== 10)).toBe(true);
    expect(detour[detour.length - 1]).toEqual({ tx: 13, ty: 10 });
  });

  it("allocates unique walkable tiles in findNearestFreeTile, computeSquareFormation, and computeSpiralFormation", () => {
    const grid = new OccupancyGrid();
    grid.occupy(50, 10, 10, 2, 2); // occupies (9..10, 9..10)

    const nearest = findNearestFreeTile(grid, undefined, 10, 10, { preferFrom: { tx: 12, ty: 10 } });
    expect(nearest).toEqual({ tx: 11, ty: 10 });

    const square = computeSquareFormation(grid, undefined, 0, 0, 6);
    expect(square).toHaveLength(6);
    expect(new Set(square.map((t) => `${t.tx},${t.ty}`)).size).toBe(6);

    const spiral = computeSpiralFormation(grid, undefined, 10, 10, 8);
    expect(spiral).toHaveLength(8);
    for (const tile of spiral) {
      expect(grid.get(tile.tx, tile.ty)).toBe(0);
    }
  });
});
