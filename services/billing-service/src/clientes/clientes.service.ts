import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { EVENTO_CLIENTE_RECATEGORIZADO, EVENTO_CLIENTE_REGISTRADO } from '../eventos/eventos';
import { OutboxService } from '../outbox/outbox.service';
import { Categoria, Cliente } from './cliente.entity';
import { CrearClienteDto } from './dto';

@Injectable()
export class ClientesService {
  constructor(
    @InjectRepository(Cliente) private readonly repo: Repository<Cliente>,
    @InjectDataSource() private readonly ds: DataSource,
    private readonly outbox: OutboxService,
  ) {}

  async crear(dto: CrearClienteDto): Promise<Cliente> {
    const existente = await this.repo.findOne({ where: { cuit: dto.cuit } });
    if (existente) throw new ConflictException(`Ya existe un cliente con CUIT ${dto.cuit}`);

    // Alta + evento en la misma transacción (outbox): o pasan las dos cosas o ninguna.
    return this.ds.transaction(async (tx) => {
      const repo = tx.getRepository(Cliente);
      const cliente = await repo.save(repo.create({ ...dto, actividad: dto.actividad ?? 'servicios' }));
      await this.outbox.registrar(
        tx,
        EVENTO_CLIENTE_REGISTRADO,
        { clienteId: cliente.id, nombre: cliente.nombre, cuit: cliente.cuit, categoria: cliente.categoria, actividad: cliente.actividad },
        `cliente-${cliente.id}`,
      );
      return cliente;
    });
  }

  listar(): Promise<Cliente[]> {
    return this.repo.find({ order: { nombre: 'ASC' } });
  }

  async obtener(id: string): Promise<Cliente> {
    const cliente = await this.repo.findOne({ where: { id } });
    if (!cliente) throw new NotFoundException(`Cliente ${id} no encontrado`);
    return cliente;
  }

  async recategorizar(id: string, categoria: Categoria): Promise<Cliente> {
    const cliente = await this.obtener(id);
    return this.ds.transaction(async (tx) => {
      cliente.categoria = categoria;
      const guardado = await tx.getRepository(Cliente).save(cliente);
      await this.outbox.registrar(tx, EVENTO_CLIENTE_RECATEGORIZADO, { clienteId: id, categoria }, `recat-${id}-${categoria}-${Date.now()}`);
      return guardado;
    });
  }
}
