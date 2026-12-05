# Estado del Proyecto — Social Empires Forge

- **Última actualización:** 2026-12-04 (referencia: `main` @ `dceae27`, rama de cierre `docs/status-2026-12-04`)

## Cerrado en esta jornada

- **PR #10 (`dceae27` — `fix/sprites-scale-and-missing-assets`) — Escala de sprites (`packScale`), composiciones completas, auditoría de faltantes y caché de Pages:**
  - Añadido `packScale` en `packages/shared-types/src/iso.ts` y compensado en `IsoRenderer.setPlacementPreview()` / `updateSpriteAnimation()` (`packages/engine-render/src/IsoRenderer.ts`) con pruebas unitarias en `packages/engine-render/src/render.test.ts` (8/8 tests en verde).
  - Corregido el pipeline de assets en `tools/asset-pipeline/src/` (`extract_sprites.py`, `pack_vector_frames.py`, `patch_animated_buildings.py`, `patch_vector_units.py`): lienzo compuesto hasta `1800px`, preservación afín, edificios compuestos completos (`1394_temple_invocation_bahamut_supreme`, academias, `1309_necro_priest_castle`), poses idle y unidades híbridas (`766_dragon`, `840_dragon_jinete`), y recuperación de `1410_bahamut_heart`.
  - Creado `tools/asset-pipeline/src/audit-missing-assets.ts` (`pnpm assets:audit`): validados `1589` sprites (`0` atlases rotos, `0` faltantes recuperables, `0` desajustes en `apps/web/src/api/paths.ts`, `0` `missingPackScale`, `0` `tinyLoopBuildings`, `0` `brokenUnitIdle`) y build estático `pnpm build:pages` en verde.
  - Actualizados caché (`sef-assets-1.4.07-v4`) y Release (`assets-v1.4.07-v4`) en `.github/workflows/deploy-pages.yml`.
- **PR #9 (`959f373` / `7fe615f` — `fix/trees-flicker-and-sprite-audit`) — Fijación de variantes de bioma en árboles:**
  - Priorizada la selección de frame fijo por bioma para árboles (`subcat === 125` y `BIOME_TREE_SPRITES`) sobre `animMode: "loop"` en `packages/engine-render/src/IsoRenderer.ts`, con prueba unitaria en `packages/engine-render/src/render.test.ts`.
- **PR #8 (`590d838` — `fix/expansions-system`) — Sistema de expansiones en bloque central 3×3:**
  - Definidos terrenos jugables/comprables en `packages/shared-types`, validación en `packages/engine-sim`, alineación de rombos y clics en `packages/engine-render` y sincronización de modales/carteles en `apps/web`.
- **Hitos previos consolidados en `main`:**
  - PR #7 (`1cf2044`), PR #6 (`d404cea`), PR #5 (`193a39f`), PR #4 (`ad213b8`), PR #3 (`d8d5735`), PR #2 (`35c132f`).

## Pendientes y problemas conocidos

- Verificar que el despliegue de GitHub Actions (`.github/workflows/deploy-pages.yml`) tras el merge del PR #10 cree y archive correctamente el Release `assets-v1.4.07-v4` y confirmar visualmente en producción (GitHub Pages) la escala y animaciones regeneradas.
- Interpolación `renderAlpha` inconsistente y argumento muerto `_alpha` en `GameController.syncRendererSnapshot(_alpha)` (`apps/web/src/engine/GameController.ts`) frente a `IsoRenderer.setEntities()` / `onRenderFrame()` (`packages/engine-render/src/IsoRenderer.ts`).
- Código muerto sospechoso documentado en `docs/ARCHITECTURE.md`: `IsoRendererCallbacks.onEntitySelect`, `ActiveModal` `"empires"` y `boxSelectInVillage` / `setBoxSelectInVillage`.
- Divergencias entre modo servidor local (`apps/server/src/index.ts`) y modo estático GitHub Pages (`apps/web/src/api/gameApi.ts`), cachés mutables globales en `gameApi.ts` y comportamiento asimétrico de `adminMode` en `packages/engine-sim/src/commands/applyCommand.ts`.
- Paquetes sin tests unitarios Vitest propios aún: `apps/web`, `packages/engine-audio` y `tools/asset-pipeline` (cuenta con scripts `verify` y `audit-assets`); pruebas E2E (`pnpm test:e2e`) no ejecutadas en esta jornada.

## Primer paso para la próxima jornada

- **Rama sugerida:** `fix/render-alpha-interpolation`
- **Tarea atómica:** Auditar y corregir la sincronización de `renderAlpha` eliminando el parámetro muerto `_alpha` de `GameController.syncRendererSnapshot()` y asegurando coherencia con `IsoRenderer.setRenderAlpha()` / `positionEntityVisual()` sin mezclar lógica de simulación (`packages/engine-sim/**`).
- **Archivos objetivo:** `apps/web/src/engine/GameController.ts`, `packages/engine-render/src/IsoRenderer.ts` y `packages/engine-render/src/render.test.ts`.
