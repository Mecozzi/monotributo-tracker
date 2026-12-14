# LatenciaAltaAPI / CPUAlta / EventLoopBloqueado

**Qué significa:** el p95 de las requests supera 500 ms, o el proceso está usando más del 80 % de un core, o el event loop de Node está bloqueado (lag p99 > 200 ms). Suelen venir juntas.

**Impacto:** la app responde lento; con más carga puede pasar a errores (timeouts).

**Diagnóstico**
1. Dashboard → *Latencia p50/p95/p99* por servicio y *Requests por segundo*: ¿subió el tráfico o empeoró a igual tráfico?
2. Jaeger → ordenar por duración las trazas de la ruta lenta: ¿el tiempo se va en Postgres (span `pg.query`), en Redis o en el propio código?
3. *Event loop lag* alto con CPU alta = trabajo síncrono pesado (JSON enorme, loop grande). Con CPU baja = esperando I/O.
4. Emisión de facturas lenta con mucha concurrencia sobre el mismo cliente: es el `pg_advisory_xact_lock` serializando la numeración (esperable; revisar si un cliente está emitiendo en ráfaga).

**Mitigación**
- Tráfico anómalo: identificar el origen y limitarlo.
- Consulta lenta: `EXPLAIN ANALYZE` y agregar índice.
- Escalar horizontalmente: billing-service es stateless y el outbox usa `SKIP LOCKED`, así que admite varias réplicas.

**Cierre:** p95 < 300 ms sostenido 15 min.
