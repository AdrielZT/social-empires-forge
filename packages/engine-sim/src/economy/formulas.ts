import type { CostType, GameItem, MapState } from "@sef/shared-types";

export const COLLECT_MULTIPLIERS = [0.0, 0.5, 1.0, 2.0, 3.0] as const;

/** Canonical `Config.COLLECT_MINUTES` (`Config.as:404`) for variable-time resource buildings */
export const COLLECT_MINUTES = [5, 60, 240, 480] as const;

/** Canonical `globals.COLLECT_VARIABLE_IDS` (`Base.as:2111`): mills, gold mines, stone mines, lumber mills */
export const COLLECT_VARIABLE_IDS = new Set([5, 6, 7, 202, 13, 14, 15, 203, 16, 17, 18, 204, 77, 78, 79, 205]);

/** Canonical `Config.MULTIPLIER_UNLOCK = 1/3` (`Config.as:358`) */
export const MULTIPLIER_UNLOCK = 1 / 3;

/** Canonical Dragon Nest (`PopupDragons.as:59-73`) & Monster Nest (`PopupMonstersNest.as`) constants */
export const DRAGON_NEST_IDS = [638, 649, 651, 684, 698, 695] as const;
export const DRAGON_NEST_HAS_EGG = [true, false, true, false, true, false] as const;
export const MONSTER_NEST_IDS = [717, 713, 742, 653] as const;
export const NEST_STEP_COOLDOWN_SEC = 6 * 60 * 60; // 21600s (6h)
export const NEST_TOTAL_STEPS = 10;
export const ACTIVATE_NEST_GOLD = 100000;
export const ACTIVATE_NEST_CASH = 50;
export const DRAGON_STEP_CASH_SMALL = 3;
export const DRAGON_STEP_CASH_BIG = 15;
export const MONSTER_STEP_CASH = 7;

/** Canonical resource regeneration nodes (`IsoElement.as:793-826, 897-924`) */
export const ID_BUILDING_REGEN_GOLD = 80;
export const ID_BUILDING_REGEN_STONE = 81;
export const STONE_ORE_IDS = [69, 70, 71, 72] as const;
export const GOLD_ORE_IDS = [73, 74, 75, 76] as const;
export const REGEN_ORE_DURATION_SEC = 10800; // 3 hours

export const PEASANT_IDS = new Set([500, 501]);

export const BLACKSMITH_DISCOUNT_SUBCATS = new Set([
  78, // SUBCATFUNC_UNIT_FOOTMAN
  79, // SUBCATFUNC_UNIT_MOUNTED
  80  // SUBCATFUNC_UNIT_ARCHER
]);

export const UNIVERSITY_DISCOUNT_SUBCATS = new Set([
  81 // SUBCATFUNC_UNIT_SIEGE
]);

export const BUILDING_BLACKSMITH_IDS = new Set([22]); // Blacksmith (18 is Stone Mine III)
export const BUILDING_UNIVERSITY_IDS = new Set([25]); // University

export const BASE_MAP_POPULATION = 10;
export const SUBCAT_BUILDING_HOUSE = 111;
export const WILD_ANIMAL_SUBCATS = new Set([74, 75, 82, 88, 90]);

export interface ResourceBag {
  coins: number;
  wood: number;
  stone: number;
  food: number;
  cash: number;
  mana: number;
}

export function roundHalfUp(n: number): number {
  return Math.floor(n + 0.5);
}

/**
 * Exact training food cost formula verified from Social Empires 1.4.07 BuildingQueueManager (PR #48):
 * ceil(cost * FOOD_PER_GOLD_INTRAINING), 0 for peasants, charged regardless of primary cost type.
 */
export function computeTrainingFoodCost(
  item: GameItem,
  foodPerGoldInTraining = 0.25
): number {
  if (item.type !== "u") return 0;
  if (PEASANT_IDS.has(item.id)) return 0;
  if (item.costType === "f") return 0;
  return Math.ceil(item.cost * foodPerGoldInTraining);
}

/**
 * Applies Blacksmith / University training discount when those buildings exist in the empire.
 */
export function computeEffectiveItemCost(
  item: GameItem,
  opts: { hasBlacksmith?: boolean; hasUniversity?: boolean } = {}
): number {
  let discount = 0;
  if (item.type === "u") {
    if (opts.hasBlacksmith && BLACKSMITH_DISCOUNT_SUBCATS.has(item.subcatFunctional)) {
      discount = 0.1;
    } else if (opts.hasUniversity && UNIVERSITY_DISCOUNT_SUBCATS.has(item.subcatFunctional)) {
      discount = 0.1;
    }
  }
  return Math.max(0, Math.floor(item.cost * (1 - discount)));
}

