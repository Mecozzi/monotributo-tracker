import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Transactional outbox: el evento se guarda en la MISMA transacción que el cambio de negocio.
 * Un proceso aparte (OutboxRelayService) lo publica en la cola. Así no existe el caso
 * "se guardó la factura pero no salió el evento" (o al revés), aunque Redis esté caído.
 */
@Entity('outbox')
@Index('idx_outbox_pendientes', ['creadoEn'], { where: '"publicadoEn" IS NULL' })
export class OutboxEvento {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  tipo!: string;

  @Column({ type: 'jsonb' })
  payload!: Record<string, unknown>;

  /** jobId determinístico: si el relay publica dos veces el mismo evento, la cola lo descarta. */
  @Column({ unique: true })
  jobId!: string;

  /** Contexto de traza W3C del request que originó el evento. */
  @Column({ type: 'jsonb', default: {} })
  traza!: Record<string, string>;

  @CreateDateColumn({ type: 'timestamptz' })
  creadoEn!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  publicadoEn!: Date | null;

  @Column({ default: 0 })
  intentos!: number;

  @Column({ type: 'text', nullable: true })
  ultimoError!: string | null;
}
