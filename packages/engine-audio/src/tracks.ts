export type MusicTrackId =
  | "village"
  | "battle"
  | "assault"
  | "quest"
  | "ship"
  | "survival"
  | "trollcamp";

export const MUSIC_TRACK_FILES: Record<MusicTrackId, string> = {
  village: "Spirit of Eternity.mp3",
  battle: "BATALLA.mp3",
  assault: "ASSAULTS.mp3",
  quest: "QUESTS.mp3",
  ship: "BARCO.mp3",
  survival: "SURVIVAL.mp3",
  trollcamp: "trollcamp_v2.mp3"
};

export const SFX_NAMES = {
  buttonClick: "ButtonClickSound",
  rollOver: "RollOverSound",
  build: "BuildSound",
  finalBuild: "FinalConstruc1Sound",
  buildingMenu: "BuildingMenuSound",
  collect: "Collection2Sound",
  levelUp: "LevelUpSound",
  achievement: "AchievementSound",
  newTown: "NewTownSound",
  sword1: "Sword2Sound",
  sword2: "Sword5Sound",
  archer: "Archer3Sound",
  crossbow: "BallestaSound",
  cannon: "CanonSound",
  fireball: "FireballSound",
  heal: "CurarSound",
  lumber: "Lumber3Sound",
  rock: "Rock6Sound",
  farm: "FarmSound",
  dieMan: "DieManSound",
  dieWoman: "DieWomanSound",
  dieTroll: "MuerteTrol2Sound",
  eagle: "Aguila1Sound",
  ball: "BallSound",
  ship: "Barco2Sound",
  catapultDie: "CatapMuerteSound",
  rockdriller: "RockdrillerSound",
  threeHeadedBeam: "ThreeHeaded_Beam",
  threeHeadedDead: "ThreeHeaded_Dead",
  threeHeadedEnergyBalls: "ThreeHeaded_EnergyBalls",
  threeHeadedGroarBig: "ThreeHeaded_GroarBig",
  threeHeadedGroarSmall: "ThreeHeaded_GroarSmall",
  threeHeadedMove: "ThreeHeaded_Move",
  threeHeadedPoison: "ThreeHeaded_Poison",
  threeHeadedWhirlwind: "ThreeHeaded_Whirlwind"
} as const;

export type SfxName = (typeof SFX_NAMES)[keyof typeof SFX_NAMES];

export type ContextualMusicMode = "village" | "quest" | "survival" | "pvp" | "visit";

export interface ContextualMusicInput {
  mode: ContextualMusicMode;
  biome?: string;
  mapRace?: string;
  inCombat?: boolean;
  trollEnemyCount?: number;
  totalCombatEnemies?: number;
  navalItemCount?: number;
}

export function resolveContextualMusicTrack(ctx: ContextualMusicInput): MusicTrackId {
  switch (ctx.mode) {
    case "survival":
      return "survival";
    case "pvp":
      return "assault";
    case "quest": {
      if (ctx.biome === "terrenomar2" || (ctx.navalItemCount ?? 0) >= 3) {
        return "ship";
      }
      const trollCount = ctx.trollEnemyCount ?? 0;
      const totalCombat = ctx.totalCombatEnemies ?? 0;
      if (ctx.mapRace === "t" || (trollCount > 0 && totalCombat > 0 && trollCount * 2 >= totalCombat)) {
        return "trollcamp";
      }
      return "quest";
    }
    case "village":
      if (ctx.inCombat === true) {
        return "battle";
      }
      if (ctx.biome === "terrenomar2") {
        return "ship";
      }
      if (ctx.mapRace === "t") {
        return "trollcamp";
      }
      return "village";
    case "visit":
      if (ctx.biome === "terrenomar2") {
        return "ship";
      }
      if (ctx.mapRace === "t") {
        return "trollcamp";
      }
      return "village";
  }
}
