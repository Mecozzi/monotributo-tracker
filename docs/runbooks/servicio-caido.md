# ServicioCaido

**Qué significa:** Prometheus no puede leer `/metrics` del servicio hace más de 1 minuto.

**Impacto:** si es `billing-service`, no se pueden dar de alta clientes ni emitir facturas. Si es `fiscal-service`, las facturas se siguen emitiendo, los eventos se acumulan en la cola y las situaciones fiscales quedan desactualizadas (no se pierde nada).

**Diagnóstico**
1. `docker compose ps`: ¿el contenedor está reiniciándose?
2. `docker compose logs --tail=200 <servicio>`: buscar el último error antes de caerse (conexión a Postgres, falta de memoria, error de arranque).
3. `curl localhost:<puerto>/health/ready`: indica si falla la DB o Redis.

**Mitigación**
- Si falla una dependencia (DB/Redis), resolver la dependencia primero: el servicio vuelve solo.
- Si es un deploy reciente, volver a la versión anterior.
- `docker compose restart <servicio>` solo después de guardar los logs.

**Cierre:** la alerta se resuelve sola cuando `up == 1`. Verificar en el dashboard que la cola se vacía (si el caído era fiscal-service).
