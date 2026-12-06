# Estado del Proyecto — Social Empires Forge

- **Última actualización:** 2026-12-05 (referencia: `main` @ `dbfa952`, rama de cierre `docs/status-2026-12-05`)

## Cerrado en esta jornada

- **PR #13 (`dbfa952` / `41465d6` — `fix/hud-scale`) — Escalado y legibilidad del HUD principal en escritorio:**
  - Ajustadas dimensiones, tipografía, iconos y espaciado del HUD superior (avatar, insignia de nivel, barra XP, población, `ClassicResourceBar`, botón Menú y desplazamiento de banners/toast a `top-20`/`bottom-44`) y del HUD inferior (`FriendsDock`, `ExtendedPortrait`, `MagicBar`, `Minimap`, grilla `2×4` y controles de zoom) únicamente en `apps/web/src/App.tsx`, `apps/web/src/components/FriendsDock.tsx`, `apps/web/src/components/ExtendedPortrait.tsx`, `apps/web/src/components/MagicBar.tsx` y `apps/web/src/components/Minimap.tsx`.
  - Validado con `pnpm typecheck` (8/8 paquetes) y `pnpm build:pages` en modo estático sin tocar `IsoRenderer.ts`, `GameController.ts`, `engine-sim` ni modales secundarios.
- **PR #12 (`82ae0d6` / `37dda9a` — `fix/special-building-interiors`) — Mapeo unificado y completo de interiores de edificios especiales:**
  - Creada fuente única de verdad en `apps/web/src/engine/specialBuildingInteriors.ts` (`resolveSpecialBuildingInterior`), integrada en `GameController.openSpecialBuildingInterior()` (`apps/web/src/engine/GameController.ts`, eliminando `SPECIAL_INTERIOR_IDS`) y en `apps/web/src/components/ExtendedPortrait.tsx` (reemplazando `getSpecialInteriorConfig` y ocultando el panel de trabajadores en edificios especiales `218`/`225`).
  - Añadidos edificios sin mapear (`150` Altar of Heroes → `collections`, `218` Treasure Mine → `collections`, `225` Sacrifice Altar → `specialModal`, `1410`/`subcat 1611` Bahamut Heart → `specialModal`), corregidos desvíos (`266`/`352` Allies Market → `systems`/`market`, `1530` Hell's Forge Island → `worldMap`, etiqueta de `1283` Survival arena) y validados contra `packages/game-data/data/items.json` (30 explícitos, 31 `subcat=139`, 14 excluidos), más `pnpm typecheck` y `pnpm build:pages` en verde.
- **Despliegue de assets v4 y cierre previo confirmados:**
  - PR #10 (`dceae27`) y PR #11 (`6cad021`) desplegados con éxito en GitHub Pages, con el Release `assets-v1.4.07-v4` (`social-empires-forge-assets-1.4.07-v4.tar.gz`) publicado y archivado correctamente.
- **Hitos previos consolidados en `main`:**
  - PR #11 (`6cad021`), PR #10 (`dceae27`), PR #9 (`959f373`), PR #8 (`590d838`), PR #7 (`1cf2044`), PR #6 (`d404cea`), PR #5 (`193a39f`), PR #4 (`ad213b8`), PR #3 (`d8d5735`), PR #2 (`35c132f`).

## Pendientes y problemas conocidos

- Confirmar visualmente en producción (GitHub Pages) el despliegue de PR #13 (`fix/hud-scale`) y la apertura de edificios especiales de PR #12 (nota: los edificios especiales abren con doble clic rápido `<380 ms` o botón `ENTRAR` en `ExtendedPortrait`; evaluar si añadir apertura en segundo clic normal sobre un edificio ya seleccionado).
- Mejoras UX puntuales en interiores especiales detectadas durante la auditoría: `1283` Survival arena abre `WorldMapModal` en la pestaña por defecto (`quests`) en lugar de `survival`, y `416` Wizardry Academy abre el panel genérico de `SpecialBuildingModal` en lugar del libro de hechizos.
- Interpolación `renderAlpha` inconsistente y argumento muerto `_alpha` en `GameController.syncRendererSnapshot(_alpha)` (`apps/web/src/engine/GameController.ts`) frente a `IsoRenderer.setEntities()` / `onRenderFrame()` (`packages/engine-render/src/IsoRenderer.ts`).
- Código muerto sospechoso documentado en `docs/ARCHITECTURE.md`: `IsoRendererCallbacks.onEntitySelect`, `ActiveModal` `"empires"` y `boxSelectInVillage` / `setBoxSelectInVillage`.
- Divergencias entre modo servidor local (`apps/server/src/index.ts`) y modo estático GitHub Pages (`apps/web/src/api/gameApi.ts`), cachés mutables globales en `gameApi.ts` y comportamiento asimétrico de `adminMode` en `packages/engine-sim/src/commands/applyCommand.ts`.
- Paquetes sin tests unitarios Vitest propios aún: `apps/web`, `packages/engine-audio` y `tools/asset-pipeline` (cuenta con scripts `verify` y `audit-assets`); pruebas E2E (`pnpm test:e2e`) no ejecutadas en esta jornada.

## Primer paso para la próxima jornada

- **Rama sugerida:** `fix/render-alpha-interpolation`
- **Tarea atómica:** Auditar y corregir la sincronización de `renderAlpha` eliminando el parámetro muerto `_alpha` de `GameController.syncRendererSnapshot()` y asegurando coherencia con `IsoRenderer.setRenderAlpha()` / `positionEntityVisual()` sin mezclar lógica de simulación (`packages/engine-sim/**`).
- **Archivos objetivo:** `apps/web/src/engine/GameController.ts`, `packages/engine-render/src/IsoRenderer.ts` y `packages/engine-render/src/render.test.ts`.
