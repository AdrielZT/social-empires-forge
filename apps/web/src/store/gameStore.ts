import { create } from "zustand";
import type { CostType, GameItem, GoalDef, LevelDef, Locale, MagicSpellDef, MapState, SaveFile, TerrainSkin } from "@sef/shared-types";
import type { RendererMetrics } from "@sef/engine-render";
import { loadAudioPreferences, type MusicTrackId } from "@sef/engine-audio";
import {
  computeMapPopulation,
  getActiveMap as getActiveMapFromSim,
  resolveActiveMapIndex,
  type StanceMode,
  type UnitBehaviorProfile
} from "@sef/engine-sim";
import { gameApi, type ExpansionPriceEntry, type ShopCategoriesMap } from "../api/gameApi.js";

export type PlayMode = "village" | "quest" | "survival" | "pvp" | "visit";

export type CursorTool = "normal" | "bulldoze" | "box_select";

export type ActiveModal = null | "shop" | "worldMap" | "systems" | "collections";

export interface SpecialInteriorTarget {
  itemId: number;
  subcatFunctional: number;
  tx: number;
  ty: number;
  name: string;
}

export interface LevelUpNotice {
  level: number;
  rankName: string;
  rewardType: CostType;
  rewardAmount: number;
  manaBonus: number;
}

export interface NestModalTarget {
  kind: "dragon" | "monster";
  tx: number;
  ty: number;
}

export interface CollectPickerTarget {
  uid: number;
  itemId: number;
  tx: number;
  ty: number;
  name: string;
  collectType: string;
  baseCollect: number;
  workerCount: number;
}

export interface VisitingNeighborState {
  id: string;
  name: string;
  level: number;
  mapKey: string;
  isKing: boolean;
  assistsRemaining: number;
}

export interface MapListEntry {
  key: string;
  category: string;
  label: string;
}

export interface SavedEmpireSummary {
  pid: string;
  name: string;
  level: number;
  coins: number;
  cash: number;
  updatedAt: number;
}

export interface SelectedEntitySummary {
  uid: number;
  itemId: number;
  imgName: string;
  name: string;
  type: "b" | "u";
  team: "player" | "enemy" | "neutral";
  tx: number;
  ty: number;
  hp: number;
  maxHp: number;
  attack: number;
  defense: number;
  attackRange: number;
  velocity: number;
  orientation: number;
  animState: number;
  stance: StanceMode;
  subcatFunctional: number;
  limitGauge: number;
  limitMax: number;
  specialCooldownSecs: number[];
  collectReady: boolean;
  collectAmount: number;
  collectType: string;
  unitCapacity: number;
  garrison: number[];
  productionCp: number;
  productionElapsedSec: number;
  productionDurationSec: number;
  statusBadge: "collect" | "zzz" | "ready_nest" | null;
  queue: number[];
  behavior?: UnitBehaviorProfile;
}

export interface VillageResources {
  coins: number;
  wood: number;
  stone: number;
  food: number;
  cash: number;
  mana: number;
  level: number;
  xp: number;
  population: number;
  maxPopulation: number;
}

export interface BattleStatus {
  mode: PlayMode;
  title: string;
  questId?: string;
  survivalMapId?: number;
  wave: number;
  enemiesRemaining: number;
  playerUnitsAlive: number;
  lootGold: number;
  lootXp: number;
  finished: null | "victory" | "defeat";
}

const ADMIN_MODE_LS_KEY = "sef_admin_mode_v1";

function readInitialAdminMode(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(ADMIN_MODE_LS_KEY) === "1";
  } catch {
    return false;
  }
}

const initialAudioPrefs = loadAudioPreferences();

interface GameStoreState {
  locale: Locale;
  loading: boolean;
  error: string | null;
  toast: string | null;

  // Compiled 1.4.07 catalogs
  items: GameItem[];
  itemsById: Map<number, GameItem>;
  magics: MagicSpellDef[];
  goals: GoalDef[];
  levels: LevelDef[];
  expansionPrices: ExpansionPriceEntry[];
  globals: Record<string, unknown>;
  behaviorsById: Map<number, UnitBehaviorProfile>;
  collections: Record<string, unknown>;
  categories: ShopCategoriesMap;
  localizationEn: Record<string, string>;
  localizationEs: Record<string, string>;
  availableMaps: MapListEntry[];
  savedEmpires: SavedEmpireSummary[];

