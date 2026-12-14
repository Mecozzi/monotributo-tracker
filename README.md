# Monotributo Tracker

Sistema de microservicios para **seguir la facturación de monotributistas** y **avisar a tiempo** cuando se acercan al tope de su categoría, tienen que recategorizarse o corren riesgo de exclusión del régimen.

Más allá del dominio, el foco del proyecto es cómo se opera en producción: **comunicación confiable entre servicios** (outbox, idempotencia, DLQ), **observabilidad completa** (métricas, trazas distribuidas, logs estructurados, alertas con runbooks de guardia) y **decisiones validadas con pruebas de carga**.

Lo construí combinando mi experiencia como **contadora** (gestión de monotributistas, facturación y seguimiento de topes) con mi trabajo como **desarrolladora full stack**, incluidas las guardias (on-call) monitoreando APIs.

![Dashboard](docs/captura.png)

## Qué hace

- Registra clientes monotributistas (CUIT, categoría y actividad) y emite **facturas C** con numeración correlativa por punto de venta.
- Calcula en forma continua la **facturación de los últimos 12 meses** contra el tope de la categoría.
- Genera **alertas** cuando el cliente supera el **85 %** del tope, cuando supera el tope (y sugiere la categoría correcta) o cuando supera la categoría máxima (**riesgo de exclusión**).
- Arma un **resumen en lenguaje natural** de cada cliente con la **API de Claude** (sin API key, usa un resumen por reglas y todo sigue funcionando).

## Arquitectura

```mermaid
flowchart LR
    UI[Frontend<br/>React + TypeScript] -->|REST| B[billing-service<br/>NestJS]
    UI -->|REST| F[fiscal-service<br/>NestJS]
    B -->|"clientes, facturas y outbox<br/>(misma transacción)"| PB[(PostgreSQL<br/>billing)]
    PB -. relay del outbox .-> Q[[Cola BullMQ<br/>Redis]]
    Q --> F
    Q -- "agotó reintentos" --> DLQ[[DLQ]]
    F -->|movimientos, situación, alertas| PF[(PostgreSQL<br/>fiscal)]
    F -.->|resumen opcional| AI[API de Claude]
    B & F -- métricas --> P[Prometheus] --> G[Grafana]
    B & F -- trazas OTLP --> J[Jaeger]
```

| Servicio | Responsabilidad | Puerto |
|---|---|---|
| `billing-service` | Alta de clientes, emisión de facturas, outbox de eventos | 3001 (`/docs`, `/metrics`) |
| `fiscal-service` | Consume eventos, calcula topes, alertas, resúmenes, DLQ | 3002 (`/docs`, `/metrics`) |
| `frontend` | Dashboard: clientes, uso del tope, alertas, facturas | 8080 |
| Grafana · Prometheus · Jaeger | Dashboards, alertas y trazas | 3000 · 9090 · 16686 |

## Confiabilidad: que ningún evento se pierda ni se duplique

| Problema | Solución | Cómo se prueba |
|---|---|---|
| **Dual write**: guardar la factura y publicar el evento son dos sistemas; si Redis falla entre medio, fiscal-service nunca se entera. | **Transactional outbox**: el evento se guarda en la tabla `outbox` en la *misma transacción* que la factura. Un relay lo publica después, en lotes, con `FOR UPDATE SKIP LOCKED` (admite varias réplicas). | Test de integración que simula Redis caído: la factura se emite igual, el evento queda pendiente con el error y sale cuando Redis vuelve. |
| **Reintentos del cliente HTTP** (timeout, red móvil): emitir dos veces la misma factura es un problema fiscal. | Header **`Idempotency-Key`**: el reintento devuelve la misma factura (200 + `Idempotent-Replayed: true`); la misma clave con otros datos da 422. | 5 reintentos simultáneos con la misma clave → una sola factura. |
| **Eventos repetidos** (entrega "al menos una vez"). | `jobId` determinístico en la cola + el id de la factura como clave primaria en el consumidor (`ON CONFLICT DO NOTHING`). | El mismo evento procesado dos veces no duplica el monto. |
| **Eventos que fallan siempre** (llegan fuera de orden, versión nueva que el consumidor no entiende). | 5 reintentos con backoff exponencial y después **dead letter queue**. Endpoints de guardia para listarlos y **reprocesarlos** (protegidos con `X-Admin-Token`). | Una factura huérfana termina en la DLQ; llega el alta, se reprocesa y la situación queda bien. |
| **Concurrencia en el consumidor**: varias facturas del mismo cliente procesadas en paralelo. | Transacción con *advisory lock* por cliente: clientes distintos en paralelo, el mismo cliente en serie. | 30 facturas encoladas de golpe → total exacto y sin alertas duplicadas (este test **encontró un bug real** antes del lock). |
| **Numeración correlativa** con emisiones simultáneas. | *Advisory lock* por cliente y punto de venta dentro de la transacción. | 5 emisiones concurrentes → números 1 a 5 sin huecos ni repetidos. |

