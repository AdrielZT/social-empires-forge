# Arquitectura Técnica Real — Social Empires Forge

> Auditoría técnica de solo lectura sobre el estado actual del repositorio (`main`). Describe exactamente cómo funciona el código hoy, sin idealizaciones.
> Etiquetas de auditoría: `[CÓDIGO MUERTO SOSPECHOSO]` y `[COMPORTAMIENTO INCIERTO]`.

---

## 1. Resumen del Stack y Arranque

### Stack Tecnológico
- **Monorepo:** `pnpm` workspaces (`pnpm-workspace.yaml`), TypeScript 5.8 (`ESNext`), Node.js 22.
- **Frontend (`apps/web`):** React 19 (`react`, `react-dom`), Zustand 5 (`zustand`), Tailwind CSS 4 (`@tailwindcss/vite`), PixiJS 8 (`pixi.js` vía `@sef/engine-render`), Vite 6 (`apps/web/vite.config.ts`).
- **Backend opcional local (`apps/server`):** Fastify 5 (`fastify`, `@fastify/cors`, `@fastify/static`), SQLite embebido nativo de Node (`node:sqlite` en `SaveRepository`), Zod 3 (`zod`).
- **Motores internos (`packages/*`):**
  - `@sef/shared-types`: contratos Zod, constantes isométricas (`108x54 px`, `100x100` tiles, `30 Hz`), proyección `tileToScreen`/`screenToTile`.
  - `@sef/engine-sim`: simulación determinista (`FixedStepClock`, `OccupancyGrid`, `BattleEngine`, `applyCommand`, `Pathfinder`, `SquadManager`, fórmulas económicas).
  - `@sef/engine-render`: `IsoRenderer` (PixiJS WebGL), `CameraController`, `AtlasLoader`.
  - `@sef/engine-audio`: `AudioManager` (Web Audio API para SFX + `<audio>` HTML5 para música).
  - `@sef/game-data`: catálogos compilados JSON de Social Empires 1.4.07 (`packages/game-data/data/*.json`) e `i18n.ts`.
- **Pipeline de assets (`tools/asset-pipeline`):** TypeScript (`tsx`) + Python 3 (`Pillow`) + JPEXS FFDec opcional para generar atlases `.webp` + `.atlas.json`, audio `.ogg`/`.mp3` y HUD en `assets/generated/`.

### Compilación y Despliegue en GitHub Pages
- **Modo dual controlado por build:** `apps/web/src/api/paths.ts` define `IS_STATIC_MODE = import.meta.env.VITE_STATIC_MODE === "true"` y `BASE_URL` desde `VITE_BASE_PATH` (`apps/web/vite.config.ts`, `build.assetsDir: "bundle"`).
  - **Modo servidor local (`IS_STATIC_MODE === false`):** Vite proxea `/api` y `/assets` a `http://127.0.0.1:5050` (`apps/server/src/index.ts`).
  - **Modo estático GitHub Pages (`IS_STATIC_MODE === true`):** `apps/web/src/api/gameApi.ts` no hace llamadas `/api/*`; lee JSON desde `${BASE_URL}game-data/*`, ejecuta `applyCommand()` localmente en el navegador y persiste partidas en IndexedDB (`sef_static_db_v1`).
- **Workflow CI/CD (`.github/workflows/deploy-pages.yml`):**
  1. Restaura `assets/generated` desde GitHub Actions cache (`sef-assets-1.4.07-v3`), o desde GitHub Release `assets-v1.4.07`, o ejecuta `pnpm assets:pipeline`.
  2. Si faltan sprites de HUD o `1233_criadero.atlas.json` con `"animMode":"loop"`, ejecuta `pnpm assets:patch-animated` (`tools/asset-pipeline/src/patch-animated-buildings.ts`).
  3. Ejecuta `pnpm build:pages` -> `scripts/prepare-pages.mjs` (compila `@sef/web` con `VITE_BASE_PATH=/social-empires-forge/` y `VITE_STATIC_MODE=true`, copia `packages/game-data/data` a `apps/web/dist/game-data`, genera `maps-index.json` y `.nojekyll`).
  4. Copia `assets/generated` a `apps/web/dist/assets` y sube `apps/web/dist` con `actions/upload-pages-artifact@v4` -> `actions/deploy-pages@v5`.

### Secuencia Exacta de Inicialización
1. `apps/web/index.html` monta `#root` y carga `apps/web/src/main.tsx`.
2. `apps/web/src/main.tsx` renderiza `<StrictMode><App /></StrictMode>`.
3. `apps/web/src/App.tsx` (en `useEffect` de montaje, líneas 88-107):
   - Instancia `new GameController(canvasHostRef.current)` -> construye `AudioManager`, `IsoRenderer` (con `AtlasLoader` y `CameraController`) y registra `window.addEventListener("keydown", this.keyHandler)`.
   - Registra un listener `pointerdown` único en `window` para desbloquear Web Audio (`ctrl.audio.unlock()`) e iniciar música.
   - Llama `void ctrl.init()`.
