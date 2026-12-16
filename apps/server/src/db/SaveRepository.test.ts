import { describe, expect, it } from "vitest";
import type { SaveFile } from "@sef/shared-types";
import { SaveRepository } from "./SaveRepository.js";

const SAMPLE_SAVE: SaveFile = {
  playerInfo: {
    pid: "0",
    name: "Initial",
    pic: "",
    cash: 100,
    completed_tutorial: 0,
    default_map: 0,
    map_names: ["Empire"],
    world_id: 0,
    last_logged_in: 0,
    attacks_won: 0,
    attacks_lost: 0
  },
  maps: [
    {
      id: 0,
      expansions: [13],
      timestamp: 0,
      coins: 1000,
      xp: 125,
      level: 2,
      stone: 250,
      wood: 250,
      food: 250,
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
  privateState: { mana: 20 }
};

describe("SaveRepository (SQLite WAL + Idempotent Packet Deduplication)", () => {
  it("creates, persists, lists, and deduplicates retried command packets", () => {
    const repo = new SaveRepository(":memory:");
    const created = repo.createNewEmpire("Adriel Empire", SAMPLE_SAVE);
    expect(created.playerInfo.pid).toMatch(/^emp_/);
    expect(repo.listPlayers()).toHaveLength(1);

    const loaded = repo.getSave(created.playerInfo.pid);
    expect(loaded?.playerInfo.name).toBe("Adriel Empire");
    expect(loaded?.maps[0]?.coins).toBe(1000);

    // Record packet response & confirm replay lookup
    const resp = {
      result: "ok" as const,
      packetId: "pkt-001",
      replayed: false,
      appliedCount: 1,
      serverTime: 12345
    };
    repo.recordPacketResponse(created.playerInfo.pid, "pkt-001", resp);
    expect(repo.getCachedPacketResponse(created.playerInfo.pid, "pkt-001")?.appliedCount).toBe(1);

    repo.close();
  });

  it("initializes timestamps across all template maps and indexes summary from default_map or activeMapIndex", () => {
    const repo = new SaveRepository(":memory:");
    const multiTemplate: SaveFile = {
      ...structuredClone(SAMPLE_SAVE),
      playerInfo: {
        ...SAMPLE_SAVE.playerInfo,
        default_map: 0,
        map_names: ["Empire", "Troll Camp"]
      },
      maps: [
        structuredClone(SAMPLE_SAVE.maps[0]!),
        {
          ...structuredClone(SAMPLE_SAVE.maps[0]!),
          id: 1,
          race: "t",
          level: 14,
          coins: 7777
        }
      ]
    };

    const created = repo.createNewEmpire("Multimap Empire", multiTemplate, 1);
    expect(created.playerInfo.default_map).toBe(1);
    expect(created.maps[0]!.timestamp).toBeGreaterThan(0);
    expect(created.maps[1]!.timestamp).toBe(created.maps[0]!.timestamp);

    const summaryAfterCreate = repo.listPlayers().find((p) => p.pid === created.playerInfo.pid);
    expect(summaryAfterCreate?.level).toBe(14);
    expect(summaryAfterCreate?.coins).toBe(7777);

    // Explicit activeMapIndex in save() indexes that map while preserving all maps intact
    repo.save(created, false, 0);
    const summaryAfterExplicitZero = repo.listPlayers().find((p) => p.pid === created.playerInfo.pid);
    expect(summaryAfterExplicitZero?.level).toBe(2);
    expect(summaryAfterExplicitZero?.coins).toBe(1000);

    const reloaded = repo.getSave(created.playerInfo.pid);
    expect(reloaded?.maps).toHaveLength(2);
    expect(reloaded?.maps[1]?.coins).toBe(7777);

    repo.close();
  });

  it("stamps schemaVersion 1, normalizes missing mana to 0, preserves >200 warehousedUnits, and rejects schemaVersion 99 (B3-07)", () => {
    const repo = new SaveRepository(":memory:");

    const legacyTemplate = structuredClone(SAMPLE_SAVE);
    delete (legacyTemplate as Record<string, unknown>).schemaVersion;
    delete legacyTemplate.privateState.mana;

    const created = repo.createNewEmpire("Migrated Empire", legacyTemplate);
    expect(created.schemaVersion).toBe(1);
    expect(created.privateState.mana).toBe(0);

    const legacyImportPayload = {
      ...structuredClone(SAMPLE_SAVE),
      playerInfo: { ...SAMPLE_SAVE.playerInfo, pid: "emp_legacy_srv" },
      maps: [
        {
          ...structuredClone(SAMPLE_SAVE.maps[0]!),
          warehousedUnits: { "508": 250 }
        }
      ],
      privateState: {}
    };

    const imported = repo.importSave(legacyImportPayload);
    expect(imported.schemaVersion).toBe(1);
    expect(imported.privateState.mana).toBe(0);
    expect(imported.maps[0]!.warehousedUnits).toHaveLength(250);

    const loaded = repo.getSave("emp_legacy_srv");
    expect(loaded?.schemaVersion).toBe(1);
    expect(loaded?.privateState.mana).toBe(0);
    expect(loaded?.maps[0]?.warehousedUnits).toHaveLength(250);

    expect(() =>
      repo.importSave({
        ...structuredClone(SAMPLE_SAVE),
        schemaVersion: 99
      })
    ).toThrow(/schemaVersion/i);

    repo.close();
  });
});
