import {
  PLAYABLE_EXPANSION_IDS,
  isPurchasableExpansion,
  tileToExpansionId,
  type CommandPayload,
  type CostType,
  type GameItem,
  type GoalDef,
  type MagicSpellDef,
  type MapState,
  type RawMapItemTuple,
  type SaveFile
} from "@sef/shared-types";
import {
  ACTIVATE_NEST_CASH,
  ACTIVATE_NEST_GOLD,
  BUILDING_BLACKSMITH_IDS,
  BUILDING_UNIVERSITY_IDS,
  COLLECT_VARIABLE_IDS,
  DAILY_BONUS_COOLDOWN_SEC,
  DRAGON_NEST_HAS_EGG,
  DRAGON_NEST_IDS,
  DRAGON_STEP_CASH_BIG,
  DRAGON_STEP_CASH_SMALL,
  GOLD_ORE_IDS,
  ID_BUILDING_REGEN_GOLD,
  ID_BUILDING_REGEN_STONE,
  MAX_GOAL_REWARD_FALLBACK,
  MONSTER_NEST_IDS,
  MONSTER_STEP_CASH,
  NEST_STEP_COOLDOWN_SEC,
  NEST_TOTAL_STEPS,
  REGEN_ORE_DURATION_SEC,
  SOUL_MIXER_SPEEDUP_CASH,
  STONE_ORE_IDS,
  SUBCAT_BUILDING_HOUSE,
  TREASURE_COOLDOWN_SEC,
  canAfford,
  computeEarlyUnlockCashCost,
  computeEffectiveItemCost,
  computeFarmReplantWoodCost,
  computeLevelFromXp,
  computeMapPopulation,
  computeMarketTradeGold,
  computeProducerYield,
  computeSellRefund,
  computeTrainingFoodCost,
  countOwnedHouses,
  countOwnedItemInstances,
  creditResource,
  debitResource,
  getTownHallHouseLimit,
  isPlayerOwnedItem,
  resolveDailyBonusConfig,
  resolveMarketConfig,
  type ResourceBag
} from "../economy/formulas.js";
import { SUBCAT_BUILDING_TOWNHALL } from "../combat/BattleEngine.js";

export interface LevelTableEntry {
  level?: number | string;
  name?: string;
  exp_required?: number | string;
  reward_type?: string;
  reward_amount?: number | string;
}

export interface CommandExecutionContext {
  itemsById: ReadonlyMap<number, GameItem>;
  levels: readonly LevelTableEntry[];
  expansionPrices: readonly { coins?: number | string; cash?: number | string; level?: number | string }[];
  globals: Readonly<Record<string, unknown>>;
  nowSec: number;
  adminMode?: boolean;
  activeMapIndex?: number;
  magicsById?: ReadonlyMap<number, MagicSpellDef>;
  goalsById?: ReadonlyMap<number, GoalDef>;
}

export interface CommandResult {
  ok: boolean;
  error?: string;
  events: CommandSideEvent[];
}

export type CommandSideEvent =
  | { type: "resource_delta"; coins?: number; wood?: number; stone?: number; food?: number; cash?: number; xp?: number; mana?: number }
  | {
      type: "level_up";
      level: number;
      rankName: string;
      rewardType: CostType;
      rewardAmount: number;
      manaBonus: number;
    }
  | { type: "item_placed"; itemId: number; tx: number; ty: number }
  | { type: "item_removed"; itemId: number; tx: number; ty: number }
  | { type: "map_switched"; mapIndex: number }
  | { type: "sfx"; name: string };

const NON_GRAVEYARD_UNIT_IDS = new Set([500, 501]); // Peasants
const NON_GRAVEYARD_SUBCATS = new Set([76, 77, 78, 79]); // Cow, sheep, horse, boar
const HERO_UNIT_IDS = new Set([533, 534, 535, 550, 554, 555, 556, 557]);
const SUBCAT_FARM = 122;

function getBag(save: SaveFile, map: MapState): ResourceBag {
  const priv = save.privateState;
  return {
    coins: map.coins,
    wood: map.wood,
    stone: map.stone,
    food: map.food,
    cash: save.playerInfo.cash ?? 0,
    mana: Number(priv.mana ?? 0)
  };
}

function commitBag(save: SaveFile, map: MapState, bag: ResourceBag): void {
  map.coins = bag.coins;
  map.wood = bag.wood;
  map.stone = bag.stone;
  map.food = bag.food;
  save.playerInfo.cash = bag.cash;
  save.privateState.mana = bag.mana;
}

function chargeResource(
  bag: ResourceBag,
  costType: CostType,
  amount: number,
  adminMode?: boolean
): boolean {
  if (adminMode || amount <= 0) return true;
  return debitResource(bag, costType, amount);
}

function parseCostType(raw: unknown): CostType {
  if (raw === "g" || raw === "w" || raw === "s" || raw === "f" || raw === "c") return raw;
  return "c";
}

function isItemUnlockedForPlayer(save: SaveFile, map: MapState, def: GameItem, adminMode?: boolean): boolean {
  if (adminMode) return true;
  if (map.level >= def.minLevel) return true;
  const early = save.privateState.unlockedEarlyBuildings;
  if (Array.isArray(early) && early.map(Number).includes(def.id)) return true;
  return false;
}

function addXp(save: SaveFile, map: MapState, amount: number, ctx: CommandExecutionContext, events: CommandSideEvent[]): void {
  if (amount <= 0) return;
  const prevLevel = map.level;
  map.xp += amount;
  const nextLevel = computeLevelFromXp(map.xp, ctx.levels);
  if (nextLevel > prevLevel) {
    map.level = nextLevel;
    const bag = getBag(save, map);
    const startLvl = Number(ctx.globals.START_LEVEL_MANA_REWARD ?? 36);
    const manaPerLvl = Number(ctx.globals.MANA_REWARD_PER_LEVEL ?? 2);

    for (let lvl = prevLevel + 1; lvl <= nextLevel; lvl++) {
      const entry = ctx.levels[lvl - 1];
      const rankName = String(entry?.name ?? `Level ${lvl}`);
      const rewardType = entry?.reward_type ? parseCostType(entry.reward_type) : "c";
      const rewardAmount = entry?.reward_amount !== undefined ? Math.max(0, Number(entry.reward_amount) || 0) : 1;
      const manaBonus = lvl >= startLvl ? manaPerLvl : 0;

      if (rewardAmount > 0) {
        creditResource(bag, rewardType, rewardAmount);
      }
      if (manaBonus > 0) {
        bag.mana += manaBonus;
      }

      events.push({
        type: "level_up",
        level: lvl,
        rankName,
        rewardType,
        rewardAmount,
        manaBonus
      });
    }

    commitBag(save, map, bag);
    events.push({ type: "sfx", name: "LevelUpSound" });
  }
}

function findItemIndex(map: MapState, tx: number, ty: number, itemId?: number): number {
  return map.items.findIndex(
    (it) => it[1] === tx && it[2] === ty && (itemId === undefined || it[0] === itemId)
  );
}

function countOwnedPlayableExpansions(expansions: readonly number[]): number {
  return PLAYABLE_EXPANSION_IDS.filter((id) => expansions.includes(id)).length;
}

function isFootprintInOwnedTerritory(
  map: MapState,
  tx: number,
  ty: number,
  width: number,
  height: number
): boolean {
  for (let dy = 0; dy < height; dy++) {
    for (let dx = 0; dx < width; dx++) {
      const expId = tileToExpansionId(tx - dx, ty - dy);
      if (expId < 1 || !map.expansions.includes(expId)) {
        return false;
      }
    }
  }
  return true;
}

function hasBuildingCollision(
  map: MapState,
  itemsById: ReadonlyMap<number, GameItem>,
  ignoreIdx: number,
  tx: number,
  ty: number,
  width: number,
  height: number,
  ignoreFarms: boolean
): boolean {
  const minX = tx - width + 1;
  const maxX = tx;
  const minY = ty - height + 1;
  const maxY = ty;
  for (let i = 0; i < map.items.length; i++) {
    if (i === ignoreIdx) continue;
    const other = map.items[i]!;
    const otherDef = itemsById.get(other[0]);
    if (!otherDef || otherDef.type !== "b") continue;
    if (ignoreFarms && otherDef.subcatFunctional === SUBCAT_FARM) continue;
    const ow = Math.max(1, otherDef.width);
    const oh = Math.max(1, otherDef.height);
    const oMinX = other[1] - ow + 1;
    const oMaxX = other[1];
    const oMinY = other[2] - oh + 1;
    const oMaxY = other[2];
    if (minX <= oMaxX && oMinX <= maxX && minY <= oMaxY && oMinY <= maxY) {
      return true;
    }
  }
  return false;
}

function hasAnyBuilding(map: MapState, ids: Set<number>): boolean {
  return map.items.some((it) => ids.has(it[0]));
}

function validatePlacementLimits(
  map: MapState,
  def: GameItem,
  ctx: CommandExecutionContext,
  opts: { includeStorageForUnitsLimit: boolean; alreadyInQueue?: boolean }
): string | null {
  if (ctx.adminMode) return null;
  const mapRace = map.race || "h";

  if (def.type === "u" && def.population > 0 && isPlayerOwnedItem(def, mapRace)) {
    const pop = computeMapPopulation(map, ctx.itemsById);
    const projectedUsed = opts.alreadyInQueue ? pop.used : pop.used + def.population;
    if (projectedUsed > pop.max) {
      return "Population limit reached";
    }
  }

  if (def.unitsLimit > 0) {
    const currentCount = countOwnedItemInstances(map, def.id, {
      includeStorage: opts.includeStorageForUnitsLimit
    });
    const exceeds = opts.alreadyInQueue
      ? currentCount > def.unitsLimit
      : currentCount >= def.unitsLimit;
    if (exceeds) {
      return `Unit limit (${def.unitsLimit}) reached for ${def.name}`;
    }
  }

  if (
    def.type === "b" &&
    def.subcatFunctional === SUBCAT_BUILDING_HOUSE &&
    isPlayerOwnedItem(def, mapRace)
  ) {
    const houseLimit = getTownHallHouseLimit(map, ctx.itemsById, ctx.globals);
    if (houseLimit !== null && countOwnedHouses(map, ctx.itemsById) >= houseLimit) {
      return `House limit (${houseLimit}) reached for current Town Hall`;
    }
  }

  return null;
}

