import { useMemo, useState } from "react";
import {
  BUILDING_BLACKSMITH_IDS,
  BUILDING_UNIVERSITY_IDS,
  SUBCAT_BUILDING_HOUSE,
  canAfford,
  computeEarlyUnlockCashCost,
  computeEffectiveItemCost,
  computeTrainingFoodCost,
  countOwnedHouses,
  countOwnedItemInstances,
  getTownHallHouseLimit,
  isPlayerOwnedItem,
  type ResourceBag
} from "@sef/engine-sim";
import type { GameItem, MapState } from "@sef/shared-types";
import type { ShopCategoriesMap } from "../api/gameApi.js";
import { getActiveMap, useGameStore } from "../store/gameStore.js";
import { CornerRivets } from "./ClassicFrame.js";
import { ItemThumb } from "./ItemThumb.js";
import { HudIcon, ResourceIcon } from "./GameIcons.js";

const PAGE_SIZE = 8; // Canonical `BuildingWindow.as:37-45` (`numCols=4, numRows=2, maxButtons=8`)

export interface StoreTabDef {
  id: string;
  labelEs: string;
  labelEn: string;
  icon: "star" | "home" | "trophy" | "shield" | "sword" | "crown" | "grid";
  accent: string;
}

export interface ShopSubTabDef {
  id: string;
  labelEs: string;
  labelEn: string;
}

const CLASSIC_TAB_ORDER = ["12", "1", "4", "2", "3", "5", "0"] as const;

const TAB_VISUAL_OVERRIDES: Record<string, StoreTabDef> = {
  "12": { id: "12", labelEs: "Novedades", labelEn: "News", icon: "star", accent: "from-rose-500 to-red-700" },
  "1": { id: "1", labelEs: "Edificios", labelEn: "Buildings", icon: "home", accent: "from-amber-400 to-amber-700" },
  "4": { id: "4", labelEs: "Decoraciones", labelEn: "Decorations", icon: "trophy", accent: "from-yellow-400 to-amber-600" },
  "2": { id: "2", labelEs: "Defensa", labelEn: "Defense", icon: "shield", accent: "from-stone-400 to-stone-700" },
  "3": { id: "3", labelEs: "Ataque", labelEn: "Attack", icon: "sword", accent: "from-sky-400 to-blue-700" },
  "5": { id: "5", labelEs: "Maravillas", labelEn: "Wonders", icon: "crown", accent: "from-purple-400 to-purple-700" },
  "0": { id: "all", labelEs: "Todo", labelEn: "All", icon: "grid", accent: "from-emerald-400 to-emerald-700" }
};

const SUBCATEGORY_ES_LABELS: Record<string, string> = {
  All: "Todo",
  Houses: "Casas",
  Resources: "Recursos",
  Miscellaneous: "Varios",
  Investigation: "Investigación",
  Turrets: "Torres",
  Walls: "Murallas",
  Castles: "Castillos",
  Refuges: "Refugios",
  Infantry: "Infantería",
  Archers: "Arqueros",
  Cavalry: "Caballería",
  "Siege weapons": "Asedio",
  Specials: "Especiales",
  Trees: "Árboles",
  Flowers: "Flores",
  Flags: "Banderas",
  Statues: "Estatuas",
  Others: "Otros",
  Wonders: "Maravillas",
  "Limited Edition": "Edición Limitada",
  New: "Nuevos"
};

