import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CURRENT_SAVE_SCHEMA_VERSION,
  MAX_WAREHOUSED_UNITS_EXPANSION,
  SaveFileSchema,
  migrateSaveFile,
  safeMigrateSaveFile
} from "./game-data.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === "object" && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const val of Object.values(obj as Record<string, unknown>)) {
      deepFreeze(val);
    }
  }
  return obj;
}

function makeLegacySave(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    playerInfo: {
      pid: "legacy_1",
      name: "Emperador Clásico",
      pic: "",
      cash: 20,
      completed_tutorial: 1,
      default_map: 0,
      map_names: ["My Empire"],
      world_id: 0,
      last_logged_in: 100,
      attacks_won: 0,
      attacks_lost: 0
    },
    maps: [
      {
        id: 0,
        expansions: [13],
        timestamp: 100,
        coins: 500,
        xp: 0,
        level: 1,
        stone: 100,
        wood: 100,
        food: 100,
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
        warehousedUnits: {},
        store: {}
      }
    ],
    privateState: {},
    ...overrides
  };
}

describe("SaveFile schema versioning and migrateSaveFile (B3-07)", () => {
  it("migrates legacy v0 saves without schemaVersion or privateState.mana to v1", () => {
    const noMana = migrateSaveFile(makeLegacySave());
    expect(noMana.schemaVersion).toBe(CURRENT_SAVE_SCHEMA_VERSION);
    expect(noMana.privateState.mana).toBe(0);

    const phpArrayPriv = migrateSaveFile(makeLegacySave({ privateState: [] }));
    expect(phpArrayPriv.schemaVersion).toBe(1);
    expect(phpArrayPriv.privateState.mana).toBe(0);

    const stringMana = migrateSaveFile(makeLegacySave({ privateState: { mana: "15" } }));
    expect(stringMana.privateState.mana).toBe(15);

    const zeroMana = migrateSaveFile(makeLegacySave({ privateState: { mana: 0 } }));
    expect(zeroMana.privateState.mana).toBe(0);

    const validMana = migrateSaveFile(makeLegacySave({ privateState: { mana: 42 } }));
    expect(validMana.privateState.mana).toBe(42);

    const explicitV0 = migrateSaveFile(makeLegacySave({ schemaVersion: 0, privateState: { mana: -5 } }));
    expect(explicitV0.schemaVersion).toBe(1);
    expect(explicitV0.privateState.mana).toBe(0);
  });

  it("is pure and handles deeply frozen inputs without mutating the original object", () => {
    const frozenInput = deepFreeze(makeLegacySave({ privateState: { customFlag: true } }));
    const migrated = migrateSaveFile(frozenInput);

    expect(migrated.schemaVersion).toBe(1);
    expect(migrated.privateState.mana).toBe(0);
    expect(migrated.privateState.customFlag).toBe(true);
    expect((frozenInput as Record<string, unknown>).schemaVersion).toBeUndefined();
    expect((frozenInput.privateState as Record<string, unknown>).mana).toBeUndefined();
  });

  it("is idempotent across repeated migrations", () => {
    const legacy = makeLegacySave({ privateState: { mana: "27", potion: 2 } });
    const first = migrateSaveFile(legacy);
    const second = migrateSaveFile(first);
    expect(second).toEqual(first);
  });

  it("rejects invalid or future schemaVersion values in migrateSaveFile, safeMigrateSaveFile, and SaveFileSchema", () => {
    for (const badVersion of [2, 99, -1, 1.5, "1", null]) {
      const payload = makeLegacySave({ schemaVersion: badVersion });
      expect(() => migrateSaveFile(payload)).toThrow();
      const safeRes = safeMigrateSaveFile(payload);
      expect(safeRes.success).toBe(false);
    }

    for (const badSchemaVer of [0, -1, 2, "1"]) {
      const schemaRes = SaveFileSchema.safeParse(makeLegacySave({ schemaVersion: badSchemaVer }));
      expect(schemaRes.success).toBe(false);
    }
  });

  it("expands warehousedUnits above 200 without silent truncation and rejects absurd counts", () => {
    const save350 = migrateSaveFile(
      makeLegacySave({
        maps: [
          {
            ...(makeLegacySave().maps as Record<string, unknown>[])[0],
            warehousedUnits: { "508": 350 }
          }
        ]
      })
    );
    expect(save350.maps[0]!.warehousedUnits).toHaveLength(350);
    expect(save350.maps[0]!.warehousedUnits.every((id) => id === 508)).toBe(true);

    const saveMixed = migrateSaveFile(
      makeLegacySave({
        maps: [
          {
            ...(makeLegacySave().maps as Record<string, unknown>[])[0],
            warehousedUnits: { "508": 1000, "512": "250", "999": 0, "-1": -3, badKey: 10 }
          }
        ]
      })
    );
    expect(saveMixed.maps[0]!.warehousedUnits).toHaveLength(1250);
    expect(saveMixed.maps[0]!.warehousedUnits.filter((id) => id === 508)).toHaveLength(1000);
    expect(saveMixed.maps[0]!.warehousedUnits.filter((id) => id === 512)).toHaveLength(250);

    const arr300 = Array.from({ length: 300 }, (_, i) => (i % 2 === 0 ? 508 : 512));
    const saveArr = migrateSaveFile(
      makeLegacySave({
        maps: [
          {
            ...(makeLegacySave().maps as Record<string, unknown>[])[0],
            warehousedUnits: arr300
          }
        ]
      })
    );
    expect(saveArr.maps[0]!.warehousedUnits).toEqual(arr300);

    const absurd = makeLegacySave({
      maps: [
        {
          ...(makeLegacySave().maps as Record<string, unknown>[])[0],
          warehousedUnits: { "508": MAX_WAREHOUSED_UNITS_EXPANSION + 50_000 }
        }
      ]
    });
    expect(() => migrateSaveFile(absurd)).toThrow(/warehousedUnits/i);
    expect(safeMigrateSaveFile(absurd).success).toBe(false);
  });

  it("migrates real compiled save templates cleanly to schemaVersion 1", () => {
    const mapFiles = [
      "packages/game-data/data/maps/initial1407.json",
      "packages/game-data/data/maps/initial.json",
      "packages/game-data/data/maps/friend_static/AcidCaos.save.json"
    ];

    for (const relPath of mapFiles) {
      const raw = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, relPath), "utf-8")) as unknown;
      const migrated = migrateSaveFile(raw);
      expect(migrated.schemaVersion).toBe(1);
      expect(typeof migrated.privateState.mana).toBe("number");
      expect(Number.isFinite(migrated.privateState.mana)).toBe(true);
    }
  });
});
