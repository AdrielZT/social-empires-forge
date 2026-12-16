import { z } from "zod";

export const LocaleSchema = z.enum(["es", "en"]);
export type Locale = z.infer<typeof LocaleSchema>;

export const RaceSchema = z.enum(["h", "n", "a", "t", "e"]);
export type Race = z.infer<typeof RaceSchema>;

export const CostTypeSchema = z.enum(["g", "w", "s", "f", "c", ""]);
export type CostType = z.infer<typeof CostTypeSchema>;

export const ItemTypeSchema = z.enum(["b", "u"]);
export type ItemType = z.infer<typeof ItemTypeSchema>;

export const GameItemSchema = z.object({
  id: z.number().int(),
  inStore: z.boolean(),
  name: z.string(),
  type: ItemTypeSchema,
  cost: z.number(),
  costType: CostTypeSchema,
  xp: z.number(),
  groups: z.string(),
  trains: z.number().int(),
  upgradesTo: z.number().int(),
  displayOrder: z.number().int(),
  activation: z.number(),
  expiration: z.number(),
  collect: z.number(),
  collectType: CostTypeSchema,
  collectXp: z.number(),
  categoryId: z.number().int(),
  subcategoryId: z.number().int(),
  subcatFunctional: z.number().int(),
  minLevel: z.number().int(),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  maxFrame: z.number().int().min(1),
  giftable: z.boolean(),
  imgName: z.string(),
  elevation: z.number(),
  unitCapacity: z.number().int(),
  attack: z.number(),
  defense: z.number(),
  life: z.number(),
  velocity: z.number(),
  attackRange: z.number(),
  attackInterval: z.number(),
  newItem: z.boolean(),
  population: z.number(),
  giftLevel: z.number().int(),
  costUnitCash: z.number(),
  race: RaceSchema,
  flying: z.boolean(),
  protect: z.number(),
  potion: z.number(),
  unitsLimit: z.number().int(),
  storeGroups: z.string(),
  storeLevel: z.number().int(),
  onlyMobile: z.boolean()
});
export type GameItem = z.infer<typeof GameItemSchema>;

export const LevelDefSchema = z.object({
  level: z.union([z.number(), z.string()]).optional(),
  name: z.string().default(""),
  exp_required: z.union([z.number(), z.string()]).transform((v) => Number(v) || 0),
  reward_type: CostTypeSchema.default("c"),
  reward_amount: z.union([z.number(), z.string()]).transform((v) => Number(v) || 0)
});
export type LevelDef = z.infer<typeof LevelDefSchema>;

export const MagicSpellDefSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  mana: z.number().int(),
  description: z.string(),
  minLevel: z.number().int().default(1),
  imgName: z.string().default(""),
  unlockCostCash: z.number().default(0),
  unlockCostGold: z.number().default(0),
  cooldown: z.number().default(0)
});
export type MagicSpellDef = z.infer<typeof MagicSpellDefSchema>;

export const GoalDefSchema = z.object({
  id: z.number().int(),
  types: z.string(),
  reward: z.number(),
  title: z.string(),
  description: z.string(),
  orders: z.number().int(),
  instructions: z.string(),
  minLevel: z.number().int(),
  image: z.string(),
  characters: z.string(),
  params: z.record(z.string(), z.unknown())
});
export type GoalDef = z.infer<typeof GoalDefSchema>;

export const TerrainSkinSchema = z.enum([
  "terreno",
  "terrenodesierto",
  "terrenohielo",
  "terrenomar2",
  "terrenomineral",
  "terrenonubes",
  "terrenoselva",
  "islandbigboss3"
]);
export type TerrainSkin = z.infer<typeof TerrainSkinSchema>;

/**
 * Exact save item tuple format from Social Empires 1.4.07 (`maps[n].items`):
 * [itemId, tx, ty, orientation, timestamp, level, garrisonUnits[], attrs{}]
 */
export const RawMapItemTupleSchema = z.tuple([
  z.number().int(),
  z.number().int(),
  z.number().int(),
  z.number().int(),
  z.number(),
  z.number().int(),
  z.array(z.number().int()),
  z.record(z.string(), z.unknown())
]);
export type RawMapItemTuple = z.infer<typeof RawMapItemTupleSchema>;

const phpRecordNum = z
  .union([z.record(z.string(), z.coerce.number()), z.array(z.unknown()).transform(() => ({} as Record<string, number>))])
  .default({});

const phpRecordAny = z
  .union([z.record(z.string(), z.unknown()), z.array(z.unknown()).transform(() => ({} as Record<string, unknown>))])
  .default({});

export const CURRENT_SAVE_SCHEMA_VERSION = 1 as const;
export const MAX_WAREHOUSED_UNITS_EXPANSION = 50_000;