4. `GameController.init()` (`apps/web/src/engine/GameController.ts:187-193`):
   - `await this.renderer.init()` (`packages/engine-render/src/IsoRenderer.ts:294-351`): crea `PIXI.Application` (WebGL), construye jerarquía de capas en `worldRoot` y `app.stage`, crea 25 slots de terreno (`buildTerrainSlots()`), carga bioma inicial (`setBiome()`), enlaza eventos de entrada (`bindInput()`), instala `ResizeObserver` y arranca `app.ticker.add(() => this.onRenderFrame())`.
   - `await useGameStore.getState().bootstrapCatalogs()` (`apps/web/src/store/gameStore.ts:425-476`): llama `gameApi.fetchCatalogBundle()`, llena `itemsById`, `behaviorsById`, `magics`, `goals`, `levels`, `globals`, `collections`, `availableMaps` y carga el primer save existente o crea uno nuevo (`gameApi.createSave("Imperio Clásico")`).
   - Si hay save activo, llama `this.loadPersistentVillage(save)` (`GameController.ts:223-286`): reinicia `OccupancyGrid` y `BattleEngine`, recorre `save.maps[0].items`, spawnea entidades en `BattleEngine.spawnFromItem()`, asigna posturas (`setUnitsStance`), dibuja expansiones (`setOwnedExpansions`), centra cámara en `(50, 50)`, ejecuta `syncRendererSnapshot(1)` y precarga sprites cercanos (`preloadSprites()`).

---

## 2. Mapa de Carpetas

```text
.
├── .github/workflows/
│   └── deploy-pages.yml                 # Build + restauración de assets + despliegue a GitHub Pages
├── scripts/
│   ├── prepare-pages.mjs                # Compila @sef/web en modo estático, copia game-data y genera maps-index.json
│   └── launch-windows.ps1               # Lanzador local Windows
├── apps/
│   ├── web/                             # Cliente principal (React + PixiJS + simulación local)
│   │   ├── vite.config.ts               # Configuración Vite, VITE_BASE_PATH y proxy local /api, /assets
│   │   └── src/
│   │       ├── main.tsx                 # Punto de entrada React 19
│   │       ├── App.tsx                  # Shell raíz, HUD superior/inferior, montaje de canvas y modales (954 líneas)
│   │       ├── api/
│   │       │   ├── gameApi.ts           # Cliente dual: REST (/api/*) vs ejecución local + IndexedDB (617 líneas)
│   │       │   └── paths.ts             # Resolución de URLs de assets, listas hardcoded de thumbs/sprites/fallbacks
│   │       ├── store/
│   │       │   └── gameStore.ts         # Store global Zustand: catálogos, save activo, selección, UI y bootstrap
│   │       ├── engine/
│   │       │   └── GameController.ts    # Orquestador monolítico entre entrada, sim, render, audio y store (2,297 líneas)
│   │       └── components/              # UI React (ShopModal, WorldMapModal, SystemsModal, SpecialBuildingModal,
│   │                                    #   CollectionsModal, NestModal, PopupCollectModal, PopupExpandModal,
│   │                                    #   LevelUpModal, MagicBar, ExtendedPortrait, FriendsDock, Minimap,
│   │                                    #   ClassicFrame, GameIcons, ItemThumb)
│   └── server/                          # Servidor Fastify + SQLite (solo usado fuera de GitHub Pages)
│       └── src/
│           ├── index.ts                 # Rutas REST (/api/bootstrap, /api/commands, /api/saves/*, /api/maps/*, /api/pvp/*)
│           └── db/SaveRepository.ts     # Persistencia SQLite (node:sqlite) de saves e idempotencia de packets
├── packages/
│   ├── shared-types/src/
│   │   ├── iso.ts                       # Constantes 108x54/100x100/30Hz, tileToScreen/screenToTile, schemas de atlas
│   │   ├── game-data.ts                 # Schemas Zod de GameItem, SaveFile, RawMapItemTuple, MagicSpellDef, etc.
│   │   └── commands.ts                  # Contratos de CommandPayload y CommandBatchResponse
│   ├── engine-sim/src/
│   │   ├── index.ts                     # FixedStepClock (30 Hz), OccupancyGrid (100x100 Int32Array) y exports
│   │   ├── combat/
│   │   │   ├── BattleEngine.ts          # Motor RTS: entidades, IA, combate, cosecha, animales, proyectiles, hechizos (2,167 líneas)
│   │   │   └── SquadManager.ts          # SquadGroup, formaciones de ataque/movimiento, separación suave, UnitOccupancyMap
│   │   ├── pathfinding/Pathfinder.ts    # A* sobre OccupancyGrid + UnitOccupancyMap y búsqueda de tile libre
│   │   ├── commands/applyCommand.ts     # Procesador determinista de ~55+ comandos sobre SaveFile (1,433 líneas)
│   │   └── economy/formulas.ts          # Constantes de IDs/subcats 1.4.07, costes, producción, reembolsos y XP/niveles
│   ├── engine-render/src/
│   │   ├── IsoRenderer.ts               # Renderer PixiJS WebGL, input del canvas, animaciones, VFX y picking (1,698 líneas)
│   │   ├── CameraController.ts          # Pan/zoom amortiguado, clamping, screenToWorld/worldToScreen y screen shake
│   │   └── AtlasLoader.ts               # Carga on-demand de .atlas.json + .webp con caché LRU (maxLoaded=340)
│   ├── engine-audio/src/
│   │   ├── AudioManager.ts              # Reproducción SFX (Web Audio) y música con crossfade (<audio>)
│   │   └── tracks.ts                    # Mapa de pistas musicales y nombres de SFX
│   └── game-data/
│       ├── data/                        # Catálogos JSON compilados (items, levels, magics, unit_behaviors, maps/*, etc.)
│       └── src/i18n.ts                  # Strings UI ES/EN (`getUiStrings`)
├── tools/asset-pipeline/src/            # Scripts de sincronización, descompilación AS3, extracción de sprites/HUD/audio
└── tests/e2e/verify-game.mjs            # Script E2E Playwright de verificación visual/funcional
```

---

## 3. Mapa de las 3 Capas del Juego