export function buildShopTabs(categories: ShopCategoriesMap): StoreTabDef[] {
  const keys = Object.keys(categories);
  if (keys.length === 0) {
    return CLASSIC_TAB_ORDER.map((k) => TAB_VISUAL_OVERRIDES[k]!);
  }

  const orderedKeys: string[] = [];
  const seen = new Set<string>();
  for (const key of CLASSIC_TAB_ORDER) {
    if (Object.prototype.hasOwnProperty.call(categories, key)) {
      orderedKeys.push(key);
      seen.add(key);
    }
  }
  const extraKeys = keys
    .filter((k) => !seen.has(k))
    .sort((a, b) => {
      const na = Number(a);
      const nb = Number(b);
      if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
      return a.localeCompare(b);
    });
  for (const key of extraKeys) {
    orderedKeys.push(key);
  }

  return orderedKeys.map((key) => {
    const preset = TAB_VISUAL_OVERRIDES[key];
    if (preset) return preset;
    const rawName = categories[key]?.name?.trim() || key;
    return {
      id: key === "0" ? "all" : key,
      labelEs: SUBCATEGORY_ES_LABELS[rawName] ?? rawName,
      labelEn: rawName,
      icon: "grid",
      accent: "from-amber-400 to-amber-700"
    };
  });
}

export function buildShopSubcategories(categories: ShopCategoriesMap, activeTab: string): ShopSubTabDef[] {
  if (activeTab === "all") return [];
  const subs = categories[activeTab]?.sub ?? [];
  if (subs.length === 0) return [];
  return [
    { id: "all", labelEs: "Todo", labelEn: "All" },
    ...subs.map((s) => ({
      id: String(s.id),
      labelEs: SUBCATEGORY_ES_LABELS[s.name] ?? s.name,
      labelEn: s.name
    }))
  ];
}

export function matchesShopCategory(item: GameItem, activeTab: string, subFilter: string): boolean {
  if (activeTab === "all") return true;
  if (activeTab === "12") {
    if (subFilter === "all") {
      return item.categoryId === 12 || item.newItem;
    }
    if (subFilter === "122") {
      return item.newItem || (item.categoryId === 12 && item.subcategoryId === 122);
    }
    return item.categoryId === 12 && String(item.subcategoryId) === subFilter;
  }
  if (String(item.categoryId) !== activeTab) return false;
  if (subFilter === "all") return true;
  return String(item.subcategoryId) === subFilter;
}

export type ShopLimitBlockReason = null | "population" | "units_limit" | "house_limit";

export interface ShopItemPricing {
  effectiveCost: number;
  hasDiscount: boolean;
  foodCost: number;
  supportsBuyCash: boolean;
  cashCost: number;
  canAffordNormal: boolean;
  canAffordCash: boolean;
  limitBlockReason: ShopLimitBlockReason;
  canBuyNormal: boolean;
  canBuyWithCash: boolean;
}