function toInt(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function toStrictInt(v: unknown): number | null {
  if (v === undefined || v === null || typeof v === "boolean") return null;
  if (typeof v === "string" && v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && Number.isInteger(n) ? n : null;
}

function readPositiveGlobal(globals: Readonly<Record<string, unknown>>, key: string, fallback: number): number {
  const n = Number(globals[key]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function getStringNumMap(obj: Record<string, unknown>, key: string): Record<string, number> {
  const cur = obj[key];
  if (cur && typeof cur === "object" && !Array.isArray(cur)) {
    return cur as Record<string, number>;
  }
  const fresh: Record<string, number> = {};
  obj[key] = fresh;
  return fresh;
}

export function resolveActiveMapIndex(save: SaveFile, activeMapIndex?: number): number {
  if (!Array.isArray(save.maps) || save.maps.length === 0) return -1;
  if (
    activeMapIndex !== undefined &&
    Number.isInteger(activeMapIndex) &&
    activeMapIndex >= 0 &&
    activeMapIndex < save.maps.length
  ) {
    return activeMapIndex;
  }
  const defaultIdx = Number(save.playerInfo?.default_map ?? 0);
  if (Number.isInteger(defaultIdx) && defaultIdx >= 0 && defaultIdx < save.maps.length) {
    return defaultIdx;
  }
  return 0;
}

export function getActiveMap(save: SaveFile, activeMapIndex?: number): MapState | undefined {
  const idx = resolveActiveMapIndex(save, activeMapIndex);
  return idx >= 0 ? save.maps[idx] : undefined;
}

export function getActiveMapName(save: SaveFile, activeMapIndex?: number): string {
  const idx = resolveActiveMapIndex(save, activeMapIndex);
  const mapName = idx >= 0 ? save.playerInfo?.map_names?.[idx] : undefined;
  const trimmed = typeof mapName === "string" ? mapName.trim() : "";
  if (trimmed) return trimmed;
  return save.playerInfo?.name || "My Empire";
}

/**
 * Pure deterministic command processor implementing the Social Empires 1.4.07
 * command protocol (`op.py` + PR #48 & PR #40 verified fixes).
 * Shared identically by `apps/server` (authoritative SQLite) and `apps/web` (optimistic client).
 */
export function applyCommand(
  save: SaveFile,
  payload: CommandPayload,
  ctx: CommandExecutionContext,
  activeMapIndex?: number
): CommandResult {
  if (!Array.isArray(save.maps) || save.maps.length === 0) {
    return { ok: false, error: "No active map in save", events: [] };
  }
  const explicitMapIndex = activeMapIndex ?? ctx.activeMapIndex;
  let mapIndex: number;
  if (explicitMapIndex !== undefined) {
    if (!Number.isInteger(explicitMapIndex) || explicitMapIndex < 0 || explicitMapIndex >= save.maps.length) {
      return { ok: false, error: `Invalid active map index ${explicitMapIndex}`, events: [] };
    }
    mapIndex = explicitMapIndex;
  } else {
    mapIndex = resolveActiveMapIndex(save);
  }
  const map = mapIndex >= 0 ? save.maps[mapIndex] : undefined;
  if (!map) return { ok: false, error: "No active map in save", events: [] };

  const events: CommandSideEvent[] = [];
  const bag = getBag(save, map);
  const { cmd, args } = payload;

  switch (cmd) {
    case "nop":
    case "ping":
    case "game_status":
    case "set_info_showed":
    case "set_help_map":
    case "set_variables":
    case "set_quest_var":
    case "start_quest_new":
      return { ok: true, events };

    case "buy": {
      // args: [itemId, tx, ty, orientation?, payWithCash?]
      const itemId = toInt(args[0]);
      const tx = toInt(args[1]);
      const ty = toInt(args[2]);
      const orientation = toInt(args[3], 0);
      const def = ctx.itemsById.get(itemId);
      if (!def) return { ok: false, error: `Unknown item ${itemId}`, events };

      const expId = tileToExpansionId(tx, ty);
      if (expId > 0 && !map.expansions.includes(expId)) {
        return { ok: false, error: `Tile (${tx},${ty}) is outside owned territory`, events };
      }

      const isInternalRegen = itemId === ID_BUILDING_REGEN_GOLD || itemId === ID_BUILDING_REGEN_STONE;
      if (!ctx.adminMode && !isInternalRegen) {
        if (!def.inStore) {
          return { ok: false, error: `Item ${itemId} is not available in the store`, events };
        }
        if (!isItemUnlockedForPlayer(save, map, def, false)) {
          return { ok: false, error: `Level ${def.minLevel} required for ${def.name}`, events };
        }
      }
      if (!isInternalRegen) {
        const limitErr = validatePlacementLimits(map, def, ctx, { includeStorageForUnitsLimit: true });
        if (limitErr) return { ok: false, error: limitErr, events };
      }

      const cost = isInternalRegen
        ? 0
        : computeEffectiveItemCost(def, {
            hasBlacksmith: hasAnyBuilding(map, BUILDING_BLACKSMITH_IDS),
            hasUniversity: hasAnyBuilding(map, BUILDING_UNIVERSITY_IDS)
          });
      const foodCost = isInternalRegen
        ? 0
        : computeTrainingFoodCost(def, Number(ctx.globals.FOOD_PER_GOLD_INTRAINING ?? 0.25));

      if (!ctx.adminMode) {
        if (!canAfford(bag, def.costType, cost) || bag.food < foodCost) {
          return { ok: false, error: "Insufficient resources", events };
        }
        debitResource(bag, def.costType, cost);
        bag.food -= foodCost;
      }

      const tuple: RawMapItemTuple = [itemId, tx, ty, orientation, ctx.nowSec, 0, [], {}];
      map.items.push(tuple);
      commitBag(save, map, bag);
      if (!isInternalRegen) {
        addXp(save, map, def.xp, ctx, events);
      }
      events.push(
        { type: "item_placed", itemId, tx, ty },
        { type: "sfx", name: def.type === "b" ? "BuildSound" : "FinalConstruc1Sound" }
      );
      return { ok: true, events };
    }

    case "buy_cash": {
      // PR #48 fix: accept any item with costUnitCash > 0 (not just the 8 heroes)
      const itemId = toInt(args[0]);
      const tx = toInt(args[1]);
      const ty = toInt(args[2]);
      const orientation = toInt(args[3], 0);
      const def = ctx.itemsById.get(itemId);
      if (!def || def.costUnitCash <= 0) {
        return { ok: false, error: `Item ${itemId} cannot be bought with cash`, events };
      }
      const limitErr = validatePlacementLimits(map, def, ctx, { includeStorageForUnitsLimit: true });
      if (limitErr) return { ok: false, error: limitErr, events };
      if (!chargeResource(bag, "c", def.costUnitCash, ctx.adminMode)) {
        return { ok: false, error: "Insufficient cash", events };
      }
      map.items.push([itemId, tx, ty, orientation, ctx.nowSec, 0, [], {}]);
      commitBag(save, map, bag);
      addXp(save, map, def.xp, ctx, events);
      events.push({ type: "item_placed", itemId, tx, ty }, { type: "sfx", name: "BuildSound" });
      return { ok: true, events };
    }

    case "move": {
      // args: [fromTx, fromTy, itemId, toTx, toTy, orientation?]
      const fromTx = toInt(args[0]);
      const fromTy = toInt(args[1]);
      const itemId = toInt(args[2]);
      const toTx = toInt(args[3]);
      const toTy = toInt(args[4]);
      const idx = findItemIndex(map, fromTx, fromTy, itemId);
      if (idx < 0) return { ok: false, error: `Item ${itemId} not found at (${fromTx},${fromTy})`, events };
      const def = ctx.itemsById.get(itemId);
      const width = Math.max(1, def?.width ?? 1);
      const height = Math.max(1, def?.height ?? 1);
      if (!isFootprintInOwnedTerritory(map, toTx, toTy, width, height)) {
        return { ok: false, error: `Tile (${toTx},${toTy}) is outside owned territory`, events };
      }
      const ignoreFarms = def?.type === "u";
      if (hasBuildingCollision(map, ctx.itemsById, idx, toTx, toTy, width, height, ignoreFarms)) {
        return { ok: false, error: `Tile (${toTx},${toTy}) is occupied by another building`, events };
      }
      const item = map.items[idx]!;
      item[1] = toTx;
      item[2] = toTy;
      if (args[5] !== undefined) item[3] = toInt(args[5], item[3]);
      events.push({ type: "sfx", name: "ButtonClickSound" });
      return { ok: true, events };
    }

    case "orient": {
      const tx = toInt(args[0]);
      const ty = toInt(args[1]);
      const orientation = toInt(args[2], 0);
      const itemId = args[3] !== undefined ? toInt(args[3]) : undefined;
      const idx = findItemIndex(map, tx, ty, itemId);
      if (idx < 0) return { ok: false, error: `Item not found at (${tx},${ty})`, events };
      map.items[idx]![3] = orientation;
      events.push({ type: "sfx", name: "ButtonClickSound" });
      return { ok: true, events };
    }

    case "sell":
    case "pop_sell":
    case "kill": {
      // args: [tx, ty, itemId, reason?, ..., checkPutToGraveyard?]
      const tx = toInt(args[0]);
      const ty = toInt(args[1]);
      const itemId = toInt(args[2]);
      const reason = String(args[3] ?? (cmd === "kill" ? "KILL" : "SELL")).toUpperCase();
      const idx = findItemIndex(map, tx, ty, itemId);
      if (idx < 0) return { ok: false, error: `Item ${itemId} not found at (${tx},${ty})`, events };
      map.items.splice(idx, 1);

      const def = ctx.itemsById.get(itemId);
      if (def) {
        if (reason === "HARVEST") {
          // Canonical `Constants.SELL_REASON_HARVEST` (`IsoElement.as:880-882`): depleted resource disappears with 0 sell refund
        } else if (reason === "KILL" || cmd === "kill") {
          // PR #48 fix: honor checkPutToGraveyard flag; exclude peasants, animals, trolls
          const allowGrave = args[6] !== undefined ? Boolean(Number(args[6])) : true;
          if (HERO_UNIT_IDS.has(itemId)) {
            const deadHeroes = getStringNumMap(save.privateState, "deadHeroes");
            deadHeroes[String(itemId)] = 1;
          } else if (
            allowGrave &&
            def.type === "u" &&
            !NON_GRAVEYARD_UNIT_IDS.has(itemId) &&
            !NON_GRAVEYARD_SUBCATS.has(def.subcatFunctional) &&
            def.race !== "t"
          ) {
            const graveyard = getStringNumMap(save.privateState, "graveyard");
            graveyard[String(itemId)] = Math.min(100, (graveyard[String(itemId)] ?? 0) + 1);
          }
        } else {
          const refund = computeSellRefund(def);
          creditResource(bag, refund.costType, refund.amount);
          commitBag(save, map, bag);
        }
      }
      events.push({ type: "item_removed", itemId, tx, ty });
      if (reason !== "HARVEST") {
        events.push({ type: "sfx", name: "Collection2Sound" });
      }
      return { ok: true, events };
    }

    case "upgrade": {
      const tx = toInt(args[0]);
      const ty = toInt(args[1]);
      const itemId = toInt(args[2]);
      const idx = findItemIndex(map, tx, ty, itemId);
      if (idx < 0) return { ok: false, error: `Item ${itemId} not found at (${tx},${ty})`, events };
      const curDef = ctx.itemsById.get(itemId);
      if (!curDef || curDef.upgradesTo <= 0) {
        return { ok: false, error: `Item ${itemId} cannot be upgraded`, events };
      }
      const nextDef = ctx.itemsById.get(curDef.upgradesTo);
      if (!nextDef) return { ok: false, error: `Upgrade target ${curDef.upgradesTo} missing`, events };
      if (!chargeResource(bag, nextDef.costType, nextDef.cost, ctx.adminMode)) {
        return { ok: false, error: "Insufficient resources for upgrade", events };
      }
      map.items[idx]![0] = nextDef.id;
      map.items[idx]![4] = ctx.nowSec;
      commitBag(save, map, bag);
      addXp(save, map, nextDef.xp, ctx, events);
      events.push({ type: "sfx", name: "FinalConstruc1Sound" });
      return { ok: true, events };
    }

    case "collect_new": {
      // args: [tx, ty, itemId, multiplierIdx?, spawnTx?, spawnTy?]
      const tx = toInt(args[0]);
      const ty = toInt(args[1]);
      const itemId = toInt(args[2]);
      const multIdxArg = toInt(args[3], 2);
      const idx = findItemIndex(map, tx, ty, itemId);
      if (idx < 0) return { ok: false, error: `Collectable ${itemId} not found at (${tx},${ty})`, events };

      const def = ctx.itemsById.get(itemId);
      if (!def) return { ok: false, error: `Unknown item ${itemId}`, events };
      if (def.collect <= 0) {
        return { ok: false, error: `Item ${itemId} is not collectable`, events };
      }

      const tuple = map.items[idx]!;
      const garrison = tuple[6];
      const attrs = tuple[7];

      // PR #48 fix: harvesting trees/stones/gold rocks yields fixed client amount (no +20% villager inflation)
      const isResourceNode =
        def.subcatFunctional === 2 ||
        def.subcatFunctional === 3 ||
        def.subcatFunctional === 4 ||
        def.subcatFunctional === 125 ||
        def.subcatFunctional === 126 ||
        def.subcatFunctional === 127;

      const isFarm = def.subcatFunctional === SUBCAT_FARM;
      const isVariableProducer = COLLECT_VARIABLE_IDS.has(itemId);

      let amount: number;
      if (isResourceNode) {
        amount = Math.round(def.collect);
      } else if (isVariableProducer) {
        const savedCp = Math.trunc(Number(attrs.cp ?? 0));
        if (!ctx.adminMode && (savedCp < 1 || savedCp > 4)) {
          return { ok: false, error: "Producer building is not activated", events };
        }
        const cpIdx = savedCp >= 1 && savedCp <= 4 ? savedCp : Math.max(1, Math.min(4, multIdxArg || 2));
        amount = computeProducerYield(def.collect, Math.max(1, garrison.length), cpIdx);
        attrs.cp = 0;
      } else if (isFarm) {
        amount = Math.round(def.collect);
        const replantWood = computeFarmReplantWoodCost(def.collect);
        if (garrison.length > 0 && !ctx.adminMode) {
          if (bag.wood >= replantWood) {
            bag.wood -= replantWood;
          } else {
            // Canonical `IsoElement.as:1730-1750`: insufficient wood to replant ejects the farmer
            const ejectedId = garrison.shift()!;
            const spawnTx = args[4] !== undefined ? toInt(args[4], tx + 1) : tx + 1;
            const spawnTy = args[5] !== undefined ? toInt(args[5], ty + 1) : ty + 1;
            map.items.push([ejectedId, spawnTx, spawnTy, 4, ctx.nowSec, 0, [], {}]);
            events.push({ type: "item_placed", itemId: ejectedId, tx: spawnTx, ty: spawnTy });
          }
        }
      } else {
        amount = Math.round(def.collect);
      }

      const resType = def.collectType || "g";
      creditResource(bag, resType, amount);
      tuple[4] = ctx.nowSec;
      commitBag(save, map, bag);
      addXp(save, map, def.collectXp, ctx, events);
      events.push({ type: "sfx", name: "Collection2Sound" });
      return { ok: true, events };
    }

    case "store_item":
    case "store_item_frombug": {
      // PR #48 fix: remove ONLY ONE matching item at (tx, ty), preserving stacked items
      const tx = toInt(args[0]);
      const ty = toInt(args[1]);
      const itemId = toInt(args[2]);
      const idx = findItemIndex(map, tx, ty, itemId);
      if (idx < 0) return { ok: false, error: `Item ${itemId} not found at (${tx},${ty})`, events };
      const def = ctx.itemsById.get(itemId);
      if (def?.subcatFunctional === SUBCAT_BUILDING_TOWNHALL) {
        return { ok: false, error: "Cannot store Town Hall", events };
      }
      map.items.splice(idx, 1);
      const key = String(itemId);
      map.store[key] = (map.store[key] ?? 0) + 1;
      events.push({ type: "item_removed", itemId, tx, ty }, { type: "sfx", name: "ButtonClickSound" });
      return { ok: true, events };
    }

    case "place_stored_item": {
      const itemId = toInt(args[0]);
      const tx = toInt(args[1]);
      const ty = toInt(args[2]);
      const orientation = toInt(args[3], 0);
      const key = String(itemId);
      const count = map.store[key] ?? 0;
      if (count <= 0) return { ok: false, error: `Item ${itemId} not in storage`, events };
      const def = ctx.itemsById.get(itemId);
      if (def) {
        const width = Math.max(1, def.width);
        const height = Math.max(1, def.height);
        if (!isFootprintInOwnedTerritory(map, tx, ty, width, height)) {
          return { ok: false, error: `Tile (${tx},${ty}) is outside owned territory`, events };
        }
        const ignoreFarms = def.type === "u";
        if (hasBuildingCollision(map, ctx.itemsById, -1, tx, ty, width, height, ignoreFarms)) {
          return { ok: false, error: `Tile (${tx},${ty}) is occupied by another building`, events };
        }
        const limitErr = validatePlacementLimits(map, def, ctx, { includeStorageForUnitsLimit: false });
        if (limitErr) return { ok: false, error: limitErr, events };
      }
      if (count === 1) delete map.store[key];
      else map.store[key] = count - 1;
      map.items.push([itemId, tx, ty, orientation, ctx.nowSec, 0, [], {}]);
      events.push({ type: "item_placed", itemId, tx, ty }, { type: "sfx", name: "BuildSound" });
      return { ok: true, events };
    }

    case "sell_stored_item": {
      const itemId = toInt(args[0]);
      const key = String(itemId);
      const count = map.store[key] ?? 0;
      if (count <= 0) return { ok: false, error: `Item ${itemId} not in storage`, events };
      if (count === 1) delete map.store[key];
      else map.store[key] = count - 1;
      const def = ctx.itemsById.get(itemId);
      if (def) {
        const refund = computeSellRefund(def);
        creditResource(bag, refund.costType, refund.amount);
        commitBag(save, map, bag);
      }
      events.push({ type: "sfx", name: "Collection2Sound" });
      return { ok: true, events };
    }

    case "expand": {
      // args: [expansionId, payWithCash?]
      const expId = toInt(args[0]);
      const withCash = Boolean(Number(args[1] ?? 0));
      if (expId < 1 || expId > 25) return { ok: false, error: `Invalid expansion ${expId}`, events };
      if (!isPurchasableExpansion(expId, map.expansions)) {
        return {
          ok: false,
          error: map.expansions.includes(expId)
            ? `Expansion ${expId} is already owned`
            : `Expansion ${expId} is not purchasable`,
          events
        };
      }

      const ownedPlayableCount = countOwnedPlayableExpansions(map.expansions);
      const tierIdx = Math.max(0, ownedPlayableCount - 1);
      const priceEntry = ctx.expansionPrices[Math.min(tierIdx, Math.max(0, ctx.expansionPrices.length - 1))];
      const goldCost = Number(priceEntry?.coins ?? 5000);
      const cashCost = Number(priceEntry?.cash ?? 10);

      if (!ctx.adminMode) {
        if (withCash) {
          if (!debitResource(bag, "c", cashCost)) return { ok: false, error: "Insufficient cash", events };
        } else {
          if (!debitResource(bag, "g", goldCost)) return { ok: false, error: "Insufficient gold", events };
        }
      }
      map.expansions.push(expId);
      commitBag(save, map, bag);
      addXp(save, map, 50, ctx, events);
      events.push({ type: "sfx", name: "NewTownSound" });
      return { ok: true, events };
    }

    case "market_trade_resource":
    case "trade_resource_b": {
      // args: [resource ('w'|'s'|'f'), action ('buy'|'sell'), units (multiple of 100)]
      const rawRes = args[0];
      if (rawRes !== "w" && rawRes !== "s" && rawRes !== "f") {
        return { ok: false, error: `Invalid trade resource ${String(rawRes)}`, events };
      }
      const res = rawRes;
      const rawAction = args[1];
      if (rawAction !== "buy" && rawAction !== "sell") {
        return { ok: false, error: `Invalid trade action ${String(rawAction)}`, events };
      }
      const action = rawAction;
      const amount = args[2] === undefined ? 100 : toStrictInt(args[2]);
      if (amount === null || amount < 100 || amount > 100_000 || amount % 100 !== 0) {
        return { ok: false, error: `Invalid trade amount ${String(args[2])}`, events };
      }

      const lots = amount / 100;
      const marketCfg = resolveMarketConfig(ctx.globals);
      const periodSec = Math.max(1, Math.round(marketCfg.periodHours * 3600));
      const mapRec = map as Record<string, unknown>;
      const lastTradeTs = Number(mapRec.timestampLastTrade ?? 0);
      const periodExpired = Number.isFinite(lastTradeTs) && lastTradeTs > 0 && ctx.nowSec - lastTradeTs >= periodSec;
      const effectiveSteps = periodExpired ? 0 : (map.resourcesTraded[res] ?? 0);
      const { totalGold, nextSteps } = computeMarketTradeGold(res, effectiveSteps, lots, action, marketCfg);

      if (action === "buy") {
        if (!chargeResource(bag, "g", totalGold, ctx.adminMode)) {
          return { ok: false, error: "Insufficient gold", events };
        }
        creditResource(bag, res, amount);
      } else {
        // PR #48 fix: remove `amount` of resource (not `sell_cost`) and credit gold
        if (!chargeResource(bag, res, amount, ctx.adminMode)) {
          return { ok: false, error: "Insufficient resource", events };
        }
        creditResource(bag, "g", totalGold);
      }

      if (periodExpired) {
        map.resourcesTraded = {};
        mapRec.numTradesDone = 0;
        mapRec.timestampLastTrade = ctx.nowSec;
      } else if (!Number.isFinite(lastTradeTs) || lastTradeTs <= 0) {
        mapRec.timestampLastTrade = ctx.nowSec;
      }
      map.resourcesTraded[res] = nextSteps;
      mapRec.numTradesDone = Math.max(0, toInt(mapRec.numTradesDone, 0)) + lots;

      commitBag(save, map, bag);
      events.push({ type: "sfx", name: "Collection2Sound" });
      return { ok: true, events };
    }

    case "exchange_cash": {
      const cashCost = Number(ctx.globals.EXCHANGE_CASH ?? 5);
      const goldGain = Number(ctx.globals.EXCHANGE_GOLD ?? 2500);
      if (!chargeResource(bag, "c", cashCost, ctx.adminMode)) {
        return { ok: false, error: "Insufficient cash", events };
      }
      creditResource(bag, "g", goldGain);
      commitBag(save, map, bag);
      events.push({ type: "sfx", name: "Collection2Sound" });
      return { ok: true, events };
    }

    case "push_queue_unit": {
      // args: [tx, ty, buildingId, unitId]
      const tx = toInt(args[0]);
      const ty = toInt(args[1]);
      const bId = toInt(args[2]);
      const unitId = toInt(args[3]);
      const idx = findItemIndex(map, tx, ty, bId);
      if (idx < 0) return { ok: false, error: "Training building not found", events };
      const unitDef = ctx.itemsById.get(unitId);
      if (!unitDef) return { ok: false, error: `Unknown unit ${unitId}`, events };

      if (!isItemUnlockedForPlayer(save, map, unitDef, ctx.adminMode)) {
        return { ok: false, error: `Level ${unitDef.minLevel} required to train ${unitDef.name}`, events };
      }

      const limitErr = validatePlacementLimits(map, unitDef, ctx, { includeStorageForUnitsLimit: true });
      if (limitErr) return { ok: false, error: limitErr, events };

      const cost = computeEffectiveItemCost(unitDef, {
        hasBlacksmith: hasAnyBuilding(map, BUILDING_BLACKSMITH_IDS),
        hasUniversity: hasAnyBuilding(map, BUILDING_UNIVERSITY_IDS)
      });
      const foodCost = computeTrainingFoodCost(unitDef, Number(ctx.globals.FOOD_PER_GOLD_INTRAINING ?? 0.25));
      if (!ctx.adminMode) {
        if (!canAfford(bag, unitDef.costType, cost) || bag.food < foodCost) {
          return { ok: false, error: "Insufficient resources for training", events };
        }
        debitResource(bag, unitDef.costType, cost);
        bag.food -= foodCost;
      }
      commitBag(save, map, bag);

      const building = map.items[idx]!;
      const attrs = building[7];
      const queue = Array.isArray(attrs.queue) ? (attrs.queue as number[]) : [];
      queue.push(unitId);
      attrs.queue = queue;
      if (!attrs.queueStart) attrs.queueStart = ctx.nowSec;
      events.push({ type: "sfx", name: "ButtonClickSound" });
      return { ok: true, events };
    }

    case "pop_queue_unit": {
      // args: [tx, ty, buildingId, spawnTx, spawnTy]
      const tx = toInt(args[0]);
      const ty = toInt(args[1]);
      const bId = toInt(args[2]);
      const spawnTx = toInt(args[3], tx + 1);
      const spawnTy = toInt(args[4], ty + 1);
      const idx = findItemIndex(map, tx, ty, bId);
      if (idx < 0) return { ok: false, error: "Training building not found", events };
      const attrs = map.items[idx]![7];
      const queue = Array.isArray(attrs.queue) ? (attrs.queue as number[]) : [];
      const unitId = queue[0];
      if (unitId === undefined) return { ok: false, error: "Queue empty", events };
      const unitDef = ctx.itemsById.get(unitId);
      if (unitDef) {
        const limitErr = validatePlacementLimits(map, unitDef, ctx, {
          includeStorageForUnitsLimit: false,
          alreadyInQueue: true
        });
        if (limitErr) return { ok: false, error: limitErr, events };
      }
      queue.shift();
      attrs.queue = queue;
      attrs.queueStart = queue.length > 0 ? ctx.nowSec : 0;

      map.items.push([unitId, spawnTx, spawnTy, 4, ctx.nowSec, 0, [], {}]);
      if (unitDef) addXp(save, map, unitDef.xp, ctx, events);
      events.push({ type: "item_placed", itemId: unitId, tx: spawnTx, ty: spawnTy }, { type: "sfx", name: "FinalConstruc1Sound" });
      return { ok: true, events };
    }

    case "unqueue_unit": {
      const tx = toInt(args[0]);
      const ty = toInt(args[1]);
      const bId = toInt(args[2]);
      const queueIndex = args[3] === undefined ? 0 : toStrictInt(args[3]);
      const idx = findItemIndex(map, tx, ty, bId);
      if (idx < 0) return { ok: false, error: "Training building not found", events };
      const attrs = map.items[idx]![7];
      const queue = Array.isArray(attrs.queue) ? (attrs.queue as number[]) : [];
      if (queueIndex === null || queueIndex < 0 || queueIndex >= queue.length) {
        return { ok: false, error: "Invalid queue index", events };
      }
      const [unitId] = queue.splice(queueIndex, 1);
      attrs.queue = queue;
      if (queue.length === 0) {
        attrs.queueStart = 0;
      } else if (queueIndex === 0) {
        attrs.queueStart = ctx.nowSec;
      }
      if (!ctx.adminMode && unitId !== undefined) {
        const unitDef = ctx.itemsById.get(unitId);
        if (unitDef) {
          const refundCost = computeEffectiveItemCost(unitDef, {
            hasBlacksmith: hasAnyBuilding(map, BUILDING_BLACKSMITH_IDS),
            hasUniversity: hasAnyBuilding(map, BUILDING_UNIVERSITY_IDS)
          });
          const foodRefund = computeTrainingFoodCost(unitDef, Number(ctx.globals.FOOD_PER_GOLD_INTRAINING ?? 0.25));
          creditResource(bag, unitDef.costType, refundCost);
          if (foodRefund > 0) {
            creditResource(bag, "f", foodRefund);
          }
          commitBag(save, map, bag);
        }
      }
      return { ok: true, events };
    }

    case "speed_up_queue": {
      const tx = toInt(args[0]);
      const ty = toInt(args[1]);
      const bId = toInt(args[2]);
      const idx = findItemIndex(map, tx, ty, bId);
      if (idx < 0) return { ok: false, error: "Training building not found", events };
      const attrs = map.items[idx]![7];
      const queue = Array.isArray(attrs.queue) ? (attrs.queue as number[]) : [];
      if (queue.length === 0) {
        return { ok: false, error: "Queue empty", events };
      }
      let cashCost = 1;
      if (args[3] !== undefined) {
        const parsedCost = toStrictInt(args[3]);
        if (!ctx.adminMode && (parsedCost === null || parsedCost <= 0)) {
          return { ok: false, error: `Invalid speed up cost ${String(args[3])}`, events };
        }
        cashCost = parsedCost !== null && parsedCost > 0 ? parsedCost : 1;
      }
      if (!chargeResource(bag, "c", cashCost, ctx.adminMode)) {
        return { ok: false, error: "Insufficient cash", events };
      }
      commitBag(save, map, bag);
      attrs.queueStart = 0;
      return { ok: true, events };
    }

    case "push_unit": {
      // args: [bTx, bTy, bId, unitId, unitTx?, unitTy?]
      const tx = toInt(args[0]);
      const ty = toInt(args[1]);
      const bId = toInt(args[2]);
      const unitId = toInt(args[3]);
      const bIdx = findItemIndex(map, tx, ty, bId);
      if (bIdx < 0) return { ok: false, error: "Garrison building not found", events };
      const bDef = ctx.itemsById.get(bId);
      const building = map.items[bIdx]!;
      const cap = bDef && bDef.unitCapacity > 0 ? bDef.unitCapacity : 6;
      if (building[6].length >= cap) {
        return { ok: false, error: "Building capacity reached", events };
      }

      // If villager map coordinates are supplied, remove the unit tuple from the map so it disappears inside
      if (args[4] !== undefined && args[5] !== undefined) {
        const uTx = toInt(args[4]);
        const uTy = toInt(args[5]);
        let uIdx = findItemIndex(map, uTx, uTy, unitId);
        if (uIdx < 0) {
          // Fallback: nearest matching unitId in map (villager may have walked away from its initial saved tile)
          uIdx = map.items.findIndex((it) => it[0] === unitId);
        }
        if (uIdx >= 0) {
          const removed = map.items[uIdx]!;
          map.items.splice(uIdx, 1);
          events.push({ type: "item_removed", itemId: unitId, tx: removed[1], ty: removed[2] });
        }
      }

      building[6].push(unitId);
      if (bDef && bDef.subcatFunctional === SUBCAT_FARM) {
        // Start canonical ~30s farm sowing cycle when farmer enters
        building[4] = ctx.nowSec;
        events.push({ type: "sfx", name: "FarmSound" });
      }
      return { ok: true, events };
    }

    case "pop_unit": {
      // args: [bTx, bTy, bId, unitId, spawnTx?, spawnTy?]
      const tx = toInt(args[0]);
      const ty = toInt(args[1]);
      const bId = toInt(args[2]);
      const unitId = toInt(args[3]);
      const idx = findItemIndex(map, tx, ty, bId);
      if (idx < 0) return { ok: false, error: "Garrison building not found", events };
      const building = map.items[idx]!;
      const list = building[6];
      const uIdx = unitId > 0 ? list.indexOf(unitId) : list.length > 0 ? 0 : -1;
      if (uIdx < 0) return { ok: false, error: "Unit not garrisoned", events };
      const poppedId = list.splice(uIdx, 1)[0]!;
      if (list.length === 0) {
        building[7].cp = 0;
      }
      if (args[4] !== undefined && args[5] !== undefined) {
        const spawnTx = toInt(args[4], tx + 1);
        const spawnTy = toInt(args[5], ty + 1);
        map.items.push([poppedId, spawnTx, spawnTy, 4, ctx.nowSec, 0, [], {}]);
        events.push({ type: "item_placed", itemId: poppedId, tx: spawnTx, ty: spawnTy });
      }
      return { ok: true, events };
    }

    case "activate": {
      // Canonical `PopupCollect.as` (`CMD_ACTIVATE`): args [tx, ty, itemId, cpIndex (1..4)]
      const tx = toInt(args[0]);
      const ty = toInt(args[1]);
      const itemId = toInt(args[2]);
      const cpIndex = Math.max(1, Math.min(4, toInt(args[3], 1)));
      const idx = findItemIndex(map, tx, ty, itemId);
      if (idx < 0) return { ok: false, error: `Building ${itemId} not found at (${tx},${ty})`, events };
      const building = map.items[idx]!;
      building[7].cp = cpIndex;
      building[4] = ctx.nowSec;
      events.push({ type: "sfx", name: "ButtonClickSound" });
      return { ok: true, events };
    }

    case "add_warehoused_item": {
      const tx = toInt(args[0]);
      const ty = toInt(args[1]);
      const itemId = toInt(args[2]);
      const idx = findItemIndex(map, tx, ty, itemId);
      if (idx < 0) return { ok: false, error: "Unit not found", events };
      map.items.splice(idx, 1);
      map.warehousedUnits.push(itemId);
      events.push({ type: "item_removed", itemId, tx, ty });
      return { ok: true, events };
    }

    case "place_warehoused_item": {
      const itemId = toInt(args[0]);
      const tx = toInt(args[1]);
      const ty = toInt(args[2]);
      const uIdx = map.warehousedUnits.indexOf(itemId);
      if (uIdx < 0) return { ok: false, error: "Unit not in warehouse", events };
      const def = ctx.itemsById.get(itemId);
      if (def) {
        const limitErr = validatePlacementLimits(map, def, ctx, { includeStorageForUnitsLimit: false });
        if (limitErr) return { ok: false, error: limitErr, events };
      }
      map.warehousedUnits.splice(uIdx, 1);
      map.items.push([itemId, tx, ty, 4, ctx.nowSec, 0, [], {}]);
      events.push({ type: "item_placed", itemId, tx, ty });
      return { ok: true, events };
    }

    case "name_map": {
      const name = String(args[0] ?? "").trim();
      let targetMapIndex = mapIndex;
      if (args[1] !== undefined && args[1] !== null && args[1] !== "") {
        const raw = args[1];
        const parsedIdx =
          typeof raw === "boolean" || (typeof raw === "string" && raw.trim() === "") ? NaN : Number(raw);
        if (!Number.isInteger(parsedIdx) || parsedIdx < 0 || parsedIdx >= save.maps.length) {
          return { ok: false, error: `Invalid map index ${String(raw)}`, events };
        }
        targetMapIndex = parsedIdx;
      }
      if (name) {
        if (!Array.isArray(save.playerInfo.map_names)) {
          save.playerInfo.map_names = [];
        }
        for (let fillIdx = 0; fillIdx < targetMapIndex; fillIdx++) {
          if (typeof save.playerInfo.map_names[fillIdx] !== "string") {
            save.playerInfo.map_names[fillIdx] =
              fillIdx === 0 ? (save.playerInfo.name || "My Empire") : `My Empire ${fillIdx}`;
          }
        }
        save.playerInfo.map_names[targetMapIndex] = name;
        if (targetMapIndex === 0) {
          save.playerInfo.name = name;
        }
      }
      return { ok: true, events };
    }

    case "switch_map": {
      const rawIdx = args[0];
      const targetMapIndex =
        rawIdx === undefined ||
        rawIdx === null ||
        rawIdx === "" ||
        typeof rawIdx === "boolean" ||
        (typeof rawIdx === "string" && rawIdx.trim() === "")
          ? NaN
          : Number(rawIdx);
      if (!Number.isInteger(targetMapIndex) || targetMapIndex < 0 || targetMapIndex >= save.maps.length) {
        return { ok: false, error: `Invalid map index ${String(rawIdx)}`, events };
      }
      save.playerInfo.default_map = targetMapIndex;
      events.push({ type: "map_switched", mapIndex: targetMapIndex });
      return { ok: true, events };
    }

    case "unlock_skin": {
      const skinId = toInt(args[0]);
      const cost = Number(ctx.globals.COST_UNLOCK_SKIN ?? 20);
      const unlocked = getStringNumMap(save.privateState, "unlockedSkins");
      if (!unlocked[String(skinId)]) {
        if (!chargeResource(bag, "c", cost, ctx.adminMode)) {
          return { ok: false, error: "Insufficient cash", events };
        }
        unlocked[String(skinId)] = 1;
        commitBag(save, map, bag);
      }
      return { ok: true, events };
    }

    case "set_skin": {
      map.skin = Math.max(0, Math.min(7, toInt(args[0], 0)));
      return { ok: true, events };
    }

    case "buy_mana": {
      const withCash = Boolean(Number(args[0] ?? 0));
      const gain = Number(ctx.globals.MANA_PER_PURCHASE ?? 5);
      if (!ctx.adminMode) {
        if (withCash) {
          if (!debitResource(bag, "c", Number(ctx.globals.COST_MANA_CASH ?? 1))) {
            return { ok: false, error: "Insufficient cash", events };
          }
        } else {
          if (!debitResource(bag, "g", Number(ctx.globals.COST_MANA_GOLD ?? 20000))) {
            return { ok: false, error: "Insufficient gold", events };
          }
        }
      }
      bag.mana += gain;
      commitBag(save, map, bag);
      events.push({ type: "sfx", name: "Collection2Sound" });
      return { ok: true, events };
    }

    case "buy_magic": {
      const magicId = toStrictInt(args[0]);
      if (magicId === null || magicId <= 0) {
        return { ok: false, error: `Invalid magic ${String(args[0])}`, events };
      }
      const rawCostType = args[2] === undefined ? "g" : args[2];
      if (rawCostType !== "g" && rawCostType !== "c") {
        return { ok: false, error: `Invalid magic cost type ${String(rawCostType)}`, events };
      }
      const costType = rawCostType;
      let cost: number;
      if (ctx.magicsById) {
        const spell = ctx.magicsById.get(magicId);
        if (!spell) {
          return { ok: false, error: `Unknown magic ${magicId}`, events };
        }
        cost = Math.max(0, Math.round(costType === "c" ? spell.unlockCostCash : spell.unlockCostGold));
        if (!ctx.adminMode && cost <= 0) {
          return { ok: false, error: `Magic ${magicId} has no valid ${costType} unlock cost`, events };
        }
      } else {
        const parsedCost = toStrictInt(args[1]);
        if (!ctx.adminMode && (parsedCost === null || parsedCost <= 0)) {
          return { ok: false, error: `Invalid magic cost ${String(args[1])}`, events };
        }
        cost = parsedCost !== null && parsedCost > 0 ? parsedCost : 0;
      }
      if (!chargeResource(bag, costType, cost, ctx.adminMode)) {
        return { ok: false, error: "Insufficient resources for magic", events };
      }
      const magics = getStringNumMap(save.privateState, "magics");
      magics[String(magicId)] = (magics[String(magicId)] ?? 0);
      commitBag(save, map, bag);
      return { ok: true, events };
    }

    case "use_magic": {
      const magicId = toStrictInt(args[0]);
      if (magicId === null || magicId <= 0) {
        return { ok: false, error: `Invalid magic ${String(args[0])}`, events };
      }
      let manaCost: number;
      if (ctx.magicsById) {
        const spell = ctx.magicsById.get(magicId);
        if (!spell) {
          return { ok: false, error: `Unknown magic ${magicId}`, events };
        }
        manaCost = Math.max(1, Math.round(spell.mana));
      } else {
        const parsedMana = toStrictInt(args[1]);
        if (!ctx.adminMode && (parsedMana === null || parsedMana <= 0)) {
          return { ok: false, error: `Invalid mana cost ${String(args[1])}`, events };
        }
        manaCost = parsedMana !== null && parsedMana > 0 ? parsedMana : 0;
      }
      if (!ctx.adminMode) {
        if (bag.mana < manaCost) return { ok: false, error: "Insufficient mana", events };
        bag.mana -= manaCost;
      }
      const magics = getStringNumMap(save.privateState, "magics");
      magics[String(magicId)] = (magics[String(magicId)] ?? 0) + 1;
      commitBag(save, map, bag);
      events.push({ type: "sfx", name: "FireballSound" });
      return { ok: true, events };
    }

    case "resurrect_hero": {
      // PR #48 fix: potion flag is "0"/"1" string where "0" must be falsy
      const unitId = toStrictInt(args[0]);
      if (unitId === null || unitId <= 0) {
        return { ok: false, error: `Invalid unit ${String(args[0])}`, events };
      }
      const tx = toInt(args[1], 50);
      const ty = toInt(args[2], 50);
      const usePotion = String(args[3] ?? "0") === "1";

      const deadHeroes = getStringNumMap(save.privateState, "deadHeroes");
      const graveyard = getStringNumMap(save.privateState, "graveyard");
      const key = String(unitId);
      const inDeadHeroes = Number(deadHeroes[key] ?? 0) > 0;
      const inGraveyard = Number(graveyard[key] ?? 0) > 0;
      if (!ctx.adminMode && !inDeadHeroes && !inGraveyard) {
        return { ok: false, error: `Unit ${unitId} is not awaiting resurrection`, events };
      }

      const unitDef = ctx.itemsById.get(unitId);
      const potionUnits = Math.max(1, Math.trunc(unitDef?.potion ?? 1));
      const goldCost = potionUnits * readPositiveGlobal(ctx.globals, "RESURRECT_COST_MULT", 500);

      if (!ctx.adminMode) {
        if (usePotion) {
          const potions = Number(save.privateState.potion ?? 0);
          if (!Number.isFinite(potions) || potions < potionUnits) {
            return { ok: false, error: "No resurrection potions", events };
          }
          save.privateState.potion = potions - potionUnits;
        } else if (!debitResource(bag, "g", goldCost)) {
          return { ok: false, error: "Insufficient gold", events };
        }
      }

      if (inDeadHeroes) {
        delete deadHeroes[key];
      }
      if (inGraveyard) {
        if ((graveyard[key] ?? 0) > 1) graveyard[key]!--;
        else delete graveyard[key];
      }

      map.items.push([unitId, tx, ty, 4, ctx.nowSec, 0, [], {}]);
      commitBag(save, map, bag);
      events.push({ type: "item_placed", itemId: unitId, tx, ty }, { type: "sfx", name: "CurarSound" });
      return { ok: true, events };
    }

    case "complete_tutorial": {
      save.playerInfo.completed_tutorial = 1;
      return { ok: true, events };
    }

    case "complete_goal":
    case "reward_goal": {
      const goalId = toStrictInt(args[0]);
      if (goalId === null || goalId <= 0) {
        return { ok: false, error: `Invalid goal ${String(args[0])}`, events };
      }
      const goalDef = ctx.goalsById?.get(goalId);
      if (ctx.goalsById && (!goalDef || goalDef.types === "none")) {
        return { ok: false, error: `Unknown goal ${goalId}`, events };
      }

      if (cmd === "reward_goal") {
        const rewarded = Array.isArray(save.privateState.rewardedMissions)
          ? (save.privateState.rewardedMissions as number[])
          : [];
        if (rewarded.includes(goalId)) {
          return { ok: false, error: `Goal ${goalId} already rewarded`, events };
        }

        let rewardGold: number;
        let rewardXp: number;
        if (ctx.goalsById && goalDef) {
          rewardGold = Math.max(0, Math.round(goalDef.reward));
          rewardXp = Math.max(0, Math.round(goalDef.reward));
        } else {
          const parsedGold = args[1] === undefined ? 0 : toStrictInt(args[1]);
          const parsedXp = args[2] === undefined ? 0 : toStrictInt(args[2]);
          if (parsedGold === null || parsedGold < 0 || (!ctx.adminMode && parsedGold > MAX_GOAL_REWARD_FALLBACK)) {
            return { ok: false, error: `Invalid goal gold reward ${String(args[1])}`, events };
          }
          if (parsedXp === null || parsedXp < 0 || (!ctx.adminMode && parsedXp > MAX_GOAL_REWARD_FALLBACK)) {
            return { ok: false, error: `Invalid goal XP reward ${String(args[2])}`, events };
          }
          rewardGold = parsedGold;
          rewardXp = parsedXp;
        }

        const completed = Array.isArray(save.privateState.completedMissions)
          ? (save.privateState.completedMissions as number[])
          : [];
        if (!completed.includes(goalId)) completed.push(goalId);
        save.privateState.completedMissions = completed;

        rewarded.push(goalId);
        save.privateState.rewardedMissions = rewarded;
        creditResource(bag, "g", rewardGold);
        commitBag(save, map, bag);
        addXp(save, map, rewardXp, ctx, events);
        events.push({ type: "sfx", name: "AchievementSound" });
        return { ok: true, events };
      }

      const completed = Array.isArray(save.privateState.completedMissions)
        ? (save.privateState.completedMissions as number[])
        : [];
      if (!completed.includes(goalId)) completed.push(goalId);
      save.privateState.completedMissions = completed;
      return { ok: true, events };
    }

    case "collect_treasure": {
      // PR #48 fix: allow skipping non-existent chapters without 4h timer refusal
      const rewardGold = args[0] === undefined ? 0 : toStrictInt(args[0]);
      if (rewardGold === null || rewardGold < 0) {
        return { ok: false, error: `Invalid treasure reward ${String(args[0])}`, events };
      }
      if (rewardGold > 0) {
        if (!ctx.adminMode) {
          const maxGold = readPositiveGlobal(ctx.globals, "MAX_GOLD_QUEST", 25000);
          if (rewardGold > maxGold) {
            return { ok: false, error: `Treasure reward ${rewardGold} exceeds max ${maxGold}`, events };
          }
          if (map.timestampLastTreasure > 0 && ctx.nowSec - map.timestampLastTreasure < TREASURE_COOLDOWN_SEC) {
            return { ok: false, error: "Treasure cooldown active", events };
          }
        }
        creditResource(bag, "g", rewardGold);
        map.timestampLastTreasure = ctx.nowSec;
        commitBag(save, map, bag);
        events.push({ type: "sfx", name: "Collection2Sound" });
      }
      map.idCurrentTreasure += 1;
      return { ok: true, events };
    }

    case "win_bonus": {
      if (!ctx.adminMode) {
        const lastBonusTs = Number(save.privateState.timestampLastBonus ?? 0);
        if (Number.isFinite(lastBonusTs) && lastBonusTs > 0 && ctx.nowSec - lastBonusTs < DAILY_BONUS_COOLDOWN_SEC) {
          return { ok: false, error: "Daily bonus cooldown active", events };
        }
      }
      const { entries, heroes } = resolveDailyBonusConfig(ctx.globals);
      const rawDay = toInt(save.privateState.bonusNextId, 0);
      const dayIdx = ((rawDay % entries.length) + entries.length) % entries.length;
      const reward = entries[dayIdx]!;
      if (reward.type === "hero") {
        const heroIdx = Math.abs(Math.trunc(ctx.nowSec / DAILY_BONUS_COOLDOWN_SEC) + dayIdx) % heroes.length;
        const heroId = heroes[heroIdx]!;
        map.store[String(heroId)] = (map.store[String(heroId)] ?? 0) + reward.qty;
      } else {
        creditResource(bag, reward.type, reward.qty);
      }
      save.privateState.timestampLastBonus = ctx.nowSec;
      save.privateState.bonusNextId = (dayIdx + 1) % entries.length;
      commitBag(save, map, bag);
      events.push({ type: "sfx", name: "AchievementSound" });
      return { ok: true, events };
    }

    case "gold_statue_conversion": {
      const gold = toStrictInt(args[0]);
      if (gold === null || gold <= 0) {
        return { ok: false, error: `Invalid gold amount ${String(args[0])}`, events };
      }
      const maxGold = readPositiveGlobal(
        ctx.globals,
        "MAX_GOLD_GOD_QUEST",
        readPositiveGlobal(ctx.globals, "MAX_GOLD_QUEST", 35000)
      );
      if (!ctx.adminMode && gold > maxGold) {
        return { ok: false, error: `Gold amount ${gold} exceeds max ${maxGold}`, events };
      }
      creditResource(bag, "g", gold);
      commitBag(save, map, bag);
      events.push({ type: "sfx", name: "Collection2Sound" });
      return { ok: true, events };
    }

    case "unlock_building": {
      const buildingId = toStrictInt(args[0]);
      if (buildingId === null || buildingId <= 0) {
        return { ok: false, error: `Invalid building ${String(args[0])}`, events };
      }
      const def = ctx.itemsById.get(buildingId);
      if (!def) {
        return { ok: false, error: `Unknown item ${buildingId}`, events };
      }
      const cashCost = computeEarlyUnlockCashCost(def.minLevel);
      if (!chargeResource(bag, "c", cashCost, ctx.adminMode)) {
        return { ok: false, error: "Insufficient cash", events };
      }
      const list = Array.isArray(save.privateState.unlockedEarlyBuildings)
        ? (save.privateState.unlockedEarlyBuildings as number[])
        : [];
      if (!list.includes(buildingId)) list.push(buildingId);
      save.privateState.unlockedEarlyBuildings = list;
      commitBag(save, map, bag);
      events.push({ type: "sfx", name: "AchievementSound" });
      return { ok: true, events };
    }

    case "spawn_regen_node": {
      // Canonical `IsoElement.as:897-924`: depleted stone/gold ore leaves regPiedras (81) or regOro (80)
      const tx = toInt(args[0]);
      const ty = toInt(args[1]);
      const regenId = toInt(args[2]);
      if (regenId !== ID_BUILDING_REGEN_GOLD && regenId !== ID_BUILDING_REGEN_STONE) {
        return { ok: false, error: `Invalid regen node ${regenId}`, events };
      }
      map.items.push([regenId, tx, ty, 0, ctx.nowSec, 0, [], {}]);
      events.push({ type: "item_placed", itemId: regenId, tx, ty });
      return { ok: true, events };
    }

    case "finish_regen": {
      // Canonical `IsoElement.as:793-826`: regen crater turns back into fresh stone/gold ore after 3h
      const tx = toInt(args[0]);
      const ty = toInt(args[1]);
      const regenId = toInt(args[2]);
      const idx = findItemIndex(map, tx, ty, regenId);
      if (idx < 0) return { ok: false, error: `Regen node ${regenId} not found at (${tx},${ty})`, events };
      const tuple = map.items[idx]!;
      const elapsed = ctx.nowSec - tuple[4];
      if (!ctx.adminMode && elapsed < REGEN_ORE_DURATION_SEC) {
        return { ok: false, error: "Resource not yet regenerated", events };
      }
      const pool = regenId === ID_BUILDING_REGEN_GOLD ? GOLD_ORE_IDS : STONE_ORE_IDS;
      const freshId = pool[Math.abs(tx * 31 + ty * 17 + ctx.nowSec) % pool.length]!;
      tuple[0] = freshId;
      tuple[4] = ctx.nowSec;
      events.push({ type: "item_placed", itemId: freshId, tx, ty });
      return { ok: true, events };
    }

    case "activate_dragon": {
      // Canonical `PopupInactiveNest.as` + `op.py`: activate Dragon Nest with 100k gold or 50 cash
      const withCash = Boolean(Number(args[0] ?? 0));
      if (!ctx.adminMode) {
        if (withCash) {
          if (!debitResource(bag, "c", ACTIVATE_NEST_CASH)) return { ok: false, error: "Insufficient cash", events };
        } else {
          if (!debitResource(bag, "g", ACTIVATE_NEST_GOLD)) return { ok: false, error: "Insufficient gold", events };
        }
      }
      save.privateState.dragonNestActive = 1;
      save.privateState.dragonNumber = 0;
      save.privateState.stepNumber = 0;
      save.privateState.timeStampTakeCare = 0;
      commitBag(save, map, bag);
      events.push({ type: "sfx", name: "AchievementSound" });
      return { ok: true, events };
    }

    case "next_step_dragon": {
      if (Number(save.privateState.dragonNestActive ?? 0) !== 1) {
        return { ok: false, error: "Dragon Nest is not active", events };
      }
      const step = Number(save.privateState.stepNumber ?? 0);
      if (step >= NEST_TOTAL_STEPS) {
        return { ok: false, error: "Dragon is already ready to collect", events };
      }
      const lastTs = Number(save.privateState.timeStampTakeCare ?? 0);
      if (!ctx.adminMode && lastTs > 0 && ctx.nowSec - lastTs < NEST_STEP_COOLDOWN_SEC) {
        return { ok: false, error: "Dragon care cooldown active", events };
      }
      save.privateState.stepNumber = step + 1;
      save.privateState.timeStampTakeCare = ctx.nowSec;
      addXp(save, map, 15, ctx, events);
      events.push({ type: "sfx", name: "Collection2Sound" });
      return { ok: true, events };
    }

    case "buy_step_dragon": {
      if (Number(save.privateState.dragonNestActive ?? 0) !== 1) {
        return { ok: false, error: "Dragon Nest is not active", events };
      }
      const dragonIdx = Math.max(0, Math.min(DRAGON_NEST_IDS.length - 1, Number(save.privateState.dragonNumber ?? 0)));
      const step = Number(save.privateState.stepNumber ?? 0);
      if (step >= NEST_TOTAL_STEPS) {
        return { ok: false, error: "Dragon is already ready to collect", events };
      }
      const hasEgg = DRAGON_NEST_HAS_EGG[dragonIdx] ?? true;
      const cashCost = hasEgg ? DRAGON_STEP_CASH_SMALL : DRAGON_STEP_CASH_BIG;
      if (!chargeResource(bag, "c", cashCost, ctx.adminMode)) {
        return { ok: false, error: "Insufficient cash", events };
      }
      save.privateState.stepNumber = step + 1;
      save.privateState.timeStampTakeCare = 0;
      commitBag(save, map, bag);
      addXp(save, map, 15, ctx, events);
      events.push({ type: "sfx", name: "Collection2Sound" });
      return { ok: true, events };
    }

    case "next_dragon": {
      if (Number(save.privateState.dragonNestActive ?? 0) !== 1) {
        return { ok: false, error: "Dragon Nest is not active", events };
      }
      const dragonIdx = Number(save.privateState.dragonNumber ?? 0);
      const step = Number(save.privateState.stepNumber ?? 0);
      if (!ctx.adminMode && step < NEST_TOTAL_STEPS) {
        return { ok: false, error: "Dragon training not finished yet", events };
      }
      const dragonId = DRAGON_NEST_IDS[dragonIdx];
      if (dragonId !== undefined) {
        if (args[0] !== undefined && args[1] !== undefined) {
          const tx = toInt(args[0], 50);
          const ty = toInt(args[1], 50);
          map.items.push([dragonId, tx, ty, 4, ctx.nowSec, 0, [], {}]);
          events.push({ type: "item_placed", itemId: dragonId, tx, ty });
        } else {
          map.store[String(dragonId)] = (map.store[String(dragonId)] ?? 0) + 1;
        }
        const def = ctx.itemsById.get(dragonId);
        if (def) addXp(save, map, Math.max(50, def.xp), ctx, events);
      }
      const nextIdx = dragonIdx + 1;
      if (nextIdx >= DRAGON_NEST_IDS.length) {
        save.privateState.dragonNestActive = 0;
        save.privateState.dragonNumber = 0;
      } else {
        save.privateState.dragonNumber = nextIdx;
      }
      save.privateState.stepNumber = 0;
      save.privateState.timeStampTakeCare = 0;
      events.push({ type: "sfx", name: "AchievementSound" });
      return { ok: true, events };
    }

    case "desactivate_dragon": {
      save.privateState.dragonNestActive = 0;
      save.privateState.dragonNumber = 0;
      save.privateState.stepNumber = 0;
      save.privateState.timeStampTakeCare = 0;
      return { ok: true, events };
    }

    case "activate_monster": {
      const withCash = Boolean(Number(args[0] ?? 0));
      if (!ctx.adminMode) {
        if (withCash) {
          if (!debitResource(bag, "c", ACTIVATE_NEST_CASH)) return { ok: false, error: "Insufficient cash", events };
        } else {
          if (!debitResource(bag, "g", ACTIVATE_NEST_GOLD)) return { ok: false, error: "Insufficient gold", events };
        }
      }
      save.privateState.monsterNestActive = 1;
      save.privateState.monsterNumber = 0;
      save.privateState.stepMonsterNumber = 0;
      save.privateState.timeStampTakeCareMonster = 0;
      commitBag(save, map, bag);
      events.push({ type: "sfx", name: "AchievementSound" });
      return { ok: true, events };
    }

    case "next_step_monster": {
      if (Number(save.privateState.monsterNestActive ?? 0) !== 1) {
        return { ok: false, error: "Monsters Nest is not active", events };
      }
      const step = Number(save.privateState.stepMonsterNumber ?? 0);
      if (step >= NEST_TOTAL_STEPS) {
        return { ok: false, error: "Monster is already ready to collect", events };
      }
      const lastTs = Number(save.privateState.timeStampTakeCareMonster ?? 0);
      if (!ctx.adminMode && lastTs > 0 && ctx.nowSec - lastTs < NEST_STEP_COOLDOWN_SEC) {
        return { ok: false, error: "Monster care cooldown active", events };
      }
      save.privateState.stepMonsterNumber = step + 1;
      save.privateState.timeStampTakeCareMonster = ctx.nowSec;
      addXp(save, map, 15, ctx, events);
      events.push({ type: "sfx", name: "Collection2Sound" });
      return { ok: true, events };
    }

    case "buy_step_monster": {
      if (Number(save.privateState.monsterNestActive ?? 0) !== 1) {
        return { ok: false, error: "Monsters Nest is not active", events };
      }
      const step = Number(save.privateState.stepMonsterNumber ?? 0);
      if (step >= NEST_TOTAL_STEPS) {
        return { ok: false, error: "Monster is already ready to collect", events };
      }
      if (!chargeResource(bag, "c", MONSTER_STEP_CASH, ctx.adminMode)) {
        return { ok: false, error: "Insufficient cash", events };
      }
      save.privateState.stepMonsterNumber = step + 1;
      save.privateState.timeStampTakeCareMonster = 0;
      commitBag(save, map, bag);
      addXp(save, map, 15, ctx, events);
      events.push({ type: "sfx", name: "Collection2Sound" });
      return { ok: true, events };
    }

    case "next_monster": {
      if (Number(save.privateState.monsterNestActive ?? 0) !== 1) {
        return { ok: false, error: "Monsters Nest is not active", events };
      }
      const monsterIdx = Number(save.privateState.monsterNumber ?? 0);
      const step = Number(save.privateState.stepMonsterNumber ?? 0);
      if (!ctx.adminMode && step < NEST_TOTAL_STEPS) {
        return { ok: false, error: "Monster training not finished yet", events };
      }
      const monsterId = MONSTER_NEST_IDS[monsterIdx];
      if (monsterId !== undefined) {
        if (args[0] !== undefined && args[1] !== undefined) {
          const tx = toInt(args[0], 50);
          const ty = toInt(args[1], 50);
          map.items.push([monsterId, tx, ty, 4, ctx.nowSec, 0, [], {}]);
          events.push({ type: "item_placed", itemId: monsterId, tx, ty });
        } else {
          map.store[String(monsterId)] = (map.store[String(monsterId)] ?? 0) + 1;
        }
        const def = ctx.itemsById.get(monsterId);
        if (def) addXp(save, map, Math.max(50, def.xp), ctx, events);
      }
      const nextIdx = monsterIdx + 1;
      if (nextIdx >= MONSTER_NEST_IDS.length) {
        save.privateState.monsterNestActive = 0;
        save.privateState.monsterNumber = 0;
      } else {
        save.privateState.monsterNumber = nextIdx;
      }
      save.privateState.stepMonsterNumber = 0;
      save.privateState.timeStampTakeCareMonster = 0;
      events.push({ type: "sfx", name: "AchievementSound" });
      return { ok: true, events };
    }

    case "desactivate_monster": {
      save.privateState.monsterNestActive = 0;
      save.privateState.monsterNumber = 0;
      save.privateState.stepMonsterNumber = 0;
      save.privateState.timeStampTakeCareMonster = 0;
      return { ok: true, events };
    }

    case "neighbor_assist": {
      // Canonical neighbor visit assist (`PopOverVisit` / `IsoElement.as`): +10 Gold, +3 XP
      const neighborId = String(args[0] ?? "king");
      const assists = getStringNumMap(save.privateState, "neighborAssists");
      assists[neighborId] = (assists[neighborId] ?? 0) + 1;
      creditResource(bag, "g", 10);
      commitBag(save, map, bag);
      addXp(save, map, 3, ctx, events);
      events.push({ type: "sfx", name: "Collection2Sound" });
      return { ok: true, events };
    }

    case "buy_survival_map": {
      // PR #48 fix: store actual mapId (not literal string "map_id")
      const mapId = String(args[0] ?? "").trim();
      if (!mapId) {
        return { ok: false, error: "Invalid survival mapId", events };
      }
      const rawCostType = args[2] === undefined ? "g" : args[2];
      if (rawCostType !== "g" && rawCostType !== "c") {
        return { ok: false, error: `Invalid survival map cost type ${String(rawCostType)}`, events };
      }
      const survivalTable = ctx.globals.SURVIVAL_UNLOCK_MAP_CASH;
      let costType: "g" | "c" = rawCostType;
      let cost: number;
      if (Array.isArray(survivalTable) && /^\d+$/.test(mapId)) {
        const tableIdx = Number(mapId);
        if (tableIdx < 0 || tableIdx >= survivalTable.length) {
          return { ok: false, error: `Invalid survival map index ${mapId}`, events };
        }
        const tableVal = Number(survivalTable[tableIdx]);
        if (!Number.isFinite(tableVal) || tableVal < 0) {
          return { ok: false, error: `Invalid survival map price for ${mapId}`, events };
        }
        costType = "c";
        cost = Math.trunc(tableVal);
      } else {
        const parsedCost = toStrictInt(args[1]);
        if (!ctx.adminMode && (parsedCost === null || parsedCost <= 0)) {
          return { ok: false, error: `Invalid survival map cost ${String(args[1])}`, events };
        }
        cost = parsedCost !== null && parsedCost > 0 ? parsedCost : 0;
      }
      if (!chargeResource(bag, costType, cost, ctx.adminMode)) {
        return { ok: false, error: "Insufficient resources", events };
      }
      const survivalMaps = getStringNumMap(save.privateState, "survivalMaps");
      survivalMaps[mapId] = 1;
      commitBag(save, map, bag);
      return { ok: true, events };
    }

    case "end_quest": {
      const questId = String(args[0] ?? "").trim();
      if (!questId) {
        return { ok: false, error: "Invalid questId", events };
      }
      const won = Boolean(Number(args[1] ?? 1));
      const goldReward = args[2] === undefined ? 0 : toStrictInt(args[2]);
      const xpReward = args[3] === undefined ? 0 : toStrictInt(args[3]);
      const unitReward = args[4] === undefined ? 0 : toStrictInt(args[4]);
      if (
        goldReward === null || goldReward < 0 ||
        xpReward === null || xpReward < 0 ||
        unitReward === null || unitReward < 0
      ) {
        return { ok: false, error: "Invalid quest reward arguments", events };
      }
      if (!ctx.adminMode) {
        const rawMinLevels = ctx.globals.QUESTS_MIN_LEVELS;
        if (rawMinLevels && typeof rawMinLevels === "object" && !Array.isArray(rawMinLevels)) {
          const minLvl = Number((rawMinLevels as Record<string, unknown>)[questId]);
          if (Number.isFinite(minLvl) && minLvl > 0 && map.level < minLvl) {
            return { ok: false, error: `Level ${minLvl} required for quest ${questId}`, events };
          }
        }
        if (won) {
          if (unitReward > 0) {
            return { ok: false, error: "Arbitrary unit reward is not allowed in user mode", events };
          }
          const maxGold = readPositiveGlobal(
            ctx.globals,
            "MAX_GOLD_GOD_QUEST",
            readPositiveGlobal(ctx.globals, "MAX_GOLD_QUEST", 35000)
          );
          const maxXp = readPositiveGlobal(
            ctx.globals,
            "MAX_XP_GOD_QUEST",
            readPositiveGlobal(ctx.globals, "MAX_XP_QUEST", 8500)
          );
          if (goldReward > maxGold) {
            return { ok: false, error: `Quest gold reward ${goldReward} exceeds max ${maxGold}`, events };
          }
          if (xpReward > maxXp) {
            return { ok: false, error: `Quest XP reward ${xpReward} exceeds max ${maxXp}`, events };
          }
        }
      }
      map.lastQuestTimes[questId] = ctx.nowSec;
      if (won) {
        map.questTimes[questId] = (map.questTimes[questId] ?? 0) + 1;
        creditResource(bag, "g", goldReward);
        if (unitReward > 0) {
          map.store[String(unitReward)] = (map.store[String(unitReward)] ?? 0) + 1;
        }
        commitBag(save, map, bag);
        addXp(save, map, xpReward, ctx, events);
        events.push({ type: "sfx", name: "AchievementSound" });
      }
      return { ok: true, events };
    }

    case "pvp_end_attack_new":
    case "end_attack": {
      // PR #48 fix: handle optional food key gracefully, persist attacker wins/honor
      const won = Boolean(Number(args[0] ?? 0));
      const goldLoot = args[1] === undefined ? 0 : toStrictInt(args[1]);
      const xpGain = args[2] === undefined ? 0 : toStrictInt(args[2]);
      const woodLoot = args[3] === undefined ? 0 : toStrictInt(args[3]);
      const stoneLoot = args[4] === undefined ? 0 : toStrictInt(args[4]);
      const foodLoot = args[5] === undefined ? 0 : toStrictInt(args[5]);
      if (
        goldLoot === null || goldLoot < 0 ||
        xpGain === null || xpGain < 0 ||
        woodLoot === null || woodLoot < 0 ||
        stoneLoot === null || stoneLoot < 0 ||
        foodLoot === null || foodLoot < 0
      ) {
        return { ok: false, error: "Invalid PvP loot arguments", events };
      }
      if (!ctx.adminMode) {
        const maxLoot = readPositiveGlobal(ctx.globals, "MAX_GOLD_ASSAULT", 20000);
        const maxXp = readPositiveGlobal(ctx.globals, "MAX_XP_QUEST", 7500);
        if (
          goldLoot > maxLoot ||
          woodLoot > maxLoot ||
          stoneLoot > maxLoot ||
          foodLoot > maxLoot ||
          xpGain > maxXp
        ) {
          return { ok: false, error: "PvP loot exceeds allowed limits", events };
        }
      }
      creditResource(bag, "g", goldLoot);
      creditResource(bag, "w", woodLoot);
      creditResource(bag, "s", stoneLoot);
      creditResource(bag, "f", foodLoot);
      if (won) save.playerInfo.attacks_won += 1;
      else save.playerInfo.attacks_lost += 1;
      commitBag(save, map, bag);
      addXp(save, map, xpGain, ctx, events);
      return { ok: true, events };
    }

    case "soul_mixer_mix": {
      // Canonical `PopupSoulMixer.as`: fuse 2 unit souls into a resulting special unit
      const unitId1 = toInt(args[0], 0);
      const unitId2 = toInt(args[1], 0);
      const resultUnitId = toInt(args[2], 0);
      if (unitId1 <= 0 || unitId2 <= 0 || resultUnitId <= 0) {
        return { ok: false, error: "Invalid soul mixer units", events };
      }
      const mixDurationSec = ctx.adminMode ? 0 : 120;
      const ps = save.privateState as unknown as Record<string, unknown>;
      ps.soulMixer = {
        unit1: unitId1,
        unit2: unitId2,
        resultUnitId,
        startedAt: ctx.nowSec,
        readyAt: ctx.nowSec + mixDurationSec,
        powerUpLevel: 0
      };
      return { ok: true, events };
    }

    case "soul_mixer_claim": {
      const speedUpCash = args[0] === undefined ? 0 : toStrictInt(args[0]);
      if (speedUpCash === null || speedUpCash < 0) {
        return { ok: false, error: `Invalid speed up cash ${String(args[0])}`, events };
      }
      const ps = save.privateState as unknown as Record<string, unknown>;
      const sm = ps.soulMixer as
        | { unit1: number; unit2: number; resultUnitId: number; startedAt: number; readyAt: number }
        | undefined;
      if (!sm || !sm.resultUnitId) {
        return { ok: false, error: "No active Soul Mixer fusion", events };
      }
      if (!ctx.adminMode && ctx.nowSec < sm.readyAt) {
        if (speedUpCash > 0) {
          const effectiveSpeedUpCash = Math.max(SOUL_MIXER_SPEEDUP_CASH, speedUpCash);
          if (!debitResource(bag, "c", effectiveSpeedUpCash)) {
            return { ok: false, error: "Insufficient cash to speed up Soul Mixer", events };
          }
          commitBag(save, map, bag);
        } else {
          return { ok: false, error: "Soul Mixer fusion not ready yet", events };
        }
      }
      const rewardId = sm.resultUnitId;
      const spawnTx = toInt(args[1], 50);
      const spawnTy = toInt(args[2], 50);
      map.items.push([rewardId, spawnTx, spawnTy, 4, ctx.nowSec, 0, [], {}]);
      ps.soulMixer = null;
      addXp(save, map, 150, ctx, events);
      events.push({ type: "item_placed", itemId: rewardId, tx: spawnTx, ty: spawnTy });
      return { ok: true, events };
    }

    case "bahamut_temple_step": {
      // Canonical `PopupBahamutSupremeInvocationTemple.as:137-205`
      const stepIdx = toInt(args[0], 0);
      const ps = save.privateState as unknown as Record<string, unknown>;
      const completed = Array.isArray(ps.bahamutTempleSteps)
        ? (ps.bahamutTempleSteps as number[])
        : [];
      if (!completed.includes(stepIdx)) {
        if (!ctx.adminMode) {
          if (stepIdx === 4) {
            if (bag.mana < 50) {
              return { ok: false, error: "Insufficient mana for Bahamut Temple step 4", events };
            }
            bag.mana -= 50;
            commitBag(save, map, bag);
          } else {
            const stepCosts: Record<number, { type: "g" | "s" | "w" | "f" | "c"; amount: number }> = {
              0: { type: "g", amount: 100000 },
              1: { type: "s", amount: 100000 },
              2: { type: "w", amount: 100000 },
              3: { type: "f", amount: 100000 },
              5: { type: "c", amount: 50 }
            };
            const cost = stepCosts[stepIdx];
            if (cost && !debitResource(bag, cost.type, cost.amount)) {
              return { ok: false, error: `Insufficient ${cost.type} for Bahamut Temple step ${stepIdx}`, events };
            }
            commitBag(save, map, bag);
          }
        }
        completed.push(stepIdx);
        ps.bahamutTempleSteps = completed;
      }
      addXp(save, map, 100, ctx, events);
      return { ok: true, events };
    }

    case "bahamut_temple_claim": {
      // args: [spawnTx?, spawnTy?]
      const spawnTx = toInt(args[0], 52);
      const spawnTy = toInt(args[1], 52);
      const ps = save.privateState as unknown as Record<string, unknown>;
      const completed = Array.isArray(ps.bahamutTempleSteps)
        ? (ps.bahamutTempleSteps as number[])
        : [];
      if (!ctx.adminMode && completed.length < 7) {
        return { ok: false, error: "Complete all Bahamut Temple steps first", events };
      }
      // Canonical `Constants.ID_UNIT_BAHAMUT_SUPREME` (749 or fallback 739/649)
      const bahamutId = ctx.itemsById.has(749) ? 749 : ctx.itemsById.has(739) ? 739 : 649;
      map.items.push([bahamutId, spawnTx, spawnTy, 4, ctx.nowSec, 0, [], {}]);
      ps.bahamutTempleClaimed = true;
      ps.bahamutTempleSteps = [];
      addXp(save, map, 500, ctx, events);
      events.push({ type: "item_placed", itemId: bahamutId, tx: spawnTx, ty: spawnTy });
      return { ok: true, events };
    }

    case "collection_unlock_unit": {
      // Unlock a unit in Unit Collections (`popupCollections.as`): paid with Cash in User Mode, or free + spawnable in Admin Mode
      const unitId = toStrictInt(args[0]);
      const cashCostParsed = args[1] === undefined ? 0 : toStrictInt(args[1]);
      const alsoSpawn = toInt(args[2], 0) === 1;
      const spawnTx = toInt(args[3], 50);
      const spawnTy = toInt(args[4], 50);
      if (unitId === null || unitId <= 0) return { ok: false, error: "Invalid unitId", events };
      if (alsoSpawn && !ctx.adminMode) {
        return { ok: false, error: "Admin mode required to spawn collection unit", events };
      }
      if (!ctx.adminMode && (cashCostParsed === null || cashCostParsed <= 0)) {
        return { ok: false, error: `Invalid collection unlock cost ${String(args[1])}`, events };
      }
      const cashCost = cashCostParsed !== null && cashCostParsed > 0 ? cashCostParsed : 0;
      if (!chargeResource(bag, "c", cashCost, ctx.adminMode)) {
        return { ok: false, error: "Insufficient cash to unlock collection unit", events };
      }
      if (!ctx.adminMode && cashCost > 0) {
        commitBag(save, map, bag);
      }
      const ps = save.privateState as unknown as Record<string, unknown>;
      const unlocked = new Set<number>(
        Array.isArray(ps.collectedUnits) ? (ps.collectedUnits as number[]).map(Number) : []
      );
      unlocked.add(unitId);
      ps.collectedUnits = Array.from(unlocked);
      if (alsoSpawn) {
        map.items.push([unitId, spawnTx, spawnTy, 4, ctx.nowSec, 0, [], {}]);
        events.push({ type: "item_placed", itemId: unitId, tx: spawnTx, ty: spawnTy });
      }
      return { ok: true, events };
    }

    case "collection_claim_reward": {
      const colId = toInt(args[0], 0);
      const rewardUnitId = toInt(args[1], 0);
      const spawnTx = toInt(args[2], 50);
      const spawnTy = toInt(args[3], 50);
      if (colId <= 0 || rewardUnitId <= 0) {
        return { ok: false, error: "Invalid collection reward", events };
      }
      const ps = save.privateState as unknown as Record<string, unknown>;
      const claimed = new Set<number>(
        Array.isArray(ps.claimedCollections) ? (ps.claimedCollections as number[]).map(Number) : []
      );
      if (!ctx.adminMode && claimed.has(colId)) {
        return { ok: false, error: `Collection ${colId} reward already claimed`, events };
      }
      claimed.add(colId);
      ps.claimedCollections = Array.from(claimed);
      const unlocked = new Set<number>(
        Array.isArray(ps.collectedUnits) ? (ps.collectedUnits as number[]).map(Number) : []
      );
      unlocked.add(rewardUnitId);
      ps.collectedUnits = Array.from(unlocked);
      map.items.push([rewardUnitId, spawnTx, spawnTy, 4, ctx.nowSec, 0, [], {}]);
      addXp(save, map, 120, ctx, events);
      events.push({ type: "item_placed", itemId: rewardUnitId, tx: spawnTx, ty: spawnTy });
      return { ok: true, events };
    }

    default:
      return { ok: false, error: `Unsupported command: ${cmd}`, events };
  }
}
