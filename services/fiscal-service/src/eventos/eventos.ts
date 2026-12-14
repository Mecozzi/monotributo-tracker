/** Contrato de eventos (mismo que publica billing-service). */
export const COLA_EVENTOS_FISCALES = 'eventos-fiscales';
/** Dead letter queue: eventos que agotaron sus reintentos, para revisar y reprocesar a mano. */
export const COLA_DLQ = 'eventos-fiscales-dlq';

export interface EventoEnDLQ {
  evento: string;
  datos: Record<string, unknown>;
  jobIdOriginal: string;
  intentos: number;
  error: string;
  fallidoEn: string;
}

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