### Capa 1: Game Loop y Entrada
- **Ciclo de frames y ticks:**
  - `IsoRenderer.init()` (`packages/engine-render/src/IsoRenderer.ts:350`) engancha `app.ticker.add(() => this.onRenderFrame())`.
  - `IsoRenderer.onRenderFrame()` (`IsoRenderer.ts:1030-1125`) mide `dtMs` con `performance.now()` e invoca `this.callbacks.onTickFrame?.(dtMs)` **antes** de actualizar cámara, sprites y VFX.
  - `GameController.onAnimationFrame(dtMs)` (`apps/web/src/engine/GameController.ts:1780-1808`) alimenta `this.clock.advance(dtMs, callback)` (`FixedStepClock` en `packages/engine-sim/src/index.ts:8-34`, paso fijo `1000/30 ms`, cap `250 ms`, máximo 5 ticks/frame).
  - En cada tick fijo se ejecuta `BattleEngine.step()` -> `GameController.processSimEvents()` -> `GameController.checkBattleProgress()`. Al salir del acumulador, actualiza `renderer.setRenderAlpha(alpha)`, sincroniza snapshot solo si `ticked === true`, y cada `250 ms` refresca métricas/selección en Zustand y cada `5000 ms` revisa regeneración de minas (`checkRegeneratingNodes`).
- **Entrada de usuario (ratón, teclado, cámara, selección):**
  - **Eventos sobre `<canvas>` y WASD/Escape:** `IsoRenderer.bindInput()` (`IsoRenderer.ts:1344-1544`) maneja `pointerdown`, `pointermove`, `pointerup`, `wheel`, `contextmenu` en el canvas y `keydown`/`keyup`/`blur` en `window`. Decide entre arrastre de cámara (`camera.panByScreenDelta`), selección por caja (`selectBoxLayer` -> `callbacks.onBoxSelect`), zoom con rueda (`camera.smoothZoomAtScreenPoint`), hover con throttle de `45 ms` (`pickEntityAtWorld` -> `callbacks.onTileHover`) y clics simples/dobles (`callbacks.onTileClick`).
  - **Atajos globales RTS y teclado:** `GameController.handleGlobalKeyDown()` (`GameController.ts:1219-1350`) registrado en `window` maneja grupos de control (`Ctrl+1..9`, `1..9`, doble toque para centrar), `.` (aldeano ocioso), `Space` (ejército), `H`/`B`/`S` (posturas), `Delete` (vender), `Escape` (`handleEscape`).
  - **Interacción con carteles de expansión:** `IsoRenderer.rebuildExpansionMarkers()` (`IsoRenderer.ts:624-718`) usa interactividad nativa de PixiJS (`eventMode = "static"`, `pointertap`) para disparar `callbacks.onExpansionClick(expId)`.
  - **Entrada UI:** `apps/web/src/App.tsx` y componentes en `apps/web/src/components/*` invocan métodos públicos de `controllerRef.current` o mutan `useGameStore`.

### Capa 2: Estado y Reglas de Negocio
- **Estado persistente (SaveFile) y economía:**
  - Esquema en `packages/shared-types/src/game-data.ts` (`SaveFileSchema`, `MapStateSchema`, `RawMapItemTuple`).
  - Mutación autoritativa/determinista en `applyCommand()` (`packages/engine-sim/src/commands/applyCommand.ts:190-1433`): único `switch(cmd)` que valida costes/nivel/territorio, muta `save` in place y emite `CommandSideEvent[]`. Ejecutado por `apps/server/src/index.ts` (POST `/api/commands`) en modo servidor, o por `apps/web/src/api/gameApi.ts:474-546` en modo estático.
  - Fórmulas puras y tablas de IDs/subcategorías 1.4.07 en `packages/engine-sim/src/economy/formulas.ts`.
  - Estado reactivo de UI y derivados del save (`resources`, `expansions`, `activeBiome`) en `apps/web/src/store/gameStore.ts` (`computeResourcesFromSave`, `useGameStore`).
- **Estado de simulación en tiempo real (aldea activa, misiones, PvP, supervivencia):**
  - `OccupancyGrid` (`packages/engine-sim/src/index.ts:39-105`): matriz plana `Int32Array(100 * 100)` de ocupación de edificios.
  - `BattleEngine` (`packages/engine-sim/src/combat/BattleEngine.ts`): mantiene `entities: Map<number, SimEntity>`, `projectiles: SimProjectile[]`, `squads: Map<number, SquadGroup>`, `unitOccupancy: UnitOccupancyMap` y PRNG determinista (`nextRand`).
  - Reglas implementadas dentro de `BattleEngine`:
    - Ciclo principal: `step()` (`:954-1037`).
    - Movimiento y pathfinding: `stepAlongPath()` (`:1653-1688`), `findPath()` / `findNearestFreeTile()` (`packages/engine-sim/src/pathfinding/Pathfinder.ts`), `SquadGroup` / `computeAttackFormation()` / `applySoftUnitSeparation()` (`packages/engine-sim/src/combat/SquadManager.ts`).
    - Combate, proyectiles, daño, amenaza, críticos, defensa, escudos y Limit: `orderAttack()` (`:635`), `tickUnitAI()` (`:1432`), `tickTowerCombat()`, `performAttack()` (`:1690`), `executeSpecialAttack()` (`:1751`), `resolveProjectileImpact()` (`:1851`), `applyDamage()` (`:1883`), `onUnitBeingAttacked()` (`:1993`), `acquireBestTarget()` (`:2121`), `castMagic()`, `triggerLimitAttack()`.
    - Recolección y entrada a edificios productores/granjas: `orderHarvestGroup()`, `tickWorkerHarvest()` (`:1297-1430`).
    - Captura y retorno de animales salvajes: `tickWildAnimalCapture()`, `tickCapturedAnimalHome()`, `orderAnimalToBuilding()`.
