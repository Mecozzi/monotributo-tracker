import { BullModule } from '@nestjs/bullmq';
import { Controller, Get, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClientesController } from './clientes/clientes.controller';
import { ClientesService } from './clientes/clientes.service';
import { Cliente } from './clientes/cliente.entity';
import { configuracion } from './config/configuracion';
import { COLA_EVENTOS_FISCALES } from './eventos/eventos';
import { PublicadorEventosService } from './eventos/publicador-eventos.service';
import { Factura } from './facturas/factura.entity';
import { FacturasService } from './facturas/facturas.service';

@Controller('health')
class HealthController {
  @Get()
  ok() {
    return { status: 'ok', servicio: 'billing-service' };
  }
}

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
        entities: [Cliente, Factura],
        // Para un proyecto de portfolio alcanza con synchronize; en producción se usan migraciones.
        synchronize: true,
      }),
    }),
    TypeOrmModule.forFeature([Cliente, Factura]),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (cfg: ConfigService) => ({
        connection: { host: cfg.get('redis.host'), port: cfg.get('redis.port') },
      }),
    }),
    BullModule.registerQueue({ name: COLA_EVENTOS_FISCALES }),
  ],
  controllers: [ClientesController, HealthController],
  providers: [ClientesService, FacturasService, PublicadorEventosService],
})
export class AppModule {}
