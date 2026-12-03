# Estado del Proyecto — Social Empires Forge

Última actualización: 2026-12-03

## Cerrado Recientemente

1. **Auditoría técnica (`docs/ARCHITECTURE.md`, commit `20353e3`):**
   - Documentación de solo lectura del stack actual, secuencia de arranque, las 3 capas del juego, trazabilidad de flujos críticos, mapa de deuda técnica (`[CÓDIGO MUERTO SOSPECHOSO]` / `[COMPORTAMIENTO INCIERTO]`) y fronteras de seguridad.
2. **Reglas operativas (`AGENTS.md`, PR #1 / `8c5ebbc`):**
   - Definición del flujo obligatorio de lectura previa, reglas estrictas de ramas (prohibido trabajar directo en `main`), regla de cambio mínimo para "God Files", aislamiento entre capas y verificación de paridad con GitHub Pages (`IS_STATIC_MODE=true`).
3. **Fix de hitbox de edificios (`packages/engine-render/src/IsoRenderer.ts`, PR #2 / `cce7ea9`):**
   - Alineación del chequeo de footprint en `IsoRenderer.pickEntityAtWorld()` con `OccupancyGrid` (`[tx - width + 0.5, tx + 0.5] × [ty - height + 0.5, ty + 0.5]`), corrigiendo el desfase de picking en edificios multi-tile.
4. **Fix de fuga de listeners globales (`packages/engine-render/src/IsoRenderer.ts` y `render.test.ts`, PR #3 / `6d00867`):**
   - Almacenamiento de las referencias `windowKeyDownHandler`, `windowKeyUpHandler` y `windowBlurHandler` en `IsoRenderer.bindInput()` y su eliminación en `IsoRenderer.destroy()` junto con limpieza de `keysPressed`.
   - Añadido test unitario de regresión e idempotencia en `packages/engine-render/src/render.test.ts` (4/4 tests pasando) y validado `pnpm build:pages`.
5. **Verificación y cobertura unitaria en `packages/engine-sim` (`packages/engine-sim/src/index.test.ts`, rama `test/engine-sim-setup`):**
   - Auditado Vitest (`pnpm --filter @sef/engine-sim test`) y ampliada la cobertura directa sobre `FixedStepClock`, `OccupancyGrid`, `economy/formulas.ts`, `SquadManager.ts` (`UnitOccupancyMap`, separación suave) y `Pathfinder.ts` (formaciones, esquinas diagonales y penalización por ocupación), quedando 32/32 tests pasando en 4 suites junto con `BattleEngine.ts` y `applyCommand.ts`.

## Próximo Paso

- **[PRIORIDAD 1] Interpolación `renderAlpha` y limpieza del argumento muerto `_alpha`:**
  - Auditar `GameController.syncRendererSnapshot(_alpha)` y el uso de `this.renderAlpha` en `IsoRenderer.ts` respetando la frontera de aislamiento entre orquestación y renderizado.

## Pendientes Conocidos (Referencia en `docs/ARCHITECTURE.md`)

- Limpieza de código muerto sospechoso (`IsoRendererCallbacks.onEntitySelect`, `ActiveModal` `"empires"`, `boxSelectInVillage`).
- Divergencias entre modo servidor local y modo estático (`gameApi.ts` vs `apps/server/src/index.ts`, cachés globales y `adminMode` en `applyCommand.ts`).