export function isPlayerOwnedItem(def: GameItem, mapRace = "h"): boolean {
  if (WILD_ANIMAL_SUBCATS.has(def.subcatFunctional)) {
    return false;
  }
  const resolvedRace = mapRace || "h";
  return def.race === resolvedRace || def.race === "a";
}

export function computeMapPopulation(
  map: MapState,
  itemsById: ReadonlyMap<number, GameItem>
): { used: number; max: number } {
  let used = 0;
  let max = BASE_MAP_POPULATION + (map.increasedPopulation ?? 0);
  const mapRace = map.race || "h";

  for (const tuple of map.items) {
    const def = itemsById.get(tuple[0]);
    if (!def || !isPlayerOwnedItem(def, mapRace)) continue;

    if (def.type === "u") {
      used += Math.max(0, def.population);
    } else {
      if (def.population > 0) {
        max += def.population;
      }
      if (Array.isArray(tuple[6])) {
        for (const gId of tuple[6]) {
          const gDef = itemsById.get(gId);
          if (gDef && gDef.type === "u" && isPlayerOwnedItem(gDef, mapRace)) {
            used += Math.max(0, gDef.population);
          }
        }
      }
      const attrs = tuple[7];
      const queue = attrs && typeof attrs === "object" ? attrs.queue : undefined;
      if (Array.isArray(queue)) {
        for (const qRaw of queue) {
          const qDef = itemsById.get(Number(qRaw));
          if (qDef && qDef.type === "u" && isPlayerOwnedItem(qDef, mapRace)) {
            used += Math.max(0, qDef.population);
          }
        }
      }
    }
  }

  return { used, max };
}

export function countOwnedItemInstances(
  map: MapState,
  itemId: number,
  opts: { includeStorage?: boolean } = {}
): number {
  let count = 0;
  for (const tuple of map.items) {
    if (tuple[0] === itemId) {
      count += 1;
    }
    if (Array.isArray(tuple[6])) {
      for (const gId of tuple[6]) {
        if (gId === itemId) {
          count += 1;
        }
      }
    }
    const attrs = tuple[7];
    const queue = attrs && typeof attrs === "object" ? attrs.queue : undefined;
    if (Array.isArray(queue)) {
      for (const qRaw of queue) {
        if (Number(qRaw) === itemId) {
          count += 1;
        }
      }
    }
  }
  if (opts.includeStorage) {
    const storedRaw = Number(map.store?.[String(itemId)] ?? 0);
    if (Number.isFinite(storedRaw) && storedRaw > 0) {
      count += Math.trunc(storedRaw);
    }
    if (Array.isArray(map.warehousedUnits)) {
      for (const wId of map.warehousedUnits) {
        if (wId === itemId) {
          count += 1;
        }
      }
    }
  }
  return count;
}

export function countOwnedHouses(
  map: MapState,
  itemsById: ReadonlyMap<number, GameItem>
): number {
  const mapRace = map.race || "h";
  let count = 0;
  for (const tuple of map.items) {
    const def = itemsById.get(tuple[0]);
    if (def && def.type === "b" && def.subcatFunctional === SUBCAT_BUILDING_HOUSE && isPlayerOwnedItem(def, mapRace)) {
      count += 1;
    }
  }
  return count;
}

export function getTownHallHouseLimit(
  map: MapState,
  itemsById: ReadonlyMap<number, GameItem>,
  globals: Readonly<Record<string, unknown>>
): number | null {
  const rawTable = globals.TOWNHALL_HOUSE_LIMIT;
  if (!rawTable || typeof rawTable !== "object" || Array.isArray(rawTable)) {
    return null;
  }
  const limitTable = rawTable as Record<string, unknown>;
  const mapRace = map.race || "h";
  let bestLimit: number | null = null;
  for (const tuple of map.items) {
    const limit = Number(limitTable[String(tuple[0])]);
    if (!Number.isFinite(limit) || limit <= 0) continue;
    const def = itemsById.get(tuple[0]);
    if (def && !isPlayerOwnedItem(def, mapRace)) continue;
    if (bestLimit === null || limit > bestLimit) {
      bestLimit = limit;
    }
  }
  return bestLimit;
}

export function canAfford(bag: ResourceBag, costType: CostType, amount: number): boolean {
  if (amount <= 0 || costType === "") return true;
  switch (costType) {
    case "g":
      return bag.coins >= amount;
    case "w":
      return bag.wood >= amount;
    case "s":
      return bag.stone >= amount;
    case "f":
      return bag.food >= amount;
    case "c":
      return bag.cash >= amount;
  }
}