## Observabilidad: lo que miraría estando de guardia

- **Métricas Prometheus** (`/metrics`) con el método **RED** por ruta (requests, errores, latencia en histogramas), runtime de Node (CPU, memoria, *event loop lag*) y métricas propias: facturas emitidas, monto facturado, reintentos deduplicados, **antigüedad del outbox**, trabajos en cola por estado, **latencia extremo a extremo** de los eventos, eventos en la DLQ y alertas fiscales por nivel.
- **Trazas distribuidas con OpenTelemetry**: HTTP, Express, Postgres y Redis se instrumentan solos, y **el contexto de traza viaja dentro del evento**. En Jaeger se ve un `POST /facturas` en billing-service continuar en `procesar factura.emitida` en fiscal-service, aunque en el medio haya una cola. Hay un test que lo verifica.
- **Logs JSON estructurados** (pino) con `x-request-id` y `traceId` en cada línea, para saltar del log a la traza. Headers sensibles redactados.
- **Dashboard de Grafana** provisionado como código (`infra/grafana`): negocio, API, eventos y runtime.
- **9 alertas** (`infra/prometheus/alertas.yml`) con severidad y **runbook** cada una ([docs/runbooks](docs/runbooks)): latencia, errores 5xx, servicio caído, CPU, event loop, outbox atrasado, cola atrasada, latencia de eventos y DLQ. Cada runbook dice qué significa, el impacto, cómo diagnosticarlo y cómo mitigarlo.
- **Health checks** separados: `/health/live` (el proceso responde) y `/health/ready` (DB y Redis accesibles). Billing sin Redis queda `degradado` pero sigue emitiendo, gracias al outbox.

## Prueba de carga: un cuello de botella que no estaba donde parecía

Con [`carga/emitir-facturas.mjs`](carga/emitir-facturas.mjs) (autocannon): 200 clientes, 50 conexiones durante 30 s emitiendo facturas, y medición de cuánto tarda fiscal-service en procesar todo.

| | Antes | Después |
|---|---|---|
| Facturas emitidas / errores | 6.340 / 0 | 5.777 / 0 |
| Throughput de la API | 211 req/s | 193 req/s |
| Latencia p50 / p99 | 237 / 360 ms | 251 / 436 ms |
| **Atraso de eventos al terminar la carga** | **48,8 s** | **0,4 s** |

Las métricas mostraron que el consumidor procesaba ~450 eventos/s, pero el **relay del outbox publicaba como máximo 100 eventos/s** (lotes de 50 cada 500 ms). El cambio: drenar en bucle mientras los lotes vienen llenos y publicar cada lote con un solo `addBulk` a Redis. Detalle en [docs/carga.md](docs/carga.md). Durante la carga el test de concurrencia también encontró una carrera en el consumidor, corregida con un lock por cliente.

*Medido en un entorno de 2 vCPU compartidos entre los dos servicios, Postgres, Redis y el generador de carga: los números absolutos son conservadores, lo que importa es la comparación.*

## Seguridad

