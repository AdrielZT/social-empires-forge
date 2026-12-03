# Estado del Proyecto — Social Empires Forge

- **Última actualización:** 2026-12-03 (referencia: `main` @ `d404cea`, rama de cierre `docs/status-2026-12-03`)

## Cerrado en esta jornada

- **PR #6 (`d404cea` / `3fcec4c`) — Cobertura unitaria en `packages/engine-sim`:**
  - Auditada la ejecución de Vitest (`pnpm --filter @sef/engine-sim test`), verificación completa del workspace (`pnpm test` y `pnpm typecheck`) y build estático de GitHub Pages (`pnpm build:pages`).
  - Ampliado `packages/engine-sim/src/index.test.ts` con pruebas unitarias directas sobre `FixedStepClock`, `OccupancyGrid`, `economy/formulas.ts`, `combat/SquadManager.ts` (`UnitOccupancyMap`, `SquadGroup`, `applySoftUnitSeparation`) y `pathfinding/Pathfinder.ts` (bloqueo de esquinas diagonales, rodeo por ocupación y formaciones), pasando de 24 a 32 tests en verde en 4 suites (`index.test.ts`, `simulation.test.ts`, `fidelity-1407.test.ts`, `gameplay-1407.test.ts`).
- **Hitos previos consolidados en `main`:**
  - PR #5 (`193a39f`): skill de relevo `.agent/skills/cierre-jornada/SKILL.md`.
  - PR #4 (`ad213b8`): creación inicial de `docs/STATUS.md`.
  - PR #3 (`d8d5735`): corrección de fuga de listeners globales de `window` en `packages/engine-render/src/IsoRenderer.ts` y test en `packages/engine-render/src/render.test.ts`.
  - PR #2 (`35c132f`): alineación del footprint de picking de edificios en `packages/engine-render/src/IsoRenderer.ts`.

## Pendientes y problemas conocidos

- Interpolación `renderAlpha` inconsistente y argumento muerto `_alpha` en `GameController.syncRendererSnapshot(_alpha)` (`apps/web/src/engine/GameController.ts`) frente a `IsoRenderer.setEntities()` / `onRenderFrame()` (`packages/engine-render/src/IsoRenderer.ts`).
- Código muerto sospechoso documentado en `docs/ARCHITECTURE.md`: `IsoRendererCallbacks.onEntitySelect`, `ActiveModal` `"empires"` y `boxSelectInVillage` / `setBoxSelectInVillage`.
- Divergencias entre modo servidor local (`apps/server/src/index.ts`) y modo estático GitHub Pages (`apps/web/src/api/gameApi.ts`), cachés mutables globales en `gameApi.ts` y comportamiento asimétrico de `adminMode` en `packages/engine-sim/src/commands/applyCommand.ts`.
- Paquetes sin tests unitarios propios aún: `apps/web`, `packages/engine-audio` y `tools/asset-pipeline`; pruebas E2E (`pnpm test:e2e`) no ejecutadas en esta jornada.

## Primer paso para la próxima jornada

- **Rama sugerida:** `fix/render-alpha-interpolation`
- **Tarea atómica:** Auditar y corregir la sincronización de `renderAlpha` eliminando el parámetro muerto `_alpha` de `GameController.syncRendererSnapshot()` y asegurando coherencia con `IsoRenderer.setRenderAlpha()` / `positionEntityVisual()` sin mezclar lógica de simulación (`packages/engine-sim/**`).
- **Archivos objetivo:** `apps/web/src/engine/GameController.ts`, `packages/engine-render/src/IsoRenderer.ts` y `packages/engine-render/src/render.test.ts`.
