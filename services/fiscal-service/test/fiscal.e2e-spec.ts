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
import { COLA_DLQ, COLA_EVENTOS_FISCALES } from '../src/eventos/eventos';
import { context, propagation, trace } from '@opentelemetry/api';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';

// Tracing en memoria para verificar que la traza continúa del otro lado de la cola.
const spans = new InMemorySpanExporter();
context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
propagation.setGlobalPropagator(new W3CTraceContextPropagator());
trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter: spans })] }));
import { FiscalService } from '../src/fiscal/fiscal.service';
import { cargarTopes } from '../src/fiscal/topes';

process.env.DB_NAME = process.env.DB_NAME_TEST ?? 'fiscal_test';
process.env.ADMIN_TOKEN = 'token-de-prueba';
process.env.RATE_LIMIT_POR_MINUTO = '100000'; // los tests consultan la API muy seguido
process.env.NODE_ENV = 'test';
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
  let dlq: Queue;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configurarApp(modulo.createNestApplication());
    await app.init();
    app.get(FiscalService).ahora = () => new Date('2026-11-30T12:00:00Z');
    cola = app.get<Queue>(getQueueToken(COLA_EVENTOS_FISCALES));
    dlq = app.get<Queue>(getQueueToken(COLA_DLQ));
    await dlq.obliterate({ force: true });
  });

  beforeEach(async () => {
    await app.get(DataSource).query('TRUNCATE alertas, situaciones, movimientos, clientes_fiscales');
  });

  afterAll(async () => {
    await cola.obliterate({ force: true });
    await dlq.obliterate({ force: true });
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
    await esperar(async () => (await situacion(clienteId)).situacion != null);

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
    await esperar(async () => (await situacion(clienteId)).situacion != null);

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
    await esperar(async () => (await situacion(clienteId)).situacion != null);

    const { body } = await request(app.getHttpServer()).post(`/situacion/${clienteId}/resumen`).expect(201);
    expect(body.fuente).toBe('reglas');
    expect(body.resumen).toContain('Marta');
  });

  describe('concurrencia', () => {
    it('facturas simultáneas del mismo cliente no generan alertas duplicadas ni pierden montos', async () => {
      const clienteId = randomUUID();
      await cola.add('cliente.registrado', { clienteId, nombre: 'Ráfaga', cuit: '20666666667', categoria: 'C', actividad: 'servicios' });
      await esperar(async () => (await situacion(clienteId)).situacion != null);
      // 30 facturas de 5% del tope cada una, encoladas de golpe: el worker las procesa en paralelo.
      const monto = topes.C * 0.05;
      await cola.addBulk(
        Array.from({ length: 30 }, () => ({ name: 'factura.emitida', data: { facturaId: randomUUID(), clienteId, fecha: '2026-11-15', monto } })),
      );
      await esperar(async () => (await cola.getJobCounts('waiting', 'active')).waiting + (await cola.getJobCounts('active')).active === 0, 15000);
      await new Promise((r) => setTimeout(r, 300));
      expect((await situacion(clienteId)).situacion?.total12Meses).toBe(monto * 30);
      const niveles = (await situacion(clienteId)).alertas.map((a) => a.nivel);
      // Cada cambio de nivel genera UNA alerta: sin duplicados aunque los eventos se procesen en paralelo.
      expect(niveles).toEqual([...new Set(niveles)]);
      expect(niveles[0]).toBe((await situacion(clienteId)).situacion?.nivel);
    }, 20000);
  });

  describe('confiabilidad y operación', () => {
    const admin = (r: request.Test) => r.set('X-Admin-Token', 'token-de-prueba');

    it('un evento que agota sus reintentos va a la DLQ y se puede reprocesar una vez corregida la causa', async () => {
      const clienteId = randomUUID();
      // La factura llega antes que el alta del cliente: falla en cada intento.
      await cola.add('factura.emitida', { facturaId: randomUUID(), clienteId, fecha: '2026-11-01', monto: 5000 }, {
        jobId: `factura-huerfana-${clienteId}`,
        attempts: 2,
        backoff: { type: 'fixed', delay: 50 },
      });
      const enLaDlq = async () => (await dlq.getJobs(['waiting'])).some((j) => j.data.datos?.clienteId === clienteId);
      await esperar(enLaDlq);

      const { body: enDlq } = await admin(request(app.getHttpServer()).get('/admin/dlq')).expect(200);
      const entrada = enDlq.find((e: { datos: { clienteId: string } }) => e.datos.clienteId === clienteId);
      expect(entrada).toMatchObject({ evento: 'factura.emitida', intentos: 2 });
      expect(entrada.error).toMatch(/todavía no registrado/);

      // Se corrige la causa (llega el alta) y se reprocesa desde la DLQ.
      await cola.add('cliente.registrado', { clienteId, nombre: 'Tardío', cuit: '20444444445', categoria: 'A', actividad: 'servicios' });
      await esperar(async () => (await situacion(clienteId)).situacion != null);
      await admin(request(app.getHttpServer()).post(`/admin/dlq/${entrada.id}/reprocesar`)).expect(201);
      await esperar(async () => (await situacion(clienteId)).situacion?.total12Meses === 5000);
      expect(await enLaDlq()).toBe(false);
    });

    it('un evento desconocido va directo a la DLQ sin gastar reintentos', async () => {
      await cola.add('evento.inventado', { x: 1 }, { attempts: 5, backoff: { type: 'fixed', delay: 5000 } });
      await esperar(async () => (await dlq.getJobs(['waiting'])).some((j) => j.name === 'evento.inventado'));
    });

    it('los endpoints de administración exigen token', async () => {
      await request(app.getHttpServer()).get('/admin/dlq').expect(401);
      await request(app.getHttpServer()).get('/admin/dlq').set('X-Admin-Token', 'otro').expect(401);
      const { body } = await admin(request(app.getHttpServer()).get('/admin/cola')).expect(200);
      expect(body).toHaveProperty('principal.waiting');
    });

    it('continúa la traza que viene de billing-service (traceparent dentro del evento)', async () => {
      const clienteId = randomUUID();
      const padre = trace.getTracer('billing-simulado').startSpan('POST /clientes');
      const carrier: Record<string, string> = {};
      propagation.inject(trace.setSpan(context.active(), padre), carrier);
      padre.end();
      await cola.add('cliente.registrado', { clienteId, nombre: 'Traza', cuit: '20555555556', categoria: 'A', actividad: 'servicios', _traza: carrier });
      const buscar = () => spans.getFinishedSpans().find((s) => s.name === 'procesar cliente.registrado' && s.spanContext().traceId === padre.spanContext().traceId);
      await esperar(async () => !!buscar());
      const hijo = buscar();
      expect(hijo!.parentSpanContext?.spanId).toBe(padre.spanContext().spanId);
    });

    it('expone métricas de la cola, de procesamiento y de negocio', async () => {
      const { text } = await request(app.getHttpServer()).get('/metrics').expect(200);
      expect(text).toMatch(/eventos_procesados_total\{.*evento="cliente.registrado".*resultado="ok"/);
      expect(text).toMatch(/evento_latencia_extremo_a_extremo_seconds_bucket/);
      expect(text).toMatch(/eventos_dlq_total\{.*evento="factura.emitida"/);
      expect(text).toMatch(/cola_trabajos\{.*cola="dlq".*estado="waiting"/);
      expect(text).toMatch(/alertas_generadas_total\{.*nivel="RECATEGORIZAR"/);
    });

    it('health ready verifica DB y Redis', async () => {
      const { body } = await request(app.getHttpServer()).get('/health/ready').expect(200);
      expect(body).toEqual({ status: 'ok', db: true, redis: true });
    });
  });
});
