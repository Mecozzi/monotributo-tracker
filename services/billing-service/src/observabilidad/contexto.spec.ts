import { context, propagation, trace } from '@opentelemetry/api';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { TracerProvider } from '@opentelemetry/sdk-trace';
import { contextoActual } from './contexto';

describe('propagación de trazas a través de la cola', () => {
  it('serializa el traceparent W3C del span activo para guardarlo en el evento', () => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    propagation.setGlobalPropagator(new W3CTraceContextPropagator());
    const tracer = new TracerProvider().getTracer('test');
    const span = tracer.startSpan('POST /clientes/:id/facturas');
    const carrier = context.with(trace.setSpan(context.active(), span), () => contextoActual());
    expect(carrier.traceparent).toMatch(new RegExp(`^00-${span.spanContext().traceId}-${span.spanContext().spanId}-0[01]$`));
    span.end();
  });

  it('sin span activo no agrega nada', () => expect(contextoActual()).toEqual({}));
});
