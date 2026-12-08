# PARITY_CHECKLIST.md — Auditoría Exhaustiva de Paridad 1:1 (Social Empires Forge 1.4.07)

> **Tipo de documento:** Auditoría técnica de solo lectura sobre `main` (`e223430`, `2026-12-06`) y el paquete de assets compilados `assets-v1.4.07-v4` (`social-empires-forge-assets-1.4.07-v4.tar.gz`).  
> **Propósito:** Hoja de ruta ejecutable bloque por bloque (Bloques 1 a 6) previa al Bloque 7 (Cuentas de Usuario, Backend y Migración desde `IndexedDB`), cumpliendo la Sección 6 de `AGENTS.md`.  
> **Convenciones de etiquetas:**
> - `[CRÍTICO 1:1]` — Bug real, divergencia de reglas 1.4.07 o mecánica rota/incompleta que rompe la paridad funcional.
> - `[VISUAL/UI]` — Brecha de fidelidad visual, animación, audio o interfaz respecto al juego clásico Flash 1.4.07.
> - `[PREP EXPANSIÓN]` — Deuda técnica de hardcoding, `maps[0]` o acoplamiento que bloquea el sistema multimapa (estilo Galaxy Life) o futuras civilizaciones.
> - `[REQUIERE PRUEBA VISUAL]` — Aspecto que no puede validarse sin ejecutar el juego en navegador y comparar visualmente.

---

## 1. Inventario Real de Datos (`1.4.07`) y Potencial de Expansión

### 1.1 Conteo Real del Catálogo Compilado (`packages/game-data/data/`)

Verificado directamente sobre los archivos JSON de `packages/game-data/data/` (`metadata.json`: `targetVersion: "1.4.07"`, `upstreamCommit: "54df29e"`):

| Recurso / Archivo | Conteo Real | Desglose y Estado de Uso en Runtime |
|---|---:|---|
| `items.json` | **1,786** | **1,015** edificios (`type: "b"`) + **771** unidades (`type: "u"`). `191` con `inStore: true`; `1,666` `imgName` únicos; `224` edificios con `trains > 0`; `0` edificios no cuadrados (`width !== height`). |
| `unit_behaviors.json` | **771** | Cubre 100% de unidades: `263` `isounit`, `302` `delegate`, `206` `group_default`. `467` unidades con especiales (`780` ataques especiales en `10` tipos), `224` con `hasLimitBar: true`. |
| `magics.json` | **15** | IDs `2..16` (todos implementados en `BattleEngine.castMagicSpell`, pero sin gating de `minLevel`/compra en UI). |
| `collections.json` | **128** | IDs `1..128` cargadas en `CollectionsModal.tsx` (nota: `SystemsModal.tsx:339` aún muestra texto obsoleto `"62"`). |
| `goals.json` | **206** | `205` objetivos válidos (`id: 0` es `"none"`) de `43` `types` distintos. Sin evaluador automático; UI muestra solo los primeros 40. |
| `missions.json` | **228** | **Huérfano en cliente:** expuesto en `apps/server/src/index.ts:170`, pero `0` consumidores en `apps/web` y `packages/engine-sim`. |
| `maps/` (total archivos) | **43** | `5` raíz (`initial.json`, `initial1407.json`, `Arthur30.json`, `Arthur31.json`, `Arthur32.json`), `1` amigo (`friend_static/AcidCaos.save.json`), `36` quests (`maps/quests/`), `1` override 1.4.07 (`maps/quests_1407/100000003.save.json`). **Nota:** `100000002.save.json` y `100000040.save.json` contienen `maps.length === 2`. |
| `levels.json` | **100** | Niveles `1..100` (usado en `applyCommand.ts` y `LevelUpModal.tsx`). |
| `expansion_prices.json` | **8** | 8 escalones de precio (`4,000..500,000` Oro / `20..60` Cash / `1..16` vecinos) para las 8 parcelas comprables del 3×3 central. |
| `globals.json` | **140 claves** | Constantes económicas y de sistemas (`HEROES`, `COLLECT_VARIABLE_IDS`, `MARKET_*`, `TIME_MACHINE`, `DRAGON_RIDERS`, `DRAGONS`, `WAREHOUSE_CAPACITIES`, `GRAVEYARD_*`, `DAILY_BONUS_CONFIG`, etc.) mayormente ignoradas por el código TS. |
| `localization_en.json` / `localization_es.json` | **1,942 / 47** | Cobertura ES mínima en catálogo (`47` claves vs `1,942` en EN). |
| `categories.json` | **7** | **Huérfano en runtime:** `ShopModal.tsx` hardcodea pestañas y subfiltros en lugar de leer este archivo. |
| `honor_levels.json` | **15** | **Huérfano en runtime:** 15 rangos PvP sin uso en `applyCommand.ts` ni UI. |
| `avatars.json` | **43** | **Huérfano en runtime:** `App.tsx:170` hardcodea `thumbrey.jpg`. |
| `darts_items.json` | **33** | **Huérfano en runtime:** `SystemsModal.tsx:41-50` usa 3 premios de oro hardcodeados. |
| `offer_packs.json` | **65** | **Huérfano en runtime:** sin comando ni UI de packs. |
| `shop_rotation.json` | **1 objeto (14 facciones)** | **Huérfano en runtime:** sin integración en `ShopModal.tsx`. |
| `social_items.json` | **31** | **Huérfano en runtime:** edificios sociales con requisitos de trabajadores/amigos sin lógica ni UI. |

### 1.2 Inventario de Assets Disponibles para Facciones Futuras (Potencial de Expansión)

Distribución nativa del campo `race` en `items.json`:
- **`h` (Humanos / Imperio base):** `1,381` ítems (`682` unidades, `699` edificios)
- **`n` (Neutrales / Naturaleza / Recursos):** `183` ítems (`7` unidades, `176` edificios)
- **`t` (Trolls / Facción enemiga clásica):** `104` ítems (`32` unidades, `72` edificios — incluye `Troll Hall I–III`, `Troll Farm`, `Troll Tower`, `Troll Wall`, `Troll Mill`, `Troll Market`, `Troll Harbour`, `Troll Zeppelin`)
- **`a` (Maravillas / Especiales compartidos):** `75` ítems (`7` unidades, `68` edificios)
- **`e` (Jefes / Monstruos enemigos):** `43` ítems (`43` unidades, `0` edificios)

Conteo específico por temática de facción futura ya presente en `packages/game-data/data/items.json` (con sprites compilados en `assets-v1.4.07-v4`):

| Facción Futura | Total Ítems | Unidades (`u`) | Edificios (`b`) | Ejemplos Reales ya en Catálogo (`id:name`) |
|---|---:|---:|---:|---|
| **Orcos / Trolls (conjunto completo: `race="t"` + Orcos/Goblins/Ogros)** | **143** | **50** | **93** | `289:Troll Hall I`, `290:Troll Farm I`, `335:Troll Market I`, `1433:Crusher Orc Barrack`, `1441:Dark Orc Mill`, `1442:Dark Orc Wall`, `1443:Dark Orc Tower`, `1444:Dark Orc Field`, `1445:Dark Orc House`, `887:Orc Dragon`, `2046:TNT Orc` |
| ↳ *Solo etiqueta estricta **Orc** (`orc` en nombre/`imgName`)* | *36* | *16* | *20* | Set completo *Dark Orc* (casa, molino, muralla, torre, campo, 4 cuarteles, decoraciones) + dragones/unidades orcas |
| ↳ *Solo facción nativa **Troll** (`race === "t"`)* | *104* | *32* | *72* | Civilización completa jugable en datos (Town Hall, casas, granjas, molinos, minas, mercado, puerto, zepelín, torres, murallas, tropas) |
| **Infernales / Demonios** | **72** | **45** | **27** | `473:Infernal Wall`, `474:Infernal Tower`, `475:Infernal Field`, `476:Infernal Barracks`, `477:Infernal Quarters`, `478:Infernal Archery`, `479:Infernal Stables`, `484:Infernal Halberdiery`, `485:Infernal Headquarters`, `644:Infernal Warrior`, `645:Infernal Demon`, `650:Balrog`, `1530:Hell's Forge Island` |
| **Celestiales / Ángeles** | **25** | **12** | **13** | `1215:Celestial Shrine`, `1216:Celestial Archery`, `1217:Celestial Barracks`, `1218:Celestial Wall`, `1219:Celestial Tower`, `1220:Celestial Field`, `1221:Celestial House`, `1226:Celestial Mill`, `699:Celestial Priest`, `701:Celestial Soldier`, `702:Celestial Mech`, `703:Celestial Archer`, `711:Celestial Supreme`, `886:Megahealing Angel`, `554:Valkyrie` |
| *Temáticas adicionales ya disponibles* | — | — | — | **Egipto:** `24` (`10u`/`14b`); **Samurái/Asia:** `24` (`11u`/`13b`); **Vikingos:** `17` (`3u`/`14b`); **Azteca/Maya:** `17` (`2u`/`15b`); **Atlantis:** `15` (`6u`/`9b`) |

> **Conclusión de expansión:** Ya existen sets arquitectónicos y militares completos en `items.json` + sprites WebP para **Trolls/Orcos** (`143`), **Infernales/Demonios** (`72`) y **Celestiales/Ángeles** (`25`, con todos los edificios base de ciudad: casa, campo, molino, muralla, torre, cuartel, arquería, santuario). No hace falta producir arte desde cero para el primer despliegue multimapa.

### 1.3 Mapa Exacto de Bloqueadores Multimapa (`maps[0]` Hardcodeado)

Hoy existen **9 archivos de producción (23 puntos exactos)** donde el motor lee o escribe `maps[0]` en lugar de resolver `activeMapIndex` / `mapId`:

