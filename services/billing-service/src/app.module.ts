import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import { ClientesController } from './clientes/clientes.controller';
import { ClientesService } from './clientes/clientes.service';
import { Cliente } from './clientes/cliente.entity';
import { configuracion } from './config/configuracion';
import { COLA_EVENTOS_FISCALES } from './eventos/eventos';
import { Factura } from './facturas/factura.entity';
import { FacturasService } from './facturas/facturas.service';
import { ClaveIdempotencia } from './facturas/idempotencia.entity';
import { traceIdActual } from './observabilidad/contexto';
import { MetricasController, MetricasHttpInterceptor } from './observabilidad/metricas';
import { OutboxEvento } from './outbox/outbox.entity';
import { OutboxService } from './outbox/outbox.service';
import { SaludController } from './salud.controller';

const ENTIDADES = [Cliente, Factura, OutboxEvento, ClaveIdempotencia];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [configuracion] }),
    // Logs JSON estructurados: cada línea lleva request id y trace id para cruzar con Jaeger.
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
        genReqId: (req, res) => {
          const id = (req.headers['x-request-id'] as string) ?? randomUUID();
          res.setHeader('x-request-id', id);
          return id;
        },
        mixin: () => ({ servicio: 'billing-service', traceId: traceIdActual() }),
        autoLogging: { ignore: (req) => /^\/(metrics|health)/.test(req.url ?? '') },
        redact: ['req.headers.authorization', 'req.headers.cookie'],
      },
    }),
    // 300 requests por minuto por IP: freno ante abuso o un cliente en loop.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: Number(process.env.RATE_LIMIT_POR_MINUTO ?? 300) }]),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (cfg: ConfigService) => ({
        type: 'postgres',
        host: cfg.get('db.host'),
        port: cfg.get('db.port'),
        username: cfg.get('db.usuario'),
        password: cfg.get('db.password'),
        database: cfg.get('db.nombre'),
        entities: ENTIDADES,
        // Para un proyecto de portfolio alcanza con synchronize; en producción se usan migraciones.
        synchronize: true,
      }),
    }),
    TypeOrmModule.forFeature(ENTIDADES),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (cfg: ConfigService) => ({
        connection: { host: cfg.get('redis.host'), port: cfg.get('redis.port'), maxRetriesPerRequest: null },
      }),
    }),
    BullModule.registerQueue({ name: COLA_EVENTOS_FISCALES }),
  ],
  controllers: [ClientesController, SaludController, MetricasController],
  providers: [
    ClientesService,
    FacturasService,
    OutboxService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_INTERCEPTOR, useClass: MetricasHttpInterceptor },
  ],
})
export class AppModule {}