export function debitResource(bag: ResourceBag, costType: CostType, amount: number): boolean {
  if (!canAfford(bag, costType, amount)) return false;
  if (amount <= 0 || costType === "") return true;
  switch (costType) {
    case "g":
      bag.coins -= amount;
      break;
    case "w":
      bag.wood -= amount;
      break;
    case "s":
      bag.stone -= amount;
      break;
    case "f":
      bag.food -= amount;
      break;
    case "c":
      bag.cash -= amount;
      break;
  }
  return true;
}

export function creditResource(bag: ResourceBag, costType: CostType, amount: number): void {
  if (amount <= 0 || costType === "") return;
  switch (costType) {
    case "g":
      bag.coins += amount;
      break;
    case "w":
      bag.wood += amount;
      break;
    case "s":
      bag.stone += amount;
      break;
    case "f":
      bag.food += amount;
      break;
    case "c":
      bag.cash += amount;
      break;
  }
}

export interface MarketConfig {
  baseCosts: Record<"w" | "s" | "f", number>;
  increment: number;
  sellPercentage: number;
  maxIncrements: number;
  maxDecrements: number;
  periodHours?: number;
}

export const DEFAULT_MARKET_CONFIG: Required<MarketConfig> = {
  baseCosts: { w: 100, s: 150, f: 100 },
  increment: 0.02,
  sellPercentage: 0.75,
  maxIncrements: 200,
  maxDecrements: 25,
  periodHours: 20
};

export function resolveMarketConfig(globals?: Readonly<Record<string, unknown>>): Required<MarketConfig> {
  if (!globals) return DEFAULT_MARKET_CONFIG;

  const rawBase = globals.MARKET_BASE_COSTS;
  const baseObj =
    rawBase && typeof rawBase === "object" && !Array.isArray(rawBase)
      ? (rawBase as Record<string, unknown>)
      : {};

  const pickPositive = (v: unknown, fallback: number): number => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  const pickNonNeg = (v: unknown, fallback: number): number => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  const pickNonNegInt = (v: unknown, fallback: number): number => {
    const n = Number(v);
    return Number.isFinite(n) && Number.isInteger(n) && n >= 0 ? n : fallback;
  };

  const sellPctRaw = Number(globals.MARKET_SELL_PERCENTAGE);
  const sellPercentage =
    Number.isFinite(sellPctRaw) && sellPctRaw > 0 && sellPctRaw <= 1
      ? sellPctRaw
      : DEFAULT_MARKET_CONFIG.sellPercentage;

  return {
    baseCosts: {
      w: pickPositive(baseObj.w, DEFAULT_MARKET_CONFIG.baseCosts.w),
      s: pickPositive(baseObj.s, DEFAULT_MARKET_CONFIG.baseCosts.s),
      f: pickPositive(baseObj.f, DEFAULT_MARKET_CONFIG.baseCosts.f)
    },
    increment: pickNonNeg(globals.MARKET_INCREMENT, DEFAULT_MARKET_CONFIG.increment),
    sellPercentage,
    maxIncrements: pickNonNegInt(globals.MARKET_MAX_INCREMENTS, DEFAULT_MARKET_CONFIG.maxIncrements),
    maxDecrements: pickNonNegInt(globals.MARKET_MAX_DECREMENTS, DEFAULT_MARKET_CONFIG.maxDecrements),
    periodHours: pickPositive(globals.MARKET_PERIOD_HOURS, DEFAULT_MARKET_CONFIG.periodHours)
  };
}

/**
 * Exact Market buy/sell price per 100 units (PR #48 half-up rounding faithful to client).
 */
export function computeMarketPrice(
  resource: "w" | "s" | "f",
  netSteps: number,
  action: "buy" | "sell",
  cfg: MarketConfig = DEFAULT_MARKET_CONFIG
): number {
  const clampedSteps = Math.max(-cfg.maxDecrements, Math.min(cfg.maxIncrements, netSteps));
  const base = cfg.baseCosts[resource];
  const buyPrice = base * Math.pow(1 + cfg.increment, clampedSteps);
  if (action === "buy") {
    return roundHalfUp(buyPrice);
  }
  return roundHalfUp(buyPrice * cfg.sellPercentage);
}

/**
 * Computes cumulative gold across `lots` (each lot = 100 units) stepping along the market curve.
 */
export function computeMarketTradeGold(
  resource: "w" | "s" | "f",
  currentSteps: number,
  lots: number,
  action: "buy" | "sell",
  cfg: MarketConfig = DEFAULT_MARKET_CONFIG
): { totalGold: number; nextSteps: number } {
  let step = Math.max(-cfg.maxDecrements, Math.min(cfg.maxIncrements, Math.trunc(currentSteps)));
  const count = Number.isFinite(lots) ? Math.max(0, Math.trunc(lots)) : 0;
  let totalGold = 0;

  for (let i = 0; i < count; i++) {
    totalGold += computeMarketPrice(resource, step, action, cfg);
    if (action === "buy") {
      step = Math.min(cfg.maxIncrements, step + 1);
    } else {
      step = Math.max(-cfg.maxDecrements, step - 1);
    }
  }

  return { totalGold, nextSteps: step };
}

