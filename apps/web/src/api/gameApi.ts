import {
  CommandBatchRequestSchema,
  migrateSaveFile,
  safeMigrateSaveFile,
  type CommandBatchResponse,
  type CommandPayload,
  type GameItem,
  type GoalDef,
  type LevelDef,
  type MagicSpellDef,
  type SaveFile
} from "@sef/shared-types";
import {
  applyCommand,
  getActiveMap,
  resolveActiveMapIndex,
  type CommandExecutionContext,
  type CommandSideEvent,
  type UnitBehaviorProfile
} from "@sef/engine-sim";
import { IS_STATIC_MODE, dataUrl, loadThumbsIndex } from "./paths.js";

export interface ApiMapListEntry {
  key: string;
  category: string;
  label: string;
  file?: string;
}

export interface ApiSavedEmpireSummary {
  pid: string;
  name: string;
  level: number;
  coins: number;
  cash: number;
  updatedAt: number;
}

export interface ApiRankingEntry {
  pid: string;
  name: string;
  level: number;
  wins: number;
  losses: number;
}

export interface ExpansionPriceEntry {
  coins?: number | string;
  cash?: number | string;
  neighbors?: number | string;
  level?: number | string;
}

export interface ShopSubcategoryDef {
  id: number;
  name: string;
  parent: number;
}

export interface ShopCategoryDef {
  id?: number;
  name?: string;
  sub: ShopSubcategoryDef[];
}

export type ShopCategoriesMap = Record<string, ShopCategoryDef>;

export interface CatalogBundle {
  items: GameItem[];
  magics: MagicSpellDef[];
  goals: GoalDef[];
  levels: LevelDef[];
  expansionPrices: ExpansionPriceEntry[];
  globals: Record<string, unknown>;
  behaviors: Record<string, UnitBehaviorProfile>;
  maps: ApiMapListEntry[];
  collections: Record<string, unknown>;
  categories: ShopCategoriesMap;
  localizationEn: Record<string, string>;
  localizationEs: Record<string, string>;
  saves: ApiSavedEmpireSummary[];
}

export interface ExecuteCommandsResult extends CommandBatchResponse {
  save?: SaveFile;
  events: CommandSideEvent[];
}

export interface CreateGameApiOptions {
  staticMode?: boolean;
  indexedDB?: IDBFactory | null;
  localStorage?: Storage | null;
  fetchImpl?: typeof fetch;
}

interface StoredEmpireRecord {
  pid: string;
  name: string;
  level: number;
  coins: number;
  cash: number;
  updatedAt: number;
  save: SaveFile;
}

interface StoredPacketRecord {
  key: string;
  response: CommandBatchResponse;
  createdAt: number;
}

const IDB_NAME = "social-empires-forge";
const IDB_VERSION = 2;
const STORE_EMPIRES = "empires";
const STORE_PACKETS = "packets";
const STORE_BACKUPS = "empires_backup";
const LS_FALLBACK_KEY = "sef_empires_v1";
const LS_BACKUP_KEY = "sef_empires_backup_v1";

function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteCount; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function toRecord(save: SaveFile, activeMapIndex?: number): StoredEmpireRecord {
  const activeMap = getActiveMap(save, activeMapIndex);
  return {
    pid: String(save.playerInfo.pid),
    name: save.playerInfo.name,
    level: activeMap?.level ?? 1,
    coins: activeMap?.coins ?? 0,
    cash: save.playerInfo.cash ?? 0,
    updatedAt: Math.floor(Date.now() / 1000),
    save
  };
}

function toSummary(rec: StoredEmpireRecord): ApiSavedEmpireSummary {
  return {
    pid: rec.pid,
    name: rec.name,
    level: rec.level,
    coins: rec.coins,
    cash: rec.cash,
    updatedAt: rec.updatedAt
  };
}

