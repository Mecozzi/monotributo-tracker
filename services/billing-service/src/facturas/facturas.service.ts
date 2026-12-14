import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ClientesService } from '../clientes/clientes.service';
import { PublicadorEventosService } from '../eventos/publicador-eventos.service';
import { EmitirFacturaDto } from './dto';
import { Factura } from './factura.entity';

@Injectable()
export class FacturasService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly clientes: ClientesService,
    private readonly eventos: PublicadorEventosService,
  ) {}

  /**
   * Emite una factura C con numeración correlativa por cliente y punto de venta.
   * La numeración se calcula dentro de una transacción con lock para evitar duplicados
   * cuando llegan dos emisiones concurrentes.
   */
  async emitir(clienteId: string, dto: EmitirFacturaDto): Promise<Factura> {
    await this.clientes.obtener(clienteId); // 404 si no existe

    const factura = await this.dataSource.transaction(async (tx) => {
      const repo = tx.getRepository(Factura);
      // Lock a nivel cliente para serializar la numeración (Postgres advisory lock).
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${clienteId}:${dto.puntoDeVenta}`]);
      const ultimo = await repo
        .createQueryBuilder('f')
        .select('COALESCE(MAX(f.numero), 0)', 'max')
        .where('f.clienteId = :clienteId AND f.puntoDeVenta = :pv', { clienteId, pv: dto.puntoDeVenta })
        .getRawOne<{ max: number }>();

      return repo.save(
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
    });

    // Se publica después del commit: si la transacción falla, no sale el evento.
    await this.eventos.facturaEmitida({
      facturaId: factura.id,
      clienteId,
      fecha: factura.fecha,
      monto: Number(factura.monto),
    });
    return factura;
  }

  listarPorCliente(clienteId: string): Promise<Factura[]> {
    return this.dataSource.getRepository(Factura).find({
      where: { clienteId },
      order: { fecha: 'DESC', numero: 'DESC' },
    });
  }
}
