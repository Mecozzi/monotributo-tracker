# EventosEnDLQ

**Qué significa:** al menos un evento agotó sus reintentos (5, con backoff exponencial) y se movió a la dead letter queue `eventos-fiscales-dlq`.

**Impacto:** la situación fiscal de algún cliente no incluye ese evento (por ejemplo, una factura no suma al total de 12 meses). El resto de los eventos se sigue procesando normalmente.

**Diagnóstico**
```bash
curl -s -H "X-Admin-Token: $ADMIN_TOKEN" localhost:3002/admin/dlq | jq
```
Cada entrada trae `evento`, `datos`, `error`, `intentos` y `fallidoEn`. Causas típicas:
- `Cliente ... todavía no registrado`: llegó una factura de un cliente cuyo alta nunca se procesó (¿el alta también está en la DLQ?).
- `Evento desconocido`: un productor publicó un tipo nuevo que este servicio no sabe procesar (desfase de versiones). Va directo a la DLQ sin gastar reintentos.
- Errores de base de datos persistentes.

**Mitigación**
1. Corregir la causa (procesar primero el alta, desplegar la versión que entiende el evento, etc.).
2. Reprocesar cada evento:
   ```bash
   curl -X POST -H "X-Admin-Token: $ADMIN_TOKEN" localhost:3002/admin/dlq/<id>/reprocesar
   ```
   Es seguro reprocesar: el consumidor es idempotente.

**Cierre:** DLQ vacía y la situación del cliente afectado actualizada (`GET /situacion/<clienteId>`).