export function createGameApi(options?: CreateGameApiOptions) {
  const staticMode = options?.staticMode ?? IS_STATIC_MODE;
  const idbFactory =
    options?.indexedDB !== undefined ? options.indexedDB : typeof indexedDB !== "undefined" ? indexedDB : null;
  const storage =
    options?.localStorage !== undefined
      ? options.localStorage
      : typeof localStorage !== "undefined"
        ? localStorage
        : null;
  const fetchFn = options?.fetchImpl ?? fetch;

  // Cached static tables for in-browser deterministic command execution
  let cachedItemsById: Map<number, GameItem> = new Map();
  let cachedMagicsById: Map<number, MagicSpellDef> = new Map();
  let cachedGoalsById: Map<number, GoalDef> = new Map();
  let cachedLevels: LevelDef[] = [];
  let cachedExpansionPrices: { coins?: number | string; cash?: number | string; level?: number | string }[] = [];
  let cachedGlobals: Record<string, unknown> = {};
  let cachedInitialTemplate: SaveFile | null = null;
  let cachedMapsByKey: Map<string, ApiMapListEntry> = new Map();

  let dbPromise: Promise<IDBDatabase | null> | null = null;
  const memoryPackets = new Map<string, CommandBatchResponse>();
  const pidWriteQueues = new Map<string, Promise<unknown>>();

  function enqueueByPid<T>(pid: string, task: () => Promise<T>): Promise<T> {
    const prev = pidWriteQueues.get(pid) ?? Promise.resolve();
    const next = prev.then(task, task);
    const settled = next.then(
      () => {
        if (pidWriteQueues.get(pid) === settled) pidWriteQueues.delete(pid);
      },
      () => {
        if (pidWriteQueues.get(pid) === settled) pidWriteQueues.delete(pid);
      }
    );
    pidWriteQueues.set(pid, settled);
    return next;
  }

  function openDb(): Promise<IDBDatabase | null> {
    if (dbPromise) return dbPromise;
    if (!idbFactory) {
      dbPromise = Promise.resolve(null);
      return dbPromise;
    }
    dbPromise = new Promise((resolve) => {
      try {
        const req = idbFactory.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_EMPIRES)) {
            db.createObjectStore(STORE_EMPIRES, { keyPath: "pid" });
          }
          if (!db.objectStoreNames.contains(STORE_PACKETS)) {
            db.createObjectStore(STORE_PACKETS, { keyPath: "key" });
          }
          if (!db.objectStoreNames.contains(STORE_BACKUPS)) {
            db.createObjectStore(STORE_BACKUPS, { keyPath: "pid" });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            db.close();
            dbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return dbPromise;
  }

  function lsReadRecords(key: string): Record<string, StoredEmpireRecord> {
    if (!storage) return {};
    try {
      const raw = storage.getItem(key);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return {};
      }
      return parsed as Record<string, StoredEmpireRecord>;
    } catch {
      return {};
    }
  }

  function lsWriteRecords(key: string, records: Record<string, StoredEmpireRecord>): void {
    if (!storage) return;
    try {
      storage.setItem(key, JSON.stringify(records));
    } catch {
      // Ignore storage quota errors in restricted browsing modes
    }
  }

  async function idbPutPrimaryOnly(save: SaveFile, activeMapIndex?: number): Promise<void> {
    const validated = migrateSaveFile(save);
    const rec = toRecord(validated, activeMapIndex);
    const db = await openDb();
    if (!db) {
      const all = lsReadRecords(LS_FALLBACK_KEY);
      all[rec.pid] = rec;
      lsWriteRecords(LS_FALLBACK_KEY, all);
      return;
    }
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_EMPIRES, "readwrite");
        tx.objectStore(STORE_EMPIRES).put(rec);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IndexedDB primary write failed"));
        tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
      } catch (err) {
        reject(err);
      }
    });
  }

  async function idbGetRecordFromStore(
    db: IDBDatabase,
    storeName: string,
    pid: string
  ): Promise<StoredEmpireRecord | undefined> {
    if (!db.objectStoreNames.contains(storeName)) return undefined;
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        reject(err);
      };
      try {
        const tx = db.transaction(storeName, "readonly");
        const req = tx.objectStore(storeName).get(pid);
        req.onsuccess = () => {
          if (settled) return;
          settled = true;
          resolve(req.result as StoredEmpireRecord | undefined);
        };
        req.onerror = () => fail(req.error ?? new Error(`IndexedDB read failed (${storeName})`));
        tx.onerror = () => fail(tx.error ?? new Error(`IndexedDB read failed (${storeName})`));
        tx.onabort = () => fail(tx.error ?? new Error(`IndexedDB transaction aborted (${storeName})`));
      } catch (err) {
        fail(err);
      }
    });
  }

  async function idbGetAllFromStore(db: IDBDatabase, storeName: string): Promise<StoredEmpireRecord[]> {
    if (!db.objectStoreNames.contains(storeName)) return [];
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        reject(err);
      };
      try {
        const tx = db.transaction(storeName, "readonly");
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => {
          if (settled) return;
          settled = true;
          resolve(Array.isArray(req.result) ? (req.result as StoredEmpireRecord[]) : []);
        };
        req.onerror = () => fail(req.error ?? new Error(`IndexedDB getAll failed (${storeName})`));
        tx.onerror = () => fail(tx.error ?? new Error(`IndexedDB getAll failed (${storeName})`));
        tx.onabort = () => fail(tx.error ?? new Error(`IndexedDB transaction aborted (${storeName})`));
      } catch (err) {
        fail(err);
      }
    });
  }

  async function idbGetAllEmpires(): Promise<StoredEmpireRecord[]> {
    const db = await openDb();
    let primaryList: StoredEmpireRecord[];
    let backupList: StoredEmpireRecord[];

    if (!db) {
      primaryList = Object.values(lsReadRecords(LS_FALLBACK_KEY));
      backupList = Object.values(lsReadRecords(LS_BACKUP_KEY));
    } else {
      primaryList = await idbGetAllFromStore(db, STORE_EMPIRES);
      backupList = await idbGetAllFromStore(db, STORE_BACKUPS);
    }

    const primaryByPid = new Map<string, StoredEmpireRecord>();
    for (const rec of primaryList) {
      if (rec && typeof rec.pid === "string") {
        primaryByPid.set(rec.pid, rec);
      }
    }

    const backupByPid = new Map<string, StoredEmpireRecord>();
    for (const rec of backupList) {
      if (rec && typeof rec.pid === "string") {
        backupByPid.set(rec.pid, rec);
      }
    }

    const allPids = new Set<string>([...primaryByPid.keys(), ...backupByPid.keys()]);
    const validRecords: StoredEmpireRecord[] = [];

    for (const pid of allPids) {
      const primaryRec = primaryByPid.get(pid);
      const primaryParsed = primaryRec ? safeMigrateSaveFile(primaryRec.save) : null;
      if (primaryRec && primaryParsed?.success) {
        validRecords.push({
          ...primaryRec,
          save: primaryParsed.data
        });
        continue;
      }

      const backupRec = backupByPid.get(pid);
      const backupParsed = backupRec ? safeMigrateSaveFile(backupRec.save) : null;
      if (backupRec && backupParsed?.success) {
        try {
          await idbPutPrimaryOnly(backupParsed.data);
        } catch {
          // Best-effort self-healing of primary store
        }
        validRecords.push({
          ...backupRec,
          save: backupParsed.data
        });
      }
    }

    return validRecords.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async function idbGetEmpire(pid: string): Promise<SaveFile | null> {
    const db = await openDb();
    let primaryRec: StoredEmpireRecord | undefined;
    let backupRec: StoredEmpireRecord | undefined;

    if (!db) {
      primaryRec = lsReadRecords(LS_FALLBACK_KEY)[pid];
      const primaryParsed = primaryRec ? safeMigrateSaveFile(primaryRec.save) : null;
      if (primaryParsed?.success) {
        return primaryParsed.data;
      }
      backupRec = lsReadRecords(LS_BACKUP_KEY)[pid];
    } else {
      primaryRec = await idbGetRecordFromStore(db, STORE_EMPIRES, pid);
      const primaryParsed = primaryRec ? safeMigrateSaveFile(primaryRec.save) : null;
      if (primaryParsed?.success) {
        return primaryParsed.data;
      }
      backupRec = await idbGetRecordFromStore(db, STORE_BACKUPS, pid);
    }

    const backupParsed = backupRec ? safeMigrateSaveFile(backupRec.save) : null;
    if (backupParsed?.success) {
      try {
        await idbPutPrimaryOnly(backupParsed.data);
      } catch {
        // Best-effort self-healing of primary store
      }
      return backupParsed.data;
    }

    return null;
  }

  async function idbPutEmpire(save: SaveFile, activeMapIndex?: number): Promise<void> {
    const validated = migrateSaveFile(save);
    const rec = toRecord(validated, activeMapIndex);
    const db = await openDb();
    if (!db) {
      const primaryAll = lsReadRecords(LS_FALLBACK_KEY);
      primaryAll[rec.pid] = rec;
      lsWriteRecords(LS_FALLBACK_KEY, primaryAll);

      const backupAll = lsReadRecords(LS_BACKUP_KEY);
      backupAll[rec.pid] = rec;
      lsWriteRecords(LS_BACKUP_KEY, backupAll);
      return;
    }
    return new Promise((resolve, reject) => {
      try {
        const storeNames = db.objectStoreNames.contains(STORE_BACKUPS)
          ? [STORE_EMPIRES, STORE_BACKUPS]
          : [STORE_EMPIRES];
        const tx = db.transaction(storeNames, "readwrite");
        tx.objectStore(STORE_EMPIRES).put(rec);
        if (storeNames.length > 1) {
          tx.objectStore(STORE_BACKUPS).put(rec);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
        tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
      } catch (err) {
        reject(err);
      }
    });
  }

  async function idbGetPacket(pid: string, packetId: string): Promise<CommandBatchResponse | null> {
    const key = `${pid}::${packetId}`;
    const mem = memoryPackets.get(key);
    if (mem) return mem;
    const db = await openDb();
    if (!db) return null;
    return new Promise((resolve) => {
      let settled = false;
      const done = (val: CommandBatchResponse | null) => {
        if (settled) return;
        settled = true;
        resolve(val);
      };
      try {
        const tx = db.transaction(STORE_PACKETS, "readonly");
        const req = tx.objectStore(STORE_PACKETS).get(key);
        req.onsuccess = () => {
          const rec = req.result as StoredPacketRecord | undefined;
          done(rec ? rec.response : null);
        };
        req.onerror = () => done(null);
        tx.onerror = () => done(null);
        tx.onabort = () => done(null);
      } catch {
        done(null);
      }
    });
  }

  async function idbPutPacket(pid: string, packetId: string, response: CommandBatchResponse): Promise<void> {
    const key = `${pid}::${packetId}`;
    memoryPackets.set(key, response);
    if (memoryPackets.size > 250) {
      const oldest = memoryPackets.keys().next().value;
      if (oldest) memoryPackets.delete(oldest);
    }
    const db = await openDb();
    if (!db) return;
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      try {
        const tx = db.transaction(STORE_PACKETS, "readwrite");
        const rec: StoredPacketRecord = { key, response, createdAt: Math.floor(Date.now() / 1000) };
        tx.objectStore(STORE_PACKETS).put(rec);
        tx.oncomplete = () => done();
        tx.onerror = () => done();
        tx.onabort = () => done();
      } catch {
        done();
      }
    });
  }

  async function fetchJsonOptional<T>(url: string, fallback: T): Promise<T> {
    const res = await fetchFn(url);
    if (!res.ok) return fallback;
    return (await res.json()) as T;
  }

  async function ensureStaticTemplate(): Promise<SaveFile> {
    if (cachedInitialTemplate) return cachedInitialTemplate;
    const res = await fetchFn(dataUrl("maps/initial1407.json"));
    if (!res.ok) throw new Error(`HTTP ${res.status} loading initial1407.json`);
    cachedInitialTemplate = migrateSaveFile(await res.json());
    return cachedInitialTemplate;
  }

  return {
    isStaticMode: staticMode,

    async fetchCatalogBundle(): Promise<CatalogBundle> {
      if (!staticMode) {
        const [
          itemsRes,
          magicsRes,
          goalsRes,
          levelsRes,
          expansionPricesRes,
          globalsRes,
          behaviorsRes,
          mapsRes,
          colRes,
          catRes,
          locEnRes,
          locEsRes,
          savesRes
        ] = await Promise.all([
          fetchFn("/api/game-data/items"),
          fetchFn("/api/game-data/magics"),
          fetchFn("/api/game-data/goals"),
          fetchFn("/api/game-data/levels"),
          fetchFn("/api/game-data/expansion-prices"),
          fetchFn("/api/game-data/globals"),
          fetchFn("/api/game-data/behaviors"),
          fetchFn("/api/maps"),
          fetchFn("/api/game-data/collections"),
          fetchFn("/api/game-data/categories"),
          fetchFn("/api/game-data/localization/en"),
          fetchFn("/api/game-data/localization/es"),
          fetchFn("/api/saves"),
          loadThumbsIndex(fetchFn)
        ]);

        if (!itemsRes.ok) throw new Error(`HTTP ${itemsRes.status} loading items`);
        const items = (await itemsRes.json()) as GameItem[];
        const magics = magicsRes.ok ? ((await magicsRes.json()) as MagicSpellDef[]) : [];
        const goals = goalsRes.ok ? ((await goalsRes.json()) as GoalDef[]) : [];
        const levels = levelsRes.ok ? ((await levelsRes.json()) as LevelDef[]) : [];
        const expansionPrices = expansionPricesRes.ok ? ((await expansionPricesRes.json()) as ExpansionPriceEntry[]) : [];
        const globals = globalsRes.ok ? ((await globalsRes.json()) as Record<string, unknown>) : {};
        const behaviors = behaviorsRes.ok ? ((await behaviorsRes.json()) as Record<string, UnitBehaviorProfile>) : {};
        const mapsData = mapsRes.ok ? ((await mapsRes.json()) as { maps: ApiMapListEntry[] }) : { maps: [] };
        const collections = colRes.ok ? ((await colRes.json()) as Record<string, unknown>) : {};
        const categories = catRes.ok ? ((await catRes.json()) as ShopCategoriesMap) : {};
        const localizationEn = locEnRes.ok ? ((await locEnRes.json()) as Record<string, string>) : {};
        const localizationEs = locEsRes.ok ? ((await locEsRes.json()) as Record<string, string>) : {};
        const savesData = savesRes.ok ? ((await savesRes.json()) as { players: ApiSavedEmpireSummary[] }) : { players: [] };

        return {
          items,
          magics,
          goals,
          levels,
          expansionPrices,
          globals,
          behaviors,
          maps: mapsData.maps,
          collections,
          categories,
          localizationEn,
          localizationEs,
          saves: savesData.players
        };
      }

      const [
        itemsRes,
        magics,
        goals,
        behaviors,
        mapsPayload,
        collections,
        categories,
        localizationEn,
        localizationEs,
        levels,
        expansionPrices,
        globals,
        templateRaw,
        storedEmpires
      ] = await Promise.all([
        fetchFn(dataUrl("items.json")),
        fetchJsonOptional<MagicSpellDef[]>(dataUrl("magics.json"), []),
        fetchJsonOptional<GoalDef[]>(dataUrl("goals.json"), []),
        fetchJsonOptional<Record<string, UnitBehaviorProfile>>(dataUrl("unit_behaviors.json"), {}),
        fetchJsonOptional<{ maps: ApiMapListEntry[] }>(dataUrl("maps-index.json"), { maps: [] }),
        fetchJsonOptional<Record<string, unknown>>(dataUrl("collections.json"), {}),
        fetchJsonOptional<ShopCategoriesMap>(dataUrl("categories.json"), {}),
        fetchJsonOptional<Record<string, string>>(dataUrl("localization_en.json"), {}),
        fetchJsonOptional<Record<string, string>>(dataUrl("localization_es.json"), {}),
        fetchJsonOptional<LevelDef[]>(dataUrl("levels.json"), []),
        fetchJsonOptional<ExpansionPriceEntry[]>(dataUrl("expansion_prices.json"), []),
        fetchJsonOptional<Record<string, unknown>>(dataUrl("globals.json"), {}),
        fetchJsonOptional<unknown>(dataUrl("maps/initial1407.json"), null),
        idbGetAllEmpires(),
        loadThumbsIndex(fetchFn)
      ]);

      if (!itemsRes.ok) throw new Error(`HTTP ${itemsRes.status} loading static items.json`);
      const items = (await itemsRes.json()) as GameItem[];

      cachedItemsById = new Map(items.map((it) => [it.id, it]));
      cachedMagicsById = new Map(magics.map((m) => [m.id, m]));
      cachedGoalsById = new Map(goals.map((g) => [g.id, g]));
      cachedLevels = levels;
      cachedExpansionPrices = expansionPrices;
      cachedGlobals = globals;
      if (templateRaw) {
        cachedInitialTemplate = migrateSaveFile(templateRaw);
      }
      cachedMapsByKey = new Map(mapsPayload.maps.map((m) => [m.key, m]));

      return {
        items,
        magics,
        goals,
        levels,
        expansionPrices,
        globals,
        behaviors,
        maps: mapsPayload.maps,
        collections,
        categories,
        localizationEn,
        localizationEs,
        saves: storedEmpires.map(toSummary)
      };
    },

    async listSaves(): Promise<ApiSavedEmpireSummary[]> {
      if (!staticMode) {
        const res = await fetchFn("/api/saves");
        if (!res.ok) return [];
        const data = (await res.json()) as { players: ApiSavedEmpireSummary[] };
        return data.players;
      }
      return (await idbGetAllEmpires()).map(toSummary);
    },

    async createSave(name: string, activeMapIndex?: number): Promise<SaveFile | null> {
      if (!staticMode) {
        const res = await fetchFn("/api/saves", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            ...(activeMapIndex !== undefined ? { activeMapIndex } : {})
          })
        });
        if (!res.ok) return null;
        return ((await res.json()) as { save: SaveFile }).save;
      }

      const template = await ensureStaticTemplate();
      const pid = `emp_${randomHex(6)}`;
      const now = Math.floor(Date.now() / 1000);
      const cloned = structuredClone(template);
      cloned.playerInfo.pid = pid;
      cloned.playerInfo.name = name.trim() || "Imperio Clásico";
      cloned.playerInfo.last_logged_in = now;
      for (const map of cloned.maps) {
        map.timestamp = now;
      }
      if (activeMapIndex !== undefined) {
        const resolvedIdx = resolveActiveMapIndex(cloned, activeMapIndex);
        if (resolvedIdx >= 0) {
          cloned.playerInfo.default_map = resolvedIdx;
        }
      }
      const migrated = migrateSaveFile(cloned);
      return enqueueByPid(pid, async () => {
        await idbPutEmpire(migrated, activeMapIndex);
        return migrated;
      });
    },

    async loadSave(pid: string): Promise<SaveFile | null> {
      if (!staticMode) {
        const res = await fetchFn(`/api/saves/${encodeURIComponent(pid)}`);
        if (!res.ok) return null;
        return ((await res.json()) as { save: SaveFile }).save;
      }
      return enqueueByPid(pid, () => idbGetEmpire(pid));
    },

    async importSave(rawJsonText: string, activeMapIndex?: number): Promise<SaveFile | null> {
      if (!staticMode) {
        const res = await fetchFn("/api/saves/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: rawJsonText
        });
        if (!res.ok) return null;
        return ((await res.json()) as { save: SaveFile }).save;
      }

      const parsed = migrateSaveFile(JSON.parse(rawJsonText));
      if (!parsed.playerInfo.pid || parsed.playerInfo.pid === "0") {
        parsed.playerInfo.pid = `imp_${randomHex(6)}`;
      }
      return enqueueByPid(parsed.playerInfo.pid, async () => {
        await idbPutEmpire(parsed, activeMapIndex);
        return parsed;
      });
    },

    exportSaveDownload(save: SaveFile): void {
      const blob = new Blob([JSON.stringify(save, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${save.playerInfo.pid}.save.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    },

    async executeCommands(
      pid: string,
      packetId: string,
      commands: CommandPayload[],
      adminMode = false,
      activeMapIndex?: number
    ): Promise<ExecuteCommandsResult | null> {
      const nowSec = Math.floor(Date.now() / 1000);
      const parsedBatch = CommandBatchRequestSchema.safeParse({
        pid,
        packetId,
        tries: 1,
        timestamp: nowSec,
        adminMode,
        ...(activeMapIndex !== undefined ? { activeMapIndex } : {}),
        commands
      });
      if (!parsedBatch.success) {
        return null;
      }
      const batch = parsedBatch.data;

      if (!staticMode) {
        const res = await fetchFn("/api/commands", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(batch)
        });
        if (!res.ok) return null;
        return (await res.json()) as ExecuteCommandsResult;
      }

      return enqueueByPid(batch.pid, async () => {
        const execSec = Math.floor(Date.now() / 1000);
        const cached = await idbGetPacket(batch.pid, batch.packetId);
        if (cached) {
          const latestSave = (await idbGetEmpire(batch.pid)) ?? undefined;
          return { ...cached, replayed: true, save: latestSave, events: [] };
        }

        const save = await idbGetEmpire(batch.pid);
        if (!save) return null;

        let currentMapIndex = batch.activeMapIndex;
        const ctx: CommandExecutionContext = {
          itemsById: cachedItemsById,
          levels: cachedLevels,
          expansionPrices: cachedExpansionPrices,
          globals: cachedGlobals,
          nowSec: execSec,
          adminMode: batch.adminMode,
          activeMapIndex: currentMapIndex,
          ...(cachedMagicsById.size > 0 ? { magicsById: cachedMagicsById } : {}),
          ...(cachedGoalsById.size > 0 ? { goalsById: cachedGoalsById } : {})
        };

        const allEvents: CommandSideEvent[] = [];
        let appliedCount = 0;
        let firstError: string | undefined;

        for (const cmdPayload of batch.commands) {
          ctx.activeMapIndex = currentMapIndex;
          const res = applyCommand(save, cmdPayload, ctx);
          if (!res.ok) {
            firstError = res.error ?? `Command ${cmdPayload.cmd} failed`;
            break;
          }
          appliedCount += 1;
          for (const ev of res.events) {
            if (ev.type === "map_switched") {
              currentMapIndex = ev.mapIndex;
            }
          }
          allEvents.push(...res.events);
        }

        if (appliedCount > 0) {
          save.playerInfo.last_logged_in = execSec;
          await idbPutEmpire(save, currentMapIndex);
        }

        const response: CommandBatchResponse = {
          result: firstError ? "desync" : "ok",
          packetId: batch.packetId,
          replayed: false,
          appliedCount,
          error: firstError,
          serverTime: execSec
        };

        await idbPutPacket(batch.pid, batch.packetId, response);
        return { ...response, save, events: allEvents };
      });
    },

    async fetchMap(mapKey: string): Promise<SaveFile | null> {
      if (!staticMode) {
        const res = await fetchFn(`/api/maps/${mapKey}`);
        if (!res.ok) return null;
        return (await res.json()) as SaveFile;
      }

      if (mapKey.includes("..") || mapKey.startsWith("/")) return null;
      const entry = cachedMapsByKey.get(mapKey);
      const candidates: string[] = [];
      if (entry?.file) {
        candidates.push(entry.file);
      }
      if (mapKey.startsWith("quest/")) {
        const id = mapKey.slice("quest/".length);
        candidates.push(`maps/quests_1407/${id}.save.json`, `maps/quests/${id}.save.json`, `maps/quests/${id}.json`);
      } else if (mapKey.startsWith("friend/")) {
        const id = mapKey.slice("friend/".length);
        candidates.push(`maps/friend_static/${id}.save.json`, `maps/friend_static/${id}.json`);
      } else {
        candidates.push(`maps/${mapKey}.json`, `maps/${mapKey}.save.json`);
      }

      const tried = new Set<string>();
      for (const rel of candidates) {
        if (tried.has(rel)) continue;
        tried.add(rel);
        const res = await fetchFn(dataUrl(rel));
        if (res.ok) {
          return (await res.json()) as SaveFile;
        }
      }
      return null;
    },

    async fetchPvpMatch(pid: string): Promise<SaveFile | null> {
      if (!staticMode) {
        const res = await fetchFn(`/api/pvp/match/${encodeURIComponent(pid)}`);
        if (!res.ok) return null;
        return ((await res.json()) as { save: SaveFile | null }).save;
      }

      const others = (await idbGetAllEmpires()).filter((e) => e.pid !== pid);
      if (others.length > 0) {
        const pick = others[Math.floor(Math.random() * others.length)]!;
        return migrateSaveFile(pick.save);
      }
      return (await this.fetchMap("friend/AcidCaos")) ?? (await this.fetchMap("Arthur30"));
    },

    async fetchPvpRanking(): Promise<ApiRankingEntry[]> {
      if (!staticMode) {
        const res = await fetchFn("/api/pvp/ranking");
        if (!res.ok) return [];
        const data = (await res.json()) as { ranking?: ApiRankingEntry[] };
        return data.ranking ?? [];
      }

      const records = await idbGetAllEmpires();
      const ranking: ApiRankingEntry[] = records.map((r) => ({
        pid: r.pid,
        name: r.name,
        level: r.level,
        wins: r.save.playerInfo.attacks_won ?? 0,
        losses: r.save.playerInfo.attacks_lost ?? 0
      }));
      ranking.sort((a, b) => b.wins - a.wins || b.level - a.level);
      return ranking;
    }
  };
}

export const gameApi = createGameApi();
