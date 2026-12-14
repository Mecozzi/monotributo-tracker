import { context, propagation, trace } from '@opentelemetry/api';

/**
 * Serializa el contexto de traza actual (W3C traceparent) para viajar dentro de un evento.
 * Así, la traza de "POST /facturas" continúa en el consumidor de la cola, en otro servicio.
 */
export function contextoActual(): Record<string, string> {
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  return carrier;
}

export const traceIdActual = () => trace.getActiveSpan()?.spanContext().traceId;
