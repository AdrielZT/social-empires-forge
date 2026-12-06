# AGENTS.md — Reglas Operativas de Social Empires Forge

## 1. Contexto Obligatorio al Iniciar Sesión
Antes de proponer planes o modificar código:
1. Lee `docs/ARCHITECTURE.md` para ubicar las capas y fronteras del proyecto.
2. Lee `docs/STATUS.md` (si existe) para saber qué se cerró en la última jornada y qué quedó pendiente.
3. No asumas comportamientos ideales: verifica siempre las rutas y funciones reales en el repositorio.

## 2. Reglas de Git y Ramas (Estricto)
- **PROHIBIDO trabajar, commitear o hacer push directamente en `main`.**
- Antes de editar cualquier archivo, verifica en qué rama estás (`git branch --show-current`). Si estás en `main`, crea primero una rama nueva con prefijo claro:
  - `fix/<nombre-corto>` para corrección de errores.
  - `feat/<nombre-corto>` para nuevas funcionalidades.
  - `docs/<nombre-corto>` para documentación, reglas o skills.
- Una rama = un único problema o mejora atómica. No mezcles arreglos no relacionados en la misma rama.
- Haz commits pequeños con mensajes claros en español.
- **Nunca hagas `merge` a `main` ni `git push --force` sin confirmación explícita del usuario.** Al terminar, sube la rama a GitHub para que el usuario revise y mezcle.

## 3. Regla de Cambio Mínimo y Control de "God Files"
Los archivos `GameController.ts`, `BattleEngine.ts`, `IsoRenderer.ts` y `applyCommand.ts` están fuertemente acoplados.
- Prohibido refactorizar, renombrar o "mejorar" código fuera del alcance exacto del ticket actual.
- Antes de editar, declara en máximo 5 líneas: causa raíz, archivos exactos a modificar (idealmente máximo 3) y qué NO se va a tocar. Espera aprobación.
- **Límite de iteración:** Si un arreglo falla tras 2 intentos seguidos o rompe otra mecánica, DETENTE. No sigas parcheando a ciegas; revierte el intento fallido y explica al usuario qué está bloqueando la solución.

## 4. Fronteras de Seguridad (No Mezclar en un Mismo Fix)
1. **Simulación vs. Renderizado:** No modificar `packages/engine-sim/**` en el mismo cambio que `packages/engine-render/**`, salvo cambio explícito del contrato `RenderEntityData` (requiere tests en ambos paquetes).
2. **Geometría / Picking vs. UI React:** Los errores de hitbox o coordenadas (`IsoRenderer.ts`, `OccupancyGrid`) no se parchean en componentes React (`apps/web/src/components/**`), ni los errores de CSS/UI deben tocar el renderer o `GameController.ts`.
3. **Persistencia / Comandos vs. Animaciones:** Cambios en `applyCommand.ts`, `gameApi.ts` o `apps/server/**` no deben mezclarse con cambios en `updateSpriteAnimation` o `animState`.
4. **Pipeline de Assets vs. Gameplay:** Cambios en `tools/asset-pipeline/**`, `.github/workflows/deploy-pages.yml` o `paths.ts` deben validarse aparte antes de tocar lógica de juego.
5. **Aislamiento en `GameController.ts` y `gameStore.ts`:** Cualquier fix que toque estos archivos debe limitarse a un único subsistema (ej. solo entrada, solo producción o solo combate).

## 5. Verificación y Paridad con GitHub Pages
- El objetivo principal de despliegue es **GitHub Pages (`IS_STATIC_MODE=true`)**. Todo cambio en carga de datos, comandos o persistencia debe funcionar en modo estático (IndexedDB) y no depender solo del servidor local.
- Para cualquier bug de lógica en `packages/engine-sim/**`, prioriza escribir o actualizar un test unitario que reproduzca el fallo antes de darlo por cerrado.
- Al finalizar una tarea, ejecuta la compilación/verificación correspondiente (`pnpm build:pages` o tests del paquete afectado) para confirmar que no hay errores de TypeScript ni roturas de build.

## 6. Reglas de Paridad 1:1 y Preparación para Expansiones
- **Trabajo estricto por bloques:** Toda sesión trabaja únicamente sobre el bloque asignado de `docs/PARITY_CHECKLIST.md`. No mezcles tickets de bloques distintos ni adelantes trabajo del Bloque 7 (cuentas/backend) antes de cerrar los Bloques 1 a 6.
- **Preparación Multimapa (Prohibido seguir hardcodeando `maps[0]`):** Siempre que modifiques código que lea o escriba en `save.maps[0]`, refactoriza esa función puntual para recibir `activeMapIndex` / `mapId` (con valor por defecto `0` para no romper nada), dejando el motor listo para múltiples mapas de civilizaciones.
- **Datos sobre Código (Extensibilidad):** Prohibido agregar nuevos IDs de ítems, subcategorías o listas de assets hardcodeados en TypeScript (`IsoRenderer.ts`, `applyCommand.ts`, `paths.ts`). Cuando un ticket toque reglas hardcodeadas existentes, muévelas a propiedades configurables en `packages/game-data/data/` o contratos de datos.
- **Paridad visual con referencia obligatoria:** Antes de rediseñar un modal, interior o pantalla del juego original, solicita al usuario una captura de referencia del juego clásico en vez de inventar la interfaz. Prioriza plantillas reutilizables alimentadas por datos.
- **Verificación por bloque:** Todo cambio en lógica de juego (`packages/engine-sim/**`) debe incluir tests unitarios; al cerrar cada bloque completo, valida que `pnpm build:pages` compile limpio y corre `tests/e2e/verify-game.mjs` si aplica.
