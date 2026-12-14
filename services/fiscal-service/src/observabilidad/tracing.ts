/**
 * Trazas distribuidas con OpenTelemetry. Se importa ANTES que todo en main.ts para que
 * la instrumentación automática envuelva http, express, pg e ioredis.
 * Solo se activa si hay un colector configurado (OTEL_EXPORTER_OTLP_ENDPOINT), p. ej. Jaeger.
 */
import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { IORedisInstrumentation } from '@opentelemetry/instrumentation-ioredis';

export function iniciarTracing(servicio: string) {
  if (!process.env.OTEL_EXPORTER_OTLP_ENDPOINT) return null;
  const sdk = new NodeSDK({
    serviceName: servicio,
    traceExporter: new OTLPTraceExporter(),
    instrumentations: [
      // /metrics y /health se consultan cada pocos segundos: no aportan trazas útiles.
      new HttpInstrumentation({ ignoreIncomingRequestHook: (req) => /^\/(metrics|health)/.test(req.url ?? '') }),
      new ExpressInstrumentation(),
      new PgInstrumentation({ enhancedDatabaseReporting: false }),
      new IORedisInstrumentation(),
    ],
  });
  sdk.start();
  process.once('SIGTERM', () => void sdk.shutdown());
  return sdk;
}