export const DAILY_BONUS_COOLDOWN_SEC = 24 * 60 * 60;
export const TREASURE_COOLDOWN_SEC = 4 * 60 * 60;
export const MAX_GOAL_REWARD_FALLBACK = 500;
export const SOUL_MIXER_SPEEDUP_CASH = 2;

export interface DailyBonusEntry {
  qty: number;
  type: CostType | "hero";
}

export const DEFAULT_DAILY_BONUS_CONFIG: readonly DailyBonusEntry[] = [
  { qty: 250, type: "g" },
  { qty: 1, type: "hero" },
  { qty: 1, type: "c" },
  { qty: 1, type: "hero" },
  { qty: 3, type: "c" }
];

export const DEFAULT_DAILY_BONUS_HEROES: readonly number[] = [555, 554, 534, 533, 550, 557, 535, 556];

export function resolveDailyBonusConfig(
  globals?: Readonly<Record<string, unknown>>
): { entries: DailyBonusEntry[]; heroes: number[] } {
  let entries: DailyBonusEntry[] = [...DEFAULT_DAILY_BONUS_CONFIG];
  let heroes: number[] = [...DEFAULT_DAILY_BONUS_HEROES];

  if (globals) {
    const rawEntries = globals.DAILY_BONUS_CONFIG;
    if (Array.isArray(rawEntries)) {
      const parsed: DailyBonusEntry[] = [];
      for (const raw of rawEntries) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const rec = raw as Record<string, unknown>;
        const qty = Number(rec.qty);
        const type = rec.type;
        if (
          Number.isFinite(qty) &&
          qty > 0 &&
          (type === "g" || type === "w" || type === "s" || type === "f" || type === "c" || type === "hero")
        ) {
          parsed.push({ qty: Math.trunc(qty), type });
        }
      }
      if (parsed.length > 0) {
        entries = parsed;
      }
    }

    const rawHeroes = globals.DAILY_BONUS_CONFIG_HEROES;
    if (Array.isArray(rawHeroes)) {
      const parsedHeroes = rawHeroes
        .map((h) => Number(h))
        .filter((h) => Number.isInteger(h) && h > 0);
      if (parsedHeroes.length > 0) {
        heroes = parsedHeroes;
      }
    }
  }

  return { entries, heroes };
}

/**
 * Computes sell refund (50% of cost in gold/resource, 0 for cash items).
 */
export function computeSellRefund(item: GameItem): { costType: CostType; amount: number } {
  if (item.costType === "c" || item.costType === "" || item.cost <= 0) {
    return { costType: "g", amount: 0 };
  }
  return { costType: item.costType, amount: Math.floor(item.cost * 0.5) };
}

/**
 * Computes current level from total XP using Social Empires levels table.
 */
export function computeLevelFromXp(
  xp: number,
  levelsTable: readonly { level?: number | string; exp_required?: number | string }[]
): number {
  let lvl = 1;
  for (let i = 0; i < levelsTable.length; i++) {
    const entry = levelsTable[i];
    if (!entry) continue;
    const req = Number(entry.exp_required ?? 0);
    const l = Number(entry.level ?? i + 1);
    if (xp >= req && l >= lvl) {
      lvl = l;
    }
  }
  return lvl;
}

/**
 * Canonical early building/unit unlock cost in Cash (`ItemButtonLarge.as:205`, `Config.MULTIPLIER_UNLOCK = 1/3`).
 */
export function computeEarlyUnlockCashCost(minLevel: number): number {
  return Math.max(1, Math.ceil(Math.max(1, minLevel) * MULTIPLIER_UNLOCK));
}

/**
 * Canonical producer building yield (`IsoElement.as` + `engine.py`):
 * floor(floor(base + (workers - 1) * base * 0.2) * COLLECT_MULTIPLIERS[cpIndex])
 */
export function computeProducerYield(baseCollect: number, workerCount: number, cpIndex: number): number {
  const workers = Math.max(1, workerCount);
  const mult = COLLECT_MULTIPLIERS[Math.max(1, Math.min(4, cpIndex))] ?? 1.0;
  const withWorkers = Math.floor(baseCollect + (workers - 1) * baseCollect * 0.2);
  return Math.max(1, Math.floor(withWorkers * mult));
}

/**
 * Canonical farm replant wood cost (`IsoElement.as:1730` & `engine.py:397`): Math.round(collect / 3).
 */
export function computeFarmReplantWoodCost(baseCollect: number): number {
  return Math.max(0, Math.round(baseCollect / 3));
}

