import { CallHandler, Controller, ExecutionContext, Get, Header, Injectable, NestInterceptor } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';
import { Observable, tap } from 'rxjs';

/**
 * Métricas en formato Prometheus. Sigue el método RED (Rate, Errors, Duration) para la API
 * y suma métricas de negocio y de la salud del outbox.
 */
export const registro = new Registry();
registro.setDefaultLabels({ servicio: 'billing-service' });
collectDefaultMetrics({ register: registro }); // CPU, memoria, event loop lag, GC

export const duracionHttp = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duración de las requests HTTP',
  labelNames: ['method', 'route', 'status'] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [registro],
});

export const facturasEmitidas = new Counter({
  name: 'facturas_emitidas_total',
  help: 'Facturas emitidas',
  registers: [registro],
});

export const montoFacturado = new Counter({
  name: 'facturado_pesos_total',
  help: 'Monto facturado acumulado, en pesos',
  registers: [registro],
});

export const facturasDeduplicadas = new Counter({
  name: 'facturas_deduplicadas_total',
  help: 'Emisiones repetidas detectadas por Idempotency-Key (reintentos de clientes que no generaron una factura nueva)',
  registers: [registro],
});

export const eventosPublicados = new Counter({
  name: 'outbox_eventos_publicados_total',
  help: 'Eventos publicados desde el outbox a la cola',
  labelNames: ['tipo'] as const,
  registers: [registro],
});

export const erroresPublicacion = new Counter({
  name: 'outbox_errores_publicacion_total',
  help: 'Errores al publicar eventos del outbox (se reintentan)',
  registers: [registro],
});

/** Se completan al momento del scrape (ver OutboxRelayService). */
export const outboxPendientes = new Gauge({ name: 'outbox_pendientes', help: 'Eventos del outbox sin publicar', registers: [registro] });
export const outboxAntiguedad = new Gauge({
  name: 'outbox_antiguedad_segundos',
  help: 'Antigüedad del evento pendiente más viejo del outbox',
  registers: [registro],
});

@Injectable()
export class MetricasHttpInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const req = ctx.switchToHttp().getRequest<Request>();
    const res = ctx.switchToHttp().getResponse<Response>();
    // Se usa la ruta "plantilla" (/clientes/:id), no la URL real: evita explosión de cardinalidad.
    const route = (req.route?.path as string | undefined) ?? 'desconocida';
    const fin = duracionHttp.startTimer({ method: req.method, route });
    return next.handle().pipe(
      tap({
        next: () => fin({ status: String(res.statusCode) }),
        error: (err: { status?: number; getStatus?: () => number }) => fin({ status: String(err.getStatus?.() ?? err.status ?? 500) }),
      }),
    );
  }
}

/** Hook para refrescar gauges justo antes de cada scrape. */
export const antesDelScrape: Array<() => Promise<void>> = [];

@SkipThrottle()
@Controller('metrics')
export class MetricasController {
  @Get()
  @Header('Content-Type', registro.contentType)
  async metricas() {
    await Promise.allSettled(antesDelScrape.map((f) => f()));
    return registro.metrics();
  }
}
