import { ConflictException, NotFoundException } from '@nestjs/common';
import { ClientesService } from './clientes.service';

describe('ClientesService (unit)', () => {
  const crearMocks = () => {
    const repo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn((x) => x),
      save: jest.fn(async (x) => ({ id: 'id-1', ...x })),
    };
    const eventos = {
      clienteRegistrado: jest.fn(),
      clienteRecategorizado: jest.fn(),
      facturaEmitida: jest.fn(),
    };
    const service = new ClientesService(repo as any, eventos as any);
    return { repo, eventos, service };
  };

  it('crea el cliente y publica el evento cliente.registrado', async () => {
    const { repo, eventos, service } = crearMocks();
    repo.findOne.mockResolvedValue(null);

    const cliente = await service.crear({ nombre: 'Ana', cuit: '27111111111', categoria: 'B' });

    expect(cliente.id).toBe('id-1');
    expect(cliente.actividad).toBe('servicios');
    expect(eventos.clienteRegistrado).toHaveBeenCalledWith(
      expect.objectContaining({ clienteId: 'id-1', cuit: '27111111111', categoria: 'B' }),
    );
  });

  it('rechaza un CUIT duplicado sin publicar eventos', async () => {
    const { repo, eventos, service } = crearMocks();
    repo.findOne.mockResolvedValue({ id: 'otro' });

    await expect(service.crear({ nombre: 'Ana', cuit: '27111111111', categoria: 'B' })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(eventos.clienteRegistrado).not.toHaveBeenCalled();
  });

  it('devuelve 404 si el cliente no existe', async () => {
    const { repo, service } = crearMocks();
    repo.findOne.mockResolvedValue(null);
    await expect(service.obtener('x')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('recategoriza y publica cliente.recategorizado', async () => {
    const { repo, eventos, service } = crearMocks();
    repo.findOne.mockResolvedValue({ id: 'id-1', categoria: 'B' });

    const cliente = await service.recategorizar('id-1', 'D');

    expect(cliente.categoria).toBe('D');
    expect(eventos.clienteRecategorizado).toHaveBeenCalledWith({ clienteId: 'id-1', categoria: 'D' });
  });
});
