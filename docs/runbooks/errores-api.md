# ErroresAPI

**Qué significa:** más del 5 % de las respuestas del servicio son 5xx durante 5 minutos.

**Impacto:** usuarios que no pueden emitir facturas o consultar situaciones.

**Diagnóstico**
1. Dashboard → *Tasa de error 5xx* y *Requests por segundo*: ¿qué ruta concentra los errores?
2. Logs filtrando por nivel error: `docker compose logs billing-service | grep '"level":50'`. Tomar un `traceId`.
3. Jaeger → buscar por ese trace id: ver qué span falla (consulta a Postgres, Redis, timeout).
4. `/health/ready`: ¿DB o Redis caídos?

**Mitigación**
- Error de base (conexiones agotadas, locks): revisar `pg_stat_activity`, cortar consultas colgadas.
- Error introducido por un deploy: rollback.
- Si es un cliente en loop generando errores, el rate limit (300 req/min por IP) lo frena; identificarlo por IP en los logs.

**Cierre:** tasa de error < 1 % sostenida 15 min. Dejar registrado el `traceId` de ejemplo y la causa.
