# ColaAtrasada / LatenciaEventosAlta

**Qué significa:** hay más de 500 eventos esperando en la cola, o el p95 entre que se emite una factura y se actualiza la situación fiscal supera 30 s.

**Impacto:** alertas de topes y recategorización llegan tarde.

**Diagnóstico**
1. Dashboard → *Cola: trabajos por estado* y *Eventos procesados por resultado*: ¿entra más de lo que sale, o el consumidor está fallando y reintentando?
2. Muchos `resultado="error"` → ver el error en los logs de fiscal-service y en Jaeger (span `procesar <evento>` con estado ERROR). Los que agoten reintentos van a la DLQ.
3. Todo OK pero lento → mirar *evento_procesamiento_seconds* y la latencia de Postgres en Jaeger.
4. Pico esperable: después de un `OutboxAtrasado` resuelto, billing publica todo el atraso de golpe.

**Mitigación**
- Subir `WORKER_CONCURRENCIA` (por defecto 5) o agregar réplicas de fiscal-service: el procesamiento es idempotente (`facturaId` es clave primaria), así que paralelizar es seguro.
- Si hay un error sistemático, corregirlo: los eventos fallidos quedan en la DLQ para reprocesar.

**Cierre:** cola < 50 y p95 de latencia de eventos < 5 s.
