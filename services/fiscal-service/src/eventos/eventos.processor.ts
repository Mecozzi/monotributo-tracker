import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { FiscalService } from '../fiscal/fiscal.service';
import {
  COLA_EVENTOS_FISCALES,
  EVENTO_CLIENTE_RECATEGORIZADO,
  EVENTO_CLIENTE_REGISTRADO,
  EVENTO_FACTURA_EMITIDA,
} from './eventos';

/**
 * Worker que consume la cola "eventos-fiscales".
 * Si un evento falla (ej: llega una factura antes que el alta del cliente),
 * BullMQ lo reintenta con backoff exponencial según lo configurado por el publicador.
 */
@Processor(COLA_EVENTOS_FISCALES)
export class EventosProcessor extends WorkerHost {
  private readonly logger = new Logger(EventosProcessor.name);

  constructor(private readonly fiscal: FiscalService) {
    super();
  }

  async process(job: Job): Promise<unknown> {
    this.logger.log(`Procesando ${job.name} (${job.id}, intento ${job.attemptsMade + 1})`);
    switch (job.name) {
      case EVENTO_CLIENTE_REGISTRADO:
        return this.fiscal.registrarCliente(job.data);
      case EVENTO_CLIENTE_RECATEGORIZADO:
        return this.fiscal.recategorizar(job.data);
      case EVENTO_FACTURA_EMITIDA:
        return this.fiscal.registrarFactura(job.data);
      default:
        this.logger.warn(`Evento desconocido: ${job.name}`);
        return null;
    }
  }
}
