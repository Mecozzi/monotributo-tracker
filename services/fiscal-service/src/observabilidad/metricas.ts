import { CallHandler, Controller, ExecutionContext, Get, Header, Injectable, NestInterceptor } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';
import { Observable, tap } from 'rxjs';

export const registro = new Registry();
registro.setDefaultLabels({ servicio: 'fiscal-service' });
collectDefaultMetrics({ register: registro });

export const duracionHttp = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duración de las requests HTTP',
  labelNames: ['method', 'route', 'status'] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [registro],
});

export const eventosProcesados = new Counter({
  name: 'eventos_procesados_total',
  help: 'Eventos consumidos de la cola, por tipo y resultado',
  labelNames: ['evento', 'resultado'] as const,
  registers: [registro],
});

export const duracionEvento = new Histogram({
  name: 'evento_procesamiento_seconds',
  help: 'Tiempo de procesamiento de cada evento',
  labelNames: ['evento'] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
  registers: [registro],
});

export const latenciaEvento = new Histogram({
  name: 'evento_latencia_extremo_a_extremo_seconds',
  help: 'Tiempo desde que el evento entró a la cola hasta que se terminó de procesar (incluye espera y reintentos)',
  labelNames: ['evento'] as const,
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 300],
  registers: [registro],
});

export const eventosDLQ = new Counter({
  name: 'eventos_dlq_total',
  help: 'Eventos que agotaron los reintentos y se movieron a la dead letter queue',
  labelNames: ['evento'] as const,
  registers: [registro],
});

export const alertasGeneradas = new Counter({
  name: 'alertas_generadas_total',
  help: 'Alertas fiscales generadas, por nivel',
  labelNames: ['nivel'] as const,
  registers: [registro],
});

/** Estado de la cola principal y de la DLQ; se completa en cada scrape. */
export const trabajosEnCola = new Gauge({
  name: 'cola_trabajos',
  help: 'Trabajos en la cola por estado',
  labelNames: ['cola', 'estado'] as const,
  registers: [registro],
});

@Injectable()
export class MetricasHttpInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const req = ctx.switchToHttp().getRequest<Request>();
    const res = ctx.switchToHttp().getResponse<Response>();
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
