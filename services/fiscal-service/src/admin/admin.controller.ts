import { InjectQueue } from '@nestjs/bullmq';
import { Controller, Get, NotFoundException, Param, Post, UseGuards } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import { Queue } from 'bullmq';
import { COLA_DLQ, COLA_EVENTOS_FISCALES, EventoEnDLQ } from '../eventos/eventos';
import { AdminGuard } from './admin.guard';

/** Operación de guardia: ver la cola, inspeccionar la DLQ y reprocesar eventos una vez corregida la causa. */
@ApiTags('admin')
@ApiHeader({ name: 'X-Admin-Token', required: true })
@UseGuards(AdminGuard)
@Controller('admin')
export class AdminController {
  constructor(
    @InjectQueue(COLA_EVENTOS_FISCALES) private readonly cola: Queue,
    @InjectQueue(COLA_DLQ) private readonly dlq: Queue,
  ) {}

  @Get('cola')
  async estado() {
    const [principal, dlq] = await Promise.all([
      this.cola.getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed'),
      this.dlq.getJobCounts('waiting'),
    ]);
    return { principal, dlq: dlq.waiting };
  }

  @Get('dlq')
  async listar() {
    const jobs = await this.dlq.getJobs(['waiting'], 0, 100);
    return jobs.map((j) => ({ id: j.id, ...(j.data as EventoEnDLQ) }));
  }

  @Post('dlq/:id/reprocesar')
  async reprocesar(@Param('id') id: string) {
    const job = await this.dlq.getJob(id);
    if (!job) throw new NotFoundException(`No existe ${id} en la DLQ`);
    const e = job.data as EventoEnDLQ;
    const nuevo = await this.cola.add(e.evento, e.datos, {
      jobId: `${e.jobIdOriginal}-reproceso-${Date.now()}`,
      attempts: 5,
      backoff: { type: 'exponential', delay: 1000 },
    });
    await job.remove();
    return { reencolado: nuevo.id };
  }
}