`helmet` (cabeceras), CORS restringido a los orígenes configurados, *rate limiting* por IP (`@nestjs/throttler`), validación estricta de DTOs (`whitelist` + `forbidNonWhitelisted`), endpoints de administración con token y comparación en tiempo constante, y *graceful shutdown*.

## Stack

**Backend:** Node.js · TypeScript · NestJS · TypeORM · PostgreSQL · BullMQ · Redis · Swagger
**Observabilidad:** OpenTelemetry · Jaeger · Prometheus (prom-client) · Grafana · pino
**Frontend:** React · TypeScript · Vite
**IA:** API de Claude (Anthropic SDK)
**Calidad:** Jest · Supertest · Vitest · Testing Library · autocannon
**DevOps:** Docker · Docker Compose · GitHub Actions

## Cómo correrlo

```bash
docker compose up --build
```

| | |
|---|---|
| Frontend | http://localhost:8080 |
| APIs (Swagger) | http://localhost:3001/docs · http://localhost:3002/docs |
| Grafana (dashboard *Monotributo Tracker — Servicios*) | http://localhost:3000 |
| Prometheus (alertas) | http://localhost:9090/alerts |
| Jaeger (trazas) | http://localhost:16686 |

Para que el resumen lo genere Claude: `ANTHROPIC_API_KEY=tu_api_key docker compose up --build`.

Prueba de carga (con los servicios levantados): `cd carga && npm install && npm run carga`. Subí `RATE_LIMIT_POR_MINUTO` en los servicios para que el rate limit no corte la prueba.

## Tests

| Proyecto | Unitarios | Integración (Postgres y Redis reales) |
|---|---|---|
| `billing-service` | Servicio de clientes con outbox, propagación del contexto de traza | Outbox con Redis caído, drenaje en lotes, `Idempotency-Key` (secuencial y concurrente), numeración concurrente, métricas, health, request id |
| `fiscal-service` | Calculadora fiscal, servicio de IA (mock de la API) | Flujo por la cola, idempotencia, concurrencia del mismo cliente, DLQ y reproceso, token de admin, continuidad de la traza, métricas |
| `frontend` | Formato de montos y barra de uso | — |

En **GitHub Actions** cada push corre el build y todos los tests, con Postgres y Redis como *services*, y verifica que las imágenes Docker se construyan.

## Ejemplo de uso de la API

```bash
# Alta de cliente
curl -X POST localhost:3001/clientes -H 'content-type: application/json' \
  -d '{"nombre":"Lucía Fernández","cuit":"27301234567","categoria":"C"}'

# Emitir factura (reintentar con la misma Idempotency-Key no duplica)
curl -X POST localhost:3001/clientes/<id>/facturas -H 'content-type: application/json' \
  -H 'Idempotency-Key: 3f1c2a9e-factura-1' -d '{"puntoDeVenta":1,"fecha":"2026-11-15","monto":350000}'

# Situación fiscal, alertas y resumen
curl localhost:3002/situacion/<id>
curl -X POST localhost:3002/situacion/<id>/resumen

# Operación: estado de la cola y DLQ
curl -H "X-Admin-Token: $ADMIN_TOKEN" localhost:3002/admin/cola
curl -H "X-Admin-Token: $ADMIN_TOKEN" localhost:3002/admin/dlq
```

## Aclaración sobre los topes

Los topes por categoría de `services/fiscal-service/src/fiscal/topes.ts` son **valores de ejemplo**. ARCA los actualiza periódicamente, así que para un uso real hay que cargar la tabla vigente. Se pueden reemplazar sin tocar el código con la variable `TOPES_JSON`.

## Próximos pasos

- Migraciones de base de datos versionadas (hoy usa `synchronize` de TypeORM).
- Recategorización semestral automática con un *job* programado.
- Autenticación (JWT) y multi-estudio contable.
- Deploy en AWS con alertas enviadas por Alertmanager a Slack.

---

Hecho por **Tamara Eleonor Mecozzi** · [LinkedIn](https://www.linkedin.com/in/tamaramecozzi)
