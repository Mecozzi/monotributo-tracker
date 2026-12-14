/**
 * Contrato de eventos entre billing-service y fiscal-service.
 * Se publican en la cola "eventos-fiscales" (BullMQ sobre Redis).
 *
 * Patrón "event-carried state transfer": cada evento lleva los datos que
 * el consumidor necesita, así fiscal-service no consulta la base de billing.
 */
export const COLA_EVENTOS_FISCALES = 'eventos-fiscales';

export const EVENTO_CLIENTE_REGISTRADO = 'cliente.registrado';
export const EVENTO_CLIENTE_RECATEGORIZADO = 'cliente.recategorizado';
export const EVENTO_FACTURA_EMITIDA = 'factura.emitida';

export interface ClienteRegistradoPayload {
  clienteId: string;
  nombre: string;
  cuit: string;
  categoria: string;
  actividad: 'servicios' | 'bienes';
}

export interface ClienteRecategorizadoPayload {
  clienteId: string;
  categoria: string;
}

export interface FacturaEmitidaPayload {
  facturaId: string;
  clienteId: string;
  fecha: string;
  monto: number;
}
