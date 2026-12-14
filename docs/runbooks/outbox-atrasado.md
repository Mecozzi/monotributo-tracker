# OutboxAtrasado

**Qué significa:** hay eventos en la tabla `outbox` de billing-service sin publicar hace más de 60 s.

**Impacto:** las facturas se emiten bien (están guardadas), pero fiscal-service no se entera: las situaciones y alertas fiscales quedan desactualizadas. **No hay pérdida de datos**: los eventos están en la base y se publican cuando se resuelva la causa.

**Diagnóstico**
1. Ver el error del último intento:
   ```sql
   SELECT tipo, "jobId", intentos, "ultimoError", "creadoEn"
   FROM outbox WHERE "publicadoEn" IS NULL ORDER BY "creadoEn" LIMIT 20;
   ```
2. `ultimoError` con `ECONNREFUSED` / `ETIMEDOUT` → Redis caído o inaccesible (`/health/ready` de billing muestra `"redis": false`, estado `degradado`).
3. `intentos` en 0 y nada en `ultimoError` → el relay no está corriendo (¿`OUTBOX_INTERVALO_MS=0`? ¿proceso trabado?). Mirar *Event loop lag*.

**Mitigación**
- Restablecer Redis. El relay reintenta cada 500 ms y vacía el atraso solo, en orden.
- Si el relay está trabado: reiniciar billing-service (es seguro: los eventos están en la base y el `jobId` determinístico evita duplicados en la cola).

**Cierre:** `outbox_pendientes` vuelve a ~0 y la cola de fiscal-service procesa el pico. Revisar después la alerta `ColaAtrasada`.
