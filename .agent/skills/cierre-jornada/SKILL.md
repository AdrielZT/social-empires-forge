---
name: cierre-jornada
description: Usar al finalizar una sesión o jornada de trabajo para auditar los cambios realizados en Git, actualizar docs/STATUS.md con el progreso y dejar preparado el primer paso de la siguiente sesión.
---

# Protocolo de Cierre de Jornada y Relevo

Ejecuta estos pasos en orden estricto sin modificar ningún archivo de código fuente ni configuración:

1. **Verificar estado de Git y rama:**
   - Ejecuta `git status` y `git branch --show-current`.
   - Si hay cambios sin commitear en una rama de trabajo abierta, detente e informa al usuario antes de continuar.
   - Si estás en `main`, sincroniza (`git pull`) y crea una nueva rama `docs/status-YYYY-MM-DD` (usando la fecha actual).

2. **Recolectar evidencia real de la jornada:**
   - Ejecuta `git log -n 10 --oneline` para identificar los últimos commits cerrados en esta jornada.
   - Lee `docs/STATUS.md` (si existe) y `docs/ARCHITECTURE.md` para mantener coherencia con las prioridades pendientes.

3. **Actualizar `docs/STATUS.md`:**
   - Crea o sobrescribe `docs/STATUS.md` usando exactamente esta estructura concisa:
     - **Última actualización:** Fecha y rama de referencia.
     - **Cerrado en esta jornada:** Lista con viñetas de los cambios confirmados por `git log` (citando archivos o módulos afectados).
     - **Pendientes y problemas conocidos:** Bugs detectados, deuda técnica activa o pruebas que quedaron sin ejecutar.
     - **Primer paso para la próxima jornada:** Una única tarea atómica, concreta y accionable (indicando rama sugerida y archivos objetivo).

4. **Commit y subida a GitHub:**
   - Verifica con `git status` que el único archivo modificado o creado sea `docs/STATUS.md`.
   - Haz commit con el mensaje `docs: actualizar STATUS.md al cierre de jornada`.
   - Sube la rama a GitHub (`git push -u origin <nombre-de-rama>`) y muestra al usuario el enlace para abrir el Pull Request.
   - **Prohibido** hacer `merge` a `main` por cuenta propia.
