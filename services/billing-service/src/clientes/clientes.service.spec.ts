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
    const tx = { getRepository: () => repo };
    const ds = { transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
    const outbox = { registrar: jest.fn() };
    const service = new ClientesService(repo as any, ds as any, outbox as any);
    return { repo, ds, tx, outbox, service };
  };

  it('crea el cliente y registra cliente.registrado en el outbox, dentro de la misma transacción', async () => {
    const { repo, outbox, tx, service } = crearMocks();
    repo.findOne.mockResolvedValue(null);

    const cliente = await service.crear({ nombre: 'Ana', cuit: '27111111111', categoria: 'B' });

    expect(cliente.id).toBe('id-1');
    expect(cliente.actividad).toBe('servicios');
    expect(outbox.registrar).toHaveBeenCalledWith(
      tx,
      'cliente.registrado',
      expect.objectContaining({ clienteId: 'id-1', cuit: '27111111111', categoria: 'B' }),
      'cliente-id-1',
    );
  });

  it('rechaza un CUIT duplicado sin registrar eventos', async () => {
    const { repo, outbox, service } = crearMocks();
    repo.findOne.mockResolvedValue({ id: 'otro' });

    await expect(service.crear({ nombre: 'Ana', cuit: '27111111111', categoria: 'B' })).rejects.toBeInstanceOf(ConflictException);
    expect(outbox.registrar).not.toHaveBeenCalled();
  });

  it('si falla el registro del evento, falla todo (no queda un cliente sin su evento)', async () => {
    const { repo, outbox, service } = crearMocks();
    repo.findOne.mockResolvedValue(null);
    outbox.registrar.mockRejectedValue(new Error('db'));
    await expect(service.crear({ nombre: 'Ana', cuit: '27111111111', categoria: 'B' })).rejects.toThrow('db');
  });

  it('devuelve 404 si el cliente no existe', async () => {
    const { repo, service } = crearMocks();
    repo.findOne.mockResolvedValue(null);
    await expect(service.obtener('x')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('recategoriza y registra cliente.recategorizado', async () => {
    const { repo, outbox, service } = crearMocks();
    repo.findOne.mockResolvedValue({ id: 'id-1', categoria: 'B' });

    const cliente = await service.recategorizar('id-1', 'D');

    expect(cliente.categoria).toBe('D');
    expect(outbox.registrar).toHaveBeenCalledWith(expect.anything(), 'cliente.recategorizado', { clienteId: 'id-1', categoria: 'D' }, expect.stringMatching(/^recat-id-1-D-/));
  });
});