- **Reglas de negocio fuera de `engine-sim`:**
  - `GameController.ts` contiene lógica de negocio adicional: clasificación de facción al cargar mapa (`loadPersistentVillage`, líneas 249-251), cálculo de tiempos/rendimientos de producción de granjas/minas/nidos (`getBuildingProductionInfo`, líneas 2024-2164), oleadas y victoria/derrota de batallas (`spawnSurvivalWave`, `checkBattleProgress`), cooldowns locales en memoria de edificios pasivos (`collectedCooldownUntil`) y ruteo de interiores de edificios especiales (`openSpecialBuildingInterior`, líneas 970-1015).

### Capa 3: Renderizado y Animaciones
- **Escena y capas PixiJS (`packages/engine-render/src/IsoRenderer.ts`):**
  - Jerarquía en `worldRoot`: `terrainLayer` -> `gridLayer` -> `expansionMarkersLayer` -> `hoverLayer` -> `entityLayer` (`sortableChildren`) -> `flyingLayer` (`sortableChildren`) -> `ghostSprite` -> `projectileLayer` -> `vfxLayer`. Fuera de `worldRoot` (espacio pantalla): `selectBoxLayer`.
  - Transformación de cámara aplicada cada frame desde `CameraController.getWorldTransform()` (`IsoRenderer.ts:1064-1067`) con frustum culling tanto para los 25 terrenos (`:1070-1080`) como para entidades (`:1082-1095`).
- **Carga de sprites y assets:**
  - `AtlasLoader` (`packages/engine-render/src/AtlasLoader.ts`): carga bajo demanda `${assetsBaseUrl}/sprites/${id}.atlas.json` + su `.webp`, crea `PIXI.Texture` recortadas por frame, deduplica peticiones en `inflight`, memoriza 404 en `missing` y expulsa por LRU cuando supera `maxLoaded` (`340` en `IsoRenderer`).
  - Los miniaturas/iconos de UI React se resuelven aparte vía `apps/web/src/api/paths.ts` (`resolveThumbKind`, `thumbUrl`, `spriteAtlasUrl`) y `apps/web/src/components/ItemThumb.tsx` / `GameIcons.tsx`.
- **Sincronización estado -> render y animaciones:**
  - `GameController.syncRendererSnapshot()` (`GameController.ts:2166-2229`) proyecta cada `SimEntity` y `SimProjectile` a `RenderEntityData[]` / `RenderProjectileData[]` y llama `renderer.setEntities()` y `renderer.setProjectiles()`.
  - `IsoRenderer.positionEntityVisual()` (`IsoRenderer.ts:848-867`) interpola `(prevTx, prevTy) -> (tx, ty)` con `this.renderAlpha`, convierte a píxeles vía `tileToScreen()` y calcula `zIndex` (restando `20000` a granjas `subcatFunctional === 122`).
  - `IsoRenderer.updateSpriteAnimation()` (`IsoRenderer.ts:1202-1342`) selecciona el clip (`f${animState * 5 + dirF}` en unidades, `f${orientation + 1}` en edificios), calcula el frame vía `computeAnimationFrameIndex()` (`:201-221`) o ramas específicas de edificios (`loop`, `farm`, `tree`, `ranch`, daño `hp < maxHp`), aplica espejo horizontal (`directionScaleX`) y pivote (`anchor`), y actualiza overlays (`updateStatusOverlays`: barra HP, Limit, tinte de estado, badges `collect`/`zzz`/`ready_nest`).
  - Proyectiles y partículas flotantes se dibujan proceduralmente con `PIXI.Graphics` / `PIXI.Text` en `renderProjectiles()` (`:1127-1157`) y `updateVfx()` (`:1159-1200`).

---

## 4. Trazabilidad de 3 Flujos Críticos

### Flujo A: Colocación / Construcción de un Edificio
1. **Selección en tienda:** `apps/web/src/components/ShopModal.tsx` invoca `setPlacingItemId(item.id)` en `useGameStore` y cierra el modal.
2. **Previsualización en hover:** `IsoRenderer` (`pointermove` en `bindInput`, `IsoRenderer.ts:1440`) emite `onTileHover(tx, ty, hit)` -> `GameController.handleTileHover()` (`GameController.ts:1417-1453`) valida `store.expansions.includes(tileToExpansionId(tx, ty))` y `this.grid.canPlace(tx, ty, def.width, def.height)`, y llama `renderer.setPlacementPreview({ imgName, width, height, valid })` -> `IsoRenderer.drawHoverOverlay()` (`:1566-1585`) dibuja el rombo verde/rojo y el `ghostSprite`.
3. **Clic izquierdo en el mapa:** `IsoRenderer` (`pointerup`, `IsoRenderer.ts:1497`) llama `callbacks.onTileClick(tx, ty, 0, hit, mods)` -> `GameController.handleTileClick()` (`GameController.ts:1632-1642`) vuelve a verificar expansión y `this.grid.canPlace()`, y llama `await this.buyAndPlace(def.id, tx, ty)`.
4. **Ejecución del comando persistente:** `GameController.buyAndPlace()` (`:956-968`) llama `this.sendCommands([{ cmd: "buy", args: [itemId, tx, ty, 0] }])` (`:899-941`) -> `gameApi.executeCommands()` (`apps/web/src/api/gameApi.ts:474-546`):
   - En modo servidor: `POST /api/commands` -> `apps/server/src/index.ts` ejecuta `applyCommand()` y guarda en SQLite (`SaveRepository`).
   - En modo estático (Pages): ejecuta `applyCommand()` directamente en el navegador y guarda en IndexedDB (`idbPutEmpire`).
