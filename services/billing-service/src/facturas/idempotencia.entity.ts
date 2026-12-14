import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * Claves Idempotency-Key ya usadas. Si un cliente HTTP reintenta "emitir factura" (timeout, red móvil),
 * se devuelve la misma factura en vez de emitir una segunda: en facturación, un duplicado es un problema fiscal.
 */
@Entity('idempotencia')
export class ClaveIdempotencia {
  @PrimaryColumn({ length: 100 })
  clave!: string;

  @Column()
  clienteId!: string;

  @Column()
  facturaId!: string;

  /** Hash del cuerpo: la misma clave con otro contenido es un error del cliente, no un reintento. */
  @Column({ length: 64 })
  huella!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  creadoEn!: Date;
}
