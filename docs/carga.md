# Prueba de carga y optimización del outbox

## Escenario

- 200 clientes de categoría H dados de alta antes de empezar.
- 50 conexiones concurrentes durante 30 s emitiendo facturas a clientes al azar (3 puntos de venta), cada una con su `Idempotency-Key`.
- Al terminar, se mide cuánto tarda `fiscal-service` en haber procesado **todas** las facturas (leyendo `eventos_procesados_total` de su `/metrics`).
- Entorno: 2 vCPU compartidos por billing-service, fiscal-service (`WORKER_CONCURRENCIA=10`), PostgreSQL 16, Redis 7 y el generador de carga.

```bash
cd carga && npm install
BILLING=http://localhost:3001 FISCAL=http://localhost:3002 DURACION=30 CONEXIONES=50 npm run carga
```

## Primera medición

| Métrica | Valor |
|---|---|
| Facturas emitidas / errores | 6.340 / 0 |
| Throughput | 211 req/s |
| Latencia p50 / p90 / p99 | 237 / 311 / 360 ms |
| Atraso de eventos al terminar | **48,8 s** |

La API aguantaba bien, pero fiscal-service terminaba de enterarse de las facturas casi un minuto después.

## Diagnóstico

1. **¿Es el consumidor?** `evento_procesamiento_seconds` daba ~20 ms por evento y `process_cpu_seconds_total` mostraba a fiscal-service lejos de saturar la CPU. Encolando 4.000 eventos directo en Redis, el consumidor procesó **~450 eventos/s**. No era el cuello de botella.
2. **¿Entonces dónde se acumulaba?** Los eventos no estaban en la cola sino **antes**, en el outbox de billing-service: el relay publicaba un lote de 50 cada 500 ms, o sea un **techo de 100 eventos/s**, con ~200 facturas/s entrando. La métrica `outbox_antiguedad_segundos` (y la alerta `OutboxAtrasado`) existen justamente para ver esto.

## Cambio

- El relay **drena en bucle** mientras los lotes vienen llenos, en vez de esperar al próximo tick.
- Cada lote se publica con **un solo `addBulk`** (un round-trip a Redis) y se marca como publicado con un único `UPDATE`.
- Lotes de 200.

## Segunda medición

| Métrica | Valor |
|---|---|
| Facturas emitidas / errores | 5.777 / 0 |
| Throughput | 193 req/s |
| Latencia p50 / p90 / p99 | 251 / 342 / 436 ms |
| Atraso de eventos al terminar | **0,4 s** |

El throughput y la latencia de la API quedan en el mismo orden (la variación entre corridas es ruido de un entorno compartido); el atraso de eventos pasa de **48,8 s a 0,4 s**.

## Hallazgo extra: una condición de carrera

Al forzar concurrencia en el consumidor apareció un bug: dos facturas del mismo cliente procesadas en paralelo podían generar **alertas duplicadas** (y, en el peor caso, guardar un total que no incluía la última factura). Se agregó un test que lo reproducía siempre, y se corrigió procesando cada evento en una transacción con *advisory lock* por cliente: clientes distintos siguen en paralelo y el throughput medido no cambió.
