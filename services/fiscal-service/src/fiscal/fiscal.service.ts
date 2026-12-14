import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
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
  ) {}

  /** Reloj inyectable para poder testear con fechas fijas. */
  ahora: () => Date = () => new Date();

  async registrarCliente(p: ClienteRegistradoPayload) {
    await this.clientes.save({
      id: p.clienteId,
      nombre: p.nombre,
      cuit: p.cuit,
      categoria: p.categoria as Categoria,
      actividad: p.actividad,
    });
    return this.recalcular(p.clienteId);
  }

  async recategorizar(p: ClienteRecategorizadoPayload) {
    await this.clientes.update({ id: p.clienteId }, { categoria: p.categoria as Categoria });
    return this.recalcular(p.clienteId);
  }

  async registrarFactura(p: FacturaEmitidaPayload) {
    // ON CONFLICT DO NOTHING: si la cola reintenta el mismo evento, no se duplica el monto.
    await this.movimientos
      .createQueryBuilder()
      .insert()
      .values({ facturaId: p.facturaId, clienteId: p.clienteId, fecha: p.fecha, monto: p.monto })
      .orIgnore()
      .execute();
    return this.recalcular(p.clienteId);
  }

  /** Recalcula la situación del cliente y genera una alerta si cambió el nivel de riesgo. */
  async recalcular(clienteId: string): Promise<SituacionFiscal> {
    const cliente = await this.clientes.findOne({ where: { id: clienteId } });
    if (!cliente) throw new NotFoundException(`Cliente ${clienteId} todavía no registrado en fiscal-service`);

    const movimientos = await this.movimientos.find({ where: { clienteId } });
    const s = evaluarSituacion({
      categoriaActual: cliente.categoria,
      actividad: cliente.actividad,
      movimientos,
      topes: this.topes,
      referencia: this.ahora(),
    });

    const anterior = await this.situaciones.findOne({ where: { clienteId } });
    const situacion = await this.situaciones.save({ clienteId, ...s });

    if (s.nivel !== 'OK' && s.nivel !== anterior?.nivel) {
      const mensaje = mensajeAlerta(s.nivel, cliente.categoria, s);
      await this.alertas.save({ clienteId, nivel: s.nivel, mensaje });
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
