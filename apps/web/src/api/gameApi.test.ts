import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { GameItem, SaveFile } from "@sef/shared-types";
import { createGameApi } from "./gameApi.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_SRC_DIR = path.resolve(__dirname, "..");

function makeTestItem(id: number, overrides: Partial<GameItem> = {}): GameItem {
  return {
    id,
    inStore: true,
    name: `Item ${id}`,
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
    life: 100,
    velocity: 0,
    attackRange: 1,
    attackInterval: 30,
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
    onlyMobile: false,
    ...overrides
  };
}

function makeTestSave(pid = "emp_test_1", overrides: Partial<SaveFile> = {}): SaveFile {
  return {
    playerInfo: {
      pid,
      name: "Imperio de Prueba",
      pic: "",
      cash: 50,
      completed_tutorial: 1,
      default_map: 0,
      map_names: ["Imperio Humano"],
      world_id: 0,
      last_logged_in: 100,
      attacks_won: 2,
      attacks_lost: 1
    },
    maps: [
      {
        id: 0,
        expansions: [13],
        timestamp: 100,
        coins: 5000,
        xp: 0,
        level: 2,
        stone: 500,
        wood: 500,
        food: 500,
        race: "h",
        skin: 0,
        idCurrentTreasure: 0,
        timestampLastTreasure: 0,
        resourcesTraded: {},
        receivedAssists: {},
        increasedPopulation: 0,
        questTimes: {},
        lastQuestTimes: {},
        items: [[26, 52, 52, 0, 0, 0, [], {}]],
        warehousedUnits: [],
        store: {}
      }
    ],
    privateState: { mana: 30 },
    ...overrides
  };
}

function makeFakeFetch(templateSave: SaveFile, items: GameItem[] = [makeTestItem(1), makeTestItem(26, { subcatFunctional: 1, population: 0 })]): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("items.json")) {
      return new Response(JSON.stringify(items), { status: 200 });
    }
    if (url.endsWith("levels.json")) {
      return new Response(
        JSON.stringify([
          { level: 1, expRequired: 0, name: "Nv1", rewardType: "g", rewardAmount: 100 },
          { level: 2, expRequired: 10, name: "Nv2", rewardType: "g", rewardAmount: 100 },
          { level: 3, expRequired: 500, name: "Nv3", rewardType: "g", rewardAmount: 200 }
        ]),
        { status: 200 }
      );
    }
    if (url.endsWith("maps/initial1407.json")) {
      return new Response(JSON.stringify(templateSave), { status: 200 });
    }
    if (url.endsWith("maps-index.json")) {
      return new Response(JSON.stringify({ maps: [] }), { status: 200 });
    }
    if (url.endsWith("thumbs-index.json")) {
      return new Response(JSON.stringify({ version: "1.4.07", thumbs: {}, spriteFallbacks: [] }), { status: 200 });
    }
    if (url.endsWith("categories.json")) {
      return new Response(
        JSON.stringify({
          "1": { id: 1, name: "Village", sub: [{ id: 11, name: "Houses", parent: 1 }] }
        }),
        { status: 200 }
      );
    }
    if (url.endsWith("magics.json") || url.endsWith("goals.json") || url.endsWith("expansion_prices.json")) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    return new Response(JSON.stringify({}), { status: 200 });
  }) as typeof fetch;
}

class FakeStorage implements Storage {
  private map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

class FakeDOMStringList {
  constructor(private readonly getNames: () => string[]) {}

  get length(): number {
    return this.getNames().length;
  }

  contains(name: string): boolean {
    return this.getNames().includes(name);
  }

  item(index: number): string | null {
    return this.getNames()[index] ?? null;
  }
}

interface FakeIdbOptions {
  initialVersion?: number;
  initialStores?: Record<string, { keyPath: string; rows: Record<string, unknown>[] }>;
  readDelayMs?: number;
  writeDelayMs?: number;
}

class FakeIndexedDB {
  version: number;
  stores = new Map<string, { keyPath: string; data: Map<string, unknown> }>();
  readDelayMs: number;
  writeDelayMs: number;
  nextWriteError: Error | null = null;
  activeWriteTransactions = 0;
  maxConcurrentWriteTransactions = 0;
  openCount = 0;

