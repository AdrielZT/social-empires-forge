# Estado del Proyecto — Social Empires Forge

- **Última actualización:** 2026-12-16 (referencia: `main` @ `62e2cb8`, rama de cierre `docs/status-2026-12-16`)

## Cerrado en esta jornada

- **Bloque 3 de `docs/PARITY_CHECKLIST.md` completado al 100% (8/8 — cerrados B3-05 a B3-08; Bloques 1, 2 y 3 completos):**
  - **PR #34 (`bb64068` / `6d2c5bc` — `fix/b3-05-command-server-validations`, B3-05):** Conexión de `globals.json` en `market_trade_resource` (con reset por periodo de `resourcesTraded`), validación de cooldown 24h en `win_bonus`, reembolso de comida + coste efectivo en `unqueue_unit` y cierre de exploits de argumentos arbitrarios en `packages/engine-sim/src/commands/applyCommand.ts`, `packages/engine-sim/src/economy/formulas.ts`, `apps/server/src/index.ts` y `apps/web/src/api/gameApi.ts` + tests en `packages/engine-sim/src/economy.test.ts` y `apps/server/src/index.test.ts`.
  - **PR #35 (`49a725c` / `7da72b7` — `feat/b3-06-shop-categories-and-buy-cash`, B3-06):** Carga de `packages/game-data/data/categories.json` en `apps/server/src/index.ts`, `apps/web/src/api/gameApi.ts` y `apps/web/src/store/gameStore.ts`, subcategorías dinámicas, badge `it.newItem`, coste efectivo + comida de entrenamiento + bloqueo por recursos y soporte `buy_cash` en `apps/web/src/components/ShopModal.tsx`, `GameController.ts` y `App.tsx` + tests en `gameStore.test.ts`, `gameApi.test.ts` y `apps/server/src/index.test.ts`.
  - **PR #36 (`f61d895` / `56e42bd` — `feat/b3-07-savefile-schema-versioning`, B3-07):** Introducción de `schemaVersion` y función pura `migrateSaveFile()` en `packages/shared-types/src/game-data.ts` (eliminando mutaciones en RAM de `privateState.mana` en `gameStore.ts` y el truncado silencioso a 200 de `warehousedUnitsField`), integración en `SaveRepository.ts`, `apps/server/src/index.ts` y `gameApi.ts` + tests en `packages/shared-types/src/game-data.test.ts`, `SaveRepository.test.ts`, `gameApi.test.ts` y `gameStore.test.ts`.
  - **PR #37 (`62e2cb8` / `e28bf53` — `feat/b3-08-levelup-and-shop-packs-ui`, B3-08):** Paginación de 8 en 8 y visualización de hechizos desbloqueados (`magics.json`) en `apps/web/src/components/LevelUpModal.tsx`, corrección de barra XP y tooltips al llegar al nivel 100 (`Nivel Máx.` / `Max Level`) en `apps/web/src/App.tsx` y diferimiento documentado de `offer_packs.json`/`shop_rotation.json` hasta contar con capturas clásicas de referencia + `apps/web/src/components/LevelUpModal.test.ts`.
- **Validación ejecutada:** Suite Vitest completa en verde (162/162 tests en los 8 paquetes: `@sef/shared-types` 10, `@sef/engine-audio` 4, `@sef/engine-render` 25, `@sef/game-data` 3, `@sef/engine-sim` 69, `@sef/server` 7, `@sef/asset-pipeline` 9, `@sef/web` 35), `pnpm typecheck` (8/8), `pnpm build:pages` limpio y despliegue GitHub Pages en verde sobre PR #37 (`62e2cb8`, run `49716789200`).

## Pendientes y problemas conocidos

- **Bloque 4 abierto (0/8 pendientes en `docs/PARITY_CHECKLIST.md`):** **B4-01** (`TRAINABLE_BY_SUBCAT` roto en Casas `111` + colas de entrenamiento con temporizador), **B4-02** (temporizadores persistentes de producción + `SUBCAT_BUILDING_MINE`/`MILL` intercambiadas y 26 productores temáticos/Troll), **B4-03** (Bahamut `749` → `2003`, Cementerio `NON_GRAVEYARD_SUBCATS` + `cmd: "kill"`, Weather Machine `set_skin` y Survival Arena tab), **B4-04** (tabla de datos `special_buildings.json`), **B4-05** (Unit Warehouse + Ranchos), **B4-06** (Soul Mixer + Cementerio UI), **B4-07** (Academia de Magia, Altar de Héroes y Mina de Tesoros) y **B4-08** (Máquina del Tiempo, Rider Academy / Dragon Riding y edificios de soporte).
- **Bloques 5 y 6 pendientes:** combate/IA/regex `unit_behaviors.json`/voladoras/sanadores/hechizos/proyectiles (Bloque 5) y supervivencia/PvP/objetivos/vecinos/colecciones/mapa mundial/minijuegos (Bloque 6). Bloque 7 bloqueado hasta cerrar Bloques 4–6.
- **Diferidos a la espera de capturas clásicas de referencia:** integración de `offer_packs.json` y `shop_rotation.json` en `ShopModal.tsx` (nota de B3-08) e interiores clásicos de B4-05..B4-08.
- **Verificación visual en navegador y E2E:** inspección visual pendiente en GitHub Pages (Bloques 1–3 y edificios `1283_survival_arena`/`prisonarthur`) y pruebas E2E (`pnpm test:e2e` / `tests/e2e/verify-game.mjs`) pendientes al cierre del Bloque 3.
- **Deuda técnica activa:** `IsoRenderer` sigue controlando el ticker de simulación y los archivos monolíticos (`GameController.ts`, `BattleEngine.ts`, `applyCommand.ts`) mantienen acoplamiento alto.

## Primer paso para la próxima jornada

- **Sub-ticket:** **B4-01** (`docs/PARITY_CHECKLIST.md`, inicio del Bloque 4)
- **Rama sugerida:** `fix/b4-01-barracks-training-and-queues`
- **Tarea atómica:** Eliminar `TRAINABLE_BY_SUBCAT` roto (`111` Casas) y heurísticas por nombre en `ExtendedPortrait.tsx` para usar `def.trains` real de `items.json`, reemplazar el entrenamiento instantáneo (`push_queue_unit` + `pop_queue_unit` en el mismo batch en `GameController.ts`) por colas reales con temporizador y botones cancelar (`unqueue_unit`) / acelerar (`speed_up_queue`), y cubrirlo con tests unitarios en `packages/engine-sim`.
- **Archivos objetivo:** `apps/web/src/components/ExtendedPortrait.tsx`, `apps/web/src/engine/GameController.ts`, `packages/engine-sim/src/commands/applyCommand.ts` (si requiere ajuste), tests en `packages/engine-sim/` y `apps/web/`, y `docs/PARITY_CHECKLIST.md`.