export function computeShopItemPricing(
  item: GameItem,
  ctx: {
    activeMap?: MapState;
    itemsById: ReadonlyMap<number, GameItem>;
    globals: Readonly<Record<string, unknown>>;
    resources: {
      coins: number;
      wood: number;
      stone: number;
      food: number;
      cash: number;
      mana: number;
      population: number;
      maxPopulation: number;
    };
    adminMode: boolean;
    isLocked: boolean;
    hasBlacksmith?: boolean;
    hasUniversity?: boolean;
    ownedHouseCount?: number;
    townHallHouseLimit?: number | null;
  }
): ShopItemPricing {
  const hasBlacksmith =
    ctx.hasBlacksmith ?? Boolean(ctx.activeMap?.items.some((t) => BUILDING_BLACKSMITH_IDS.has(t[0])));
  const hasUniversity =
    ctx.hasUniversity ?? Boolean(ctx.activeMap?.items.some((t) => BUILDING_UNIVERSITY_IDS.has(t[0])));

  const rawFoodRate = Number(ctx.globals.FOOD_PER_GOLD_INTRAINING ?? 0.25);
  const foodRate = Number.isFinite(rawFoodRate) && rawFoodRate >= 0 ? rawFoodRate : 0.25;

  const effectiveCost = computeEffectiveItemCost(item, { hasBlacksmith, hasUniversity });
  const hasDiscount = effectiveCost < item.cost;
  const foodCost = computeTrainingFoodCost(item, foodRate);

  const bag: ResourceBag = {
    coins: ctx.resources.coins,
    wood: ctx.resources.wood,
    stone: ctx.resources.stone,
    food: ctx.resources.food,
    cash: ctx.resources.cash,
    mana: ctx.resources.mana
  };

  const canAffordPrimary = canAfford(bag, item.costType, effectiveCost);
  const canAffordFood =
    item.costType === "f" ? bag.food >= effectiveCost + foodCost : bag.food >= foodCost;
  const canAffordNormal = ctx.adminMode || (canAffordPrimary && canAffordFood);

  const supportsBuyCash = item.costUnitCash > 0 && item.costType !== "c";
  const cashCost = supportsBuyCash ? item.costUnitCash : 0;
  const canAffordCash = supportsBuyCash && (ctx.adminMode || bag.cash >= cashCost);

  let limitBlockReason: ShopLimitBlockReason = null;
  if (!ctx.adminMode) {
    const mapRace = ctx.activeMap?.race || "h";
    if (
      item.type === "u" &&
      item.population > 0 &&
      isPlayerOwnedItem(item, mapRace) &&
      ctx.resources.population + item.population > ctx.resources.maxPopulation
    ) {
      limitBlockReason = "population";
    } else if (
      ctx.activeMap &&
      item.unitsLimit > 0 &&
      countOwnedItemInstances(ctx.activeMap, item.id, { includeStorage: true }) >= item.unitsLimit
    ) {
      limitBlockReason = "units_limit";
    } else if (
      ctx.activeMap &&
      item.type === "b" &&
      item.subcatFunctional === SUBCAT_BUILDING_HOUSE &&
      isPlayerOwnedItem(item, mapRace)
    ) {
      const thLimit =
        ctx.townHallHouseLimit !== undefined
          ? ctx.townHallHouseLimit
          : getTownHallHouseLimit(ctx.activeMap, ctx.itemsById, ctx.globals);
      const ownedHouses =
        ctx.ownedHouseCount !== undefined
          ? ctx.ownedHouseCount
          : countOwnedHouses(ctx.activeMap, ctx.itemsById);
      if (thLimit !== null && ownedHouses >= thLimit) {
        limitBlockReason = "house_limit";
      }
    }
  }

  const canBuyNormal = !ctx.isLocked && (ctx.adminMode || (canAffordNormal && limitBlockReason === null));
  const canBuyWithCash =
    !ctx.isLocked && supportsBuyCash && (ctx.adminMode || (canAffordCash && limitBlockReason === null));

  return {
    effectiveCost,
    hasDiscount,
    foodCost,
    supportsBuyCash,
    cashCost,
    canAffordNormal,
    canAffordCash,
    limitBlockReason,
    canBuyNormal,
    canBuyWithCash
  };
}

function formatLimitBlockMessage(reason: ShopLimitBlockReason, unitsLimit: number, es: boolean): string {
  switch (reason) {
    case "population":
      return es ? "Población máxima alcanzada" : "Population limit reached";
    case "units_limit":
      return es ? `Límite alcanzado (${unitsLimit})` : `Limit reached (${unitsLimit})`;
    case "house_limit":
      return es ? "Límite de casas para tu Ayuntamiento" : "House limit reached for Town Hall";
    default:
      return "";
  }
}

/**
 * Authentic Social Empires 1.4.07 Shop Modal (`StoreMC` + `BuildingWindow.as`, 1:1 with `image_3.png`):
 * - Floating resource balance strip directly above the frame
 * - Ornate gold frame with faceted ruby corner gems & bright cream parchment interior
 * - Red-and-white striped market stall awning (`CONSTRUIR`) top-left
 * - Protruding illustrated category tabs above the gold top border with active golden pointer
 * - 4x2 ivory card grid (8 items/page) with yellow left/right pagination arrows & white speech-bubble hover tooltip
 */
