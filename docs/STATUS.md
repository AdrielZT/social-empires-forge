# Estado del Proyecto — Social Empires Forge

- **Última actualización:** 2026-12-07 (referencia: `main` @ `6fe1222`, rama de cierre `docs/status-2026-12-07`)

## Cerrado en esta jornada

- **Bloque 1 de `docs/PARITY_CHECKLIST.md` completado al 100% (6/6) y desplegado en verde en GitHub Pages (`6fe1222`):**
  - **PR #22 (`6fe1222` / `8d38d0b` — `fix/b1-06-biome-islandbigboss3-and-pivots`, B1-06):** Renderizado sin distorsión de `islandbigboss3` sobre base mineral/marina (`computeTerrainTileFit`, `terrainDecorLayer`) y calibración de pivotes/anclajes de edificios con `packScale < 1`, animaciones continuas `loop`/`farm` y `ghostSprite` (`computeBuildingAnchor`) en `packages/engine-render/src/IsoRenderer.ts` + 4 tests nuevos en `packages/engine-render/src/render.test.ts` (20/20 en verde).
  - **PR #21 (`60d1564` / `a961a78` — `fix/b1-05-renderer-data-driven-anim-modes`, B1-05):** Eliminados `SUBCAT_BUILDING_FARM/RANCH/TREE` y `BIOME_TREE_SPRITES` hardcodeados en `packages/engine-render/src/IsoRenderer.ts`, pasando `animMode` y `groundLayer` vía `RenderEntityData` desde `apps/web/src/engine/GameController.ts` + tests en `packages/engine-render/src/render.test.ts`.
  - **PR #20 (`f865bdf` / `3568576` — `feat/b1-04-audio-parity-persistence`, B1-04):** Registro de los 35 SFX y música contextual (`battle`, `ship`, `trollcamp`) en `packages/engine-audio/src/tracks.ts`, persistencia de volumen/mute en `localStorage` y caché de 404 en `packages/engine-audio/src/AudioManager.ts`, integración en `apps/web/src/engine/GameController.ts` y `apps/web/src/store/gameStore.ts`, y nueva suite `packages/engine-audio/src/audio.test.ts` (4 tests).
  - **PR #19 (`51cb37e` / `7790fba` — `feat/b1-03-magic-sprite-vfx`, B1-03):** Reproducción de los 17 atlases reales `magic_*.atlas.json` (incluido `magic_cast_marquee`) y feedback visual de estados `dizzy`/`burning` en `packages/engine-render/src/IsoRenderer.ts`, integrados en `apps/web/src/engine/GameController.ts` + tests en `packages/engine-render/src/render.test.ts`.
  - **PR #18 (`98e6550` / `c5380a5` — `feat/b1-02-assets-manifest-paths`, B1-02):** Generación del manifiesto compacto `thumbs-index.json` en `tools/asset-pipeline/src/verify-manifest.ts` y `scripts/prepare-pages.mjs`, soporte en `apps/server/src/index.ts`, eliminación de listas estáticas hardcodeadas en `apps/web/src/api/paths.ts` (`apps/web/src/api/gameApi.ts`), más auditoría (`tools/asset-pipeline/src/audit-missing-assets.ts`) y suites `apps/web/src/api/paths.test.ts` y `tools/asset-pipeline/src/thumbs-index.test.ts`.
  - **PR #17 (`6e6e188` / `4356ec4` — `fix/b1-01-atlas-4096-sharpness`, B1-01):** Elevado `max_dim` a `4096`, terrenos `2160×1080` nativos (`packScale=1.0`) y deduplicación de frames en `tools/asset-pipeline/src/` (`extract_sprites.py`, `patch_animated_buildings.py`, `pack_vector_frames.py`, `patch_vector_units.py`), workflow `.github/workflows/deploy-pages.yml`, publicación del Release `assets-v1.4.07-v5` y 7 tests en `tools/asset-pipeline/src/atlas-packing.test.ts`.
- **Gobernanza y auditoría de paridad cerradas al inicio del ciclo:**
  - **PR #16 (`ab44806` / `f681be5` — `docs/parity-checklist`):** Auditoría exhaustiva de paridad 1:1 por bloques (Bloques 1–6) e inventario de datos/facciones/bloqueadores `maps[0]` en `docs/PARITY_CHECKLIST.md`.
  - **PR #15 (`e223430` / `9ec1b2c` — `docs/agents-parity-rules`):** Reglas de trabajo por bloques, preparación multimapa y datos sobre código añadidas en `AGENTS.md`.
- **Validación ejecutada:** Suite Vitest completa en verde (84/84 tests en los 8 paquetes: `@sef/shared-types` 4, `@sef/engine-audio` 4, `@sef/engine-render` 20, `@sef/game-data` 3, `@sef/engine-sim` 35, `@sef/server` 4, `@sef/web` 5, `@sef/asset-pipeline` 9), `pnpm typecheck` (8/8), `pnpm build:pages` y despliegue GitHub Pages en verde (`6fe1222`).

## Pendientes y problemas conocidos

- **Verificación visual en navegador del Bloque 1 (GitHub Pages @ `6fe1222`):** validar visualmente nitidez `v5` en dragones/biomas, VFX de hechizos (`magic_*`), bioma `Isla del Gran Jefe` (`islandbigboss3`), edificios animados/escalados (`1394`, `1527`, `1529`, `1217`, `1304`, `1221`, `1222`) y fantasma de colocación; siguen pendientes de inspección de extracción los edificios con capa vectorial faltante (`1283_survival_arena`, `prisonarthur`).
- **Bloque 2 abierto (0/6 en `docs/PARITY_CHECKLIST.md`):** sincronización de `renderAlpha` y parámetro muerto `_alpha` (**B2-01**); 23 accesos hardcodeados a `maps[0]` en 9 archivos bloqueando multimapa (**B2-02**, **B2-03**); validaciones faltantes en `expand`/`move` y conteo `/25` vs `/9` (**B2-04**); picking de edificios espejados (`orientation === 1`), carteles `"EN VENTA"` sin i18n y literales `100/200/99` (**B2-05**); código muerto `onEntitySelect`, `"empires"` y `boxSelectInVillage` (**B2-06**).
- **Bloques 3 a 6 pendientes:** economía/descuentos/almacén/race condition IndexedDB (Bloque 3), edificios/colas/Bahamut/Cementerio/interiores (Bloque 4), combate/IA/misiones/PvP (Bloque 5) y HUD/i18n/tutorial (Bloque 6).
- **Pruebas E2E (`pnpm test:e2e` / `tests/e2e/verify-game.mjs`):** no ejecutadas en esta jornada.

## Primer paso para la próxima jornada

- **Sub-ticket:** **B2-01** (`docs/PARITY_CHECKLIST.md`, inicio del Bloque 2)
- **Rama sugerida:** `fix/b2-01-render-alpha-interpolation`
- **Tarea atómica:** Auditar y limpiar la sincronización de `renderAlpha`, eliminar el parámetro muerto `_alpha` de `GameController.syncRendererSnapshot()`, asegurar coherencia con `IsoRenderer.setRenderAlpha()` / `positionEntityVisual()` (sin tocar `packages/engine-sim/**`) y cubrirlo con tests unitarios en `packages/engine-render/src/render.test.ts`.
- **Archivos objetivo:** `apps/web/src/engine/GameController.ts`, `packages/engine-render/src/IsoRenderer.ts`, `packages/engine-render/src/render.test.ts` y `docs/PARITY_CHECKLIST.md`.