| Archivo | Línea(s) | Función / Componente | Uso Actual |
|---|---|---|---|
| `apps/web/src/engine/GameController.ts` | `196` | `findSaveTuple` | `useGameStore.getState().activeSave?.maps[0]` |
| `apps/web/src/engine/GameController.ts` | `239` | `loadPersistentVillage` | `const map0 = save.maps[0]` |
| `apps/web/src/engine/GameController.ts` | `603, 621, 649` | `startBattleMap` | `enemySave.maps[0]` (ignora mapa 2 en quests multi-mapa) y `save.maps[0]` (ejército del jugador) |
| `apps/web/src/engine/GameController.ts` | `736` | `startSurvivalArena` | `save.maps[0]?.items` |
| `apps/web/src/engine/GameController.ts` | `835, 855` | `visitNeighbor` | `targetSave.maps[0]` |
| `apps/web/src/engine/GameController.ts` | `1114, 1117` | `hatchNestCreature` | `activeSave?.maps[0]?.items` |
| `apps/web/src/engine/GameController.ts` | `1799, 1801` | `checkRegeneratingNodes` | `store.activeSave.maps[0].items` |
| `apps/web/src/store/gameStore.ts` | `246` | `computeResourcesFromSave` | `const map0 = save.maps[0]` |
| `apps/web/src/api/gameApi.ts` | `158` | `toRecord` | `const map0 = save.maps[0]` (índice de nivel/recursos en IndexedDB) |
| `apps/web/src/api/gameApi.ts` | `437-438` | `createSave` | `cloned.maps[0].timestamp = now` |
| `apps/server/src/db/SaveRepository.ts` | `101-102` | `createNewEmpire` | `cloned.maps[0].timestamp = now` |
| `apps/server/src/db/SaveRepository.ts` | `119` | `save` | `const map0 = saveFile.maps[0]` (metadatos SQLite `level/coins`) |
| `apps/web/src/components/ShopModal.tsx` | `67` | `ShopModal` | `activeSave?.maps[0]?.race ?? "h"` |
| `apps/web/src/components/LevelUpModal.tsx` | `22` | `LevelUpModal` | `activeSave?.maps[0]?.race ?? "h"` |
| `apps/web/src/components/SystemsModal.tsx` | `22` | `SystemsModal` | `const map0 = activeSave?.maps[0]` |
| `apps/web/src/components/CollectionsModal.tsx` | `55` | `CollectionsModal` | `const map0 = activeSave?.maps[0]` |
| `packages/engine-sim/src/commands/applyCommand.ts` | `196, 779` | `applyCommand` / `name_map` | Usa `default_map ?? 0` con fallback `save.maps[0]` (`196`), pero `name_map` (`779`) hardcodea `save.playerInfo.map_names[0]` |

### 1.4 Inventario de IDs, Subcategorías y Listas Fijas Hardcodeadas en TypeScript

| Archivo | Líneas | Símbolos / Reglas Hardcodeadas | Problema / Fuente de Datos Destino |
|---|---|---|---|
| `packages/engine-render/src/IsoRenderer.ts` | `15-18, 259-261, 290, 667, 680, 1280-1299` | `SUBCAT_BUILDING_FARM = 122`, `SUBCAT_BUILDING_RANCH = 123`, `SUBCAT_RESOURCE_TREE = 125`, `BIOME_TREE_SPRITES`, textos `"EN VENTA"` / `"Clic para comprar"` sin i18n, timeline farm `1..44`. | Duplica subcategorías de `engine-sim`; debería guiarse por `animMode` / contrato `RenderEntityData` + `locale`. |
| `packages/engine-sim/src/economy/formulas.ts` | `3-46, 159-165` | `COLLECT_VARIABLE_IDS`, `DRAGON_NEST_IDS`, `MONSTER_NEST_IDS`, costos de nido, `PEASANT_IDS`, `BUILDING_BLACKSMITH_IDS = [18]` (**BUG: 18 es Stone Mine III, no 22**), `BLACKSMITH_DISCOUNT_SUBCATS = [72,73,74]` (**BUG: Healer/Settler/Cow**), `UNIVERSITY_DISCOUNT_SUBCATS = [75]` (**BUG: Sheep**), `DEFAULT_MARKET_CONFIG`. | Duplica o contradice `globals.json` e `items.json`; descuentos de Herrería y Universidad están rotos. |
| `packages/engine-sim/src/commands/applyCommand.ts` | `82-85, 413-419, 797, 1209-1211, 1279, 1331-1375` | `NON_GRAVEYARD_UNIT_IDS`, `NON_GRAVEYARD_SUBCATS = [76,77,78,79]` (**BUG: excluye 412 tropas/héroes en vez de animales 74/75/88/90**), `HERO_UNIT_IDS`, `SUBCAT_FARM`, rewards de `neighbor_assist`, `bahamutId = 749` (**BUG: 749 es Medusa, Bahamut Supremo es 2003**), `stepCosts` de Bahamut. | Debe leer `globals.json` y un contrato de configuración de edificios/rituales en `packages/game-data/data/`. |
| `apps/web/src/api/paths.ts` | `7-56` | `PNG_THUMB_STEMS` (`11`), `SPRITE_FALLBACK_THUMBS` (`73`), `NO_THUMB_OR_SPRITE` (`56`). | Listas estáticas acopladas a la corrida actual del asset pipeline; deben generarse en un JSON de índice de assets (`assets/generated/manifest.json` o `thumbs-index.json`). |
| `apps/web/src/engine/GameController.ts` | `52-70, 112-136, 631, 660, 677-696, 740, 777, 805, 847, 1228, 1235, 2028-2074` | `WILD_NEUTRAL_SUBCATS`, `ALL_BIOME_SKINS` (duplicado 4 veces en el repo), `isVillagerEntity`, `SURVIVAL_BIOMES`, `SPELL_COLORS`, `subcatFunctional === 112` (0 ítems), vanguardias `[508..649]`, `enemyPool`, cooldown pasivo `30000` ms, IDs `1233/1255/500/501`. | Debe centralizarse en `packages/game-data/data/` y `packages/engine-sim`. |
| `apps/web/src/engine/specialBuildingInteriors.ts` | `23-83` | 27 IDs de edificios + subcats `132, 139, 1211, 1611` + etiquetas ES/EN + `iconFile`. | Debe migrar a tabla de datos declarativa en `packages/game-data/data/special_buildings.json`. |
| `apps/web/src/components/ExtendedPortrait.tsx` | `16-25, 77-94` | `TRAINABLE_BY_SUBCAT` (**BUG: `111` son Casas y `112..115` no existen**), heurísticas por nombre `.includes("barracks"/"stable")`. | Debe leer `def.trains` (y reglas por subcat reales `311/321/331/341/135/133`) desde datos. |
| `apps/web/src/components/ShopModal.tsx` | `19-36` | `STORE_TABS` y `SUBCAT_FILTERS` solo para tab `"1"` con IDs `1529, 1233, 1255, 1394`. | Debe leer `packages/game-data/data/categories.json`. |
| `apps/web/src/components/SpecialBuildingModal.tsx` | `7-15, 39-40, 51-61, 193, 276-277, 314-321` | `BAHAMUT_STEPS`, IDs `508/510/749/1529/1394/373/266/352`, biomas inline. | Debe consumir configuración compartida desde datos/contratos. |
| `packages/engine-sim/src/combat/BattleEngine.ts` | `41-57, 308-351, 1818` | `SUBCAT_BUILDING_MINE = 121` / `SUBCAT_BUILDING_MILL = 124` (**intercambiados** respecto a `items.json`), `RANCH_*_IDS`, overrides de `533`/`535`, fallback summon `508`. | Corregir nombres de constantes y mover overrides de unidades a `unit_behaviors.json`. |

---

## 2. Auditoría Exhaustiva por Bloques (Bloques 1 a 6)

---

### Bloque 1: Assets, Sprites, Animaciones y Audio

#### 1. Estado actual real
- **Cobertura de sprites (`assets-v1.4.07-v4`):** De los `1,666` `imgName` únicos en `items.json`, **`1,570` existen** como pares `.atlas.json` + `.webp` (`0` errores de extracción, `0` frames de tamaño `0×0`, `0` clips vacíos, `0` atlases `> 4096px`, `0` `caseMismatches`). Además existen `19` atlases extra (`17` efectos `magic_*` + `2` `viralCross*`).
- **Cobertura en mapas y tienda:** `0` ítems `inStore: true` carecen de sprite y `0` ítems usados en los 43 mapas de `packages/game-data/data/maps/` carecen de sprite. Los `96` `imgName` sin atlas son `40` ítems exclusivos mobile/iPhone (`id 49987..50030`, que sí tienen `.jpg` en `ui/thumbs/`) y `56` ítems sin SWF ni thumb en upstream 1.4.07 (en `NO_THUMB_OR_SPRITE`).
- **Cobertura de thumbnails vs `paths.ts`:** Actualmente **0 HTTP 404** verificados (`11` `.png`, `73` fallbacks por sprite, `56` sin asset con escudo SVG limpio en `ItemThumb.tsx`).
- **Motor de carga y animación:** `AtlasLoader.ts` carga bajo demanda con caché LRU (`maxLoaded = 340`, evitando expulsar `terreno*` e `islandbigboss3`). `IsoRenderer.ts` implementa 8 direcciones con espejo horizontal (`directionFrame`/`directionScaleX`), compensación `1 / packScale` (`IsoRenderer.ts:1339-1340`), línea temporal de 45 frames para granjas, árboles por bioma (`BIOME_TREE_SPRITES`), ranchos y `animMode: "loop"` (`128` edificios).
- **Audio:** `AudioManager.ts` + `tracks.ts` cargan Web Audio API para SFX (con throttling `45ms` y cap `4` voces) y `<audio>` HTML5 con crossfade para música. En `v4` hay `7` pistas musicales y `35` SFX extraídos.
- **Problemas severos verificados:**
  1. **Borrosidad masiva por `packScale` agresivo (`max_dim = 2048`):** `extract_sprites.py:861`, `patch_animated_buildings.py:239`, `pack_vector_frames.py:92` y `patch_vector_units.py:354` comprimen los frames para caber en `2048×2048`. Resultado verificado en `v4`: **`300` sprites tienen `packScale < 0.50`** (`262` unidades — dragones épicos/antiguos, dioses, colosos, Bahamuts — y `38` edificios), y **`142` caen por debajo de `0.25`** (hasta `0.1772` en `1304_gradas` y `0.1786` en `2360_bullArmorDragon`, forzando un **upscale bilinear de 5.64×** en WebGL).
  2. **4 biomas de terreno borrosos (`~3×` upscale) + `islandbigboss3` distorsionado (`5×`):** `terrenodesierto` (`712×357`, `packScale 0.3289`), `terrenohielo` (`748×375`, `0.3455`), `terrenomineral` (`748×374`, `0.3461`) y `terrenoselva` (`747×374`, `0.3460`) se estiran en `IsoRenderer.setBiome()` (`:588-589`) a `2160×1080 px`. Peor aún, `islandbigboss3` mide `433×304 px` y se estira a `2160×1080` (aspect ratio roto).
  3. **17 atlases `magic_*` compilados pero sin usar:** `IsoRenderer.spawnSpellBurst()` (`:523-538`) y `updateVfx()` (`:1220-1236`) dibujan elipses planas con `PIXI.Graphics` en vez de reproducir `magic_fire`, `magic_frozen`, `magic_heal`, `magic_black_hole`, `magic_poison`, etc.
  4. **Audio subutilizado y sin persistencia:** `13` de los `35` SFX en `audio/sfx/` no están en `SFX_NAMES` (`tracks.ts:20-43`), `3` pistas de música (`BATALLA.mp3`, `BARCO.mp3`, `trollcamp_v2.mp3`) nunca se disparan, `AudioManager.ts` no memoriza SFX 404 ni persiste preferencias de mute/volumen en `localStorage`, y `packages/engine-audio` tiene `0` tests.

