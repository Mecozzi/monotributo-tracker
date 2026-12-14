import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { Factura } from '../facturas/factura.entity';

export const CATEGORIAS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'] as const;
export type Categoria = (typeof CATEGORIAS)[number];

@Entity('clientes')
export class Cliente {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  nombre!: string;

  @Column({ unique: true, length: 11 })
  cuit!: string;

  @Column({ type: 'varchar', length: 1 })
  categoria!: Categoria;

  @Column({ default: 'servicios' })
  actividad!: 'servicios' | 'bienes';

  @CreateDateColumn()
  creadoEn!: Date;

  @OneToMany(() => Factura, (f) => f.cliente)
  facturas?: Factura[];
}
