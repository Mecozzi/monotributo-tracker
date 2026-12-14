import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { DataSource, EntityManager } from 'typeorm';
import { COLA_EVENTOS_FISCALES } from '../eventos/eventos';
import { contextoActual } from '../observabilidad/contexto';
import { antesDelScrape, erroresPublicacion, eventosPublicados, outboxAntiguedad, outboxPendientes } from '../observabilidad/metricas';
import { OutboxEvento } from './outbox.entity';

@Injectable()
export class OutboxService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OutboxService.name);
  private timer?: NodeJS.Timeout;
  private procesando = false;

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @InjectQueue(COLA_EVENTOS_FISCALES) private readonly cola: Queue,
    private readonly cfg: ConfigService,
  ) {
    antesDelScrape.push(() => this.actualizarMetricas());
  }

  /** Registra un evento dentro de la transacción del llamador. */
  registrar(tx: EntityManager, tipo: string, payload: object, jobId: string) {
    return tx.getRepository(OutboxEvento).insert({ tipo, payload: payload as never, jobId, traza: contextoActual() as never });
  }

  onApplicationBootstrap() {
    const intervalo = this.cfg.get<number>('outbox.intervaloMs') ?? 500;
    if (intervalo > 0) this.timer = setInterval(() => void this.drenar(), intervalo);
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  /**
   * Publica mientras haya lotes llenos: con tráfico alto no espera al próximo tick.
   * (Antes publicaba un lote de 50 cada 500 ms: un techo de 100 eventos/s que la prueba de carga dejó en evidencia.)
   */
  async drenar(lote = 200): Promise<number> {
    let total = 0;
    for (;;) {
      const n = await this.publicarPendientes(lote);
      total += n;
      if (n < lote) return total;
    }
  }

  /**
   * Publica un lote de eventos pendientes. FOR UPDATE SKIP LOCKED permite correr varias réplicas
   * del servicio sin que dos publiquen el mismo evento a la vez. Garantía: "al menos una vez";
   * el jobId determinístico y la idempotencia del consumidor completan el "exactamente una vez" efectivo.
   */
  async publicarPendientes(lote = 200): Promise<number> {
    if (this.procesando) return 0;
    this.procesando = true;
    try {
      return await this.ds.transaction(async (tx) => {
        const pendientes: OutboxEvento[] = await tx
          .getRepository(OutboxEvento)
          .createQueryBuilder('o')
          .where('o.publicadoEn IS NULL')
          .orderBy('o.creadoEn', 'ASC')
          .limit(lote)
          .setLock('pessimistic_write')
          .setOnLocked('skip_locked')
          .getMany();
        if (pendientes.length === 0) return 0;
        try {
          // Un solo round-trip a Redis para todo el lote.
          await this.cola.addBulk(
            pendientes.map((ev) => ({
              name: ev.tipo,
              data: { ...ev.payload, _traza: ev.traza },
              opts: {
                jobId: ev.jobId,
                attempts: 5,
                backoff: { type: 'exponential', delay: 1000 },
                removeOnComplete: 1000,
                removeOnFail: false, // los fallidos definitivos los mueve el consumidor a la DLQ
              },
            })),
          );
        } catch (e) {
          // Redis caído o similar: el lote queda pendiente y se reintenta en el próximo ciclo.
          // Si una parte llegó a encolarse, el jobId determinístico evita duplicados al reintentar.
          erroresPublicacion.inc();
          const mensaje = (e as Error).message.slice(0, 500);
          await tx
            .createQueryBuilder()
            .update(OutboxEvento)
            .set({ intentos: () => 'intentos + 1', ultimoError: mensaje })
            .whereInIds(pendientes.map((p) => p.id))
            .execute();
          this.logger.warn(`No se pudo publicar un lote de ${pendientes.length} eventos: ${mensaje}`);
          return 0;
        }
        await tx
          .createQueryBuilder()
          .update(OutboxEvento)
          .set({ publicadoEn: () => 'now()', intentos: () => 'intentos + 1', ultimoError: null })
          .whereInIds(pendientes.map((p) => p.id))
          .execute();
        for (const ev of pendientes) eventosPublicados.inc({ tipo: ev.tipo });
        return pendientes.length;
      });
    } finally {
      this.procesando = false;
    }
  }

  private async actualizarMetricas() {
    const r = await this.ds.query(
      `SELECT COUNT(*)::int AS n, COALESCE(EXTRACT(EPOCH FROM (now() - MIN("creadoEn"))), 0) AS edad FROM outbox WHERE "publicadoEn" IS NULL`,
    );
    outboxPendientes.set(Number(r[0].n));
    outboxAntiguedad.set(Number(r[0].edad));
  }
}
