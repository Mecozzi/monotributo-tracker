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

process.env.DB_NAME = process.env.DB_NAME_TEST ?? 'billing_test';

describe('billing-service (integración)', () => {
  let app: INestApplication;
  let cola: Queue;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configurarApp(modulo.createNestApplication());
    await app.init();
    cola = app.get<Queue>(getQueueToken(COLA_EVENTOS_FISCALES));
  });

  beforeEach(async () => {
    const ds = app.get(DataSource);
    await ds.query('TRUNCATE facturas, clientes CASCADE');
    await cola.obliterate({ force: true });
  });

  afterAll(async () => {
    await app.close();
  });

  const crearCliente = (cuit = '20123456789') =>
    request(app.getHttpServer())
      .post('/clientes')
      .send({ nombre: 'Juan Pérez', cuit, categoria: 'C' })
      .expect(201);

  it('crea un cliente, emite facturas correlativas y publica los eventos en la cola', async () => {
    const { body: cliente } = await crearCliente();

    const f1 = await request(app.getHttpServer())
      .post(`/clientes/${cliente.id}/facturas`)
      .send({ puntoDeVenta: 1, fecha: '2026-11-10', monto: 150000 })
      .expect(201);
    const f2 = await request(app.getHttpServer())
      .post(`/clientes/${cliente.id}/facturas`)
      .send({ puntoDeVenta: 1, fecha: '2026-11-20', monto: 99999.99, concepto: 'Honorarios' })
      .expect(201);

    expect(f1.body.numero).toBe(1);
    expect(f2.body.numero).toBe(2);

    const { body: facturas } = await request(app.getHttpServer())
      .get(`/clientes/${cliente.id}/facturas`)
      .expect(200);
    expect(facturas).toHaveLength(2);
    expect(facturas[0].monto).toBe(99999.99);

    const jobs = await cola.getJobs(['waiting', 'delayed', 'active', 'completed']);
    const nombres = jobs.map((j) => j.name).sort();
    expect(nombres).toEqual(['cliente.registrado', 'factura.emitida', 'factura.emitida']);
  });

  it('numera bien con emisiones concurrentes', async () => {
    const { body: cliente } = await crearCliente('20999999999');
    await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        request(app.getHttpServer())
          .post(`/clientes/${cliente.id}/facturas`)
          .send({ puntoDeVenta: 2, fecha: '2026-11-01', monto: 1000 + i })
          .expect(201),
      ),
    );
    const { body } = await request(app.getHttpServer()).get(`/clientes/${cliente.id}/facturas`);
    expect(body.map((f: { numero: number }) => f.numero).sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('valida los datos de entrada', async () => {
    await request(app.getHttpServer())
      .post('/clientes')
      .send({ nombre: 'Sin CUIT', cuit: '123', categoria: 'Z' })
      .expect(400);
  });

  it('rechaza CUIT duplicado con 409', async () => {
    await crearCliente('27000000001');
    await request(app.getHttpServer())
      .post('/clientes')
      .send({ nombre: 'Otra', cuit: '27000000001', categoria: 'A' })
      .expect(409);
  });
});