#### 2. Lista de brechas clasificadas
- `[CRÍTICO 1:1]` **Borrosidad severa en 300 sprites (`packScale < 0.50`, 142 con `< 0.25` hasta `0.177`)** causada por `max_dim = 2048` en `tools/asset-pipeline/src/extract_sprites.py:861`, `patch_animated_buildings.py:239`, `pack_vector_frames.py:92` y `patch_vector_units.py:354`.
- `[CRÍTICO 1:1]` **4 biomas de terreno empaquetados a ~1/3 de resolución (`712–748 px` estirados a `2160 px`)** (`terrenodesierto`, `terrenohielo`, `terrenomineral`, `terrenoselva`) e `islandbigboss3` (`433×304` estirado a `2160×1080`) en `extract_sprites.py:861` y `packages/engine-render/src/IsoRenderer.ts:586-590`.
- `[VISUAL/UI]` **Efectos de los 15 hechizos no usan los 17 atlases `magic_*.atlas.json` ya compilados:** `IsoRenderer.ts:523-538, 1220-1236` dibuja círculos procedurales en lugar de animar el sprite real del hechizo. `[REQUIERE PRUEBA VISUAL]`
- `[VISUAL/UI]` **Proyectiles procedurales (`PIXI.Graphics`) y falta de animaciones/estados visuales de `dizzy` y `burn`:** `IsoRenderer.renderProjectiles()` (`:1164-1194`) solo dibuja líneas/círculos y `updateStatusOverlays()` (`:924-927`) ignora `dizzy` y `burn`. `[REQUIERE PRUEBA VISUAL]`
- `[VISUAL/UI]` **Pivotes isométricos de unidades/edificios con `packScale < 1` y edificios de baja resolución nativa (`1283_survival_arena` `116×183` en 4×4, `prisonarthur`, `496_demonic`):** requieren calibración contra `IsoElement.as`. `[REQUIERE PRUEBA VISUAL]`
- `[VISUAL/UI]` **Audio incompleto y sin persistencia de usuario:** `packages/engine-audio/src/tracks.ts:20-43` omite 13 SFX extraídos (`ThreeHeaded_*`, `Aguila1Sound`, `BallSound`, `Barco2Sound`, `CatapMuerteSound`, `RockdrillerSound`); `GameController.ts` nunca reproduce `battle`, `ship` ni `trollcamp`; `AudioManager.ts` no guarda volumen/mute en `localStorage` ni cachea 404 de SFX; `0` tests en `packages/engine-audio`.
- `[VISUAL/UI]` **Unidades especiales sin clips de movimiento/ataque/muerte:** `1254_eggphoenix`, `1282_eggbluephoenix`, `2110_souls_whirlwinds` carecen de `f6..f20`, y `carretacaballo` (`506`) carece de `f11..f20` (comportamiento esperado en huevos/carreta, pero requiere verificación visual en combate/movimiento). `[REQUIERE PRUEBA VISUAL]`
- `[PREP EXPANSIÓN]` **Listas estáticas de assets hardcodeadas en `apps/web/src/api/paths.ts:7-56`** (`PNG_THUMB_STEMS`, `SPRITE_FALLBACK_THUMBS`, `NO_THUMB_OR_SPRITE`) y subcategorías hardcodeadas en `IsoRenderer.ts:15-18` (`SUBCAT_BUILDING_FARM/RANCH/TREE`, `BIOME_TREE_SPRITES`) en vez de leerse de manifiestos/datos generados.

#### 3. Referencias visuales requeridas del usuario
- Captura de dragones grandes / dioses / colosos (ej. `Bahamut`, `Bull Armor Dragon`, `Godzilla`) en aldea clásica para validar escala y nitidez objetivo tras subir `max_dim` a `4096`.
- Captura de los biomas **Desierto, Hielo, Selva y Mineral** en el juego clásico para validar nitidez y continuidad de mosaicos 20×20.
- Captura en combate de **hechizos mágicos** (`Fire Havoc`, `Deadly Frostbite`, `Sacred Rain`, `Black Hole`) y barras de vida / números flotantes clásicos para calibrar los VFX de `magic_*.atlas.json`.

#### 4. Sub-tickets atómicos sugeridos (priorizados)
- [x] **B1-01 (`fix/atlas-4096-sharpness`):** Subir `max_dim` de `2048` a `4096` (y separar frame-0 de terreno en `terrenodesierto/hielo/mineral/selva` a `2160×1080` nativo `packScale=1.0`, más deduplicación de frames idénticos) en `tools/asset-pipeline/src/extract_sprites.py`, `patch_animated_buildings.py`, `pack_vector_frames.py` y `patch_vector_units.py`, y validar con `assets:audit` y publicación de Release `v5`.
- [x] **B1-02 (`feat/assets-manifest-driven-paths`):** Generar un manifiesto compacto de thumbnails/sprites en el pipeline (`tools/asset-pipeline/src/verify-manifest.ts` / `scripts/prepare-pages.mjs`) y eliminar los 3 sets hardcodeados (`PNG_THUMB_STEMS`, `SPRITE_FALLBACK_THUMBS`, `NO_THUMB_OR_SPRITE`) de `apps/web/src/api/paths.ts`.
- [x] **B1-03 (`feat/magic-sprite-vfx`):** Reproducir los 17 atlases reales `magic_*.atlas.json` en `packages/engine-render/src/IsoRenderer.ts` (`spawnSpellBurst` / `updateVfx`) y añadir feedback visual para estados `dizzy` y `burn` en `RenderEntityData` + `updateStatusOverlays()` + tests en `render.test.ts`.
- [x] **B1-04 (`feat/audio-parity-persistence`):** Registrar los 13 SFX extraídos faltantes en `packages/engine-audio/src/tracks.ts`, mapear música contextual (`battle`, `ship`, `trollcamp`), persistir mute/volumen en `localStorage`, evitar re-fetch de SFX 404 en `AudioManager.ts` y añadir tests unitarios en `packages/engine-audio`.
- [ ] **B1-05 (`fix/renderer-data-driven-anim-modes`):** Eliminar `SUBCAT_BUILDING_FARM/RANCH/TREE` y `BIOME_TREE_SPRITES` hardcodeados en `packages/engine-render/src/IsoRenderer.ts` moviendo la decisión al campo `animMode` de los atlases y al contrato `RenderEntityData` (con tests en `render.test.ts`).
- [ ] **B1-06 (`fix/biome-islandbigboss3-and-pivots`):** Corregir el renderizado sin distorsión de `islandbigboss3` y auditar/calibrar pivotes y anclajes de edificios con `packScale < 1` en `IsoRenderer.ts` (requiere verificación visual en navegador).

---

### Bloque 2: Mapa, Grilla, Expansiones y Multimapa

#### 1. Estado actual real
- **Geometría isométrica sólida:** `packages/shared-types/src/iso.ts` fija la matriz `100×100` (`5×5` parcelas de `20×20`), proyección 2:1 `108×54 px`, `tileToScreen`/`screenToTile`, `tileToExpansionId`, `PLAYABLE_EXPANSION_IDS` (`[7,8,9,12,13,14,17,18,19]`) y `getPurchasableExpansionIds` con 4 tests en `iso.test.ts`.
- **Terreno, expansiones y picking corregidos recientemente:** `IsoRenderer.ts` ya corrige la alineación de bordes/centros (`getExpansionDiamond` `:239-257`), la fuga de listeners `window` en `destroy()` (`:1759-1770`) y el footprint de picking de edificios (`[tx - width + 0.5, tx + 0.5] × [ty - height + 0.5, ty + 0.5]` en `:1687-1691`), cubiertos por `packages/engine-render/src/render.test.ts` (8 tests) y `packages/engine-sim/src/expansions.test.ts` (3 tests).
- **Cámara y minimapa funcionales:** `CameraController.ts` soporta pan/zoom amortiguado (`0.28..2.0`), WASD/flechas, screen shake y `getViewportTileQuad()` reflejado en vivo en `Minimap.tsx`.
- **Bloqueadores y deuda técnica real:**
  1. **Multimapa totalmente bloqueado por `maps[0]` hardcodeado en 9 archivos de producción (23 puntos):** `GameController.ts` (11 usos), `gameStore.ts`, `gameApi.ts`, `SaveRepository.ts`, `ShopModal.tsx`, `LevelUpModal.tsx`, `SystemsModal.tsx`, `CollectionsModal.tsx` y `name_map` en `applyCommand.ts:779`. No existe `activeMapIndex` en `gameStore.ts`, ni selector/switch de mapa activo, ni comando para crear/cambiar entre múltiples mapas de civilizaciones dentro del mismo `SaveFile` (a pesar de que `SaveFileSchema` ya define `maps: MapState[]` y `playerInfo.default_map` y 2 quests canónicas ya traen `maps.length === 2`).
  2. **`renderAlpha` incoherente y parámetro muerto `_alpha`:** `GameController.syncRendererSnapshot(_alpha)` (`:2153`) ignora `_alpha`, varios flujos llaman `syncRendererSnapshot(1)` con valor muerto, `IsoRenderer.setEntities()` (`:800`) reposiciona usando `this.renderAlpha` y `onRenderFrame()` (`:1123`) solo interpola `type === "u"`.
  3. **Inconsistencias en expansiones y picking:** `applyCommand.ts:508-531` (`expand`) no valida `isPurchasableExpansion()` ni requisitos de `neighbors`/`level` de `expansion_prices.json` ni `adminMode`; `WorldMapModal.tsx:79` etiqueta `Expansiones (X/25)` en vez de `X/9`; `PopupExpandModal.tsx:22` indexa precio con `expansions.length - 1` en vez de `ownedPlayableCount - 1`; los carteles `"EN VENTA"` / `"Clic para comprar"` en `IsoRenderer.ts:667,680` están hardcodeados en español y no respetan `locale`; y `pickEntityAtWorld()` (`IsoRenderer.ts:1703-1704`) no ajusta `sp.anchor.x` cuando `sp.scale.x < 0` en edificios espejados (`orientation === 1`).
  4. **Validación ausente en `move` y límites hardcodeados:** `applyCommand.ts:296-311` (`move`) no valida que el destino esté en una expansión propia ni libre de colisiones; `IsoRenderer.ts:1614` y `Minimap.tsx:37-38,108-111` hardcodean `100/200/20/99` en lugar de `MAP_SIZE_TILES`/`EXPANSION_SIZE_TILES`.
  5. **Código muerto:** `IsoRendererCallbacks.onEntitySelect` (`IsoRenderer.ts:130`, pasado en `GameController.ts:167` pero nunca llamado), `ActiveModal` `"empires"` y `boxSelectInVillage` / `setBoxSelectInVillage` en `gameStore.ts`.

