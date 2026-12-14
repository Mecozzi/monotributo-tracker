import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ClientesService } from '../clientes/clientes.service';
import { EVENTO_FACTURA_EMITIDA } from '../eventos/eventos';
import { facturasDeduplicadas, facturasEmitidas, montoFacturado } from '../observabilidad/metricas';
import { OutboxService } from '../outbox/outbox.service';
import { EmitirFacturaDto } from './dto';
import { Factura } from './factura.entity';
import { ClaveIdempotencia } from './idempotencia.entity';

export interface ResultadoEmision {
  factura: Factura;
  /** true si se devolvió una factura ya emitida (reintento con la misma Idempotency-Key). */
  repetida: boolean;
}

@Injectable()
export class FacturasService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly clientes: ClientesService,
    private readonly outbox: OutboxService,
  ) {}

  /**
   * Emite una factura C con numeración correlativa por cliente y punto de venta.
   * Todo ocurre en UNA transacción: numeración (con lock), factura, clave de idempotencia y evento (outbox).
   */
  async emitir(clienteId: string, dto: EmitirFacturaDto, claveIdempotencia?: string): Promise<ResultadoEmision> {
    await this.clientes.obtener(clienteId); // 404 si no existe
    const huella = createHash('sha256').update(JSON.stringify({ clienteId, ...dto })).digest('hex');

    const resultado = await this.dataSource.transaction(async (tx) => {
      if (claveIdempotencia) {
        // Serializa reintentos concurrentes con la misma clave.
        await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`idem:${claveIdempotencia}`]);
        const previa = await tx.getRepository(ClaveIdempotencia).findOne({ where: { clave: claveIdempotencia } });
        if (previa) {
          if (previa.huella !== huella || previa.clienteId !== clienteId) {
            throw new UnprocessableEntityException('La Idempotency-Key ya se usó con otros datos.');
          }
          return { factura: await tx.getRepository(Factura).findOneByOrFail({ id: previa.facturaId }), repetida: true };
        }
      }

      const repo = tx.getRepository(Factura);
      // Lock a nivel cliente + punto de venta para serializar la numeración (Postgres advisory lock).
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${clienteId}:${dto.puntoDeVenta}`]);
      const ultimo = await repo
        .createQueryBuilder('f')
        .select('COALESCE(MAX(f.numero), 0)', 'max')
        .where('f.clienteId = :clienteId AND f.puntoDeVenta = :pv', { clienteId, pv: dto.puntoDeVenta })
        .getRawOne<{ max: number }>();

      const factura = await repo.save(
        repo.create({
          clienteId,
          tipo: 'C',
          puntoDeVenta: dto.puntoDeVenta,
          numero: Number(ultimo?.max ?? 0) + 1,
          fecha: dto.fecha,
          monto: dto.monto,
          concepto: dto.concepto,
        }),
      );
      if (claveIdempotencia) {
        await tx.getRepository(ClaveIdempotencia).insert({ clave: claveIdempotencia, clienteId, facturaId: factura.id, huella });
      }
      await this.outbox.registrar(
        tx,
        EVENTO_FACTURA_EMITIDA,
        { facturaId: factura.id, clienteId, fecha: factura.fecha, monto: Number(factura.monto) },
        `factura-${factura.id}`,
      );
      return { factura, repetida: false };
    });

    if (resultado.repetida) facturasDeduplicadas.inc();
    else {
      facturasEmitidas.inc();
      montoFacturado.inc(Number(resultado.factura.monto));
    }
    return resultado;
  }

  listarPorCliente(clienteId: string): Promise<Factura[]> {
    return this.dataSource.getRepository(Factura).find({
      where: { clienteId },
      order: { fecha: 'DESC', numero: 'DESC' },
    });
  }
}