  // Active persistent empire & mode
  activeSave: SaveFile | null;
  activeMapIndex: number;
  playMode: PlayMode;
  adminMode: boolean;
  cursorTool: CursorTool;
  activeBiome: TerrainSkin;
  activeMusic: MusicTrackId;
  musicEnabled: boolean;
  sfxEnabled: boolean;
  showGrid: boolean;
  activeModal: ActiveModal;
  systemsTab: "goals" | "market" | "storage" | "graveyard" | "specials";
  levelUpQueue: LevelUpNotice[];
  activeNestModal: NestModalTarget | null;
  collectPickerTarget: CollectPickerTarget | null;
  specialInteriorTarget: SpecialInteriorTarget | null;
  expandModalExpId: number | null;
  visitingNeighbor: VisitingNeighborState | null;

  // Interactive tools & QoL control groups (1..9)
  placingItemId: number | null;
  placingItemPayWithCash: boolean;
  placingStoredItemId: number | null;
  movingEntityUid: number | null;
  castingMagicId: number | null;
  selectedUids: number[];
  selectedSummary: SelectedEntitySummary | null;
  controlGroups: Record<number, number[]>;
  hoveredTile: { tx: number; ty: number } | null;

  // Live HUD state
  resources: VillageResources;
  expansions: number[];
  battleStatus: BattleStatus | null;
  metrics: RendererMetrics;

  setLocale: (locale: Locale) => void;
  setToast: (msg: string | null) => void;
  setActiveModal: (modal: ActiveModal) => void;
  setSystemsTab: (tab: GameStoreState["systemsTab"]) => void;
  setAdminMode: (enabled: boolean) => void;
  setCursorTool: (tool: CursorTool) => void;
  enqueueLevelUps: (notices: LevelUpNotice[]) => void;
  dismissLevelUp: () => void;
  setActiveNestModal: (target: NestModalTarget | null) => void;
  setCollectPickerTarget: (target: CollectPickerTarget | null) => void;
  setSpecialInteriorTarget: (target: SpecialInteriorTarget | null) => void;
  setExpandModalExpId: (expId: number | null) => void;
  setVisitingNeighbor: (neighbor: VisitingNeighborState | null) => void;
  setPlacingItemId: (id: number | null, payWithCash?: boolean) => void;
  setPlacingStoredItemId: (id: number | null) => void;
  setMovingEntityUid: (uid: number | null) => void;
  setCastingMagicId: (id: number | null) => void;
  setActiveBiome: (biome: TerrainSkin) => void;
  setActiveMusic: (track: MusicTrackId) => void;
  setMusicEnabled: (enabled: boolean) => void;
  setSfxEnabled: (enabled: boolean) => void;
  setShowGrid: (show: boolean) => void;
  setControlGroups: (groups: Record<number, number[]>) => void;
  setHoveredTile: (tile: { tx: number; ty: number } | null) => void;
  setMetrics: (metrics: RendererMetrics) => void;
  setSelection: (uids: number[], summary: SelectedEntitySummary | null) => void;
  setBattleStatus: (status: BattleStatus | null) => void;
  setActiveSave: (save: SaveFile, activeMapIndex?: number) => void;
  setActiveMapIndex: (activeMapIndex: number) => void;
  setPlayMode: (mode: PlayMode) => void;
  refreshSavedEmpires: () => Promise<void>;
  bootstrapCatalogs: () => Promise<SaveFile | null>;
}

const SKIN_INDEX_TO_BIOME: TerrainSkin[] = [
  "terreno",
  "terrenodesierto",
  "terrenohielo",
  "terrenomar2",
  "terrenomineral",
  "terrenonubes",
  "terrenoselva",
  "islandbigboss3"
];

export function getActiveMap(
  save: SaveFile | null | undefined,
  activeMapIndex?: number
): MapState | undefined {
  if (!save) return undefined;
  return getActiveMapFromSim(save, activeMapIndex);
}