#### 2. Lista de brechas clasificadas
- `[PREP EXPANSIÓN]` **23 accesos hardcodeados a `maps[0]` en 9 archivos de producción** (`GameController.ts`, `gameStore.ts`, `gameApi.ts`, `SaveRepository.ts`, `ShopModal.tsx`, `LevelUpModal.tsx`, `SystemsModal.tsx`, `CollectionsModal.tsx`, `applyCommand.ts:779`) bloquean el sistema multimapa estilo Galaxy Life.
- `[CRÍTICO 1:1]` **Sincronización incoherente de `renderAlpha` y argumento muerto `_alpha`** entre `GameController.syncRendererSnapshot(_alpha)` (`GameController.ts:1778-1781, 2153`) e `IsoRenderer.setEntities()` / `onRenderFrame()` (`IsoRenderer.ts:800, 1123`). `[REQUIERE PRUEBA VISUAL]`
- `[CRÍTICO 1:1]` **Comando `expand` (`applyCommand.ts:508-531`) sin validación de `isPurchasableExpansion()` ni `adminMode`**, y comando `move` (`:296-311`) sin validación de expansión propia ni ocupación de `OccupancyGrid`.
- `[VISUAL/UI]` **Carteles de expansión `"EN VENTA"` / `"Clic para comprar"` hardcodeados en español** en `IsoRenderer.ts:667, 680` (y sin usar `ui/hud/btn_expand_sign.webp` ya extraído), `WorldMapModal.tsx:79` muestra `/25` en lugar de `/9`, y `PopupExpandModal.tsx:22` calcula `tierIdx` con `expansions.length` en vez de `ownedPlayableCount`. `[REQUIERE PRUEBA VISUAL]`
- `[CRÍTICO 1:1]` **Picking visual de edificios espejados (`orientation === 1`) ignora `flipX` en `IsoRenderer.pickEntityAtWorld()` (`:1703-1704`)**, y el motor de simulación sigue dependiendo del `ticker` de PixiJS (`IsoRenderer.onRenderFrame` → `callbacks.onTickFrame`).
- `[PREP EXPANSIÓN]` **Código muerto y constantes de tamaño de mapa hardcodeadas:** `onEntitySelect` (`IsoRenderer.ts:130`), `ActiveModal` `"empires"`, `boxSelectInVillage` (`gameStore.ts`), `100/200/99` en `IsoRenderer.ts:1614` y `Minimap.tsx:37-38,108-111`.

#### 3. Referencias visuales requeridas del usuario
- Captura del **cartel "EN VENTA" sobre parcela bloqueada** y del **popup de compra de expansión (`PopupExpand`)** del juego clásico 1.4.07 (incluyendo si se muestra requisito de vecinos/nivel o solo Oro/Cash).
- Captura del **minimapa clásico** y del borde entre parcela propia y terreno bloqueado/niebla.

#### 4. Sub-tickets atómicos sugeridos (priorizados)
- [ ] **B2-01 (`fix/render-alpha-interpolation`):** Limpiar la sincronización de `renderAlpha`, eliminar el parámetro muerto `_alpha` de `GameController.syncRendererSnapshot()`, asegurar coherencia con `IsoRenderer.setRenderAlpha()` / `positionEntityVisual()` y cubrir con test en `packages/engine-render/src/render.test.ts`.
- [ ] **B2-02 (`feat/multimap-active-index-sim`):** Refactorizar `applyCommand.ts` (incluyendo `name_map`), `SaveRepository.ts` y `gameApi.ts` para recibir `activeMapIndex = 0` explícito (sin romper `default_map`), añadir comando `switch_map` / helpers multimapa y tests unitarios en `packages/engine-sim` y `apps/server`.
- [ ] **B2-03 (`feat/multimap-active-index-web`):** Añadir `activeMapIndex` (default `0`) y selector `getActiveMap(save, activeMapIndex)` en `apps/web/src/store/gameStore.ts`, y reemplazar los 15 accesos a `maps[0]` en `GameController.ts`, `ShopModal.tsx`, `LevelUpModal.tsx`, `SystemsModal.tsx` y `CollectionsModal.tsx`.
- [ ] **B2-04 (`fix/expand-and-move-validation`):** Validar `isPurchasableExpansion()` y soporte de `adminMode` en `expand` (`applyCommand.ts:508-531`), validar territorio propio en `move` (`:296-311`), corregir `ownedPlayableCount` en `PopupExpandModal.tsx:22` y `/9` en `WorldMapModal.tsx:79`, con tests en `expansions.test.ts`.
- [ ] **B2-05 (`fix/picking-flipped-and-i18n-signs`):** Corregir `effAnchorX` cuando `sp.scale.x < 0` en `IsoRenderer.pickEntityAtWorld()` (`:1703-1704`), localizar textos de carteles `"EN VENTA"` según `locale` y reemplazar literales `100/200/99` por `MAP_SIZE_TILES`/`EXPANSION_SIZE_TILES` en `IsoRenderer.ts` y `Minimap.tsx`.
- [ ] **B2-06 (`fix/remove-dead-input-store-code`):** Limpiar código muerto confirmado (`IsoRendererCallbacks.onEntitySelect`, `ActiveModal` `"empires"`, `boxSelectInVillage` / `setBoxSelectInVillage`) en `IsoRenderer.ts`, `GameController.ts` y `gameStore.ts`.

---

### Bloque 3: Economía, Tienda, Almacén y Progresión

#### 1. Estado actual real
- **Motor de comandos (`applyCommand.ts`):** Implementa **71 etiquetas `case`** (58 bloques lógicos), de los cuales `8` son no-op stubs de protocolo, `~35` se usan activamente desde `apps/web` y `~18` están implementados pero desconectados de la UI (`buy_cash`, `kill`, `place_stored_item`, `add_warehoused_item`, `place_warehoused_item`, `unqueue_unit`, `speed_up_queue`, `unlock_skin`, `buy_magic`, `collect_treasure`, `buy_survival_map`, etc.).
- **Modo dual (Servidor SQLite WAL vs GitHub Pages IndexedDB):** Ambos ejecutan `applyCommand()`, soportan idempotencia por `packetId` y exportación/importación `.save.json`.
- **Tienda (`ShopModal.tsx`) y Nivel (`LevelUpModal.tsx`):** La Tienda replica el marco clásico pergamino 4×2, filtros por raza/nivel, desbloqueo anticipado con Cash y switch Usuario/Admin; `LevelUpModal.tsx` usa el arte oficial `PopupLevelUp/*` y acredita recompensas de `levels.json` (+Maná desde nivel 36).
- **Bugs críticos y brechas verificadas:**
  1. **Descuentos de Herrería y Universidad completamente rotos (`formulas.ts:35-46`):** `BUILDING_BLACKSMITH_IDS = Set([18])` apunta a **`Stone Mine III`** en vez de **`22` (`Blacksmith`)**; `BLACKSMITH_DISCOUNT_SUBCATS = [72, 73, 74]` apunta a Healer/Settler/Cow y `UNIVERSITY_DISCOUNT_SUBCATS = [75]` apunta a Sheep, en lugar de `78, 79, 80` (Footmen/Mounted/Archers) y `81` (Siege).
  2. **Almacén roto al colocar ítems (`SystemsModal.tsx:218-221`):** El botón `"Colocar"` de la pestaña Inventario llama `setPlacingItemId(def.id)`, lo cual dispara `cmd: "buy"` en `GameController.ts:963` en vez de `place_stored_item` — cobra recursos, falla en ítems fuera de tienda y **nunca descuenta de `map.store`**. Además, `ExtendedPortrait.tsx:379-399` oculta el botón Guardar en cualquier edificio con `upgradesTo > 0`.
  3. **Población y `unitsLimit` sin validación autoritativa:** `applyCommand.ts` nunca valida `popUsed + pop <= popMax` ni `unitsLimit` ni `TOWNHALL_HOUSE_LIMIT`. Además `computeResourcesFromSave()` (`gameStore.ts:254-261`) cuenta enemigos/trolls/animales del mapa dentro de `popUsed` del jugador, y las unidades guarnecidas desaparecen temporalmente de `popUsed`.
  4. **Validaciones ausentes en comandos económicos:** `collect_new` no valida cooldown temporal; `reward_goal`, `win_bonus`, `end_quest`, `pvp_end_attack_new`, `use_magic`, `buy_magic` y `resurrect_hero` aceptan importes/costes arbitrarios desde `args` sin validar contra catálogos ni cooldown de 24h (`win_bonus`); `unqueue_unit` no reembolsa `foodCost`; `market_trade_resource` ignora `globals.json.MARKET_*` y no resetea `resourcesTraded` por periodo.
  5. **`adminMode` asimétrico e inseguro:** 9 comandos cobran recursos si alcanza el saldo y pasan gratis si no (`buy`, `upgrade`, `push_queue_unit`, etc.), 12 comandos ignoran `ctx.adminMode` (`expand`, `market_trade_resource`, `soul_mixer_claim`, `collection_unlock_unit`, etc.) y 3 comandos (`soul_mixer_mix`, `bahamut_temple_step`, `bahamut_temple_claim`) confían en un flag en `args` en vez de `ctx.adminMode`.
  6. **Persistencia estática (`gameApi.ts`) vs servidor (`SaveRepository.ts`):** `gameApi.ts` no valida con `CommandBatchRequestSchema`, tiene **race condition / lost update** cuando dos `sendCommands` corren concurrentemente sobre IndexedDB (2 transacciones separadas sin cola serializada), carece de backups automáticos ante corrupción, tiene 8 cachés globales mutables a nivel de módulo, y `SaveFileSchema` no tiene `schemaVersion` ni migrador (y `warehousedUnitsField` trunca silenciosamente a 200 unidades por tipo).
  7. **Tienda incompleta vs 1.4.07:** ignora `categories.json` (solo tiene subfiltros en tab `"1"`), `shop_rotation.json`, `offer_packs.json`, `it.newItem` y `buy_cash` (`721` ítems con `costUnitCash > 0`); tampoco muestra el coste adicional en Comida (`computeTrainingFoodCost`) ni deshabilita botones si faltan recursos.

