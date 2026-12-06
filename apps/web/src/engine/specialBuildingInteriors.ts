export type SpecialBuildingTarget =
  | { kind: "nest"; nestKind: "dragon" | "monster" }
  | { kind: "systems"; tab: "goals" | "market" | "storage" | "graveyard" | "specials" }
  | { kind: "worldMap" }
  | { kind: "collections" }
  | { kind: "specialModal" };

export interface SpecialBuildingInteriorSpec {
  target: SpecialBuildingTarget;
  labelEs: string;
  labelEn: string;
  iconFile: string;
}

/**
 * Single source of truth for mapping special buildings (by item ID and `subcatFunctional`)
 * to their interactive modal/tab and ExtendedPortrait action button configuration.
 */
export function resolveSpecialBuildingInterior(
  itemId: number,
  subcat: number
): SpecialBuildingInteriorSpec | null {
  if (itemId === 1233) {
    return { target: { kind: "nest", nestKind: "dragon" }, labelEs: "ENTRAR", labelEn: "ENTER", iconFile: "dragonnest.png" };
  }
  if (itemId === 1255) {
    return { target: { kind: "nest", nestKind: "monster" }, labelEs: "ENTRAR", labelEn: "ENTER", iconFile: "dragonnest.png" };
  }
  if (subcat === 132 || itemId === 23 || itemId === 188 || itemId === 189 || itemId === 266 || itemId === 352) {
    return { target: { kind: "systems", tab: "market" }, labelEs: "MERCADO", labelEn: "MARKET", iconFile: "market.png" };
  }
  // Altar of Heroes (150) has subcatFunctional 1211, so check it before the graveyard 1211 fallback.
  if (itemId === 150) {
    return { target: { kind: "collections" }, labelEs: "HÉROES", labelEn: "HEROES", iconFile: "allies.png" };
  }
  if (itemId === 218) {
    return { target: { kind: "collections" }, labelEs: "COLECCIÓN", labelEn: "COLLECT", iconFile: "allies.png" };
  }
  if (itemId === 486 || itemId === 239 || subcat === 1211) {
    return { target: { kind: "systems", tab: "graveyard" }, labelEs: "ENTRAR", labelEn: "ENTER", iconFile: "graveyard.png" };
  }
  if (itemId === 1284) {
    return { target: { kind: "systems", tab: "storage" }, labelEs: "ALMACÉN", labelEn: "STORAGE", iconFile: "warehouse.png" };
  }
  if (itemId === 224 || itemId === 343) {
    return { target: { kind: "worldMap" }, labelEs: "PUERTO", labelEn: "HARBOR", iconFile: "harbour.png" };
  }
  if (itemId === 299 || itemId === 344) {
    return { target: { kind: "worldMap" }, labelEs: "ZEPELÍN", labelEn: "ZEPPELIN", iconFile: "zeppelin.png" };
  }
  if (itemId === 1283) {
    return { target: { kind: "worldMap" }, labelEs: "ARENA", labelEn: "ARENA", iconFile: "allies.png" };
  }
  if (itemId === 1530) {
    return { target: { kind: "worldMap" }, labelEs: "FORJA", labelEn: "FORGE", iconFile: "harbour.png" };
  }
  if (itemId === 1529) {
    return { target: { kind: "specialModal" }, labelEs: "ENTRAR", labelEn: "ENTER", iconFile: "soulmixer.png" };
  }
  if (itemId === 1394) {
    return { target: { kind: "specialModal" }, labelEs: "ENTRAR", labelEn: "ENTER", iconFile: "dragonnest.png" };
  }
  if (itemId === 373) {
    return { target: { kind: "specialModal" }, labelEs: "CLIMA", labelEn: "WEATHER", iconFile: "weather.png" };
  }
  if (itemId === 1463) {
    return { target: { kind: "specialModal" }, labelEs: "ENTRAR", labelEn: "ENTER", iconFile: "timemachine.png" };
  }
  if (itemId === 416) {
    return { target: { kind: "specialModal" }, labelEs: "MAGIA", labelEn: "MAGIC", iconFile: "magic.png" };
  }
  if (itemId === 1345 || itemId === 1346) {
    return { target: { kind: "specialModal" }, labelEs: "ENTRAR", labelEn: "ENTER", iconFile: "dragonnest.png" };
  }
  if (itemId === 225) {
    return { target: { kind: "specialModal" }, labelEs: "ENTRAR", labelEn: "ENTER", iconFile: "soulmixer.png" };
  }
  if (itemId === 1410 || subcat === 1611) {
    return { target: { kind: "specialModal" }, labelEs: "ENTRAR", labelEn: "ENTER", iconFile: "dragonnest.png" };
  }
  if (subcat === 139) {
    return { target: { kind: "specialModal" }, labelEs: "ENTRAR", labelEn: "ENTER", iconFile: "allies.png" };
  }
  return null;
}