const warehousedUnitsField = z
  .union([
    z.array(z.number().int()),
    z.record(z.string(), z.unknown()).transform((rec, ctx) => {
      const out: number[] = [];
      for (const [k, v] of Object.entries(rec)) {
        const id = Number(k);
        const cnt = Number(v);
        if (Number.isInteger(id) && Number.isFinite(cnt) && cnt > 0) {
          const count = Math.floor(cnt);
          if (out.length + count > MAX_WAREHOUSED_UNITS_EXPANSION) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `warehousedUnits exceeds maximum supported expansion (${MAX_WAREHOUSED_UNITS_EXPANSION})`
            });
            return z.NEVER;
          }
          for (let i = 0; i < count; i++) out.push(id);
        }
      }
      return out;
    })
  ])
  .default([]);

export const MapStateSchema = z
  .object({
    id: z.number().int().default(0),
    expansions: z.array(z.number().int()).default([13]),
    timestamp: z.number().default(0),
    coins: z.number().default(0),
    xp: z.number().default(0),
    level: z.number().int().default(1),
    stone: z.number().default(0),
    wood: z.number().default(0),
    food: z.number().default(0),
    race: z.string().default("h"),
    skin: z.number().int().default(0),
    idCurrentTreasure: z.number().int().default(0),
    timestampLastTreasure: z.number().default(0),
    resourcesTraded: phpRecordNum,
    receivedAssists: phpRecordAny,
    increasedPopulation: z.number().int().default(0),
    questTimes: phpRecordNum,
    lastQuestTimes: phpRecordNum,
    items: z.array(RawMapItemTupleSchema).default([]),
    warehousedUnits: warehousedUnitsField,
    store: phpRecordNum
  })
  .passthrough();
export type MapState = z.infer<typeof MapStateSchema>;

export const SaveFileSchema = z
  .object({
    schemaVersion: z.number().int().min(1).max(CURRENT_SAVE_SCHEMA_VERSION).optional(),
    playerInfo: z
      .object({
        pid: z.union([z.string(), z.number()]).transform(String),
        name: z.string().default("Emperador"),
        pic: z.string().nullable().default("").transform((v) => v ?? ""),
        cash: z.number().default(0),
        completed_tutorial: z.union([z.number(), z.boolean()]).default(0),
        default_map: z.number().int().default(0),
        map_names: z.array(z.string()).default(["My Empire"]),
        world_id: z.number().int().nullable().default(0),
        last_logged_in: z.number().default(0),
        attacks_won: z.number().int().default(0),
        attacks_lost: z.number().int().default(0)
      })
      .passthrough(),
    maps: z.array(MapStateSchema),
    privateState: phpRecordAny
  })
  .passthrough();
export type SaveFile = z.infer<typeof SaveFileSchema>;
export type MigratedSaveFile = SaveFile & { schemaVersion: number };

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function normalizePrivateStateMana(privateState: Record<string, unknown>): void {
  const rawMana = privateState.mana;
  if (rawMana === undefined || rawMana === null || rawMana === "") {
    privateState.mana = 0;
    return;
  }
  const n = Number(rawMana);
  privateState.mana = Number.isFinite(n) && n >= 0 ? n : 0;
}

type SaveMigrationStep = (draft: Record<string, unknown>) => Record<string, unknown>;

const SAVE_MIGRATIONS: Readonly<Record<number, SaveMigrationStep>> = {
  0: (draft) => {
    if (draft.privateState === undefined || Array.isArray(draft.privateState)) {
      draft.privateState = {};
    }
    if (isPlainObject(draft.privateState)) {
      const nextPrivateState = { ...draft.privateState };
      normalizePrivateStateMana(nextPrivateState);
      draft.privateState = nextPrivateState;
    }
    draft.schemaVersion = 1;
    return draft;
  }
};

export function migrateSaveFile(raw: unknown): MigratedSaveFile {
  if (!isPlainObject(raw)) {
    SaveFileSchema.parse(raw);
    throw new Error("Invalid save file root");
  }

  const rawVersion = raw.schemaVersion;
  let version: number;
  if (rawVersion === undefined) {
    version = 0;
  } else if (typeof rawVersion !== "number" || !Number.isInteger(rawVersion) || rawVersion < 0) {
    throw new Error(`Invalid save schemaVersion: ${String(rawVersion)}`);
  } else if (rawVersion > CURRENT_SAVE_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported save schemaVersion ${rawVersion} (max supported: ${CURRENT_SAVE_SCHEMA_VERSION})`
    );
  } else {
    version = rawVersion;
  }

  let draft = structuredClone(raw);
  while (version < CURRENT_SAVE_SCHEMA_VERSION) {
    const step = SAVE_MIGRATIONS[version];
    if (!step) {
      throw new Error(`Missing save migration step from schemaVersion ${version}`);
    }
    draft = step(draft);
    version += 1;
  }

  if (draft.privateState === undefined || Array.isArray(draft.privateState)) {
    draft.privateState = {};
  }
  if (isPlainObject(draft.privateState)) {
    normalizePrivateStateMana(draft.privateState);
  }

  const parsed = SaveFileSchema.parse(draft);
  return {
    ...parsed,
    schemaVersion: CURRENT_SAVE_SCHEMA_VERSION
  };
}

export function safeMigrateSaveFile(
  raw: unknown
): { success: true; data: MigratedSaveFile } | { success: false; error: Error } {
  try {
    return { success: true, data: migrateSaveFile(raw) };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err : new Error(String(err))
    };
  }
}