#### 2. Lista de brechas clasificadas
- `[CRÍTICO 1:1]` **IDs y subcategorías erróneas en descuentos económicos (`packages/engine-sim/src/economy/formulas.ts:35-46`):** `BUILDING_BLACKSMITH_IDS` (`18` = Stone Mine III → debe ser `22`), `BLACKSMITH_DISCOUNT_SUBCATS` (`72,73,74` → debe ser `78,79,80`), `UNIVERSITY_DISCOUNT_SUBCATS` (`75` → debe ser `81`).
- `[CRÍTICO 1:1]` **Botón "Colocar" desde Inventario ejecuta `buy` en vez de `place_stored_item`** (`apps/web/src/components/SystemsModal.tsx:218-221` + `GameController.ts:960-971`), y `ExtendedPortrait.tsx:379-399` impide guardar edificios con `upgradesTo > 0`.
- `[CRÍTICO 1:1]` **Falta de validación de población (`maxPopulation`), `unitsLimit` y cooldowns/límites en `applyCommand.ts`:** `buy`/`push_queue_unit`/`pop_queue_unit` ignoran población y `unitsLimit`; `computeResourcesFromSave()` (`gameStore.ts:254-261`) suma enemigos/animales a `popUsed`; `collect_new`, `win_bonus`, `market_trade_resource` y `unqueue_unit` tienen huecos de validación/reembolso.
- `[CRÍTICO 1:1]` **Race condition en `apps/web/src/api/gameApi.ts:484-556` (modo estático IndexedDB):** dos comandos concurrentes leen y sobrescriben `save` sin serialización, falta validación `CommandBatchRequestSchema`, falta backup de recuperación y `WorldMapModal.tsx:61-63` traga silenciosamente errores al importar `.save.json`.
- `[CRÍTICO 1:1]` **Comportamiento asimétrico de `adminMode` en `packages/engine-sim/src/commands/applyCommand.ts`:** mezcla cobro oportunista, comandos que lo ignoran (`expand`, `soul_mixer_claim`, `collection_unlock_unit`) y comandos que leen un flag en `args` (`soul_mixer_mix`, `bahamut_temple_*`).
- `[VISUAL/UI]` **Tienda sin `categories.json`, sin `buy_cash`, sin coste de Comida visible, sin `offer_packs.json`/`shop_rotation.json` y con badge `NEW` heurístico** (`apps/web/src/components/ShopModal.tsx:29-36, 312, 377-390`). `[REQUIERE PRUEBA VISUAL]`
- `[VISUAL/UI]` **`LevelUpModal.tsx` corta en 8 ítems sin paginar, no muestra hechizos desbloqueados (`magics.json`) y `App.tsx:145-146` calcula mal la barra XP al nivel 100.** `[REQUIERE PRUEBA VISUAL]`
- `[PREP EXPANSIÓN]` **`SaveFileSchema` (`packages/shared-types/src/game-data.ts:181-202`) carece de `schemaVersion` + migrador** (crítico antes del Bloque 7) y `gameApi.ts` depende de 8 cachés globales mutables + `globals.json` ignorado en fórmulas de mercado y bonos.

#### 3. Referencias visuales requeridas del usuario
- Captura de la **Tienda clásica (`StoreMC`)** mostrando las subcategorías de cada pestaña (Defensa, Ataque, Decoraciones, Novedades) y el botón alternativo de compra con Cash (`buy_cash`) / packs de ofertas (`offer_packs`).
- Captura del **Almacén/Inventario clásico (`Storage`)** con sus pestañas/filtros (Edificios, Unidades, Decoraciones, Regalos).
- Captura de una **tarjeta de unidad entrenable** mostrando el doble coste (Oro + Comida) y el bloqueo por falta de recursos o población llena.

#### 4. Sub-tickets atómicos sugeridos (priorizados)
- [ ] **B3-01 (`fix/economy-discounts-and-pop-rules`):** Corregir `BUILDING_BLACKSMITH_IDS` (`22`), `BLACKSMITH_DISCOUNT_SUBCATS` (`78,79,80`), `UNIVERSITY_DISCOUNT_SUBCATS` (`81`) en `formulas.ts`, arreglar cálculo de `popUsed` excluyendo enemigos/animales en `gameStore.ts`, y añadir validación de población y `unitsLimit` en `applyCommand.ts` + tests en `engine-sim`.
- [ ] **B3-02 (`fix/storage-place-stored-item`):** Añadir estado `placingStoredItemId` en `gameStore.ts` / `GameController.ts` para que colocar desde `SystemsModal` pestaña `storage` invoque `place_stored_item` (sin cobrar y descontando de `map.store`), permitir guardar edificios mejorables en `ExtendedPortrait.tsx` y cubrir con test en `engine-sim`.
- [ ] **B3-03 (`fix/static-indexeddb-queue-and-parity`):** Serializar escrituras en `apps/web/src/api/gameApi.ts` (cola secuencial por `pid` para eliminar race conditions en IndexedDB), validar con `CommandBatchRequestSchema`, añadir backup de último save válido, mostrar toast al fallar importación en `WorldMapModal.tsx` y añadir tests unitarios para `gameApi.ts` en modo estático.
- [ ] **B3-04 (`fix/admin-mode-consistency`):** Unificar semántica de `ctx.adminMode` en todos los comandos de `applyCommand.ts` (decisión uniforme de coste 0 en admin, eliminar flags `args` inseguros en `soul_mixer_mix`/`bahamut_temple_*`, cubrir `expand` y `soul_mixer_claim`) con tests unitarios.
- [ ] **B3-05 (`fix/command-server-validations`):** Conectar `globals.json` en `market_trade_resource` (con reset por periodo), validar cooldown de `win_bonus` (24h), validar `unqueue_unit` (reembolso de comida + coste efectivo) y cerrar exploits de argumentos arbitrarios en `applyCommand.ts` con tests unitarios.
- [ ] **B3-06 (`feat/shop-categories-and-buy-cash`):** Cargar `packages/game-data/data/categories.json` en `gameApi.ts`/`gameStore.ts` para poblar todas las subcategorías en `ShopModal.tsx`, usar `it.newItem`, mostrar coste efectivo + comida de entrenamiento + bloqueo por recursos y soportar `buy_cash`.
- [ ] **B3-07 (`feat/savefile-schema-versioning`):** Introducir `schemaVersion` y función pura `migrateSaveFile()` en `packages/shared-types/src/game-data.ts` (eliminando mutaciones en RAM como `privateState.mana = 30` en `gameStore.ts:467` y el truncado silencioso a 200 de `warehousedUnitsField`) con tests en `shared-types`.
- [ ] **B3-08 (`feat/levelup-and-shop-packs-ui`):** Paginar ítems desbloqueados y mostrar hechizos desbloqueados en `LevelUpModal.tsx`, corregir XP bar en nivel 100 (`App.tsx:145`) y evaluar integración de `offer_packs.json` / `shop_rotation.json` tras recibir capturas de referencia.

---

### Bloque 4: Edificios, Producción e Interiores Especiales

