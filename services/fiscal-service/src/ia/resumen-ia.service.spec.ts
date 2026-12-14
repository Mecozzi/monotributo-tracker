import { ResumenIAService } from './resumen-ia.service';

const cliente = { id: 'c1', nombre: 'Ana', cuit: '27111111111', categoria: 'C', actividad: 'servicios' } as any;
const situacion = {
  clienteId: 'c1',
  total12Meses: 15_000_000,
  topeCategoriaActual: 17_000_000,
  porcentajeUso: 88.24,
  margenDisponible: 2_000_000,
  categoriaSugerida: 'C',
  nivel: 'PROXIMO_A_TOPE',
} as any;

describe('ResumenIAService (unit)', () => {
  const OLD = process.env.ANTHROPIC_API_KEY;
  afterEach(() => {
    process.env.ANTHROPIC_API_KEY = OLD;
  });

  it('sin API key usa el resumen por reglas', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const r = await new ResumenIAService().generar(cliente, situacion, []);
    expect(r.fuente).toBe('reglas');
    expect(r.resumen).toContain('88.24%');
    expect(r.resumen).toContain('margen');
  });

  it('con API key usa el texto que devuelve el modelo', async () => {
    process.env.ANTHROPIC_API_KEY = 'test';
    const service = new ResumenIAService();
    const create = jest.fn().mockResolvedValue({ content: [{ type: 'text', text: 'Resumen generado por IA.' }] });
    (service as any).cliente = { messages: { create } };

    const r = await service.generar(cliente, situacion, []);

    expect(r).toEqual({ resumen: 'Resumen generado por IA.', fuente: 'ia' });
    const prompt = create.mock.calls[0][0];
    expect(prompt.system).toContain('No inventes datos');
    expect(JSON.parse(prompt.messages[0].content).situacion.nivel).toBe('PROXIMO_A_TOPE');
  });

  it('si la API falla, cae a reglas sin romper el endpoint', async () => {
    process.env.ANTHROPIC_API_KEY = 'test';
    const service = new ResumenIAService();
    (service as any).cliente = { messages: { create: jest.fn().mockRejectedValue(new Error('timeout')) } };

    const r = await service.generar(cliente, situacion, []);
    expect(r.fuente).toBe('reglas');
  });

  it('sin situación todavía, lo informa', async () => {
    const r = await new ResumenIAService().generar(cliente, null, []);
    expect(r.resumen).toContain('todavía no tiene facturación');
  });
});
