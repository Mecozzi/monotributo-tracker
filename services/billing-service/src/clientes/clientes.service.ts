import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PublicadorEventosService } from '../eventos/publicador-eventos.service';
import { Categoria, Cliente } from './cliente.entity';
import { CrearClienteDto } from './dto';

@Injectable()
export class ClientesService {
  constructor(
    @InjectRepository(Cliente) private readonly repo: Repository<Cliente>,
    private readonly eventos: PublicadorEventosService,
  ) {}

  async crear(dto: CrearClienteDto): Promise<Cliente> {
    const existente = await this.repo.findOne({ where: { cuit: dto.cuit } });
    if (existente) throw new ConflictException(`Ya existe un cliente con CUIT ${dto.cuit}`);

    const cliente = await this.repo.save(
      this.repo.create({ ...dto, actividad: dto.actividad ?? 'servicios' }),
    );
    await this.eventos.clienteRegistrado({
      clienteId: cliente.id,
      nombre: cliente.nombre,
      cuit: cliente.cuit,
      categoria: cliente.categoria,
      actividad: cliente.actividad,
    });
    return cliente;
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
    cliente.categoria = categoria;
    const guardado = await this.repo.save(cliente);
    await this.eventos.clienteRecategorizado({ clienteId: id, categoria });
    return guardado;
  }
}