#### 1. Estado actual real
- **Mapeo centralizado recién unificado (PR #12):** `apps/web/src/engine/specialBuildingInteriors.ts` centraliza el ruteo de 30 edificios explícitos + 31 de `subcatFunctional = 139`, consumido por `GameController.openSpecialBuildingInterior()` y `ExtendedPortrait.tsx`.
- **Sistemas funcionales y persistentes:**
  - **Granjas (`subcat 122`):** Entrada de aldeanos macho/hembra, animación de 45 frames, ciclo de 30s, resiembra con coste de madera (`Math.round(collect/3)`) y expulsión automática si falta madera (`applyCommand.ts:431-445`).
  - **Productores variables base (`COLLECT_VARIABLE_IDS`, 16 edificios):** Entrada de aldeanos, badge `ZZZ`, `PopupCollectModal.tsx` (5m/1h/4h/8h con +20% por trabajador extra) y persistencia vía `activate` + `collect_new`.
  - **Nidos de Dragón (`1233`) y Monstruos (`1255`):** `NestModal.tsx` completo con activación, 10 pasos con cooldown de 6h, aceleración con Cash y eclosión (`6` dragones + `4` monstruos).
  - **Recursos naturales (`125/126/127`) y regeneración de minas (`80/81`):** Cosecha por aldeano + cráter de 3h persistido.
- **Bugs críticos y vacíos graves verificados:**
  1. **Bug crítico en Casas y Cuarteles (`ExtendedPortrait.tsx:16-23, 69-98`):** `TRAINABLE_BY_SUBCAT[111] = [508, 515, 516]` aplica a **`subcat 111 = Casas`**, permitiendo **entrenar caballeros y arqueros desde cualquier casa**! Mientras tanto `112..115` tienen `0` edificios en `items.json` (los cuarteles reales son `311, 321, 331, 341`), y las heurísticas `.includes("barracks"/"stable")` inyectan tropas equivocadas incluso en `Barracks I` y `Training Stables` (`subcat 123`).
  2. **Entrenamiento 100% instantáneo sin colas reales (`GameController.ts:1193-1210`):** `trainUnitFromSelected` envía `push_queue_unit` y `pop_queue_unit` en el mismo batch (0 segundos); no existen colas con temporizador, ni UI de `unqueue_unit` ni `speed_up_queue`.
  3. **Bug crítico en Templo de Bahamut (`1394`):** `SpecialBuildingModal.tsx:193` y `applyCommand.ts:1371` invocan el ID **`749` (`Medusa`, 550 HP)** en lugar de **`2003` (`Supreme Bahamut Dragon`, 10,000 HP, 500 ATK)**, y el paso 6 ("Ofrenda del Dragón Rojo") pasa gratis sin consumir nada (`applyCommand.ts:1338-1350`).
  4. **Bug crítico en Cementerio (`486`/`239`):** `applyCommand.ts:83` (`NON_GRAVEYARD_SUBCATS = [76, 77, 78, 79]`) **excluye por error a 412 tropas de combate y héroes** en vez de animales (`74, 75, 88, 90`); además `GameController.ts` nunca envía `cmd: "kill"` al morir tropas propias, así que el cementerio jamás se llena naturalmente! Resurrección hardcodea `(50, 50)` y `500` oro (`SystemsModal.tsx:54`).
  5. **Cooldowns pasivos solo en RAM (`GameController.ts:155, 237, 1228, 2140`):** `collectedCooldownUntil` usa `30s` fijos en RAM, ignorando `def.activation` (`6h` Maravillas, `8h` Panadería/Restaurante, `24h` Cash Wonder, `48h` Templo) y `tuple[4]` — recargar la página resetea todos los cobros.
  6. **Subcategorías intercambiadas y productores temáticos huérfanos:** `BattleEngine.ts:41-42` intercambia `SUBCAT_BUILDING_MINE = 121` (en realidad Molinos) y `SUBCAT_BUILDING_MILL = 124` (en realidad Minas/Aserraderos). Los `17` molinos/minas temáticos de `subcat 121` y `9` minas Troll de `subcat 124` quedan bloqueados por `GameController.ts:2138-2139` (aceptan aldeanos pero nunca producen ni abren `PopupCollectModal`).
  7. **Ranchos (`subcat 123`) desconectados de animales:** `GameController.ts` nunca persiste `animal_garrisoned`, y los ranchos cobran cada 30s en RAM sin animales dentro.
  8. **Interiores especiales con destino equivocado, ficticios o sin implementar:**
     - **Soul Mixer (`1529`):** hash ficticio `(soul1*31+soul2*17)` sobre 48 unidades sin consumir unidades reales ni usar `SOUL_MIXER_POWERUPS_LEVELS` ni el fondo `ui/externalized/SoulMixer/SoulMixer-background.jpg` ya extraído.
     - **Unit Warehouse (`1284`):** abre `map.store` en `SystemsModal` e ignora totalmente `map.warehousedUnits` y `add_warehoused_item`/`place_warehoused_item`/`WAREHOUSE_CAPACITIES`.
     - **Survival Arena (`1283`):** abre `WorldMapModal` en tab `"quests"` en lugar de `"survival"`.
     - **Weather Machine (`373`):** cambia bioma solo en Zustand sin persistir `set_skin` (`SpecialBuildingModal.tsx:326`).
     - **Destinos temporales/genéricos sin mecánica propia:** `Altar of Heroes (150)` y `Treasure Mine (218)` redirigen a `CollectionsModal`; `Allies Market (266/352)` redirige al Market normal (dejando código muerto `isAlliesMarket` en `SpecialBuildingModal.tsx:277`); `Hell's Forge Island (1530)` redirige a `WorldMapModal` pese a existir `ui/externalized/IslandForge/*`; `Wizardry Academy (416)`, `Time Machine (1463)`, `Rider Academy (1345)`, `Dragon Riding (1346)`, `Sacrifice Altar (225)`, `Bahamut Heart (1410)` y otros 11 edificios `subcat 139` abren la tarjeta vacía de `SpecialBuildingModal`.
     - **Edificios pasivos/especiales sin lógica alguna:** `Healing Spring (197)`, `Small/Large Refuge (151/152)`, `Protection Dome (1358)`, `Tower Enhancer (1359)`, `Dragon Killer Fortress (1426)`, `Eagles (185..187/217)`, `Nursery (226)`, `Training Stables (227)`.

#### 2. Lista de brechas clasificadas
- `[CRÍTICO 1:1]` **Casas (`subcat 111`) entrenan tropas y heurísticas por nombre rompen cuarteles (`apps/web/src/components/ExtendedPortrait.tsx:16-23, 69-98`), más entrenamiento instantáneo sin cola con temporizador (`GameController.ts:1193-1210`).**
- `[CRÍTICO 1:1]` **Templo de Bahamut (`1394`) entrega Medusa (`749`) en vez de Supreme Bahamut Dragon (`2003`) y paso 6 es gratis** (`applyCommand.ts:1331-1375`, `SpecialBuildingModal.tsx:193`).
- `[CRÍTICO 1:1]` **Cementerio (`486`/`239`) excluye 412 tropas de combate (`NON_GRAVEYARD_SUBCATS` en `applyCommand.ts:83`) y `GameController.ts` nunca envía `cmd: "kill"` al morir unidades propias.**
- `[CRÍTICO 1:1]` **Cooldown de edificios pasivos solo en RAM (`GameController.ts:155, 1228, 2140`) ignorando `def.activation` y `tuple[4]`, más `26` productores temáticos/Troll huérfanos y `SUBCAT_BUILDING_MINE/MILL` intercambiados (`BattleEngine.ts:41-42`).**
- `[CRÍTICO 1:1]` **Unit Warehouse (`1284`) desconectado de `map.warehousedUnits`**, **Weather Machine (`373`) no persiste `set_skin`**, **Survival Arena (`1283`) abre tab `"quests"` en vez de `"survival"`**, y **Ranchos (`123`) no persisten animales guarnecidos ni dependen de ellos para producir**.
- `[CRÍTICO 1:1]` **Soul Mixer (`1529`) con fórmula ficticia sin consumir unidades reales**, y falta de interiores/mecánicas propias para **Altar of Heroes (`150`)**, **Wizardry Academy (`416`)**, **Time Machine (`1463`)**, **Rider Academy (`1345`) / Dragon Riding (`1346`)**, **Treasure Mine (`218`)**, **Allies Market (`266/352`)**, **Hell's Forge Island (`1530`)** y **Darts (`darts_items.json`)**.
- `[VISUAL/UI]` **Modales de interiores especiales no usan los fondos clásicos ya extraídos en `assets/generated/ui/externalized/`** (`SoulMixer/SoulMixer-background.jpg`, `popup_elements/popup_graveyard/graveyard_bg.png`, `IslandForge/bg.jpg`, `DailyBonus/bg.png`, `PopupHelpTimeMachine/time_machine.png`) ni paridad visual 1:1 en `NestModal`, `SystemsModal` (Mercado/Cementerio) y `PopupCollectModal`. `[REQUIERE PRUEBA VISUAL]`
- `[PREP EXPANSIÓN]` **27 IDs hardcodeados en `apps/web/src/engine/specialBuildingInteriors.ts:23-83`** y lógica de producción mezclada con estado visual en `GameController.getBuildingProductionInfo()` (`:2011-2151`); deben migrar a tabla declarativa en `packages/game-data/data/` + función pura en `packages/engine-sim`.

#### 3. Referencias visuales requeridas del usuario
- Captura del **panel inferior (`ExtendedPortrait`)** de: Granja, Mina/Molino con aldeanos, Cuartel con cola de entrenamiento activa y Rancho con animales.
- Captura de los interiores clásicos ya existentes para rediseño 1:1: **Mercado (`Market`)**, **Nido de Dragones (`PopupDragons` / `PopupInactiveNest`)**, **Nido de Monstruos**, **Cementerio (`Graveyard`)**, **Almacén de Unidades (`Unit Warehouse`)**, **Mezclador de Almas (`Soul Mixer`)** y **Templo de Bahamut**.
- Captura de interiores prioritarios aún por construir: **Altar de Héroes**, **Academia de Magia (`Wizardry Academy`)**, **Máquina del Tiempo**, **Academia de Jinetes / Monta de Dragones**, **Isla de la Forja (`IslandForge`)** y **Bono Diario / Dardos**.

#### 4. Sub-tickets atómicos sugeridos (priorizados)
- [ ] **B4-01 (`fix/barracks-training-and-queues`):** Eliminar `TRAINABLE_BY_SUBCAT` roto (`111` Casas) y heurísticas de nombre en `ExtendedPortrait.tsx` para usar `def.trains` real de `items.json`, implementar colas de entrenamiento con temporizador + botones cancelar (`unqueue_unit`) / acelerar (`speed_up_queue`) y tests en `engine-sim`.
- [ ] **B4-02 (`fix/production-timers-and-subcats`):** Corregir `SUBCAT_BUILDING_MINE`/`MILL` intercambiados en `BattleEngine.ts`, mover cálculo puro de producción a `packages/engine-sim` usando `tuple[4]` + `def.activation` persistentes (eliminando `collectedCooldownUntil` en RAM), desbloquear los 26 molinos/minas temáticos/Troll y añadir tests unitarios.
- [ ] **B4-03 (`fix/bahamut-graveyard-weather-bugs`):** Corregir ID de Bahamut (`749` → `2003`) + validación real del paso 6 en `applyCommand.ts`/`SpecialBuildingModal.tsx`, corregir `NON_GRAVEYARD_SUBCATS` (`74,75,88,90`) + envío de `cmd: "kill"` en muertes propias, persistir `set_skin` en Weather Machine (`373`), y abrir `WorldMapModal` en tab `"survival"` desde `1283`.
- [ ] **B4-04 (`feat/special-buildings-data-table`):** Migrar `apps/web/src/engine/specialBuildingInteriors.ts` y `BAHAMUT_STEPS` a una tabla declarativa en `packages/game-data/data/special_buildings.json` (cero IDs nuevos hardcodeados en TS) y eliminar código muerto `isAlliesMarket` en `SpecialBuildingModal.tsx`.
- [ ] **B4-05 (`feat/unit-warehouse-and-ranch-garrison`):** Implementar UI dedicada para `Unit Warehouse (1284)` conectada a `map.warehousedUnits` (`add_warehoused_item`, `place_warehoused_item`, `WAREHOUSE_CAPACITIES`) y conectar persistencia `animal_garrisoned` + producción basada en animales en Ranchos (`subcat 123`). *(Solicitar captura clásica antes de diseñar UI).*
- [ ] **B4-06 (`feat/soul-mixer-and-graveyard-parity`):** Conectar Soul Mixer (`1529`) a unidades reales del mapa (`SOUL_MIXER_POWERUPS_LEVELS`) usando `ui/externalized/SoulMixer/*` y crear modal dedicado de Cementerio (`486`/`239`) usando `popup_graveyard/graveyard_bg.png`, pociones (`GRAVEYARD_POTIONS`) y spawn en tile libre cercano. *(Solicitar capturas clásicas).*
- [ ] **B4-07 (`feat/wizardry-and-altar-of-heroes`):** Implementar interiores reales de **Academia de Magia (`416`)** (compra/mejora de hechizos vía `buy_magic` con `minLevel`) y **Altar de Héroes (`150`)** (reclutamiento de `globals.json.HEROES`) más **Mina de Tesoros (`218`)** (`collect_treasure`). *(Solicitar capturas clásicas).*
- [ ] **B4-08 (`feat/time-machine-riders-and-support-buildings`):** Implementar **Máquina del Tiempo (`1463`)** (`globals.json.TIME_MACHINE`), **Rider Academy / Dragon Riding (`1345`/`1346`)** (`DRAGON_RIDERS` + `DRAGONS`), y efectos pasivos de `Healing Spring (197)`, `Protection Dome (1358)` y `Tower Enhancer (1359)` con tests en `engine-sim`. *(Solicitar capturas clásicas).*

---

### Bloque 5: Unidades, Combate, IA, Escuadrones y Magias

#### 1. Estado actual real
- **Base RTS sólida y probada (35 tests en `engine-sim`):**
  - `Pathfinder.ts`: A* 8-direccional con `MinHeap`, heurística octile, prevención de corner-cutting, penalización por casillas ocupadas por tropas, rutas directas para voladoras y 3 formaciones (`Square`, `Spiral`, `Attack` con `DISTANCIA_MINIMA_ARQUEROS = 3`).
  - `SquadManager.ts`: `UnitOccupancyMap`, `SquadGroup` con reposicionamiento cada 9 ticks, separación suave O(N) por spatial hash y `tickUnitGarbageCollector` cada 61 ticks.
  - `BattleEngine.ts`: paso fijo 30 Hz, 3 posturas (`aggressive`/`defensive`/`stand`), leash defensivo de 20 tiles, huida de aldeanos de 5 tiles, tabla de amenaza ×1.5 para jefes/dragones, alerta de aliados en rango 10, modificadores de asedio (`SUBCAT_UNIT_SIEGE = 81`), críticos 10% ×1.5, defensa, escudos, barra Limit con carga y `castMagicSpell()` con los 15 IDs (`2..16`).
  - Cosecha de trabajadores encadenada automáticamente en radio 15 y simulación completa de captura de animales en `BattleEngine.ts`.
- **Bugs y brechas de paridad 1:1 verificadas:**
  1. **Unidades melee golpean a las 96 unidades voladoras:** `acquireBestTarget()` (`BattleEngine.ts:2121-2156`) y `performAttack()` (`:1690-1749`) nunca comprueban `target.flying` vs atacante melee (`attackRange <= 1.8`).
  2. **Sanadores (`healer`) atacan enemigos en vez de curar aliados:** En `items.json` los sanadores (`502` Healer, `590` Voodoo Healer, `866` Isis Healer, `886` Megahealing Angel, `569` Monk) no tienen lógica de curación básica en `BattleEngine.ts`, y en `unit_behaviors.json` fueron mal clasificados como `kind: "beam"` (daño) debido a un bug de regex en `tools/asset-pipeline/src/extract-unit-behaviors.ts:127` (`/Beam|Laser|Ray/i` coincide con la palabra `Array` de AS3 antes de evaluar `/Heal|Curar/i`!).
  3. **`unit_behaviors.json` con datos defectuosos y `executeSpecialAttack()` colapsado:**
     - `87` de los `200` especiales `spawn_minion` no tienen `summonItemId` y caen al fallback hardcodeado `508` (Knight) en `BattleEngine.ts:1818`.
     - `163` especiales clasificados como `beam` contaminados por el regex `Ray` ↔ `Array`.
     - En `executeSpecialAttack()` (`BattleEngine.ts:1761-1848`), los 13 `kind` colapsan en 5 bloques genéricos: `rain` no lanza lluvia de proyectiles, `energy_balls` dispara 1 sola esfera, `push_in_air` no levanta/empuja físicamente (solo `dizzy`), y `triggerLimitAttack()` (`:789-831`) ejecuta exactamente el mismo AoE genérico para las 224 unidades Limit.
     - `ExtendedPortrait.tsx:308-325` muestra `.slice(0, 3)` habilidades aunque existen 4 hotkeys (`Q/E/R/F`).
  4. **Captura de animales desconectada del `GameController`:** `BattleEngine.ts` emite `animal_captured` y `animal_garrisoned` y expone `orderSendAnimalToRanch()`, pero `GameController.processSimEvents()` (`:1814-1954`) **no tiene handlers para esos eventos** ni `issueUnitOrder()` invoca `orderSendAnimalToRanch()`.
  5. **Hechizos sin progresión ni entidad persistente en Black Hole:** `MagicBar.tsx:67` permite lanzar los 15 hechizos desde nivel 1 sin respetar `minLevel` ni desbloqueo (`buy_magic` nunca llamado), `GameController.ts:1361` pasa `spellLevel = 1` fijo, y `Black Hole (16)` hace daño instantáneo en vez de entidad persistente; `Poisonous Flood (8)` no propaga veneno; `Fire Havoc (2)` y `Ultimate Hail (3)` no distinguen bono vs unidades/edificios.
  6. **Estados alterados y mecánicas faltantes:** `"patrol"` en `IAState` nunca se implementa; `fireball` y `magic_rain` en `ProjectileKind` nunca se instancian; faltan estados clásicos (`charm`/`convert`, `slow`, `fear`, `knockback/airborne`, `lifesteal`, `invulnerability`, `stealth`).
  7. **Desincronización de bajas en aldea/batalla:** Al morir una unidad propia no se emite `cmd: "kill"` (las unidades vuelven a aparecer al recargar la aldea y no alimentan el Cementerio).

#### 2. Lista de brechas clasificadas
- `[CRÍTICO 1:1]` **Bug de regex en `tools/asset-pipeline/src/extract-unit-behaviors.ts:127` (`/Beam|Laser|Ray/i` matchea `Array`) + `87/200` `spawn_minion` sin `summonItemId`**, corrompiendo `unit_behaviors.json` (Clérigos/Sanadores convertidos en `beam` de daño y minions cayendo a Knight `508`).
- `[CRÍTICO 1:1]` **Unidades cuerpo a cuerpo atacan a las 96 unidades voladoras** (`BattleEngine.ts:1690-1749, 2121-2156`) y **unidades sanadoras (`groups: "healer"`) no curan aliados en ataque básico**.
- `[CRÍTICO 1:1]` **Captura de animales salvajes no persiste ni da feedback en `GameController.ts:1814-1954`** (faltan casos `animal_captured` y `animal_garrisoned` y llamada a `orderSendAnimalToRanch()`).
- `[CRÍTICO 1:1]` **Hechizos sin gating de `minLevel`/desbloqueo ni niveles reales (`MagicBar.tsx:67`, `GameController.ts:1361`, `applyCommand.ts:819-842`)**, y mecánicas simplificadas en `castMagicSpell()` (`Black Hole` sin succión persistente, `Fire Havoc`/`Ultimate Hail` sin multiplicadores unidad/edificio).
- `[CRÍTICO 1:1]` **Especiales y Limit colapsados en `BattleEngine.executeSpecialAttack()` (`:1761-1848`) y `triggerLimitAttack()` (`:789-831`):** `rain`, `energy_balls` y `push_in_air` sin comportamiento diferenciado, y 224 unidades Limit idénticas.
- `[CRÍTICO 1:1]` **Estados alterados clásicos ausentes (`convert`/`charm`, `slow`, `knockback`, `lifesteal`) y estado `patrol` sin implementar** (`BattleEngine.ts:33, 91-102`).
- `[VISUAL/UI]` **Solapamiento y ritmo de animación/golpe en batallas grandes + botón de 4ª habilidad oculto por `.slice(0, 3)` en `ExtendedPortrait.tsx:308`** y discrepancia de hotkey `S` vs `X` para Stop (`BattleEngine.ts:554` vs `GameController.ts:535`). `[REQUIERE PRUEBA VISUAL]`
- `[PREP EXPANSIÓN]` **Overrides de `533`/`535` y fallback `508` hardcodeados en `BattleEngine.ts:308-351, 1818`** en lugar de resolverse desde `unit_behaviors.json` y `items.json`.

#### 3. Referencias visuales requeridas del usuario
- Captura/clip corto de **unidades en combate clásico** (formación de arqueros/infantería, ataques especiales de dragones como lluvia/esferas/rayo y barra Limit llena en `ExtendedPortrait`).
- Captura de la **barra de magias (`MagicBar`) y libro de hechizos** mostrando hechizos bloqueados por nivel vs desbloqueados y sus niveles de mejora.
- Captura del **feedback de captura de animal salvaje** (`icon_captured.webp`) caminando hacia el rancho/Ayuntamiento.

#### 4. Sub-tickets atómicos sugeridos (priorizados)
- [ ] **B5-01 (`fix/extract-unit-behaviors-regex`):** Corregir `inferSpecialKind()` con word boundaries (`\b`) y orden de prioridad en `tools/asset-pipeline/src/extract-unit-behaviors.ts`, resolver los `87` `summonItemId` faltantes desde el AS3 descompilado, regenerar `packages/game-data/data/unit_behaviors.json` (incluyendo `533` Xena y `535` Thor para borrar overrides de `BattleEngine.ts`) y validar con `compiled-data.test.ts`.
- [ ] **B5-02 (`fix/flying-and-healer-combat-rules`):** Impedir que unidades melee (`attackRange <= 1.8`) seleccionen o golpeen unidades `flying: true`, implementar ataque básico de curación sobre aliados heridos para unidades `healer`, y añadir tests unitarios en `packages/engine-sim/src/fidelity-1407.test.ts`.
- [ ] **B5-03 (`fix/animal-capture-controller-sync`):** Conectar eventos `animal_captured` y `animal_garrisoned` en `GameController.processSimEvents()` (con `push_unit` + toast/texto flotante) y habilitar clic derecho en rancho vía `orderSendAnimalToRanch()` en `issueUnitOrder()`.
- [ ] **B5-04 (`feat/special-attacks-differentiation`):** Diferenciar `rain` (oleada de proyectiles `magic_rain`), `energy_balls` (múltiples esferas), `push_in_air` (desplazamiento + stun), y perfiles de Limit por arquetipo en `BattleEngine.ts`, más exponer hasta 4 botones de especiales en `ExtendedPortrait.tsx` (alineando `Q/E/R/F` y hotkey Stop) con tests en `engine-sim`.
- [ ] **B5-05 (`feat/magic-unlock-and-spell-levels`):** Aplicar `minLevel`, desbloqueo (`buy_magic`) y nivel real de hechizo en `MagicBar.tsx`, `GameController.ts:1361` y `applyCommand.ts:819-842` (leyendo costes de `magics.json`, no de `args`), respetando `adminMode`, con tests en `engine-sim`.
- [ ] **B5-06 (`feat/magic-spells-1407-mechanics`):** Implementar entidad persistente de `Black Hole (16)`, propagación de `Poisonous Flood (8)` y multiplicadores unidad/edificio en `Fire Havoc (2)` / `Ultimate Hail (3)` dentro de `BattleEngine.ts` + tests unitarios.
- [ ] **B5-07 (`feat/status-effects-and-patrol`):** Implementar estados alterados `slow`, `convert/charm` (para Monjes/sacerdotes) y `lifesteal`, más comando/estado `patrol` (o limpieza si no aplica a 1.4.07) en `BattleEngine.ts` con tests unitarios.
- [ ] **B5-08 (`fix/tower-garrison-and-projectiles`):** Añadir diferenciación de proyectiles por torre/unidad (`fireball`, `cannon`, `crossbow`, `arrow`) y bono de guarnición en torres/castillos en `BattleEngine.ts` con tests unitarios.

---

### Bloque 6: Modos Externos y Meta-juego

#### 1. Estado actual real
- **Infraestructura de modos externos operativa:** `GameController.ts` soporta transiciones limpias entre `"village"`, `"quest"`, `"survival"`, `"pvp"` y `"visit"`, con `WorldMapModal.tsx`, `CollectionsModal.tsx`, `FriendsDock.tsx` y `SystemsModal.tsx`.
- **Mapas cargables:** `36` mapas de quest (con override `quests_1407/100000003.save.json`), `3` aldeas de Rey Arturo (`Arthur30/31/32` escaladas por nivel), `1` amigo estático (`AcidCaos`) y los demás imperios locales de IndexedDB/SQLite.
- **Colecciones funcionales:** `CollectionsModal.tsx` pagina las `128` colecciones de `collections.json` (3 por página), muestra grises las no obtenidas y permite desbloquear/reclamar en Usuario y Admin.
- **Brechas severas verificadas:**
  1. **Objetivos (`goals.json`, 205 válidos) sin evaluador real:** `SystemsModal.tsx:92-131` solo renderiza los primeros 40 y permite **reclamar cualquier objetivo gratis con 1 clic sin cumplir condición alguna**; `applyCommand.ts:877-901` acepta oro/XP arbitrarios sin validar contra `goals.json`. Además `missions.json` (`228` misiones) está 100% huérfano en `apps/web`.
  2. **Mapa Mundial no es un mapa de islas, y Quests sin progresión ni recompensas reales:** `WorldMapModal.tsx` es una grilla plana de 39 botones con etiquetas crudas `"Quest 100000002"` (ignora `playerInfo.name`, `questTimes`, `lastQuestTimes`, requisitos de nivel `QUESTS_MIN_LEVELS`); `GameController.ts:695-696, 799-802` entrega siempre `1800 Oro / 180 XP` y `unitReward = 0`; y 2 quests (`100000002`, `100000040`) tienen 2 mapas (`maps.length === 2`) pero solo se carga `maps[0]`.
  3. **Supervivencia con bugs de recompensas y sin persistencia:** `returnToVillage(true)` (`GameController.ts:807-811`) solo envía `gold_statue_conversion` y **NUNCA acredita `lootXp`** aunque el modal de derrota lo muestra (`App.tsx:468-473`); retirarse con "Volver a Aldea" pierde todo el botín; no persiste récords ni desbloqueos (`buy_survival_map` nunca se llama).
  4. **PvP estático incompleto y desconectado de matchmaking/honor:** `WorldMapModal.tsx:152` hardcodea `"friend/AcidCaos"` en el botón `"Buscar Rival"` **ignorando `gameApi.findPvpOpponent()`**; las derrotas nunca registran `attacks_lost` (`GameController.ts:803` solo envía `pvp_end_attack_new` en victoria); `honor_levels.json` (15 rangos) y `honor_points` no existen en runtime; no hay selección de ejército ni escudos PvP (`PopupBuyShields/*`) ni registro de ataques (`popup_attack_log/*`) ni pantalla clásica de fin de batalla (`PopupPVPFinished/*`, `popup_end_battle/*`).
  5. **Vecinos (`FriendsDock` + `neighbor_assist`) explotables:** El límite de 5 ayudas vive solo en RAM (`VisitingNeighborState.assistsRemaining`); salir y volver a visitar reinicia las 5 ayudas infinitamente porque `applyCommand.ts:1204-1214` no verifica cooldown diario ni por edificio.
  6. **Colecciones sin validación autoritativa:** `applyCommand.ts:1407-1430` (`collection_claim_reward`) no verifica que las 5 unidades estén desbloqueadas ni rechaza reclamos duplicados; `SystemsModal.tsx:339` aún dice `"62 categorías"`.
  7. **Minijuegos y catálogos huérfanos:** `darts_items.json` (33 semanas), `avatars.json` (43 avatares), `social_items.json` (31 edificios sociales) y `DailyBonus/*` no están conectados a su lógica real (Dardos usa 3 premios fijos de oro en `SystemsModal.tsx:41-50` y Bono Diario no valida 24h ni racha de 5 días).

#### 2. Lista de brechas clasificadas
- `[CRÍTICO 1:1]` **Evaluador de Objetivos (`goals.json`) inexistente:** `SystemsModal.tsx:94,111` corta en 40 y permite reclamar sin requisitos; `applyCommand.ts:877-901` no valida condiciones ni recompensas contra `goals.json`; `missions.json` (`228`) no se carga en `apps/web`.
- `[CRÍTICO 1:1]` **Supervivencia no acredita `lootXp` ni persiste récords/desbloqueos (`GameController.ts:807-811`, `applyCommand.ts:1216-1228`)**, y **PvP hardcodea `"friend/AcidCaos"` (`WorldMapModal.tsx:152`), nunca registra derrotas (`attacks_lost`) ni implementa `honor_levels.json` / `honor_points`**.
- `[CRÍTICO 1:1]` **Quests sin metadatos, cooldowns (`questTimes`/`lastQuestTimes`), recompensas reales (`unitReward`) ni soporte de quests multimapa (`100000002`, `100000040`)** (`WorldMapModal.tsx:96-112`, `GameController.ts:621, 695-696, 799-802`).
- `[CRÍTICO 1:1]` **Límite de 5 ayudas a vecinos (`neighbor_assist`) solo en RAM** (`GameController.ts:847`, `applyCommand.ts:1204-1214`) y **`collection_claim_reward` sin validación de completitud ni anti-duplicado en `applyCommand.ts:1407-1430`**.
- `[VISUAL/UI]` **Mapa Mundial sin vista gráfica de islas navegables** y sin usar assets ya extraídos (`PopupPVPFinished/*`, `popup_end_battle/*`, `popup_pvp/*`, `PopupBuyShields/*`, `DailyBonus/*`), más texto obsoleto `"62"` en `SystemsModal.tsx:339` y avatares fijos en `thumbrey.jpg` en vez de `avatars.json`. `[REQUIERE PRUEBA VISUAL]`
- `[VISUAL/UI]` **Dardos (`darts_items.json`) y Bono Diario (`DailyBonus` 5 días) son placeholders mínimos** en `SystemsModal.tsx:37-50, 312-331`. `[REQUIERE PRUEBA VISUAL]`
- `[PREP EXPANSIÓN]` **Divergencia de fuentes entre servidor local y modo estático** (`scripts/prepare-pages.mjs` + `gameApi.ts` vs `apps/server/src/index.ts`) para listado de mapas, PvP matchmaking y carga de catálogos (`missions.json`, `honor_levels.json`, `darts_items.json`, `avatars.json`, `social_items.json`).

#### 3. Referencias visuales requeridas del usuario
- Captura del **Mapa Mundial / Islas clásico** (selector de misiones/islas, candados por nivel, estrellas/progreso y botones de Supervivencia/PvP).
- Captura de la **pantalla de Objetivos / Misiones (`Goals`)** y del **panel de resultado de batalla (`PopupPVPFinished` / `EndQuest`)**.
- Captura del **Bono Diario (5 días)**, **Minijuego de Dardos** y **Pantalla de PvP / Ranking de Honor**.

#### 4. Sub-tickets atómicos sugeridos (priorizados)
- [ ] **B6-01 (`fix/survival-pvp-rewards-and-matchmaking`):** Acreditar `lootXp` y guardar récords/desbloqueo (`buy_survival_map`) en Supervivencia, conectar botón PvP de `WorldMapModal.tsx:152` a `gameApi.findPvpOpponent()`, registrar derrotas (`attacks_lost`) en `pvp_end_attack_new`, e integrar `honor_levels.json` + `honor_points` en `SaveFile` y ranking con tests en `engine-sim`.
- [ ] **B6-02 (`feat/goals-tracker-engine`):** Implementar evaluador determinista de progreso de `goals.json` en `packages/engine-sim` (validando los `types` principales: construir, entrenar, matar, quests, mercado, expansiones), exigir cumplimiento en `reward_goal` (`applyCommand.ts:877-901`), paginar los 205 objetivos en `SystemsModal.tsx` y cubrir con tests unitarios.
- [ ] **B6-03 (`fix/neighbor-assist-and-collections-guards`):** Persistir límite diario de 5 ayudas por vecino (y edificios ya asistidos) en `applyCommand.ts:1204-1214`, validar posesión de las 5 unidades + anti-doble-reclamo en `collection_claim_reward` (`:1407-1430`), corregir texto `"62"` → `128` en `SystemsModal.tsx:339` y añadir tests en `engine-sim`.
- [ ] **B6-04 (`feat/quests-metadata-and-rewards`):** Exponer nombres reales, niveles mínimos (`QUESTS_MIN_LEVELS`), estado completado (`questTimes`/`lastQuestTimes`), recompensas reales (`QUEST_GOLD_REWARD`, `unitReward`) y soporte de fases/mapas múltiples (`100000002`, `100000040`) en `WorldMapModal.tsx`, `GameController.ts` y `prepare-pages.mjs` / `apps/server`.
- [ ] **B6-05 (`feat/worldmap-islands-and-battle-summary-ui`):** Rediseñar `WorldMapModal.tsx` con mapa gráfico de islas + selector de ejército antes de desplegar, y usar los assets oficiales `PopupPVPFinished/*` y `popup_end_battle/*` en el cierre de batallas. *(Solicitar capturas clásicas).*
- [ ] **B6-06 (`feat/daily-bonus-and-darts-1407`):** Implementar Bono Diario de 5 días con validación 24h (`DAILY_BONUS_CONFIG`, `ui/externalized/DailyBonus/*`) y Minijuego de Dardos real alimentado por `packages/game-data/data/darts_items.json` (`darts_shoot`, `DART_COST_CASH`) con tests en `engine-sim`. *(Solicitar capturas clásicas).*
- [ ] **B6-07 (`feat/avatars-and-static-server-catalog-parity`):** Unificar los catálogos cargados entre `apps/server/src/index.ts`, `scripts/prepare-pages.mjs` y `apps/web/src/api/gameApi.ts`, e integrar `avatars.json` (selector de avatar en HUD/perfil) y evaluación de `missions.json`/`social_items.json`.

---

## 3. Criterio de Entrada al Bloque 7 (Usuarios y Backend)

> **Regla de compuerta:** No iniciar autenticación, cuentas de usuario, sincronización multi-dispositivo ni backend productivo hasta marcar al 100% los siguientes criterios tras cerrar los Bloques 1 a 6.

### 3.1 Estabilidad de `SaveFile` y Contrato Multimapa
- [ ] `SaveFileSchema` (`packages/shared-types/src/game-data.ts`) incluye `schemaVersion` explícito y función pura `migrateSaveFile()` probada con saves antiguos de `IndexedDB` (`v0`) y saves canónicos 1.4.07 (`maps.length >= 1`).
- [ ] `0` referencias hardcodeadas a `maps[0]` en código de producción (`apps/` y `packages/`); todas las lecturas/escrituras reciben `activeMapIndex` / `mapId` (default `0`).
- [ ] `0` estado gameplay crítico guardado únicamente en RAM (`collectedCooldownUntil` y límite diario de `neighbor_assist` eliminados de RAM y persistidos en `SaveFile`).
- [ ] Todos los comandos en `applyCommand.ts` validan costes, población, `unitsLimit`, cooldowns y pertenencia autoritativamente (sin confiar en recompensas o flags `adminMode` enviados en `args`), listos para ejecutarse en servidor remoto sin exploits.
- [ ] Exportación/importación `.save.json` es sin pérdidas (sin truncado de `warehousedUnits` ni mutaciones silenciosas en memoria) y sirve como ruta de migración segura desde `IndexedDB` hacia una cuenta remota.

### 3.2 Verificación Automatizada (Unitarios, Build Estático y E2E)
- [ ] `pnpm typecheck` pasa en verde en **8/8** paquetes.
- [ ] `pnpm test` pasa al 100% con cobertura unitaria real en todos los paquetes críticos (línea base actual: **54 tests** en 11 archivos; `apps/web` y `packages/engine-audio` actualmente en `0` — deben tener suites Vitest propias para `gameApi.ts` estático/IndexedDB y `AudioManager`).
- [ ] `packages/engine-sim` cubre con tests unitarios: economía/descuentos, población/`unitsLimit`, colas de entrenamiento, producción persistente, `adminMode` uniforme, combate voladoras/sanadores/especiales/15 magias, captura de animales, `goals`, `end_quest`, `pvp_end_attack_new`, `buy_survival_map`, `neighbor_assist` y multimapa (`activeMapIndex > 0`).
- [ ] `pnpm build:pages` compila limpio con `VITE_STATIC_MODE=true` y los assets v5 (o última release vigente) pasan `pnpm assets:verify` y `pnpm assets:audit` sin regresiones ni HTTP 404.
- [ ] `tests/e2e/verify-game.mjs` pasa en verde (`0` errores de consola, `0` peticiones HTTP `>= 400`, `0` imágenes rotas) cubriendo tanto el servidor local como el bundle estático de GitHub Pages (`IndexedDB`), incluyendo: colocación/almacén, entrenamiento, recolección, visita con ayuda a vecino, batalla Quest con victoria/cobro, Supervivencia, PvP y lanzamiento de magia.
