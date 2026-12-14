# Monotributo Tracker

Sistema para **seguir la facturación de monotributistas** y **avisar a tiempo** cuando se acercan al tope de su categoría, tienen que recategorizarse o corren riesgo de exclusión del régimen.

Lo construí combinando mi experiencia como **contadora** (gestión de monotributistas, facturación y seguimiento de topes) con desarrollo **full stack**: arquitectura de microservicios, comunicación asincrónica por colas, testing y CI/CD.

![Dashboard](docs/captura.png)

## Qué hace

- Registra clientes monotributistas (CUIT, categoría y actividad) y emite **facturas C** con numeración correlativa por punto de venta.
- Calcula en forma continua la **facturación de los últimos 12 meses** contra el tope de la categoría.
- Genera **alertas** cuando el cliente:
  - supera el **85 %** del tope → *Cerca del tope*
  - supera el tope → *Recategorizar* (y sugiere la categoría correcta)
  - supera la categoría máxima habilitada → *Riesgo de exclusión*
- Arma un **resumen en lenguaje natural** de la situación de cada cliente con la **API de Claude** (si no hay API key, usa un resumen por reglas y el sistema sigue funcionando).

## Arquitectura

```mermaid
flowchart LR
    UI[Frontend<br/>React + TypeScript] -->|REST| B[billing-service<br/>NestJS]
    UI -->|REST| F[fiscal-service<br/>NestJS]
    B -->|clientes, facturas| PB[(PostgreSQL<br/>billing)]
    B -- "eventos: cliente.registrado,<br/>factura.emitida" --> Q[[Cola BullMQ<br/>Redis]]
    Q --> F
    F -->|movimientos, situación, alertas| PF[(PostgreSQL<br/>fiscal)]
    F -.->|resumen opcional| AI[API de Claude]
```

| Servicio | Responsabilidad | Puerto |
|---|---|---|
| `billing-service` | Alta de clientes, emisión de facturas, publicación de eventos | 3001 (`/docs`) |
| `fiscal-service` | Consume eventos, calcula topes, genera alertas y resúmenes | 3002 (`/docs`) |
| `frontend` | Dashboard: clientes, uso del tope, alertas, facturas | 5173 / 8080 |

### Decisiones de diseño

- **Una base de datos por servicio.** Cada microservicio es dueño de sus datos; `fiscal-service` nunca consulta la base de `billing-service`.
- **Eventos con los datos necesarios** (*event-carried state transfer*): cada evento lleva lo que el consumidor necesita, así los servicios quedan desacoplados.
- **Idempotencia:** el `jobId` de cada evento es determinístico y el libro de movimientos usa el id de la factura como clave primaria (`ON CONFLICT DO NOTHING`). Si la cola reintenta un evento, el monto no se duplica.
- **Reintentos con backoff exponencial** si un evento falla (por ejemplo, si llega una factura antes que el alta del cliente).
- **Numeración correlativa segura ante concurrencia** con un *advisory lock* de Postgres dentro de la transacción.
- **El evento se publica después del commit:** si la transacción falla, no sale ningún evento.
- **Lógica fiscal en funciones puras** (`calculadora.ts`), fáciles de testear y separadas de la infraestructura.
- **IA con *fallback*:** si la API de Claude no está configurada o falla, el endpoint responde igual con un resumen por reglas.

## Stack

**Backend:** Node.js · TypeScript · NestJS · TypeORM · PostgreSQL · BullMQ · Redis · Swagger
**Frontend:** React · TypeScript · Vite
**IA:** API de Claude (Anthropic SDK)
**Calidad:** Jest · Supertest · Vitest · Testing Library
**DevOps:** Docker · Docker Compose · GitHub Actions

## Cómo correrlo

### Con Docker (recomendado)

```bash
docker compose up --build
```

- Frontend: http://localhost:8080
- API de billing: http://localhost:3001/docs
- API fiscal: http://localhost:3002/docs

Para que el resumen lo genere Claude:

```bash
ANTHROPIC_API_KEY=tu_api_key docker compose up --build
```

### En modo desarrollo

Necesitás PostgreSQL (con las bases `billing` y `fiscal`) y Redis corriendo en tu máquina.

```bash
cd services/billing-service && npm install && npm run start:dev
cd services/fiscal-service  && npm install && npm run start:dev
cd frontend                 && npm install && npm run dev
```

## Tests

| Proyecto | Unitarios | Integración |
|---|---|---|
| `billing-service` | Servicio de clientes (con mocks) | API completa contra Postgres y Redis reales: numeración concurrente, validaciones, eventos publicados |
| `fiscal-service` | Calculadora fiscal (ventana de 12 meses, categorías, niveles) y servicio de IA (mock de la API) | Flujo por la cola: alta → facturas → alertas, idempotencia, recategorización |
| `frontend` | Formato de montos y componente de barra de uso | — |

```bash
npm test   # dentro de cada proyecto
```

En **GitHub Actions** cada push corre el build y todos los tests de los tres proyectos, con Postgres y Redis como *services*, y después verifica que las imágenes Docker se construyan.

## Ejemplo de uso de la API

```bash
# Alta de cliente
curl -X POST localhost:3001/clientes -H 'content-type: application/json' \
  -d '{"nombre":"Lucía Fernández","cuit":"27301234567","categoria":"C"}'

# Emitir factura
curl -X POST localhost:3001/clientes/<id>/facturas -H 'content-type: application/json' \
  -d '{"puntoDeVenta":1,"fecha":"2026-11-15","monto":350000}'

# Situación fiscal y alertas
curl localhost:3002/situacion/<id>
curl -X POST localhost:3002/situacion/<id>/resumen
```

## Aclaración sobre los topes

Los topes por categoría de `services/fiscal-service/src/fiscal/topes.ts` son **valores de ejemplo**. ARCA los actualiza periódicamente, así que para un uso real hay que cargar la tabla vigente. Se pueden reemplazar sin tocar el código con la variable `TOPES_JSON`.

## Próximos pasos

- Recategorización automática semestral con un *job* programado.
- Autenticación (JWT) y multi-estudio contable.
- Observabilidad: métricas de la cola y alertas en Grafana.
- Deploy en AWS.

---

Hecho por **Tamara Eleonor Mecozzi** · [LinkedIn](https://www.linkedin.com/in/tamaramecozzi)
