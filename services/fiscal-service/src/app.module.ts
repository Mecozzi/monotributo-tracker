import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import { AdminController } from './admin/admin.controller';
import { configuracion } from './config/configuracion';
import { COLA_DLQ, COLA_EVENTOS_FISCALES } from './eventos/eventos';
import { EventosProcessor } from './eventos/eventos.processor';
import { Alerta, ClienteFiscal, MovimientoFiscal, SituacionFiscal } from './fiscal/entidades';
import { FiscalController } from './fiscal/fiscal.controller';
import { FiscalService } from './fiscal/fiscal.service';
import { ResumenIAService } from './ia/resumen-ia.service';
import { traceIdActual } from './observabilidad/contexto';
import { MetricasController, MetricasHttpInterceptor } from './observabilidad/metricas';
import { SaludController } from './salud.controller';

const ENTIDADES = [ClienteFiscal, MovimientoFiscal, SituacionFiscal, Alerta];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [configuracion] }),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
        genReqId: (req, res) => {
          const id = (req.headers['x-request-id'] as string) ?? randomUUID();
          res.setHeader('x-request-id', id);
          return id;
        },
        mixin: () => ({ servicio: 'fiscal-service', traceId: traceIdActual() }),
        autoLogging: { ignore: (req) => /^\/(metrics|health)/.test(req.url ?? '') },
        redact: ['req.headers.authorization', 'req.headers["x-admin-token"]', 'req.headers.cookie'],
      },
    }),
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
    BullModule.registerQueue({ name: COLA_EVENTOS_FISCALES }, { name: COLA_DLQ }),
  ],
  controllers: [FiscalController, SaludController, MetricasController, AdminController],
  providers: [
    FiscalService,
    ResumenIAService,
    EventosProcessor,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_INTERCEPTOR, useClass: MetricasHttpInterceptor },
  ],
})
export class AppModule {}
