/** Contrato de eventos (mismo que publica billing-service). */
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