5. **Reglas de negocio de compra:** `applyCommand()` (`packages/engine-sim/src/commands/applyCommand.ts:213-270`, `case "buy"`) valida existencia del ítem, expansión, `inStore`/`minLevel` (salvo `adminMode`), calcula descuentos (`computeEffectiveItemCost`, `computeTrainingFoodCost`), debita recursos (`debitResource`), inserta `[itemId, tx, ty, orientation, nowSec, 0, [], {}]` en `map.items`, acredita XP/niveles (`addXp`) y devuelve eventos `item_placed` y `sfx` (`BuildSound`).
6. **Sincronización local de estado y render:**
   - `GameController.sendCommands()` actualiza `store.setActiveSave(body.save)` (recalcula HUD de recursos/población), reproduce `sfx` y encola `levelUpQueue`.
   - De regreso en `buyAndPlace()` (`:961-967`): llama `this.battle.spawnFromItem(itemId, tx, ty, "player", 0)` (crea `SimEntity` y llama `this.grid.occupy()`), lanza texto flotante `+XP` (`renderer.spawnFloatingText`), limpia `placingItemId` y `placementPreview`, y llama `this.syncRendererSnapshot(1)` -> `IsoRenderer.setEntities()` -> `createEntityVisual()` crea el contenedor PixiJS y solicita el atlas al `AtlasLoader`.

### Flujo B: Una Unidad Inicia y Ejecuta un Ataque
1. **Orden del jugador (o aggro autónomo):**
   - **Manual:** `IsoRenderer` (`pointerup`, `IsoRenderer.ts:1480-1502`) -> `GameController.handleTileClick()` (`:1589-1597` clic derecho o `:1727-1731` clic izquierdo con unidades seleccionadas) -> `GameController.issueUnitOrder()` (`:1504-1525`) -> llama `this.battle.orderAttack(playerUnits, hitEntity.uid)`, dibuja pulso rojo (`renderer.spawnCommandPulse`) y reproduce `SFX_NAMES.sword1`.
   - **Autónoma (IA):** en `BattleEngine.tickUnitAI()` (`BattleEngine.ts:1496-1513`), si no hay objetivo y la postura no es `stand`/`passive`/`survive`, llama `this.acquireBestTarget(ent, range)` (`:2121-2156`) y asigna `ent.targetUid` y `ent.iaState = "attacking"`.
2. **Formación y ruta:** `BattleEngine.orderAttack()` (`BattleEngine.ts:635-690`) crea un `SquadGroup` (`createSquad`), calcula casillas de ataque sin solapamiento (`computeAttackFormation` en `SquadManager.ts`) y genera rutas A* (`findPath` en `Pathfinder.ts`).
3. **Acercamiento por tick fijo (30 Hz):** `IsoRenderer.onRenderFrame()` -> `GameController.onAnimationFrame()` -> `FixedStepClock.advance()` -> `BattleEngine.step()` (`:954-1037`) -> `tickUnitAI()` (`:1432-1592`):
   - Si `distanceBetween(ent, target) > effRange + 0.35`, reposiciona escuadrón o recalcula ruta cada 18 ticks y avanza con `stepAlongPath()` (`:1653-1688`), poniendo `animState = 1` (walk) y actualizando `orientation` y `unitOccupancy`.
4. **Disparo del golpe / proyectil:** Cuando `dist <= effRange + 0.35` y `ent.attackCooldown <= 0` (`BattleEngine.ts:1519-1540`):
   - Limpia ruta, orienta hacia objetivo, marca `inCombatTicks = 90` y llama `this.performAttack(ent, target, events)` (`:1690-1749`).
   - `performAttack()` incrementa `hitCounter`, evalúa especiales por `triggerEveryHits` + `specialCooldownTicks` (`executeSpecialAttack`, `:1751-1849`) o realiza ataque básico: fija `animState = 2`, incrementa `animSeq += 1` y fija `attackAnimTicks`.
   - **Cuerpo a cuerpo (`attackRange <= 1.8`):** llama inmediatamente `this.applyDamage(target, rawDamage, events, { attacker })` y encola SFX `Sword2Sound`/`Sword5Sound`.
   - **A distancia (`attackRange > 1.8`):** crea un `SimProjectile` (`beam`/`rock`/`arrow`) en `this.projectiles` y encola SFX. En ticks sucesivos, `BattleEngine.step()` (`:1027-1034`) avanza `p.progress` hasta `>= 1` y llama `this.resolveProjectileImpact(p, events)` (`:1851-1873`) -> `applyDamage()`.
5. **Resolución de daño, reacción IA y feedback:**
   - `BattleEngine.applyDamage()` (`:1883-1987`) aplica modificadores de asedio, crítico (10% × 1.5), varianza ±4, absorción de escudo, resta de `defense`, carga `limitGauge`, emite evento `{ type: "damage" }`, dispara reacción `onUnitBeingAttacked()` (`:1993-2086`, tabla de amenaza + huida civil + alerta de aliados cercanos) y, si `hp <= 0`, marca `alive = false`, `animState = 3`, `dyingTicks`, libera grid/`unitOccupancy` y emite `{ type: "death" }` + SFX.
   - `BattleEngine.step()` retorna `events` a `GameController.processSimEvents()` (`:1827-1967`), que spawnea `NumberParticle` en `IsoRenderer`, reproduce SFX en `AudioManager` y, si murió un enemigo en aldea, envía comando `gold_statue_conversion`.

