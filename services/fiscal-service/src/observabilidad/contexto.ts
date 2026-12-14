import { Context, ROOT_CONTEXT, propagation, trace } from '@opentelemetry/api';

/** Reconstruye el contexto de traza que viajó dentro del evento (W3C traceparent). */
export function contextoDesde(carrier: Record<string, string> | undefined): Context {
  return carrier ? propagation.extract(ROOT_CONTEXT, carrier) : ROOT_CONTEXT;
}

export const traceIdActual = () => trace.getActiveSpan()?.spanContext().traceId;
export const tracer = () => trace.getTracer('fiscal-service');
