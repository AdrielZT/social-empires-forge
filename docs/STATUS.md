# Estado del Proyecto — Social Empires Forge

- **Última actualización:** 2026-12-12 (referencia: `main` @ `7530733`, rama de cierre `docs/status-2026-12-12`)

## Cerrado en esta jornada

- **Bloque 2 de `docs/PARITY_CHECKLIST.md` completado al 100% (6/6):**
  - **PR #24 (`e8520b5` / `79af3a6` — `fix/b2-01-render-alpha-interpolation`, B2-01):** Unificación de la sincronización de `renderAlpha` y eliminación del parámetro muerto `_alpha` en `apps/web/src/engine/GameController.ts` y `packages/engine-render/src/IsoRenderer.ts` + tests en `packages/engine-render/src/render.test.ts`.
  - **B2-02 (`faf339e` / `ef7142c` — `feat/b2-02-multimap-active-index-sim`):** Soporte de `activeMapIndex` explícito, comando `switch_map` y helpers multimapa en `packages/engine-sim/src/commands/applyCommand.ts`, `packages/shared-types/src/commands.ts`, `apps/server/src/index.ts`, `apps/server/src/db/SaveRepository.ts` y `apps/web/src/api/gameApi.ts` + `packages/engine-sim/src/multimap.test.ts`, `apps/server/src/index.test.ts` y `apps/server/src/db/SaveRepository.test.ts`.
  - **PR #25 (`06f2544` / `6161fba` — `feat/b2-03-multimap-active-index-web`, B2-03):** Añadidos `activeMapIndex` y selector `getActiveMap()` en `apps/web/src/store/gameStore.ts`, reemplazando los accesos hardcodeados a `maps[0]` en `apps/web/src/engine/GameController.ts`, `ShopModal.tsx`, `LevelUpModal.tsx`, `SystemsModal.tsx` y `CollectionsModal.tsx` + `apps/web/src/store/gameStore.test.ts`.
  - **PR #26 (`81499ef` / `49fbf2c` — `fix/b2-04-expand-and-move-validation`, B2-04):** Validaciones de territorio propio, colisiones y `adminMode` en `expand` y `move` (`applyCommand.ts`), conteo `/9` y `ownedPlayableCount` (`PopupExpandModal.tsx`, `WorldMapModal.tsx`) + `packages/engine-sim/src/expansions.test.ts`.
  - **PR #27 (`46806e1` / `456c8a9` — `fix/b2-05-picking-flipped-and-i18n-signs`, B2-05):** Picking correcto de edificios espejados (`orientation === 1`), localización i18n de carteles de expansión y uso de `MAP_SIZE_TILES`/`EXPANSION_SIZE_TILES` en `IsoRenderer.ts`, `Minimap.tsx` y `App.tsx` + `packages/engine-render/src/render.test.ts`.
  - **PR #28 (`4c444fa` / `a8702f8` — `fix/b2-06-remove-dead-input-store-code`, B2-06):** Limpieza de código muerto (`onEntitySelect`, `"empires"`, `boxSelectInVillage`) en `IsoRenderer.ts`, `GameController.ts` y `gameStore.ts` + `gameStore.test.ts`.