### Flujo C: Disparo y Actualización de una Animación
1. **Mutación del estado lógico de animación:**
   - **Unidades (en `BattleEngine.ts`):**
     - Caminar: `stepAlongPath()` (`:1668`) fija `ent.animState = 1` y `ent.orientation`.
     - Atacar / Especial: `performAttack()` (`:1708-1719`) fija `ent.animState = 2` (o `spec.animState`), incrementa `ent.animSeq += 1` (señal para reiniciar clip one-shot desde frame 0) y fija `ent.attackAnimTicks`.
     - Cosechar: `tickWorkerHarvest()` (`:1382`) fija `worker.animState = 4`.
     - Morir: `applyDamage()` (`:1958-1960`) fija `target.animState = 3`, `target.animSeq += 1`, `target.dyingTicks = CONFIG_TIMER_DEAD_DISAPPEAR_TICKS`.
     - Reposo: `tickUnitAI()` (`:1538, 1590`) vuelve a `ent.animState = 0` cuando `attackAnimTicks <= 0`.
   - **Edificios (en `GameController.ts`):** `getBuildingProductionInfo()` (`:2024-2164`) deriva `buildingVisualState` (`"idle" | "working_male" | "working_female" | "ready_male" | "ready_female" | "loop"`) y `statusBadge` (`"collect" | "zzz" | "ready_nest"`) a partir de `save.privateState`, `save.maps[0].items` (timestamp `tuple[4]`, `cp`) y `e.garrison`.
2. **Transferencia de snapshot (30 Hz):** Al finalizar cada tick en `GameController.onAnimationFrame()` (`:1792-1794`), `syncRendererSnapshot()` (`:2166-2229`) copia `animState`, `animSeq`, `orientation`, `velocity`, `speed2x`, `hp`, `maxHp`, `buildingVisualState`, `statusBadge`, etc. a `RenderEntityData` y llama `renderer.setEntities(renderList)`.
3. **Actualización por frame de pantalla (60-144+ FPS):** `IsoRenderer.onRenderFrame()` (`:1085-1116`):
   - Para cada entidad visible dentro del frustum (`inView`), si `vis.atlas` es nulo, consulta `atlasLoader.getIfLoaded(imgName)` o dispara `atlasLoader.load(imgName)` asíncronamente.
   - Si `vis.atlas` está listo, llama `this.updateSpriteAnimation(vis, dtSec)` (`:1202-1342`):
     - Detecta cambio en `animState` o `animSeq` y resetea `vis.animElapsed = 0`.
     - Resuelve el clip: en unidades `f${animState * 5 + directionFrame(orientation)}` (con fallback a `f${dirF}` y espejo `directionScaleX`); en edificios `f${orientation + 1}`.
     - Selecciona `frameKey`:
       - Edificios: evalúa `atlas.meta.animMode` + `subcatFunctional` + `buildingVisualState` (`loop`, línea temporal de 45 frames de `farm`, índice de bioma en `tree`, `garrisonCount` en `ranch`, ratio de daño `1 - hp/maxHp`, o frame 0).
       - Unidades: acumula `vis.animElapsed += dtSec` y calcula el índice con `computeAnimationFrameIndex()` (`:201-221`, escalando velocidad de caminata por `velocity`/`speed2x` y clamping al último frame para one-shots `animState === 2, 3, >= 6`).
     - Si la firma `cacheSig = ${frameKey}:${flipX}:${effScale}` cambió, asigna `vis.sprite.texture`, `anchor` y `scale`, y si varió la altura visual (`spriteTopOffset`), recalcula overlays en `updateStatusOverlays()`.
   - Si `vis.collectBadge.visible`, aplica oscilación sinusoidal (`Math.sin(now * 0.0055 + uid) * 5.5`).

---

## 5. Mapa de Deuda Técnica y Acoplamiento (Crítico)

### A. Archivos Monolíticos ("God Files")
| Archivo | Líneas | Responsabilidades mezcladas |
| :--- | ---: | :--- |
| `apps/web/src/engine/GameController.ts` | 2,297 | Orquestación de render, sim, audio, store Zustand, atajos `window`, cursores SVG, batching de comandos, carga de aldea/vecinos/quests/PvP/supervivencia, cálculo de producción de edificios, progresión de batallas y construcción de snapshots. |
| `packages/engine-sim/src/combat/BattleEngine.ts` | 2,167 | Ciclo de vida de entidades, IA/posturas/leash/amenaza, combate cuerpo a cuerpo/distancia/especiales/Limit, hechizos, cosecha de trabajadores, captura de animales, escuadrones, separación suave y estado de presentación (`animState`, `animSeq`, `imgName`, `color`). |
| `packages/engine-render/src/IsoRenderer.ts` | 1,698 | Inicialización WebGL, dueño del `ticker` que dirige la simulación, manejo de entrada (`pointer*`, `wheel`, `keydown`/`keyup`), cámara WASD, terreno + carteles `EN VENTA`, máquina de animaciones con reglas de juego embebidas, picking geométrico, proyectiles y VFX. |
| `packages/engine-sim/src/commands/applyCommand.ts` | 1,433 | Único `switch(cmd)` con ~55+ comandos que mutan `SaveFile` directamente, con helpers y constantes de IDs de negocio incrustados. |
| `apps/web/src/App.tsx` | 954 | Shell raíz, ciclo de vida de `GameController`, HUD completo superior e inferior, menú de ajustes, banners de modos y montaje de ~11 modales distintos. |
| `apps/web/src/api/gameApi.ts` | 617 | Cliente HTTP + base de datos IndexedDB + memoria fallback + ejecutor de comandos en cliente + lógica de emparejamiento/ranking PvP estático. |

