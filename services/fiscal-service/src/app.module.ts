import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { configuracion } from './config/configuracion';
import { COLA_EVENTOS_FISCALES } from './eventos/eventos';
import { EventosProcessor } from './eventos/eventos.processor';
import { Alerta, ClienteFiscal, MovimientoFiscal, SituacionFiscal } from './fiscal/entidades';
import { FiscalController } from './fiscal/fiscal.controller';
import { FiscalService } from './fiscal/fiscal.service';
import { ResumenIAService } from './ia/resumen-ia.service';

const ENTIDADES = [ClienteFiscal, MovimientoFiscal, SituacionFiscal, Alerta];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [configuracion] }),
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
        connection: { host: cfg.get('redis.host'), port: cfg.get('redis.port') },
      }),
    }),
    BullModule.registerQueue({ name: COLA_EVENTOS_FISCALES }),
  ],
  controllers: [FiscalController],
  providers: [FiscalService, ResumenIAService, EventosProcessor],
})
export class AppModule {}
