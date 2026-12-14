import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { NivelAlerta } from './calculadora';
import type { Actividad, Categoria } from './topes';

const numeric = {
  to: (v: number) => v,
  from: (v: string | null) => (v === null ? null : Number(v)),
};

/** Copia local del cliente (la fuente de verdad está en billing-service). */
@Entity('clientes_fiscales')
export class ClienteFiscal {
  @PrimaryColumn('uuid')
  id!: string;

  @Column()
  nombre!: string;

  @Column({ length: 11 })
  cuit!: string;

  @Column({ type: 'varchar', length: 1 })
  categoria!: Categoria;

  @Column({ type: 'varchar', default: 'servicios' })
  actividad!: Actividad;
}

/** Libro de movimientos: una fila por factura. La PK es el id de la factura => idempotencia. */
@Entity('movimientos')
@Index(['clienteId', 'fecha'])
export class MovimientoFiscal {
  @PrimaryColumn('uuid')
  facturaId!: string;

  @Column('uuid')
  clienteId!: string;

  @Column({ type: 'date' })
  fecha!: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: numeric })
  monto!: number;
}

@Entity('situaciones')
export class SituacionFiscal {
  @PrimaryColumn('uuid')
  clienteId!: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: numeric })
  total12Meses!: number;

  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: numeric })
  topeCategoriaActual!: number;

  @Column({ type: 'numeric', precision: 7, scale: 2, transformer: numeric })
  porcentajeUso!: number;

  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: numeric })
  margenDisponible!: number;

  @Column({ type: 'varchar', length: 1, nullable: true })
  categoriaSugerida!: Categoria | null;

  @Column({ type: 'varchar' })
  nivel!: NivelAlerta;

  @UpdateDateColumn()
  actualizadoEn!: Date;
}

@Entity('alertas')
@Index(['clienteId', 'creadaEn'])
export class Alerta {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  clienteId!: string;

  @Column({ type: 'varchar' })
  nivel!: NivelAlerta;

  @Column()
  mensaje!: string;

  @CreateDateColumn()
  creadaEn!: Date;
}