### B. Variables Globales y Estado Compartido Peligroso
1. **Cachés mutables a nivel de módulo en `apps/web/src/api/gameApi.ts:85-93`:** 8 variables globales (`cachedItemsById`, `cachedLevels`, `cachedExpansionPrices`, `cachedGlobals`, `cachedInitialTemplate`, `cachedMapsByKey`, `dbPromise`, `memoryPackets`). En modo estático, `executeCommands()` depende implícitamente de que `fetchCatalogBundle()` haya poblado esos mapas previamente; si falla IndexedDB, cae silenciosamente a `memoryPackets` en RAM sin persistencia.
2. **Store Zustand mutado imperativamente fuera de React (`apps/web/src/store/gameStore.ts`):** `GameController.ts` lee y escribe constantemente `useGameStore.getState()` dentro del game loop (`onAnimationFrame`, `syncRendererSnapshot`, `handleTileClick`). Al mismo tiempo, `App.tsx` sincroniza propiedades hacia `controllerRef.current` mediante 5 `useEffect` (`App.tsx:109-133`), creando flujos bidireccionales implícitos (ej. `activeBiome` y `boxSelectDefault` se escriben tanto desde `GameController` como desde `App.tsx`).
3. **Fuga de listeners globales en `IsoRenderer.bindInput()` (`packages/engine-render/src/IsoRenderer.ts:1541-1543` vs `destroy()` `:1691-1697`):** `bindInput()` añade `keydown`, `keyup` y `blur` sobre `window`, pero `destroy()` **nunca los remueve**. En desarrollo con React 19 `<StrictMode>` (que monta, desmonta y remonta `App.tsx`), los listeners sobre `window` quedan duplicados y referenciando instancias destruidas.
4. **Estado duplicado de ocupación/entidades entre `SaveFile` y `BattleEngine`:** `save.maps[0].items` (tuplas `[itemId, tx, ty, ...]`) y `BattleEngine.entities` viven en dos estructuras paralelas sincronizadas manualmente; varias acciones buscan la tupla por coincidencia exacta `(itemId, Math.round(tx), Math.round(ty))` (`GameController.findSaveTuple`, `:195-206`), y otras recargan toda la aldea (`loadPersistentVillage`) tras un comando (`soulMixerClaim`, `checkRegeneratingNodes`).
5. **Acceso directo a `localStorage` en inicialización del módulo:** `readInitialAdminMode()` en `apps/web/src/store/gameStore.ts:132-140` lee `sef_admin_mode_v1` al importar el módulo; `collectedCooldownUntil` en `GameController.ts:155` guarda cooldowns de edificios pasivos solo en RAM (se pierden al recargar página o al llamar `loadPersistentVillage`).

### C. Mezcla Directa de Lógica de Juego y Renderizado/Animaciones (Causa de Regresiones)
1. **El renderer posee el loop que hace avanzar la simulación:** `IsoRenderer.onRenderFrame()` (`IsoRenderer.ts:1039`) dispara `callbacks.onTickFrame(dtMs)` -> `GameController.onAnimationFrame()` -> `BattleEngine.step()`. Cualquier cambio en el ticker de PixiJS, throttling o ciclo de vida del canvas altera directamente la simulación.
2. **Reglas de negocio hardcodeadas dentro de `IsoRenderer.ts`:**
   - `SUBCAT_BUILDING_FARM = 122` (`IsoRenderer.ts:14, 860, 1249`), `subcat === 125` árboles (`:1270`), `subcat === 123` ranchos (`:1274`) y frames de daño por `hp < maxHp` (`:1277-1280`) están incrustados en `updateSpriteAnimation()` y `positionEntityVisual()`.
   - Si se corrige una subcategoría o animación en `engine-sim` o en los atlases, `IsoRenderer.ts` puede sobrescribir el comportamiento por rama hardcoded.
3. **Estado de presentación incrustado dentro de `BattleEngine.ts`:** `SimEntity` y `SimProjectile` almacenan `animState`, `animSeq`, `attackAnimTicks`, `dyingTicks`, `damageParticleCooldown`, `imgName` y `color` hexadecimal de proyectil (`BattleEngine.ts:1739, 1811`). Cambiar timing de combate o duración de ataques rompe clips de animación en `IsoRenderer`.
4. **Inconsistencia geométrica de footprints entre simulación y picking `[COMPORTAMIENTO INCIERTO]`:**
   - `OccupancyGrid.canPlace()` / `occupy()` (`packages/engine-sim/src/index.ts:65-88`) y `BattleEngine.distanceBetween()` (`BattleEngine.ts:2159-2162`) y `IsoRenderer.positionEntityVisual()` (`:858-859`) / `drawHoverOverlay()` (`:1572-1576`) expanden el footprint en dirección **negativa**: `[tx - (width - 1), tx] × [ty - (height - 1), ty]`.
   - En contraste, `IsoRenderer.pickEntityAtWorld()` (`IsoRenderer.ts:1620-1625`) evalúa el rombo en dirección **positiva**: `[vis.data.tx - 0.15, vis.data.tx + width + 0.15] × [vis.data.ty - 0.15, vis.data.ty + height + 0.15]`. Esto desplaza la hitbox lógica de edificios multi-tile respecto a su posición real en `OccupancyGrid` y respecto al sprite dibujado.
5. **Interpolación (`renderAlpha`) parcialmente incoherente `[COMPORTAMIENTO INCIERTO]`:**
   - `GameController.syncRendererSnapshot(_alpha)` (`GameController.ts:2166`) recibe `alpha` pero lo ignora; `IsoRenderer.setEntities()` (`IsoRenderer.ts:763`) posiciona usando `this.renderAlpha`, y luego `onRenderFrame()` (`:1086-1088`) solo re-interpola entidades con `type === "u"`. Además, varios flujos llaman `syncRendererSnapshot(1)` con argumento muerto (`1`).