  constructor(opts: FakeIdbOptions = {}) {
    this.version = opts.initialVersion ?? 0;
    this.readDelayMs = opts.readDelayMs ?? 2;
    this.writeDelayMs = opts.writeDelayMs ?? 5;
    if (opts.initialStores) {
      for (const [name, cfg] of Object.entries(opts.initialStores)) {
        const data = new Map<string, unknown>();
        for (const row of cfg.rows) {
          const rec = row as Record<string, unknown>;
          data.set(String(rec[cfg.keyPath]), structuredClone(row));
        }
        this.stores.set(name, { keyPath: cfg.keyPath, data });
      }
    }
  }

  hasStore(name: string): boolean {
    return this.stores.has(name);
  }

  getRawRecord(storeName: string, key: string): unknown {
    const val = this.stores.get(storeName)?.data.get(key);
    return val === undefined ? undefined : structuredClone(val);
  }

  setRawRecord(storeName: string, key: string, value: unknown): void {
    const store = this.stores.get(storeName);
    if (!store) throw new Error(`Missing store ${storeName}`);
    store.data.set(key, structuredClone(value));
  }

  deleteRawRecord(storeName: string, key: string): void {
    this.stores.get(storeName)?.data.delete(key);
  }

  readonly factory: IDBFactory = {
    open: (_name: string, requestedVersion?: number): IDBOpenDBRequest => {
      this.openCount += 1;
      const targetVersion = requestedVersion ?? Math.max(1, this.version);
      const dbObj = this.createDbHandle();
      const req: Record<string, unknown> = {
        result: dbObj,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null
      };

      setTimeout(() => {
        if (targetVersion > this.version) {
          this.version = targetVersion;
          const onUpgrade = req.onupgradeneeded as ((ev: unknown) => void) | null;
          onUpgrade?.({ target: req });
        }
        const onSuccess = req.onsuccess as ((ev: unknown) => void) | null;
        onSuccess?.({ target: req });
      }, 0);

      return req as unknown as IDBOpenDBRequest;
    },
    deleteDatabase: () => {
      throw new Error("Not implemented");
    },
    cmp: (a: unknown, b: unknown) => (a === b ? 0 : String(a) < String(b) ? -1 : 1),
    databases: async () => []
  };

