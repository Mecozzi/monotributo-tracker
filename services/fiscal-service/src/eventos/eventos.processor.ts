import { InjectQueue, OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { SpanKind, SpanStatusCode } from '@opentelemetry/api';
import { Job, Queue } from 'bullmq';
import { FiscalService } from '../fiscal/fiscal.service';
import { contextoDesde, tracer } from '../observabilidad/contexto';
import { antesDelScrape, duracionEvento, eventosDLQ, eventosProcesados, latenciaEvento, trabajosEnCola } from '../observabilidad/metricas';
import {
  COLA_DLQ,
  COLA_EVENTOS_FISCALES,
  EVENTO_CLIENTE_RECATEGORIZADO,
  EVENTO_CLIENTE_REGISTRADO,
  EVENTO_FACTURA_EMITIDA,
  EventoEnDLQ,
} from './eventos';

type DatosEvento = Record<string, unknown> & { _traza?: Record<string, string> };

/**
 * Worker que consume la cola "eventos-fiscales".
 * - Reintentos con backoff exponencial (configurados por el publicador).
 * - Si se agotan, el evento va a la DLQ: no se pierde y no bloquea a los demás.
 * - Continúa la traza distribuida que empezó en billing-service (el traceparent viaja en el evento).
 */
@Processor(COLA_EVENTOS_FISCALES, { concurrency: Number(process.env.WORKER_CONCURRENCIA ?? 5) })
export class EventosProcessor extends WorkerHost {
  private readonly logger = new Logger(EventosProcessor.name);

  constructor(
    private readonly fiscal: FiscalService,
    @InjectQueue(COLA_EVENTOS_FISCALES) private readonly cola: Queue,
    @InjectQueue(COLA_DLQ) private readonly dlq: Queue,
  ) {
    super();
    antesDelScrape.push(async () => {
      for (const [nombre, q] of [['principal', this.cola], ['dlq', this.dlq]] as const) {
        const c = await q.getJobCounts('waiting', 'active', 'delayed', 'failed');
        for (const [estado, n] of Object.entries(c)) trabajosEnCola.set({ cola: nombre, estado }, n);
      }
    });
  }

  async process(job: Job<DatosEvento>): Promise<unknown> {
    const { _traza, ...datos } = job.data;
    return tracer().startActiveSpan(
      `procesar ${job.name}`,
      { kind: SpanKind.CONSUMER, attributes: { 'messaging.system': 'bullmq', 'messaging.destination.name': COLA_EVENTOS_FISCALES, 'messaging.message.id': job.id, 'evento.intento': job.attemptsMade + 1 } },
      contextoDesde(_traza),
      async (span) => {
        const fin = duracionEvento.startTimer({ evento: job.name });
        try {
          this.logger.log(`Procesando ${job.name} (${job.id}, intento ${job.attemptsMade + 1})`);
          const r = await this.despachar(job.name, datos);
          eventosProcesados.inc({ evento: job.name, resultado: 'ok' });
          latenciaEvento.observe({ evento: job.name }, (Date.now() - job.timestamp) / 1000);
          return r;
        } catch (e) {
          eventosProcesados.inc({ evento: job.name, resultado: 'error' });
          span.recordException(e as Error);
          span.setStatus({ code: SpanStatusCode.ERROR, message: (e as Error).message });
          throw e;
        } finally {
          fin();
          span.end();
        }
      },
    );
  }

  private despachar(nombre: string, datos: Record<string, unknown>) {
    switch (nombre) {
      case EVENTO_CLIENTE_REGISTRADO:
        return this.fiscal.registrarCliente(datos as never);
      case EVENTO_CLIENTE_RECATEGORIZADO:
        return this.fiscal.recategorizar(datos as never);
      case EVENTO_FACTURA_EMITIDA:
        return this.fiscal.registrarFactura(datos as never);
      default:
        // Un evento que nadie sabe procesar no se va a arreglar reintentando: directo a la DLQ.
        throw new Error(`Evento desconocido: ${nombre}`);
    }
  }

  /** Cuando un trabajo agota sus reintentos, se copia a la DLQ con el motivo. */
  @OnWorkerEvent('failed')
  async alFallar(job: Job<DatosEvento> | undefined, error: Error) {
    if (!job) return;
    const agotado = job.attemptsMade >= (job.opts.attempts ?? 1) || error.message.startsWith('Evento desconocido');
    if (!agotado) return;
    const entrada: EventoEnDLQ = {
      evento: job.name,
      datos: job.data,
      jobIdOriginal: String(job.id),
      intentos: job.attemptsMade,
      error: error.message,
      fallidoEn: new Date().toISOString(),
    };
    await this.dlq.add(job.name, entrada, { jobId: `dlq-${job.id}`, removeOnComplete: false, removeOnFail: false });
    await job.remove().catch(() => undefined);
    eventosDLQ.inc({ evento: job.name });
    this.logger.error(`Evento ${job.name} (${job.id}) movido a la DLQ tras ${job.attemptsMade} intentos: ${error.message}`);
  }
}
