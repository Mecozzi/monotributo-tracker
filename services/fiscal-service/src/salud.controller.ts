import { InjectQueue } from '@nestjs/bullmq';
import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { InjectDataSource } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { COLA_EVENTOS_FISCALES } from './eventos/eventos';

@SkipThrottle()
@Controller('health')
export class SaludController {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @InjectQueue(COLA_EVENTOS_FISCALES) private readonly cola: Queue,
  ) {}

  @Get()
  ok() {
    return { status: 'ok', servicio: 'fiscal-service' };
  }

  @Get('live')
  live() {
    return { status: 'ok' };
  }

  /** Para consumir eventos hacen falta DB y Redis: si falta cualquiera, no está listo. */
  @Get('ready')
  async ready() {
    const [db, redis] = await Promise.allSettled([this.ds.query('SELECT 1'), this.cola.getJobCounts('waiting')]);
    const estado = { db: db.status === 'fulfilled', redis: redis.status === 'fulfilled' };
    if (!estado.db || !estado.redis) throw new ServiceUnavailableException({ status: 'no_listo', ...estado });
    return { status: 'ok', ...estado };
  }
}