6. **Datos de producción calculados en el puente UI-Render (`GameController.getBuildingProductionInfo`):** mezclan lectura directa de tuplas crudas `tuple[4]`/`tuple[7].cp`, `privateState` (claves de nidos) y `performance.now()` para producir a la vez reglas económicas (`collectReady`, `effectiveAmount`) y enums visuales (`buildingVisualState`, `statusBadge`).
7. **Listas estáticas acopladas a assets generados en `apps/web/src/api/paths.ts`:** `PNG_THUMB_STEMS`, `SPRITE_FALLBACK_THUMBS` y `NO_THUMB_OR_SPRITE` están hardcodeadas en TypeScript. Cualquier re-ejecución del asset pipeline que añada o cambie un asset desincroniza la resolución de miniaturas sin error de compilación.

### D. Hallazgos Marcados (`[CÓDIGO MUERTO SOSPECHOSO]` / `[COMPORTAMIENTO INCIERTO]`)
- `[CÓDIGO MUERTO SOSPECHOSO]` `IsoRendererCallbacks.onEntitySelect` (`packages/engine-render/src/IsoRenderer.ts:126`): se pasa desde `GameController.ts:167`, pero `IsoRenderer.ts` **nunca** invoca `this.callbacks.onEntitySelect` (toda selección pasa por `onTileClick`).
- `[CÓDIGO MUERTO SOSPECHOSO]` `ActiveModal` incluye `"empires"` (`apps/web/src/store/gameStore.ts:12`), pero `App.tsx` nunca abre ni renderiza un modal para `activeModal === "empires"` (las partidas viven como pestaña interna de `WorldMapModal.tsx`).
- `[CÓDIGO MUERTO SOSPECHOSO]` `boxSelectInVillage` y `setBoxSelectInVillage` (`apps/web/src/store/gameStore.ts:172, 218, 307, 398`): mantenidos como alias de `cursorTool === "box_select"`, sin consumidores en `apps/web/src/`.
- `[CÓDIGO MUERTO SOSPECHOSO]` Parámetro `_alpha` de `GameController.syncRendererSnapshot(_alpha: number)` (`GameController.ts:2166`): pasado en múltiples llamadas (`syncRendererSnapshot(1)`, `syncRendererSnapshot(alpha)`), nunca utilizado en el cuerpo.
- `[COMPORTAMIENTO INCIERTO]` Doble verdad en `GameController.sendCommands()` + mutación optimista local: tras `buyAndPlace()` (`GameController.ts:960-967`), se spawnea la entidad en `BattleEngine` manualmente sin volver a leer `save.maps[0].items`, mientras que tras `soulMixerClaim()` (`:1037-1038`) o `checkRegeneratingNodes()` (`:1819`) se reconstruye toda la aldea con `loadPersistentVillage()`, borrando rutas activas, cooldowns en RAM (`collectedCooldownUntil`) y selección.
- `[COMPORTAMIENTO INCIERTO]` En modo `adminMode`, `applyCommand` (`applyCommand.ts:253-257`) aún debita recursos si el jugador puede pagarlos, pero permite comprar gratis si no le alcanza; comportamiento asimétrico respecto a pruebas de economía.
- `[COMPORTAMIENTO INCIERTO]` `apps/web/src/api/gameApi.ts:598-616` y `apps/server/src/index.ts` duplican la lógica de ranking/matchmaking PvP y listado de mapas (en estático lee `maps-index.json` generado por `prepare-pages.mjs`; en servidor lee disco dinámicamente), lo que puede generar divergencias entre `pnpm dev` local y GitHub Pages.

---

## 6. Fronteras de Seguridad (Reglas de Aislamiento para Futuros Fixes)

Para evitar regresiones en cadena al corregir bugs, **NO mezclar los siguientes grupos de archivos en un mismo fix/PR**:

1. **Reglas de simulación (`packages/engine-sim/**`) vs. Renderer (`packages/engine-render/**`):**
   - No modificar `BattleEngine.ts`/`OccupancyGrid` en el mismo cambio que `IsoRenderer.ts` salvo que cambie explícitamente el contrato `RenderEntityData` (y en ese caso, primero fijar tests unitarios en ambos paquetes).
2. **Picking / Geometría isométrica (`IsoRenderer.pickEntityAtWorld`, `positionEntityVisual`, `OccupancyGrid`) vs. HUD / Modales React (`apps/web/src/App.tsx`, `apps/web/src/components/**`):**
   - Los bugs visuales de UI/CSS no deben tocar `IsoRenderer.ts` ni `GameController.ts`; los bugs de hitbox/coordenadas no deben parchearse con offsets en componentes React.
3. **Protocolo de comandos persistentes (`packages/engine-sim/src/commands/applyCommand.ts`, `apps/web/src/api/gameApi.ts`, `apps/server/src/**`) vs. Animaciones / VFX (`IsoRenderer.updateSpriteAnimation`, `BattleEngine` `animState`):**
   - Un cambio de estado guardado (`SaveFile`) debe probarse de forma aislada tanto para modo servidor como para modo estático (`IS_STATIC_MODE=true`), sin alterar la máquina de sprites en el mismo commit.
4. **Pipeline de assets y manifests (`tools/asset-pipeline/**`, `.github/workflows/deploy-pages.yml`, `apps/web/src/api/paths.ts`) vs. Lógica de gameplay (`GameController.ts`, `BattleEngine.ts`):**
   - Cambios en extracción de sprites/atlases o `animMode` deben validarse con inspección del `.atlas.json` generado y `verify-manifest.ts` antes de tocar `IsoRenderer.ts` o `GameController.ts`.
5. **Orquestación de entrada y store (`apps/web/src/engine/GameController.ts`, `apps/web/src/store/gameStore.ts`) — regla de cambio mínimo:**
   - Debido a que `GameController.ts` acopla todas las capas, cualquier fix que lo toque debe limitarse a **un único subsistema** (ej. solo `handleTileClick` o solo `getBuildingProductionInfo`), nunca combinar cambios de entrada, combate y persistencia en el mismo parche.
