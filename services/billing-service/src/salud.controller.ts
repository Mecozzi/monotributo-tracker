import { InjectQueue } from '@nestjs/bullmq';
import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { InjectDataSource } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { COLA_EVENTOS_FISCALES } from './eventos/eventos';

/**
 * - /health/live: el proceso responde (si falla, el orquestador lo reinicia).
 * - /health/ready: puede atender tráfico (DB y Redis accesibles). Si falla, se lo saca del balanceo.
 */
@SkipThrottle()
@Controller('health')
export class SaludController {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @InjectQueue(COLA_EVENTOS_FISCALES) private readonly cola: Queue,
  ) {}

  @Get()
  ok() {
    return { status: 'ok', servicio: 'billing-service' };
  }

  @Get('live')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready() {
    const chequeos = await Promise.allSettled([
      this.ds.query('SELECT 1'),
      this.cola.getJobCounts('waiting'), // cualquier comando sirve como ping a Redis
    ]);
    const estado = { db: chequeos[0].status === 'fulfilled', redis: chequeos[1].status === 'fulfilled' };
    // Sin Redis igual se pueden emitir facturas (el outbox guarda los eventos): solo la DB es crítica.
    if (!estado.db) throw new ServiceUnavailableException({ status: 'no_listo', ...estado });
    return { status: estado.redis ? 'ok' : 'degradado', ...estado };
  }
}
