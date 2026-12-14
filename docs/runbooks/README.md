# Runbooks de guardia

Cada alerta de `infra/prometheus/alertas.yml` apunta a uno de estos documentos. Formato: **qué significa → impacto → cómo diagnosticar → cómo mitigar → cómo cerrar**.

| Alerta | Severidad | Runbook |
|---|---|---|
| `ServicioCaido` | critical | [servicio-caido.md](servicio-caido.md) |
| `ErroresAPI` | critical | [errores-api.md](errores-api.md) |
| `OutboxAtrasado` | critical | [outbox-atrasado.md](outbox-atrasado.md) |
| `LatenciaAltaAPI`, `CPUAlta`, `EventLoopBloqueado` | warning | [latencia-alta.md](latencia-alta.md) |
| `ColaAtrasada`, `LatenciaEventosAlta` | warning | [cola-atrasada.md](cola-atrasada.md) |
| `EventosEnDLQ` | warning | [eventos-en-dlq.md](eventos-en-dlq.md) |

Herramientas: Grafana (http://localhost:3000, dashboard *Monotributo Tracker — Servicios*), Prometheus (http://localhost:9090/alerts), Jaeger (http://localhost:16686), logs JSON con `docker compose logs -f <servicio>` (cada línea trae `traceId` y `req.id`).