export function ShopModal(props: {
  onSelectPlace: (item: GameItem, payWithCash?: boolean) => void;
  onUnlockEarly: (item: GameItem, cashCost: number) => void;
}) {
  const locale = useGameStore((s) => s.locale);
  const items = useGameStore((s) => s.items);
  const itemsById = useGameStore((s) => s.itemsById);
  const categories = useGameStore((s) => s.categories);
  const globals = useGameStore((s) => s.globals);
  const resources = useGameStore((s) => s.resources);
  const activeSave = useGameStore((s) => s.activeSave);
  const activeMapIndex = useGameStore((s) => s.activeMapIndex);
  const adminMode = useGameStore((s) => s.adminMode);
  const setAdminMode = useGameStore((s) => s.setAdminMode);
  const setActiveModal = useGameStore((s) => s.setActiveModal);
  const es = locale === "es";

  const [activeTab, setActiveTab] = useState<string>("1");
  const [subFilter, setSubFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [adminShowHidden, setAdminShowHidden] = useState(false);
  const [page, setPage] = useState(0);
  const [hoveredItem, setHoveredItem] = useState<GameItem | null>(null);

  const playerLevel = resources.level;
  const activeMap = getActiveMap(activeSave, activeMapIndex);
  const playerRace = activeMap?.race ?? "h";
  const unlockedEarlySet = useMemo(() => {
    const raw = activeSave?.privateState?.unlockedEarlyBuildings;
    return new Set(Array.isArray(raw) ? raw.map(Number) : []);
  }, [activeSave]);

  const mapContext = useMemo(() => {
    const hasBlacksmith = Boolean(activeMap?.items.some((t) => BUILDING_BLACKSMITH_IDS.has(t[0])));
    const hasUniversity = Boolean(activeMap?.items.some((t) => BUILDING_UNIVERSITY_IDS.has(t[0])));
    const ownedHouseCount = activeMap ? countOwnedHouses(activeMap, itemsById) : 0;
    const townHallHouseLimit = activeMap ? getTownHallHouseLimit(activeMap, itemsById, globals) : null;
    return { hasBlacksmith, hasUniversity, ownedHouseCount, townHallHouseLimit };
  }, [activeMap, itemsById, globals]);

  const storeTabs = useMemo(() => buildShopTabs(categories), [categories]);
  const subTabs = useMemo(() => buildShopSubcategories(categories, activeTab), [categories, activeTab]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = items.filter((it) => {
      if (it.onlyMobile || !it.imgName) return false;
      if (!adminMode) {
        if (!it.inStore) return false;
        if (it.race !== playerRace && it.race !== "a" && it.race !== "n") return false;
        if (it.storeLevel > 0 && it.storeLevel > playerLevel) return false;
      } else if (!adminShowHidden && !it.inStore) {
        return false;
      }
      if (!matchesShopCategory(it, activeTab, subFilter)) return false;
      if (
        q &&
        !it.name.toLowerCase().includes(q) &&
        !String(it.id).includes(q) &&
        !it.groups.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    list.sort((a, b) => {
      const aLocked = !adminMode && a.minLevel > playerLevel && !unlockedEarlySet.has(a.id) ? 1 : 0;
      const bLocked = !adminMode && b.minLevel > playerLevel && !unlockedEarlySet.has(b.id) ? 1 : 0;
      if (aLocked !== bLocked) return aLocked - bLocked;
      return a.minLevel - b.minLevel || a.displayOrder - b.displayOrder || a.id - b.id;
    });
    return list;
  }, [items, activeTab, subFilter, query, adminMode, adminShowHidden, playerLevel, playerRace, unlockedEarlySet]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageItems = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  const hoveredPricing = hoveredItem
    ? computeShopItemPricing(hoveredItem, {
        activeMap,
        itemsById,
        globals,
        resources,
        adminMode,
        isLocked: !adminMode && hoveredItem.minLevel > playerLevel && !unlockedEarlySet.has(hoveredItem.id),
        ...mapContext
      })
    : null;

  return (
    <div className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-black/55 p-3 backdrop-blur-[1px]">
      {/* Floating Resource Bar Above Store Modal (exact 1:1 with `image_3.png`) */}
      <div className="mb-7 flex flex-wrap items-center justify-center gap-3 rounded-full bg-black/55 px-4 py-1.5 text-xs font-black text-white shadow-lg border border-amber-400/40">
        <span className="flex items-center gap-1">
          <ResourceIcon type="g" size={18} /> {Math.floor(resources.coins).toLocaleString()}
        </span>
        <span className="flex items-center gap-1">
          <ResourceIcon type="w" size={18} /> {Math.floor(resources.wood).toLocaleString()}
        </span>
        <span className="flex items-center gap-1">
          <ResourceIcon type="f" size={18} /> {Math.floor(resources.food).toLocaleString()}
        </span>
        <span className="flex items-center gap-1">
          <ResourceIcon type="s" size={18} /> {Math.floor(resources.stone).toLocaleString()}
        </span>
        <span className="flex items-center gap-1 text-emerald-300">
          <ResourceIcon type="c" size={18} /> {Math.floor(resources.cash).toLocaleString()}
        </span>

        {/* Quick User / Admin Mode Switch styled cleanly like the blue Get More Cash pill */}
        <div className="ml-1 flex overflow-hidden rounded-full border border-sky-200 bg-sky-950/90 text-[10px] font-black shadow">
          <button
            type="button"
            data-testid="shop-mode-user"
            onClick={() => {
              setAdminMode(false);
              setAdminShowHidden(false);
              setPage(0);
            }}
            className={`px-2.5 py-1 cursor-pointer transition ${
              !adminMode ? "sp-btn-blue" : "text-sky-200 hover:text-white"
            }`}
          >
            👤 {es ? "Usuario" : "User"}
          </button>
          <button
            type="button"
            data-testid="shop-mode-admin"
            onClick={() => {
              setAdminMode(true);
              setPage(0);
            }}
            className={`px-2.5 py-1 cursor-pointer transition ${
              adminMode ? "bg-purple-600 text-white" : "text-sky-200 hover:text-white"
            }`}
          >
            👑 Admin
          </button>
        </div>

        {adminMode && (
          <label className="flex items-center gap-1 text-[10px] font-bold text-purple-200 cursor-pointer">
            <input
              type="checkbox"
              data-testid="shop-show-all"
              checked={adminShowHidden}
              onChange={(e) => {
                setAdminShowHidden(e.target.checked);
                setPage(0);
              }}
              className="accent-purple-400"
            />
            <span>{es ? "Ocultos" : "Hidden"}</span>
          </label>
        )}
      </div>

      {/* Main Ornate Gold & Cream Parchment Store Frame (`StoreMC`, 1:1 with `image_3.png`) */}
      <div className="se-ornate-frame relative flex w-full max-w-[740px] flex-col rounded-2xl pt-4 pb-3 px-4">
        <CornerRivets />

        {/* Top-Left Red & White Striped Canopy Awning + CONSTRUIR Ribbon */}
        <div className="pointer-events-none absolute -left-3 -top-9 z-20 flex flex-col items-center">
          <div className="se-awning h-6 w-28 rounded-t-xl" />
          <div className="se-ornate-gold-rim -mt-1 rounded-md px-3 py-0.5 text-xs font-black tracking-wider text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
            {es ? "CONSTRUIR" : "BUILD"}
          </div>
        </div>

        {/* Protruding Illustrated Category Tabs Above Top Border (`image_3.png`) */}
        <div className="absolute -top-9 left-28 right-10 z-20 flex items-end justify-center gap-2">
          {storeTabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`shop-tab-${tab.id}`}
                onClick={() => {
                  setActiveTab(tab.id);
                  setSubFilter("all");
                  setPage(0);
                }}
                className={`group relative flex flex-col items-center cursor-pointer transition-transform ${
                  active ? "-translate-y-1 scale-105" : "hover:-translate-y-0.5"
                }`}
              >
                {active && (
                  <span className="mb-0.5 text-[11px] leading-none text-amber-400 drop-shadow-[0_1px_1px_rgba(0,0,0,0.9)]">
                    ▼
                  </span>
                )}
                <div
                  className={`flex h-9 w-10 items-center justify-center rounded-xl border-2 bg-gradient-to-b shadow-md ${tab.accent} ${
                    active ? "border-yellow-200 ring-2 ring-amber-400" : "border-[#5c2c06]"
                  }`}
                >
                  <HudIcon name={tab.icon} className="h-5 w-5 text-white drop-shadow" />
                </div>
                <span
                  className={`mt-0.5 rounded px-1.5 py-0.5 text-[10px] font-black leading-none shadow-sm ${
                    active
                      ? "bg-[#fef08a] text-[#3a1a03] border border-[#b45309]"
                      : "bg-[#fff8e1]/95 text-[#4a2204] border border-[#cfa045]"
                  }`}
                >
                  {es ? tab.labelEs : tab.labelEn}
                </span>
              </button>
            );
          })}
        </div>

        {/* Top-Right Close Button */}
        <button
          type="button"
          data-testid="modal-close"
          onClick={() => setActiveModal(null)}
          aria-label="Cerrar"
          className="sp-btn-red absolute -right-3 -top-3 z-30 flex h-8 w-8 items-center justify-center rounded-full text-sm font-black cursor-pointer"
        >
          ✕
        </button>

        {/* Subcategory Pill Bar + Compact Search */}
        <div className="mt-3 mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[#d4ae6a] pb-2">
          <div className="flex flex-wrap items-center gap-1">
            {subTabs.length > 0 ? (
              subTabs.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  data-testid={`shop-subtab-${sub.id}`}
                  onClick={() => {
                    setSubFilter(sub.id);
                    setPage(0);
                  }}
                  className={`rounded-md px-2.5 py-0.5 text-[11px] font-black cursor-pointer transition ${
                    subFilter === sub.id
                      ? "bg-white text-[#3a1f07] border border-[#b47b19] shadow-sm"
                      : "text-[#6b3c11] hover:bg-[#fff8e0]"
                  }`}
                >
                  {es ? sub.labelEs : sub.labelEn}
                </button>
              ))
            ) : (
              <span className="text-[11px] font-black text-[#6b3c11]">
                {adminMode
                  ? es ? `👑 Catálogo Admin (${filtered.length} ítems)` : `👑 Admin Catalog (${filtered.length} items)`
                  : es ? `Nivel ${playerLevel} · ${filtered.length} ítems` : `Level ${playerLevel} · ${filtered.length} items`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
              placeholder={es ? "Buscar..." : "Search..."}
              className="w-40 rounded-md border border-[#c7a265] bg-white px-2.5 py-1 text-xs font-semibold text-[#3a1f07] placeholder:text-[#9a713c] focus:border-amber-600 focus:outline-none"
            />
            <span className="text-[11px] font-black text-[#6b3c11]">
              {safePage + 1}/{totalPages}
            </span>
          </div>
        </div>

        {/* Classic 4x2 Card Grid with Left/Right Yellow Pagination Arrows (`image_3.png`) */}
        <div className="relative flex items-center gap-2">
          <button
            type="button"
            disabled={safePage <= 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            aria-label={es ? "Página anterior" : "Previous page"}
            className="flex h-16 w-6 shrink-0 items-center justify-center rounded-md border border-[#b47b19] bg-gradient-to-b from-[#fef08a] to-[#eab308] text-sm font-black text-[#5c2c06] shadow cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
          >
            ◀
          </button>

          <div className="grid flex-1 grid-cols-2 sm:grid-cols-4 gap-2.5 min-h-[350px]">
            {pageItems.map((it) => {
              const isLocked = !adminMode && it.minLevel > playerLevel && !unlockedEarlySet.has(it.id);
              const earlyCash = isLocked ? computeEarlyUnlockCashCost(it.minLevel) : 0;
              const canAffordEarly = resources.cash >= earlyCash;
              const isNew = Boolean(it.newItem);
              const pricing = computeShopItemPricing(it, {
                activeMap,
                itemsById,
                globals,
                resources,
                adminMode,
                isLocked,
                ...mapContext
              });
              const normalBlockTitle = !pricing.canBuyNormal
                ? pricing.limitBlockReason
                  ? formatLimitBlockMessage(pricing.limitBlockReason, it.unitsLimit, es)
                  : es
                    ? "Recursos o comida insuficientes"
                    : "Insufficient resources or food"
                : undefined;
              const cashBlockTitle = !pricing.canBuyWithCash
                ? pricing.limitBlockReason
                  ? formatLimitBlockMessage(pricing.limitBlockReason, it.unitsLimit, es)
                  : es
                    ? "Cash insuficiente"
                    : "Insufficient cash"
                : undefined;

              return (
                <div
                  key={it.id}
                  data-testid={isLocked ? `shop-item-locked-${it.id}` : `shop-item-${it.id}`}
                  onMouseEnter={() => setHoveredItem(it)}
                  onMouseLeave={() => setHoveredItem((cur) => (cur?.id === it.id ? null : cur))}
                  className={`se-parchment-card relative flex flex-col justify-between rounded-xl p-2 transition ${
                    isLocked ? "opacity-90" : ""
                  }`}
                >
                  {/* Item Name Header */}
                  <div className="truncate text-center text-[11px] font-black text-[#3a1f07]" title={it.name}>
                    {it.name}
                  </div>

                  {/* Crisp White Thumbnail Stage */}
                  <div className="relative my-1 flex h-[86px] w-full items-center justify-center rounded-lg bg-white/90 border border-[#ede0c4]">
                    {isNew && !isLocked && (
                      <span className="absolute left-1 top-1 rounded bg-red-600 px-1 py-0.5 text-[8px] font-black uppercase text-white shadow">
                        NEW
                      </span>
                    )}
                    {it.minLevel > 1 && (
                      <span
                        className={`absolute right-1 top-1 rounded px-1 py-0.5 text-[8px] font-black shadow ${
                          isLocked ? "bg-red-700 text-white" : "bg-emerald-700 text-white"
                        }`}
                      >
                        Nv.{it.minLevel}
                      </span>
                    )}
                    <ItemThumb
                      imgName={it.imgName}
                      alt={it.name}
                      itemType={it.type}
                      className={`h-[74px] w-[74px] object-contain ${isLocked ? "grayscale opacity-65" : ""}`}
                    />
                  </div>

                  {/* EXP + COST Footer matching `image_3.png` */}
                  <div className="space-y-0.5 text-[10px]">
                    <div className="flex items-center justify-between text-[#6b3c11] font-bold">
                      <span>{es ? "EXP. GANADA:" : "XP EARNED:"}</span>
                      <span className="font-black text-[#3a1f07]">{it.xp} exp</span>
                    </div>

                    {isLocked ? (
                      <button
                        type="button"
                        data-testid={`btn-unlock-early-${it.id}`}
                        disabled={!canAffordEarly}
                        onClick={() => props.onUnlockEarly(it, earlyCash)}
                        className={`mt-1 flex w-full items-center justify-center gap-1 rounded-md py-1 text-[10px] font-black ${
                          canAffordEarly
                            ? "sp-btn-green cursor-pointer"
                            : "bg-stone-300 text-stone-600 cursor-not-allowed"
                        }`}
                      >
                        <span>🔒 Nv.{it.minLevel} ·</span>
                        <ResourceIcon type="c" size={12} />
                        <span>{earlyCash}</span>
                      </button>
                    ) : (
                      <div className="space-y-1 pt-0.5">
                        <button
                          type="button"
                          data-testid={`btn-buy-${it.id}`}
                          disabled={!pricing.canBuyNormal}
                          title={normalBlockTitle}
                          onClick={() => {
                            props.onSelectPlace(it, false);
                            setActiveModal(null);
                          }}
                          className={`flex w-full items-center justify-between rounded-md border px-2 py-0.5 text-[10px] font-black ${
                            pricing.canBuyNormal
                              ? "border-[#d49b2a] bg-gradient-to-b from-[#fff5cc] to-[#f8d76e] text-[#3a1f07] hover:brightness-105 cursor-pointer shadow-sm"
                              : "border-stone-300 bg-stone-200 text-stone-500 cursor-not-allowed"
                          }`}
                        >
                          <span>{es ? "COSTE:" : "COST:"}</span>
                          <span className="flex items-center gap-1">
                            {pricing.hasDiscount && (
                              <span className="text-[9px] line-through opacity-60">
                                {it.cost.toLocaleString()}
                              </span>
                            )}
                            <span className={pricing.hasDiscount && pricing.canBuyNormal ? "text-emerald-800" : ""}>
                              {pricing.effectiveCost.toLocaleString()}
                            </span>
                            <ResourceIcon type={it.costType || "g"} size={14} />
                            {pricing.foodCost > 0 && (
                              <>
                                <span className="ml-0.5">+{pricing.foodCost.toLocaleString()}</span>
                                <ResourceIcon type="f" size={12} />
                              </>
                            )}
                          </span>
                        </button>

                        {pricing.supportsBuyCash && (
                          <button
                            type="button"
                            data-testid={`btn-buy-cash-${it.id}`}
                            disabled={!pricing.canBuyWithCash}
                            title={cashBlockTitle}
                            onClick={() => {
                              props.onSelectPlace(it, true);
                              setActiveModal(null);
                            }}
                            className={`flex w-full items-center justify-center gap-1 rounded-md py-0.5 text-[10px] font-black ${
                              pricing.canBuyWithCash
                                ? "sp-btn-green cursor-pointer"
                                : "bg-stone-300 text-stone-600 cursor-not-allowed"
                            }`}
                          >
                            <span>{es ? "CON CASH:" : "BUY CASH:"}</span>
                            <span>{pricing.cashCost.toLocaleString()}</span>
                            <ResourceIcon type="c" size={12} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            disabled={safePage >= totalPages - 1}
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            aria-label={es ? "Página siguiente" : "Next page"}
            className="flex h-16 w-6 shrink-0 items-center justify-center rounded-md border border-[#b47b19] bg-gradient-to-b from-[#fef08a] to-[#eab308] text-sm font-black text-[#5c2c06] shadow cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
          >
            ▶
          </button>
        </div>

        {/* Classic Crisp White Speech-Bubble Hover Tooltip (`image_3.png`) */}
        {hoveredItem && (
          <div className="se-speech-tooltip pointer-events-none absolute -top-4 right-4 z-30 w-56 rounded-xl px-3 py-2 text-[11px] leading-snug">
            <div className="font-black text-[#3a1f07]">{hoveredItem.name}</div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] font-bold text-[#5c300a]">
              <span>❤️ HP: {hoveredItem.life}</span>
              {hoveredItem.attack > 0 && <span>⚔️ ATK: {hoveredItem.attack}</span>}
              {hoveredItem.population > 0 && <span>👥 +{hoveredItem.population}</span>}
              {hoveredItem.collect > 0 && (
                <span>
                  💰 +{hoveredItem.collect} ({hoveredItem.collectType || "g"})
                </span>
              )}
              {hoveredPricing && hoveredPricing.foodCost > 0 && (
                <span>🍖 {hoveredPricing.foodCost.toLocaleString()}</span>
              )}
              {hoveredPricing && hoveredPricing.hasDiscount && (
                <span className="text-emerald-700">
                  🏷️ -10% ({hoveredPricing.effectiveCost.toLocaleString()})
                </span>
              )}
              {hoveredPricing && hoveredPricing.supportsBuyCash && (
                <span>💵 {hoveredPricing.cashCost.toLocaleString()} Cash</span>
              )}
              <span>📐 {hoveredItem.width}×{hoveredItem.height}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

