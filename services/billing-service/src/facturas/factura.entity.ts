import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Cliente } from '../clientes/cliente.entity';

/** Transforma NUMERIC de Postgres (string) a number al leer. */
const numeric = {
  to: (v: number) => v,
  from: (v: string | null) => (v === null ? null : Number(v)),
};

@Entity('facturas')
export class Factura {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  clienteId!: string;

  @ManyToOne(() => Cliente, (c) => c.facturas, { onDelete: 'CASCADE' })
  cliente?: Cliente;

  @Column({ type: 'varchar', length: 1, default: 'C' })
  tipo!: 'C';

  @Column({ type: 'int' })
  puntoDeVenta!: number;

  @Column({ type: 'int' })
  numero!: number;

  @Column({ type: 'date' })
  fecha!: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: numeric })
  monto!: number;

  @Column({ nullable: true })
  concepto?: string;

  @CreateDateColumn()
  creadoEn!: Date;
}