- **Bloque 3 de `docs/PARITY_CHECKLIST.md` avanzado al 50% (4/8):**
  - **PR #29 (`1629cc3` / `623052d` — `fix/b3-01-economy-discounts-and-pop-rules`, B3-01):** Corregidos descuentos de Herrería (`22`, subcats `78/79/80`) y Universidad (`25`, subcat `81`) en `packages/engine-sim/src/economy/formulas.ts`, cálculo de `popUsed` en `gameStore.ts` y validaciones autoritativas de población/`unitsLimit`/`TOWNHALL_HOUSE_LIMIT` en `applyCommand.ts` + `packages/engine-sim/src/economy.test.ts`.
  - **PR #30 (`4c4074e` / `55b939b` — `fix/b3-02-storage-place-stored-item`, B3-02):** Flujo `placingStoredItemId` → `place_stored_item` en `gameStore.ts`, `GameController.ts`, `SystemsModal.tsx` y `App.tsx`, habilitación de guardar edificios mejorables en `ExtendedPortrait.tsx` y validaciones de territorio/colisión en `applyCommand.ts` + tests en `economy.test.ts` y `gameStore.test.ts`.
  - **PR #31 (`d95665f` / `cb74b69` — `fix/b3-03-static-indexeddb-queue`, B3-03):** Serialización por `pid` en IndexedDB, validación `CommandBatchRequestSchema` y backups automáticos en `apps/web/src/api/gameApi.ts`, notificación toast al fallar importación en `WorldMapModal.tsx`/`App.tsx` + `apps/web/src/api/gameApi.test.ts`.
  - **PR #32 (`7530733` / `002b653` — `fix/b3-04-admin-mode-consistency`, B3-04):** Unificación de coste 0 estricto bajo `ctx.adminMode` en `applyCommand.ts`, eliminación de flags inseguros en `args` (`soul_mixer_mix`, `bahamut_temple_*` y `GameController.ts`), cobertura en `economy.test.ts` y alineación en `gameApi.test.ts`.
- **Validación ejecutada:** Suite Vitest completa en verde (139/139 tests en los 8 paquetes: `@sef/shared-types` 4, `@sef/engine-audio` 4, `@sef/engine-render` 25, `@sef/game-data` 3, `@sef/engine-sim` 65, `@sef/server` 6, `@sef/asset-pipeline` 9, `@sef/web` 23), `pnpm typecheck` (8/8), `pnpm build:pages` limpio y despliegue GitHub Pages en verde sobre PR #32 (`7530733`, run `48933880008`).

## Pendientes y problemas conocidos

- **Bloque 3 abierto (4/8 pendientes en `docs/PARITY_CHECKLIST.md`):** **B3-05** (validaciones autoritativas de `market_trade_resource` con `globals.json`, cooldown 24h de `win_bonus`, reembolso de comida en `unqueue_unit` y argumentos arbitrarios en `applyCommand.ts`), **B3-06** (`categories.json`, coste de comida y `buy_cash` en `ShopModal.tsx`), **B3-07** (`schemaVersion` + `migrateSaveFile()` en `SaveFileSchema`) y **B3-08** (paginación/hechizos en `LevelUpModal.tsx`, barra XP nivel 100 y packs/rotación tras capturas de referencia).
- **Bloques 4 a 6 pendientes:** edificios/colas/Bahamut/Cementerio/interiores (Bloque 4), combate/IA/magias/proyectiles (Bloque 5) y supervivencia/PvP/objetivos/HUD/i18n (Bloque 6).
- **Verificación visual en navegador y E2E:** inspección visual pendiente en GitHub Pages (Bloques 1–3 y edificios `1283_survival_arena`/`prisonarthur`) y pruebas E2E (`pnpm test:e2e` / `tests/e2e/verify-game.mjs`) no ejecutadas en esta jornada.
- **Deuda técnica activa:** `IsoRenderer` sigue controlando el ticker de simulación y los archivos monolíticos (`GameController.ts`, `BattleEngine.ts`, `applyCommand.ts`) mantienen acoplamiento alto.

## Primer paso para la próxima jornada

- **Sub-ticket:** **B3-05** (`docs/PARITY_CHECKLIST.md`, continuación del Bloque 3)
- **Rama sugerida:** `fix/b3-05-command-server-validations`
- **Tarea atómica:** Conectar `globals.json` en `market_trade_resource` (con reset por periodo de `resourcesTraded`), validar cooldown de 24h en `win_bonus`, corregir reembolso de comida + coste efectivo en `unqueue_unit` y cerrar exploits de importes/costes arbitrarios en `args` dentro de `applyCommand.ts`, cubriéndolo con tests unitarios en `packages/engine-sim/src/economy.test.ts`.
- **Archivos objetivo:** `packages/engine-sim/src/commands/applyCommand.ts`, `packages/engine-sim/src/economy/formulas.ts`, `packages/engine-sim/src/economy.test.ts` y `docs/PARITY_CHECKLIST.md`.
