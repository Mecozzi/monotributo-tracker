import { alertasGeneradas } from '../observabilidad/metricas';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, MoreThanOrEqual, Repository } from 'typeorm';
import {
  ClienteRecategorizadoPayload,
  ClienteRegistradoPayload,
  FacturaEmitidaPayload,
} from '../eventos/eventos';
import { evaluarSituacion, mensajeAlerta } from './calculadora';
import { Alerta, ClienteFiscal, MovimientoFiscal, SituacionFiscal } from './entidades';
import { Categoria, cargarTopes } from './topes';

@Injectable()
export class FiscalService {
  private readonly logger = new Logger(FiscalService.name);
  private readonly topes = cargarTopes();

  constructor(
    @InjectRepository(ClienteFiscal) private readonly clientes: Repository<ClienteFiscal>,
    @InjectRepository(MovimientoFiscal) private readonly movimientos: Repository<MovimientoFiscal>,
    @InjectRepository(SituacionFiscal) private readonly situaciones: Repository<SituacionFiscal>,
    @InjectRepository(Alerta) private readonly alertas: Repository<Alerta>,
    @InjectDataSource() private readonly ds: DataSource,
  ) {}

  /**
   * Ejecuta en una transacción con lock por cliente. El worker procesa varios eventos en paralelo:
   * sin esto, dos facturas del mismo cliente podían recalcular a la vez (alertas duplicadas o un
   * total que no incluye la última factura). Clientes distintos siguen procesándose en paralelo.
   */
  private conLockDeCliente<T>(clienteId: string, fn: (tx: EntityManager) => Promise<T>): Promise<T> {
    return this.ds.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`fiscal:${clienteId}`]);
      return fn(tx);
    });
  }

  /** Reloj inyectable para poder testear con fechas fijas. */
  ahora: () => Date = () => new Date();

  async registrarCliente(p: ClienteRegistradoPayload) {
    return this.conLockDeCliente(p.clienteId, async (tx) => {
      await tx.getRepository(ClienteFiscal).save({
      id: p.clienteId,
      nombre: p.nombre,
      cuit: p.cuit,
      categoria: p.categoria as Categoria,
      actividad: p.actividad,
      });
      return this.recalcular(p.clienteId, tx);
    });
  }

  async recategorizar(p: ClienteRecategorizadoPayload) {
    return this.conLockDeCliente(p.clienteId, async (tx) => {
      await tx.getRepository(ClienteFiscal).update({ id: p.clienteId }, { categoria: p.categoria as Categoria });
      return this.recalcular(p.clienteId, tx);
    });
  }

  async registrarFactura(p: FacturaEmitidaPayload) {
    return this.conLockDeCliente(p.clienteId, async (tx) => {
      // ON CONFLICT DO NOTHING: si la cola reintenta el mismo evento, no se duplica el monto.
      await tx
        .getRepository(MovimientoFiscal)
        .createQueryBuilder()
        .insert()
        .values({ facturaId: p.facturaId, clienteId: p.clienteId, fecha: p.fecha, monto: p.monto })
        .orIgnore()
        .execute();
      return this.recalcular(p.clienteId, tx);
    });
  }

  /** Recalcula la situación del cliente y genera una alerta si cambió el nivel de riesgo. */
  async recalcular(clienteId: string, tx: EntityManager = this.ds.manager): Promise<SituacionFiscal> {
    const cliente = await tx.getRepository(ClienteFiscal).findOne({ where: { id: clienteId } });
    if (!cliente) throw new NotFoundException(`Cliente ${clienteId} todavía no registrado en fiscal-service`);

    // Solo hacen falta los últimos 12 meses (se trae un margen): no crece con la antigüedad del cliente.
    const desde = new Date(this.ahora());
    desde.setUTCMonth(desde.getUTCMonth() - 13);
    const movimientos = await tx
      .getRepository(MovimientoFiscal)
      .find({ where: { clienteId, fecha: MoreThanOrEqual(desde.toISOString().slice(0, 10)) } });
    const s = evaluarSituacion({
      categoriaActual: cliente.categoria,
      actividad: cliente.actividad,
      movimientos,
      topes: this.topes,
      referencia: this.ahora(),
    });

    const anterior = await tx.getRepository(SituacionFiscal).findOne({ where: { clienteId } });
    const situacion = await tx.getRepository(SituacionFiscal).save({ clienteId, ...s });

    if (s.nivel !== 'OK' && s.nivel !== anterior?.nivel) {
      const mensaje = mensajeAlerta(s.nivel, cliente.categoria, s);
      await tx.getRepository(Alerta).save({ clienteId, nivel: s.nivel, mensaje });
      alertasGeneradas.inc({ nivel: s.nivel });
      this.logger.warn(`[${s.nivel}] ${cliente.nombre}: ${mensaje}`);
    }
    return situacion;
  }

  async listarSituaciones() {
    const [clientes, situaciones] = await Promise.all([this.clientes.find(), this.situaciones.find()]);
    const porId = new Map(situaciones.map((s) => [s.clienteId, s]));
    return clientes
      .map((c) => ({ cliente: c, situacion: porId.get(c.id) ?? null }))
      .sort((a, b) => (b.situacion?.porcentajeUso ?? 0) - (a.situacion?.porcentajeUso ?? 0));
  }

  async obtenerSituacion(clienteId: string) {
    const cliente = await this.clientes.findOne({ where: { id: clienteId } });
    if (!cliente) throw new NotFoundException(`Cliente ${clienteId} no encontrado`);
    const situacion = await this.situaciones.findOne({ where: { clienteId } });
    const alertas = await this.alertas.find({ where: { clienteId }, order: { creadaEn: 'DESC' }, take: 10 });
    return { cliente, situacion, alertas };
  }

  listarAlertas(clienteId?: string) {
    return this.alertas.find({
      where: clienteId ? { clienteId } : {},
      order: { creadaEn: 'DESC' },
      take: 50,
    });
  }

  topesVigentes() {
    return this.topes;
  }
}
