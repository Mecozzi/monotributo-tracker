import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Queue } from 'bullmq';
import {
  COLA_EVENTOS_FISCALES,
  ClienteRecategorizadoPayload,
  ClienteRegistradoPayload,
  EVENTO_CLIENTE_RECATEGORIZADO,
  EVENTO_CLIENTE_REGISTRADO,
  EVENTO_FACTURA_EMITIDA,
  FacturaEmitidaPayload,
} from './eventos';

@Injectable()
export class PublicadorEventosService {
  private readonly logger = new Logger(PublicadorEventosService.name);

  constructor(@InjectQueue(COLA_EVENTOS_FISCALES) private readonly cola: Queue) {}

  private publicar(nombre: string, payload: object, jobId: string) {
    this.logger.log(`Publicando ${nombre} (${jobId})`);
    // jobId determinístico => idempotencia: el mismo evento no se encola dos veces.
    return this.cola.add(nombre, payload, {
      jobId,
      attempts: 5,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: 1000,
      removeOnFail: 5000,
    });
  }

  clienteRegistrado(p: ClienteRegistradoPayload) {
    return this.publicar(EVENTO_CLIENTE_REGISTRADO, p, `cliente-${p.clienteId}`);
  }

  clienteRecategorizado(p: ClienteRecategorizadoPayload) {
    return this.publicar(EVENTO_CLIENTE_RECATEGORIZADO, p, `recat-${p.clienteId}-${p.categoria}-${Date.now()}`);
  }

  facturaEmitida(p: FacturaEmitidaPayload) {
    return this.publicar(EVENTO_FACTURA_EMITIDA, p, `factura-${p.facturaId}`);
  }
}