export function computeResourcesFromSave(
  save: SaveFile,
  itemsById: ReadonlyMap<number, GameItem>,
  activeMapIndex?: number
): { resources: VillageResources; expansions: number[]; biome: TerrainSkin } {
  const activeMap = getActiveMap(save, activeMapIndex);
  if (!activeMap) {
    return {
      resources: { coins: 0, wood: 0, stone: 0, food: 0, cash: 0, mana: 0, level: 1, xp: 0, population: 0, maxPopulation: 10 },
      expansions: [13],
      biome: "terreno"
    };
  }
  const { used: popUsed, max: popMax } = computeMapPopulation(activeMap, itemsById);
  return {
    resources: {
      coins: activeMap.coins,
      wood: activeMap.wood,
      stone: activeMap.stone,
      food: activeMap.food,
      cash: save.playerInfo.cash ?? 0,
      mana: Number(save.privateState.mana ?? 25),
      level: activeMap.level,
      xp: activeMap.xp,
      population: popUsed,
      maxPopulation: popMax
    },
    expansions: activeMap.expansions.length > 0 ? activeMap.expansions : [13],
    biome: SKIN_INDEX_TO_BIOME[activeMap.skin] ?? "terreno"
  };
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  locale: "es",
  loading: true,
  error: null,
  toast: null,

  items: [],
  itemsById: new Map(),
  magics: [],
  goals: [],
  levels: [],
  expansionPrices: [],
  globals: {},
  behaviorsById: new Map(),
  collections: {},
  categories: {},
  localizationEn: {},
  localizationEs: {},
  availableMaps: [],
  savedEmpires: [],

  activeSave: null,
  activeMapIndex: 0,
  playMode: "village",
  adminMode: readInitialAdminMode(),
  cursorTool: "normal",
  activeBiome: "terreno",
  activeMusic: "village",
  musicEnabled: initialAudioPrefs.musicEnabled,
  sfxEnabled: initialAudioPrefs.sfxEnabled,
  showGrid: false,
  activeModal: null,
  systemsTab: "goals",
  levelUpQueue: [],
  activeNestModal: null,
  collectPickerTarget: null,
  specialInteriorTarget: null,
  expandModalExpId: null,
  visitingNeighbor: null,

  placingItemId: null,
  placingItemPayWithCash: false,
  placingStoredItemId: null,
  movingEntityUid: null,
  castingMagicId: null,
  selectedUids: [],
  selectedSummary: null,
  controlGroups: {},
  hoveredTile: null,

  resources: { coins: 0, wood: 0, stone: 0, food: 0, cash: 0, mana: 25, level: 1, xp: 0, population: 0, maxPopulation: 10 },
  expansions: [13],
  battleStatus: null,
  metrics: {
    fps: 0,
    frameTimeMs: 0,
    p95FrameMs: 0,
    cpuTimeMs: 0,
    visibleEntities: 0,
    totalEntities: 0,
    loadedAtlases: 0,
    rendererType: "initializing"
  },

  setLocale: (locale) => set({ locale }),
  setToast: (toast) => set({ toast }),
  setActiveModal: (activeModal) => set({ activeModal }),
  setSystemsTab: (systemsTab) => set({ systemsTab }),
  setAdminMode: (adminMode) => {
    try {
      localStorage.setItem(ADMIN_MODE_LS_KEY, adminMode ? "1" : "0");
    } catch {
      // ignore storage quota errors
    }
    set({ adminMode });
  },
  setCursorTool: (cursorTool) =>
    set({
      cursorTool,
      placingItemId: null,
      placingItemPayWithCash: false,
      placingStoredItemId: null,
      movingEntityUid: null,
      castingMagicId: null
    }),
  enqueueLevelUps: (notices) =>
    set((s) => ({
      levelUpQueue: [...s.levelUpQueue, ...notices]
    })),
  dismissLevelUp: () =>
    set((s) => ({
      levelUpQueue: s.levelUpQueue.slice(1)
    })),
  setActiveNestModal: (activeNestModal) => set({ activeNestModal }),
  setCollectPickerTarget: (collectPickerTarget) => set({ collectPickerTarget }),
  setSpecialInteriorTarget: (specialInteriorTarget) => set({ specialInteriorTarget }),
  setExpandModalExpId: (expandModalExpId) => set({ expandModalExpId }),
  setVisitingNeighbor: (visitingNeighbor) => set({ visitingNeighbor }),
  setPlacingItemId: (placingItemId, payWithCash = false) =>
    set({
      placingItemId,
      placingItemPayWithCash: placingItemId !== null ? Boolean(payWithCash) : false,
      placingStoredItemId: null,
      castingMagicId: null,
      movingEntityUid: null,
      cursorTool: placingItemId !== null ? "normal" : get().cursorTool
    }),
  setPlacingStoredItemId: (placingStoredItemId) =>
    set({
      placingStoredItemId,
      placingItemId: null,
      placingItemPayWithCash: false,
      castingMagicId: null,
      movingEntityUid: null,
      cursorTool: placingStoredItemId !== null ? "normal" : get().cursorTool
    }),
  setMovingEntityUid: (movingEntityUid) =>
    set({
      movingEntityUid,
      placingItemId: null,
      placingItemPayWithCash: false,
      placingStoredItemId: null,
      castingMagicId: null,
      cursorTool: movingEntityUid !== null ? "normal" : get().cursorTool
    }),
  setCastingMagicId: (castingMagicId) =>
    set({
      castingMagicId,
      placingItemId: null,
      placingItemPayWithCash: false,
      placingStoredItemId: null,
      movingEntityUid: null,
      cursorTool: castingMagicId !== null ? "normal" : get().cursorTool
    }),
  setActiveBiome: (activeBiome) => set({ activeBiome }),
  setActiveMusic: (activeMusic) => set({ activeMusic }),
  setMusicEnabled: (musicEnabled) => set({ musicEnabled }),
  setSfxEnabled: (sfxEnabled) => set({ sfxEnabled }),
  setShowGrid: (showGrid) => set({ showGrid }),
  setControlGroups: (controlGroups) => set({ controlGroups }),
  setHoveredTile: (hoveredTile) => set({ hoveredTile }),
  setMetrics: (metrics) => set({ metrics }),
  setSelection: (selectedUids, selectedSummary) => set({ selectedUids, selectedSummary }),
  setBattleStatus: (battleStatus) => set({ battleStatus }),
  setPlayMode: (playMode) => set({ playMode }),

  setActiveSave: (save, activeMapIndex) => {
    const prevSave = get().activeSave;
    let candidateIdx: number | undefined;
    if (activeMapIndex !== undefined) {
      candidateIdx = activeMapIndex;
    } else if (prevSave && prevSave.playerInfo.pid === save.playerInfo.pid) {
      const prevDefault = Number(prevSave.playerInfo?.default_map ?? 0);
      const nextDefault = Number(save.playerInfo?.default_map ?? 0);
      candidateIdx = nextDefault !== prevDefault ? undefined : get().activeMapIndex;
    } else {
      candidateIdx = undefined;
    }
    const resolved = resolveActiveMapIndex(save, candidateIdx);
    const safeIdx = resolved >= 0 ? resolved : 0;
    const computed = computeResourcesFromSave(save, get().itemsById, safeIdx);
    set({
      activeSave: save,
      activeMapIndex: safeIdx,
      resources: computed.resources,
      expansions: computed.expansions,
      activeBiome: computed.biome
    });
  },

  setActiveMapIndex: (activeMapIndex) => {
    const save = get().activeSave;
    if (!save) {
      set({
        activeMapIndex: Number.isInteger(activeMapIndex) && activeMapIndex >= 0 ? activeMapIndex : 0
      });
      return;
    }
    const resolved = resolveActiveMapIndex(save, activeMapIndex);
    const safeIdx = resolved >= 0 ? resolved : 0;
    const computed = computeResourcesFromSave(save, get().itemsById, safeIdx);
    set({
      activeMapIndex: safeIdx,
      resources: computed.resources,
      expansions: computed.expansions,
      activeBiome: computed.biome
    });
  },

  refreshSavedEmpires: async () => {
    const players = await gameApi.listSaves();
    set({ savedEmpires: players });
  },

  bootstrapCatalogs: async () => {
    set({ loading: true, error: null });
    try {
      const bundle = await gameApi.fetchCatalogBundle();
      const itemsById = new Map<number, GameItem>();
      for (const it of bundle.items) itemsById.set(it.id, it);

      const behaviorsById = new Map<number, UnitBehaviorProfile>();
      for (const [k, v] of Object.entries(bundle.behaviors)) behaviorsById.set(Number(k), v);

      set({
        items: bundle.items,
        itemsById,
        magics: bundle.magics,
        goals: bundle.goals,
        levels: bundle.levels,
        expansionPrices: bundle.expansionPrices,
        globals: bundle.globals,
        behaviorsById,
        availableMaps: bundle.maps,
        collections: bundle.collections,
        categories: bundle.categories,
        localizationEn: bundle.localizationEn,
        localizationEs: bundle.localizationEs,
        savedEmpires: bundle.saves
      });

      // Load most recent saved empire or auto-create classic empire on first launch
      let activeSave: SaveFile | null = null;
      if (bundle.saves.length > 0) {
        activeSave = await gameApi.loadSave(bundle.saves[0]!.pid);
      }
      if (!activeSave) {
        activeSave = await gameApi.createSave("Imperio Clásico");
        if (activeSave) {
          await get().refreshSavedEmpires();
        }
      }

      if (activeSave) {
        // Ensure starting player has mana to try magic spells right away if unset
        if (activeSave.privateState.mana === undefined) {
          activeSave.privateState.mana = 30;
        }
        get().setActiveSave(activeSave);
      }

      set({ loading: false });
      return activeSave;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err), loading: false });
      return null;
    }
  }
}));