  private createDbHandle(): IDBDatabase {
    const objectStoreNames = new FakeDOMStringList(() => Array.from(this.stores.keys()));
    const dbObj: Record<string, unknown> = {
      objectStoreNames,
      onversionchange: null,
      close: () => undefined,
      createObjectStore: (name: string, opts?: { keyPath?: string }) => {
        const keyPath = opts?.keyPath ?? "id";
        if (!this.stores.has(name)) {
          this.stores.set(name, { keyPath, data: new Map() });
        }
        return {} as IDBObjectStore;
      },
      transaction: (storeNamesInput: string | string[], mode: IDBTransactionMode = "readonly") => {
        const storeNames = Array.isArray(storeNamesInput) ? storeNamesInput : [storeNamesInput];
        for (const s of storeNames) {
          if (!this.stores.has(s)) {
            throw new Error(`Object store not found: ${s}`);
          }
        }

        const isWrite = mode === "readwrite";
        const isEmpireWrite = isWrite && storeNames.includes("empires");
        if (isEmpireWrite) {
          this.activeWriteTransactions += 1;
          this.maxConcurrentWriteTransactions = Math.max(
            this.maxConcurrentWriteTransactions,
            this.activeWriteTransactions
          );
        }

        const pendingPuts: { storeName: string; value: unknown }[] = [];
        let completed = false;
        let finishScheduled = false;

        const tx: Record<string, unknown> = {
          error: null,
          oncomplete: null,
          onerror: null,
          onabort: null,
          objectStore: (storeName: string) => {
            if (!storeNames.includes(storeName)) {
              throw new Error(`Store ${storeName} not in transaction scope`);
            }
            const store = this.stores.get(storeName)!;
            return {
              get: (key: string) => {
                const req: Record<string, unknown> = {
                  result: undefined,
                  error: null,
                  onsuccess: null,
                  onerror: null
                };
                setTimeout(() => {
                  const found = store.data.get(key);
                  req.result = found === undefined ? undefined : structuredClone(found);
                  const onSuccess = req.onsuccess as ((ev: unknown) => void) | null;
                  onSuccess?.({ target: req });
                  scheduleComplete();
                }, this.readDelayMs);
                return req;
              },
              getAll: () => {
                const req: Record<string, unknown> = {
                  result: [],
                  error: null,
                  onsuccess: null,
                  onerror: null
                };
                setTimeout(() => {
                  req.result = Array.from(store.data.values(), (v) => structuredClone(v));
                  const onSuccess = req.onsuccess as ((ev: unknown) => void) | null;
                  onSuccess?.({ target: req });
                  scheduleComplete();
                }, this.readDelayMs);
                return req;
              },
              put: (value: unknown) => {
                pendingPuts.push({ storeName, value: structuredClone(value) });
                scheduleComplete();
                return {};
              }
            };
          }
        };

        const scheduleComplete = () => {
          if (finishScheduled || completed) return;
          finishScheduled = true;
          const delay = isWrite ? this.writeDelayMs : this.readDelayMs;
          setTimeout(() => {
            if (completed) return;
            completed = true;
            if (isEmpireWrite) {
              this.activeWriteTransactions -= 1;
            }
            if (isEmpireWrite && this.nextWriteError) {
              const err = this.nextWriteError;
              this.nextWriteError = null;
              tx.error = err;
              const onAbort = tx.onabort as ((ev: unknown) => void) | null;
              if (onAbort) {
                onAbort({ target: tx });
              } else {
                const onErr = tx.onerror as ((ev: unknown) => void) | null;
                onErr?.({ target: tx });
              }
              return;
            }
            for (const item of pendingPuts) {
              const store = this.stores.get(item.storeName)!;
              const rec = item.value as Record<string, unknown>;
              store.data.set(String(rec[store.keyPath]), item.value);
            }
            const onComplete = tx.oncomplete as ((ev: unknown) => void) | null;
            onComplete?.({ target: tx });
          }, delay);
        };

        return tx as unknown as IDBTransaction;
      }
    };
    return dbObj as unknown as IDBDatabase;
  }
}

describe("@sef/web gameApi — static IndexedDB queue, validation, and backup parity (B3-03)", () => {
  it("serializes concurrent executeCommands calls for the same pid without lost updates", async () => {
    const fakeIdb = new FakeIndexedDB({ readDelayMs: 8, writeDelayMs: 10 });
    const baseSave = makeTestSave("emp_concurrent_1");
    const api = createGameApi({
      staticMode: true,
      indexedDB: fakeIdb.factory,
      localStorage: new FakeStorage(),
      fetchImpl: makeFakeFetch(baseSave)
    });

    await api.fetchCatalogBundle();
    await api.importSave(JSON.stringify(baseSave));

    const [r1, r2, r3] = await Promise.all([
      api.executeCommands("emp_concurrent_1", "pkt-1", [{ cmd: "buy", args: [1, 46, 46, 0] }]),
      api.executeCommands("emp_concurrent_1", "pkt-2", [{ cmd: "buy", args: [1, 48, 48, 0] }]),
      api.executeCommands("emp_concurrent_1", "pkt-3", [{ cmd: "buy", args: [1, 50, 50, 0] }])
    ]);

    expect(r1?.result).toBe("ok");
    expect(r2?.result).toBe("ok");
    expect(r3?.result).toBe("ok");
    expect(fakeIdb.maxConcurrentWriteTransactions).toBe(1);

    const finalSave = await api.loadSave("emp_concurrent_1");
    expect(finalSave).not.toBeNull();
    expect(finalSave!.maps[0]!.wood).toBe(500 - 30 * 3);
    expect(finalSave!.maps[0]!.items).toHaveLength(1 + 3);
  });

  it("deduplicates concurrent executeCommands calls sharing the same pid and packetId", async () => {
    const fakeIdb = new FakeIndexedDB({ readDelayMs: 8, writeDelayMs: 10 });
    const baseSave = makeTestSave("emp_idem_1");
    const api = createGameApi({
      staticMode: true,
      indexedDB: fakeIdb.factory,
      localStorage: new FakeStorage(),
      fetchImpl: makeFakeFetch(baseSave)
    });

    await api.fetchCatalogBundle();
    await api.importSave(JSON.stringify(baseSave));

    const [first, second] = await Promise.all([
      api.executeCommands("emp_idem_1", "pkt-same", [{ cmd: "buy", args: [1, 46, 46, 0] }]),
      api.executeCommands("emp_idem_1", "pkt-same", [{ cmd: "buy", args: [1, 46, 46, 0] }])
    ]);

    expect(first?.result).toBe("ok");
    expect(first?.replayed).toBe(false);
    expect(second?.result).toBe("ok");
    expect(second?.replayed).toBe(true);
    expect(second?.save?.maps[0]?.wood).toBe(470);
    expect(second?.save?.maps[0]?.items).toHaveLength(2);
  });

  it("recovers queue cleanly after a transaction abort and keeps distinct pids independent", async () => {
    const fakeIdb = new FakeIndexedDB({ readDelayMs: 5, writeDelayMs: 8 });
    const saveA = makeTestSave("emp_err_a");
    const saveB = makeTestSave("emp_err_b");
    const api = createGameApi({
      staticMode: true,
      indexedDB: fakeIdb.factory,
      localStorage: new FakeStorage(),
      fetchImpl: makeFakeFetch(saveA)
    });

    await api.fetchCatalogBundle();
    await api.importSave(JSON.stringify(saveA));
    await api.importSave(JSON.stringify(saveB));

    // Inject abort on next write for emp_err_a
    fakeIdb.nextWriteError = new Error("Simulated IDB abort");
    await expect(
      api.executeCommands("emp_err_a", "pkt-abort", [{ cmd: "buy", args: [1, 46, 46, 0] }])
    ).rejects.toThrow("Simulated IDB abort");

    // Subsequent batch on same pid MUST continue cleanly and not replay the failed packet
    const [afterErrA, okB] = await Promise.all([
      api.executeCommands("emp_err_a", "pkt-recover", [{ cmd: "buy", args: [1, 46, 46, 0] }]),
      api.executeCommands("emp_err_b", "pkt-b1", [{ cmd: "buy", args: [1, 48, 48, 0] }])
    ]);

    expect(afterErrA?.result).toBe("ok");
    expect(afterErrA?.save?.maps[0]?.wood).toBe(470);
    expect(okB?.result).toBe("ok");
    expect(okB?.save?.maps[0]?.wood).toBe(470);
  });

  it("validates batches with CommandBatchRequestSchema and propagates activeMapIndex/switch_map", async () => {
    const fakeIdb = new FakeIndexedDB();
    const multiSave = makeTestSave("emp_validate_1", {
      playerInfo: {
        pid: "emp_validate_1",
        name: "Imperio Multi",
        pic: "",
        cash: 50,
        completed_tutorial: 1,
        default_map: 0,
        map_names: ["Humano", "Troll"],
        world_id: 0,
        last_logged_in: 100,
        attacks_won: 0,
        attacks_lost: 0
      },
      maps: [
        makeTestSave().maps[0]!,
        {
          ...makeTestSave().maps[0]!,
          id: 1,
          race: "t",
          wood: 800,
          items: []
        }
      ]
    });
    const api = createGameApi({
      staticMode: true,
      indexedDB: fakeIdb.factory,
      localStorage: new FakeStorage(),
      fetchImpl: makeFakeFetch(multiSave)
    });

    await api.fetchCatalogBundle();
    await api.importSave(JSON.stringify(multiSave));
    const opensBeforeInvalid = fakeIdb.openCount;

    expect(await api.executeCommands("", "pkt-bad-1", [{ cmd: "nop", args: [] }])).toBeNull();
    expect(await api.executeCommands("emp_validate_1", "", [{ cmd: "nop", args: [] }])).toBeNull();
    expect(await api.executeCommands("emp_validate_1", "pkt-bad-2", [{ cmd: "nop", args: [] }], false, -1)).toBeNull();
    expect(await api.executeCommands("emp_validate_1", "pkt-bad-3", [{ cmd: "nop", args: [] }], false, 1.5)).toBeNull();
    expect(await api.executeCommands("emp_validate_1", "pkt-bad-4", [{ cmd: "", args: [] }])).toBeNull();
    expect(
      await api.executeCommands("emp_validate_1", "pkt-bad-5", [{ cmd: "nop", args: "bad" as unknown as unknown[] }])
    ).toBeNull();

    // Schema failure short-circuits before touching storage
    expect(fakeIdb.openCount).toBe(opensBeforeInvalid);

    const validRes = await api.executeCommands(
      "emp_validate_1",
      "pkt-switch-buy",
      [
        { cmd: "switch_map", args: [1] },
        { cmd: "buy", args: [1, 46, 46, 0] }
      ],
      true,
      0
    );
    expect(validRes?.result).toBe("ok");
    expect(validRes?.appliedCount).toBe(2);
    expect(validRes?.save?.playerInfo.default_map).toBe(1);
    expect(validRes?.save?.maps[0]?.items).toHaveLength(1);
    expect(validRes?.save?.maps[1]?.items).toHaveLength(1);
    expect(validRes?.save?.maps[1]?.wood).toBe(800); // B3-04: adminMode charges 0 resources
  });

  it("upgrades IndexedDB v1 -> v2 preserving existing data and recovers/self-heals corrupted primary records from empires_backup", async () => {
    const existingSave = makeTestSave("emp_v1_legacy");
    const fakeIdb = new FakeIndexedDB({
      initialVersion: 1,
      initialStores: {
        empires: {
          keyPath: "pid",
          rows: [
            {
              pid: "emp_v1_legacy",
              name: existingSave.playerInfo.name,
              level: 2,
              coins: 5000,
              cash: 50,
              updatedAt: 500,
              save: existingSave
            }
          ]
        },
        packets: {
          keyPath: "key",
          rows: []
        }
      }
    });

    const api = createGameApi({
      staticMode: true,
      indexedDB: fakeIdb.factory,
      localStorage: new FakeStorage(),
      fetchImpl: makeFakeFetch(existingSave)
    });

    await api.fetchCatalogBundle();
    expect(fakeIdb.version).toBe(2);
    expect(fakeIdb.hasStore("empires_backup")).toBe(true);

    const loadedLegacy = await api.loadSave("emp_v1_legacy");
    expect(loadedLegacy?.playerInfo.name).toBe("Imperio de Prueba");

    // Save a new empire -> writes both primary and backup
    const freshSave = makeTestSave("emp_backup_target");
    await api.importSave(JSON.stringify(freshSave));
    await api.executeCommands("emp_backup_target", "pkt-bkp-1", [{ cmd: "buy", args: [1, 46, 46, 0] }]);

    // Corrupt primary record for emp_backup_target
    fakeIdb.setRawRecord("empires", "emp_backup_target", {
      pid: "emp_backup_target",
      name: "Corrupt",
      level: 1,
      coins: 0,
      cash: 0,
      updatedAt: 999,
      save: { broken: true }
    });

    // Also add an unrecoverable corrupt record (no backup) to ensure listSaves skips it cleanly
    fakeIdb.setRawRecord("empires", "emp_dead", {
      pid: "emp_dead",
      name: "Dead",
      level: 1,
      coins: 0,
      cash: 0,
      updatedAt: 10,
      save: { invalid: true }
    });

    const recovered = await api.loadSave("emp_backup_target");
    expect(recovered).not.toBeNull();
    expect(recovered!.maps[0]!.wood).toBe(470);
    expect(recovered!.maps[0]!.items).toHaveLength(2);

    // Self-healed primary store now holds valid save again
    const healedPrimary = fakeIdb.getRawRecord("empires", "emp_backup_target") as { save?: SaveFile } | undefined;
    expect(healedPrimary?.save?.maps[0]?.wood).toBe(470);

    // Corrupt primary again and verify listSaves + fetchPvpRanking recover seamlessly
    fakeIdb.deleteRawRecord("empires", "emp_backup_target");
    const list = await api.listSaves();
    expect(list.map((s) => s.pid)).toEqual(["emp_backup_target", "emp_v1_legacy"]);
    const ranking = await api.fetchPvpRanking();
    expect(ranking.map((r) => r.pid)).toEqual(["emp_backup_target", "emp_v1_legacy"]);
    expect(fakeIdb.getRawRecord("empires", "emp_backup_target")).toBeDefined();
  });

  it("writes backups in localStorage fallback mode and recovers from truncated JSON or invalid record schema", async () => {
    const storage = new FakeStorage();
    const save1 = makeTestSave("emp_ls_1");
    const save2 = makeTestSave("emp_ls_2");
    const api = createGameApi({
      staticMode: true,
      indexedDB: null,
      localStorage: storage,
      fetchImpl: makeFakeFetch(save1)
    });

    await api.fetchCatalogBundle();
    await api.importSave(JSON.stringify(save1));
    await api.importSave(JSON.stringify(save2));
    await api.executeCommands("emp_ls_1", "pkt-ls-1", [{ cmd: "buy", args: [1, 46, 46, 0] }]);

    expect(storage.getItem("sef_empires_v1")).toBeTruthy();
    expect(storage.getItem("sef_empires_backup_v1")).toBeTruthy();

    // Case A: truncated JSON in primary localStorage
    storage.setItem("sef_empires_v1", "{corrupt_json");
    const recoveredFromTruncated = await api.loadSave("emp_ls_1");
    expect(recoveredFromTruncated?.maps[0]?.wood).toBe(470);
    expect(() => JSON.parse(storage.getItem("sef_empires_v1")!)).not.toThrow();

    // Case B: invalid schema for emp_ls_1 while keeping emp_ls_2 valid
    const primaryObj = JSON.parse(storage.getItem("sef_empires_v1")!) as Record<string, unknown>;
    primaryObj["emp_ls_1"] = { pid: "emp_ls_1", name: "Bad", level: 1, coins: 0, cash: 0, updatedAt: 1, save: { bad: 1 } };
    primaryObj["emp_ls_2"] = {
      pid: "emp_ls_2",
      name: save2.playerInfo.name,
      level: 2,
      coins: 5000,
      cash: 50,
      updatedAt: 200,
      save: save2
    };
    storage.setItem("sef_empires_v1", JSON.stringify(primaryObj));

    const summaries = await api.listSaves();
    expect(summaries.map((s) => s.pid).sort()).toEqual(["emp_ls_1", "emp_ls_2"]);
    const afterHeal = JSON.parse(storage.getItem("sef_empires_v1")!) as Record<string, { save?: SaveFile }>;
    expect(afterHeal["emp_ls_1"]?.save?.maps[0]?.wood).toBe(470);
    expect(afterHeal["emp_ls_2"]?.save?.playerInfo.pid).toBe("emp_ls_2");
  });

  it("validates importSave payloads, normalizes pid '0', and wires import error toast above modals in UI", async () => {
    const fakeIdb = new FakeIndexedDB();
    const api = createGameApi({
      staticMode: true,
      indexedDB: fakeIdb.factory,
      localStorage: new FakeStorage(),
      fetchImpl: makeFakeFetch(makeTestSave())
    });

    await expect(api.importSave("{not valid json")).rejects.toThrow(SyntaxError);
    await expect(api.importSave(JSON.stringify({ playerInfo: {} }))).rejects.toThrow();

    const zeroPidSave = makeTestSave("0");
    const imported = await api.importSave(JSON.stringify(zeroPidSave));
    expect(imported).not.toBeNull();
    expect(imported!.playerInfo.pid).toMatch(/^imp_[0-9a-f]{12}$/);
    expect(fakeIdb.getRawRecord("empires", imported!.playerInfo.pid)).toBeDefined();
    expect(fakeIdb.getRawRecord("empires_backup", imported!.playerInfo.pid)).toBeDefined();

    // Verify WorldMapModal surfaces toast on import errors and App.tsx layers toast above z-40 modals
    const worldMapSrc = fs.readFileSync(path.join(WEB_SRC_DIR, "components/WorldMapModal.tsx"), "utf-8");
    const appSrc = fs.readFileSync(path.join(WEB_SRC_DIR, "App.tsx"), "utf-8");

    expect(worldMapSrc).toMatch(/showImportError/);
    expect(worldMapSrc).toMatch(/setToast/);
    expect(worldMapSrc).toMatch(/input\.value\s*=\s*""/);
    expect(worldMapSrc).not.toMatch(/\/\/\s*Invalid save file/);
    expect(appSrc).toMatch(/\{\/\*\s*Toast Notification\s*\*\/\}[\s\S]*z-\[60\]/);
  });
});

describe("@sef/web gameApi — shop categories loading (B3-06)", () => {
  it("loads categories.json in static mode, /api/game-data/categories in server mode, and falls back to {} on 404", async () => {
    const sampleCategories = {
      "1": { id: 1, name: "Village", sub: [{ id: 11, name: "Houses", parent: 1 }] },
      "2": { id: 2, name: "Defense", sub: [{ id: 21, name: "Turrets", parent: 2 }] }
    };
    const baseSave = makeTestSave("emp_cats_1");

    const staticUrls: string[] = [];
    const staticApi = createGameApi({
      staticMode: true,
      indexedDB: null,
      localStorage: new FakeStorage(),
      fetchImpl: (async (input: RequestInfo | URL) => {
        const url = String(input);
        staticUrls.push(url);
        if (url.endsWith("categories.json")) {
          return new Response(JSON.stringify(sampleCategories), { status: 200 });
        }
        return makeFakeFetch(baseSave)(input);
      }) as typeof fetch
    });
    const staticBundle = await staticApi.fetchCatalogBundle();
    expect(staticUrls.some((u) => u.endsWith("categories.json"))).toBe(true);
    expect(staticBundle.categories).toEqual(sampleCategories);

    const serverUrls: string[] = [];
    const serverApi = createGameApi({
      staticMode: false,
      indexedDB: null,
      localStorage: new FakeStorage(),
      fetchImpl: (async (input: RequestInfo | URL) => {
        const url = String(input);
        serverUrls.push(url);
        if (url === "/api/game-data/items") {
          return new Response(JSON.stringify([makeTestItem(1)]), { status: 200 });
        }
        if (url === "/api/game-data/categories") {
          return new Response(JSON.stringify(sampleCategories), { status: 200 });
        }
        if (url === "/api/maps") {
          return new Response(JSON.stringify({ maps: [] }), { status: 200 });
        }
        if (url === "/api/saves") {
          return new Response(JSON.stringify({ players: [] }), { status: 200 });
        }
        if (url === "/assets/thumbs-index.json") {
          return new Response(JSON.stringify({ version: "1.4.07", thumbs: {}, spriteFallbacks: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch
    });
    const serverBundle = await serverApi.fetchCatalogBundle();
    expect(serverUrls).toContain("/api/game-data/categories");
    expect(serverBundle.categories).toEqual(sampleCategories);

    const missingApi = createGameApi({
      staticMode: false,
      indexedDB: null,
      localStorage: new FakeStorage(),
      fetchImpl: (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/game-data/items") {
          return new Response(JSON.stringify([makeTestItem(1)]), { status: 200 });
        }
        if (url === "/api/game-data/categories") {
          return new Response("Not Found", { status: 404 });
        }
        if (url === "/api/maps") {
          return new Response(JSON.stringify({ maps: [] }), { status: 200 });
        }
        if (url === "/api/saves") {
          return new Response(JSON.stringify({ players: [] }), { status: 200 });
        }
        if (url === "/assets/thumbs-index.json") {
          return new Response(JSON.stringify({ version: "1.4.07", thumbs: {}, spriteFallbacks: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch
    });
    const missingBundle = await missingApi.fetchCatalogBundle();
    expect(missingBundle.categories).toEqual({});
  });
});

describe("@sef/web gameApi — save schema versioning & migration (B3-07)", () => {
  it("migrates legacy v0 IndexedDB records (missing schemaVersion/mana, >200 warehousedUnits) and rejects future schemaVersion on import", async () => {
    const legacySaveRaw = makeTestSave("emp_legacy_mig");
    delete (legacySaveRaw as Record<string, unknown>).schemaVersion;
    delete legacySaveRaw.privateState.mana;
    (legacySaveRaw.maps[0] as Record<string, unknown>).warehousedUnits = { "508": 250 };

    const fakeIdb = new FakeIndexedDB({
      initialVersion: 2,
      initialStores: {
        empires: {
          keyPath: "pid",
          rows: [
            {
              pid: "emp_legacy_mig",
              name: legacySaveRaw.playerInfo.name,
              level: 2,
              coins: 5000,
              cash: 50,
              updatedAt: 500,
              save: legacySaveRaw
            }
          ]
        },
        empires_backup: {
          keyPath: "pid",
          rows: []
        },
        packets: {
          keyPath: "key",
          rows: []
        }
      }
    });

    const api = createGameApi({
      staticMode: true,
      indexedDB: fakeIdb.factory,
      localStorage: new FakeStorage(),
      fetchImpl: makeFakeFetch(makeTestSave())
    });

    const loaded = await api.loadSave("emp_legacy_mig");
    expect(loaded).not.toBeNull();
    expect(loaded!.schemaVersion).toBe(1);
    expect(loaded!.privateState.mana).toBe(0);
    expect(loaded!.maps[0]!.warehousedUnits).toHaveLength(250);
    expect(loaded!.maps[0]!.warehousedUnits.every((id) => id === 508)).toBe(true);

    const imported = await api.importSave(JSON.stringify(legacySaveRaw));
    expect(imported).not.toBeNull();
    expect(imported!.schemaVersion).toBe(1);
    expect(imported!.privateState.mana).toBe(0);
    expect(imported!.maps[0]!.warehousedUnits).toHaveLength(250);

    const primaryStored = fakeIdb.getRawRecord("empires", "emp_legacy_mig") as { save?: SaveFile } | undefined;
    const backupStored = fakeIdb.getRawRecord("empires_backup", "emp_legacy_mig") as { save?: SaveFile } | undefined;
    expect(primaryStored?.save?.schemaVersion).toBe(1);
    expect(backupStored?.save?.schemaVersion).toBe(1);

    await expect(
      api.importSave(
        JSON.stringify({
          ...makeTestSave("emp_future"),
          schemaVersion: 99
        })
      )
    ).rejects.toThrow(/schemaVersion/i);
  });
});
