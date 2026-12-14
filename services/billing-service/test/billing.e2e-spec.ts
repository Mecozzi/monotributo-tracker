/**
 * Test de integración: levanta la app completa contra Postgres y Redis reales
 * (en CI los provee GitHub Actions como "services").
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/bootstrap';
import { COLA_EVENTOS_FISCALES } from '../src/eventos/eventos';
import { OutboxService } from '../src/outbox/outbox.service';

process.env.DB_NAME = process.env.DB_NAME_TEST ?? 'billing_test';
process.env.OUTBOX_INTERVALO_MS = '0'; // en los tests el relay se dispara a mano
process.env.NODE_ENV = 'test';

describe('billing-service (integración)', () => {
  let app: INestApplication;
  let cola: Queue;
  let outbox: OutboxService;
  let ds: DataSource;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configurarApp(modulo.createNestApplication());
    await app.init();
    cola = app.get<Queue>(getQueueToken(COLA_EVENTOS_FISCALES));
    outbox = app.get(OutboxService);
    ds = app.get(DataSource);
  });

  beforeEach(async () => {
    await ds.query('TRUNCATE facturas, clientes, outbox, idempotencia CASCADE');
    await cola.obliterate({ force: true });
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const crearCliente = (cuit = '20123456789') => http().post('/clientes').send({ nombre: 'Juan Pérez', cuit, categoria: 'C' }).expect(201);
  const emitir = (clienteId: string, body: object, clave?: string) => {
    const r = http().post(`/clientes/${clienteId}/facturas`).send(body);
    return clave ? r.set('Idempotency-Key', clave) : r;
  };
  const nombresEnCola = async () => (await cola.getJobs(['waiting', 'delayed', 'active', 'completed'])).map((j) => j.name).sort();

  it('drena el outbox en lotes sin esperar al próximo tick cuando hay mucho tráfico', async () => {
    const { body: cliente } = await crearCliente();
    await Promise.all(Array.from({ length: 30 }, (_, i) => emitir(cliente.id, { puntoDeVenta: 1, fecha: '2026-11-10', monto: 100 + i }).expect(201)));
    expect(await outbox.drenar(10)).toBe(31); // 4 lotes en una sola llamada
    expect((await nombresEnCola()).length).toBe(31);
  });

  it('crea un cliente, emite facturas correlativas y el outbox publica los eventos en la cola', async () => {
    const { body: cliente } = await crearCliente();
    const f1 = await emitir(cliente.id, { puntoDeVenta: 1, fecha: '2026-11-10', monto: 150000 }).expect(201);
    const f2 = await emitir(cliente.id, { puntoDeVenta: 1, fecha: '2026-11-20', monto: 99999.99, concepto: 'Honorarios' }).expect(201);
    expect([f1.body.numero, f2.body.numero]).toEqual([1, 2]);

    // Antes del relay, los eventos están guardados pero no publicados.
    expect(await nombresEnCola()).toEqual([]);
    expect(await outbox.publicarPendientes()).toBe(3);
    expect(await nombresEnCola()).toEqual(['cliente.registrado', 'factura.emitida', 'factura.emitida']);
    // Publicar de nuevo no duplica nada.
    expect(await outbox.publicarPendientes()).toBe(0);
  });

  it('si Redis está caído, la factura se emite igual y el evento sale cuando vuelve (outbox)', async () => {
    const { body: cliente } = await crearCliente();
    await outbox.publicarPendientes();
    const add = jest.spyOn(cola, 'addBulk').mockRejectedValueOnce(new Error('ECONNREFUSED redis'));

    await emitir(cliente.id, { puntoDeVenta: 1, fecha: '2026-11-10', monto: 5000 }).expect(201);
    expect(await outbox.publicarPendientes()).toBe(0);
    const [pendiente] = await ds.query(`SELECT intentos, "ultimoError" FROM outbox WHERE "publicadoEn" IS NULL`);
    expect(pendiente).toMatchObject({ intentos: 1, ultimoError: 'ECONNREFUSED redis' });

    add.mockRestore();
    expect(await outbox.publicarPendientes()).toBe(1);
    expect(await nombresEnCola()).toEqual(['cliente.registrado', 'factura.emitida']);
  });

  it('Idempotency-Key: un reintento devuelve la misma factura sin emitir otra', async () => {
    const { body: cliente } = await crearCliente();
    const body = { puntoDeVenta: 1, fecha: '2026-11-10', monto: 7000 };
    const a = await emitir(cliente.id, body, 'intento-123').expect(201);
    const b = await emitir(cliente.id, body, 'intento-123').expect(200);
    expect(b.headers['idempotent-replayed']).toBe('true');
    expect(b.body.id).toBe(a.body.id);
    const { body: facturas } = await http().get(`/clientes/${cliente.id}/facturas`);
    expect(facturas).toHaveLength(1);
    // Misma clave con otros datos: es un error del cliente.
    await emitir(cliente.id, { ...body, monto: 8000 }, 'intento-123').expect(422);
  });

  it('Idempotency-Key: reintentos simultáneos producen una sola factura', async () => {
    const { body: cliente } = await crearCliente();
    const body = { puntoDeVenta: 1, fecha: '2026-11-10', monto: 7000 };
    const rs = await Promise.all(Array.from({ length: 5 }, () => emitir(cliente.id, body, 'concurrente-1')));
    expect(new Set(rs.map((r) => r.body.id)).size).toBe(1);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 201]);
  });

  it('numera bien con emisiones concurrentes', async () => {
    const { body: cliente } = await crearCliente('20999999999');
    await Promise.all(Array.from({ length: 5 }, (_, i) => emitir(cliente.id, { puntoDeVenta: 2, fecha: '2026-11-01', monto: 1000 + i }).expect(201)));
    const { body } = await http().get(`/clientes/${cliente.id}/facturas`);
    expect(body.map((f: { numero: number }) => f.numero).sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('valida los datos de entrada', async () => {
    await http().post('/clientes').send({ nombre: 'Sin CUIT', cuit: '123', categoria: 'Z' }).expect(400);
  });

  it('rechaza CUIT duplicado con 409', async () => {
    await crearCliente('27000000001');
    await http().post('/clientes').send({ nombre: 'Otra', cuit: '27000000001', categoria: 'A' }).expect(409);
  });

  it('expone métricas Prometheus (RED + negocio + outbox)', async () => {
    const { body: cliente } = await crearCliente();
    await emitir(cliente.id, { puntoDeVenta: 1, fecha: '2026-11-10', monto: 1234.5 }).expect(201);
    const { text } = await http().get('/metrics').expect(200);
    expect(text).toMatch(/http_request_duration_seconds_bucket\{.*route="\/clientes\/:id\/facturas".*status="201"/);
    expect(text).toMatch(/facturas_emitidas_total\{servicio="billing-service"\} \d+/);
    expect(text).toMatch(/outbox_pendientes\{servicio="billing-service"\} 2/);
    expect(text).toMatch(/process_cpu_seconds_total/);
  });

  it('health: live y ready', async () => {
    await http().get('/health/live').expect(200);
    const { body } = await http().get('/health/ready').expect(200);
    expect(body).toEqual({ status: 'ok', db: true, redis: true });
  });

  it('devuelve el x-request-id para correlacionar logs', async () => {
    const r = await http().get('/clientes').set('x-request-id', 'req-abc').expect(200);
    expect(r.headers['x-request-id']).toBe('req-abc');
    expect(r.headers['x-content-type-options']).toBe('nosniff'); // helmet
  });
});
