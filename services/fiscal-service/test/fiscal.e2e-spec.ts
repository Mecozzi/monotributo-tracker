/**
 * Test de integración del fiscal-service: publica eventos en la cola real (Redis),
 * espera a que el worker los procese y verifica el resultado vía API (Postgres real).
 */
import { INestApplication } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import { Queue } from 'bullmq';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/bootstrap';
import { COLA_EVENTOS_FISCALES } from '../src/eventos/eventos';
import { FiscalService } from '../src/fiscal/fiscal.service';
import { cargarTopes } from '../src/fiscal/topes';

process.env.DB_NAME = process.env.DB_NAME_TEST ?? 'fiscal_test';
delete process.env.ANTHROPIC_API_KEY;

const topes = cargarTopes();

const esperar = async (cond: () => Promise<boolean>, ms = 8000) => {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Timeout esperando el procesamiento de la cola');
};

describe('fiscal-service (integración con cola)', () => {
  let app: INestApplication;
  let cola: Queue;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configurarApp(modulo.createNestApplication());
    await app.init();
    app.get(FiscalService).ahora = () => new Date('2026-11-30T12:00:00Z');
    cola = app.get<Queue>(getQueueToken(COLA_EVENTOS_FISCALES));
  });

  beforeEach(async () => {
    await app.get(DataSource).query('TRUNCATE alertas, situaciones, movimientos, clientes_fiscales');
  });

  afterAll(async () => {
    await cola.obliterate({ force: true });
    await app.close();
  });

  const situacion = async (id: string) =>
    (await request(app.getHttpServer()).get(`/situacion/${id}`)).body as {
      situacion: { nivel: string; total12Meses: number; categoriaSugerida: string } | null;
      alertas: { nivel: string; mensaje: string }[];
    };

  it('procesa alta + facturas y genera alertas al cruzar el 85% y el tope', async () => {
    const clienteId = randomUUID();
    await cola.add('cliente.registrado', {
      clienteId,
      nombre: 'Lucía Fernández',
      cuit: '27301234567',
      categoria: 'C',
      actividad: 'servicios',
    });
    await esperar(async () => (await situacion(clienteId)).situacion !== null);

    // 1) 50% del tope => OK, sin alertas
    await cola.add('factura.emitida', { facturaId: randomUUID(), clienteId, fecha: '2026-05-10', monto: topes.C * 0.5 });
    await esperar(async () => (await situacion(clienteId)).situacion?.total12Meses === topes.C * 0.5);
    expect((await situacion(clienteId)).alertas).toHaveLength(0);

    // 2) llega al 90% => PROXIMO_A_TOPE
    await cola.add('factura.emitida', { facturaId: randomUUID(), clienteId, fecha: '2026-10-10', monto: topes.C * 0.4 });
    await esperar(async () => (await situacion(clienteId)).situacion?.nivel === 'PROXIMO_A_TOPE');

    // 3) supera el tope => RECATEGORIZAR a D
    await cola.add('factura.emitida', { facturaId: randomUUID(), clienteId, fecha: '2026-11-20', monto: topes.C * 0.2 });
    await esperar(async () => (await situacion(clienteId)).situacion?.nivel === 'RECATEGORIZAR');

    const final = await situacion(clienteId);
    expect(final.situacion?.categoriaSugerida).toBe('D');
    expect(final.alertas.map((a) => a.nivel)).toEqual(['RECATEGORIZAR', 'PROXIMO_A_TOPE']);
  });

  it('es idempotente: el mismo evento de factura procesado dos veces no duplica el monto', async () => {
    const clienteId = randomUUID();
    await cola.add('cliente.registrado', { clienteId, nombre: 'Pedro', cuit: '20111111112', categoria: 'A', actividad: 'servicios' });
    await esperar(async () => (await situacion(clienteId)).situacion !== null);

    const evento = { facturaId: randomUUID(), clienteId, fecha: '2026-11-01', monto: 1000 };
    await cola.add('factura.emitida', evento);
    await cola.add('factura.emitida', evento); // reintento / duplicado
    await new Promise((r) => setTimeout(r, 1500));

    expect((await situacion(clienteId)).situacion?.total12Meses).toBe(1000);
  });

  it('al recategorizar, recalcula la situación', async () => {
    const clienteId = randomUUID();
    await cola.add('cliente.registrado', { clienteId, nombre: 'Sofía', cuit: '27222222223', categoria: 'C', actividad: 'servicios' });
    await cola.add('factura.emitida', { facturaId: randomUUID(), clienteId, fecha: '2026-09-01', monto: topes.C + 1 });
    await esperar(async () => (await situacion(clienteId)).situacion?.nivel === 'RECATEGORIZAR');

    await cola.add('cliente.recategorizado', { clienteId, categoria: 'D' });
    await esperar(async () => (await situacion(clienteId)).situacion?.nivel === 'OK');
  });

  it('expone el resumen (por reglas si no hay API key)', async () => {
    const clienteId = randomUUID();
    await cola.add('cliente.registrado', { clienteId, nombre: 'Marta', cuit: '27333333334', categoria: 'B', actividad: 'bienes' });
    await esperar(async () => (await situacion(clienteId)).situacion !== null);

    const { body } = await request(app.getHttpServer()).post(`/situacion/${clienteId}/resumen`).expect(201);
    expect(body.fuente).toBe('reglas');
    expect(body.resumen).toContain('Marta');
  });
});
