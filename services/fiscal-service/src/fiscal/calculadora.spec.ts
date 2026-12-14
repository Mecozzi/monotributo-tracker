import {
  categoriaCorrespondiente,
  categoriasHabilitadas,
  evaluarSituacion,
  mensajeAlerta,
  totalUltimos12Meses,
} from './calculadora';
import { cargarTopes } from './topes';

const topes = cargarTopes();
const ref = new Date('2026-11-30T12:00:00Z');

describe('calculadora fiscal', () => {
  describe('totalUltimos12Meses', () => {
    it('suma solo los movimientos dentro de la ventana de 12 meses', () => {
      const total = totalUltimos12Meses(
        [
          { fecha: '2025-11-30', monto: 999 }, // justo fuera (hace exactamente 1 año)
          { fecha: '2025-12-01', monto: 100 },
          { fecha: '2026-06-15', monto: 200.55 },
          { fecha: '2026-11-30', monto: 300 }, // el día de referencia cuenta
          { fecha: '2026-12-01', monto: 5000 }, // fecha futura no cuenta
        ],
        ref,
      );
      expect(total).toBe(600.55);
    });

    it('devuelve 0 sin movimientos', () => {
      expect(totalUltimos12Meses([], ref)).toBe(0);
    });
  });

  describe('categoriaCorrespondiente', () => {
    it('elige la menor categoría que cubre el total', () => {
      expect(categoriaCorrespondiente(topes.A, 'servicios', topes)).toBe('A');
      expect(categoriaCorrespondiente(topes.A + 1, 'servicios', topes)).toBe('B');
    });

    it('servicios no pueden pasar la categoría máxima habilitada', () => {
      expect(categoriasHabilitadas('servicios').at(-1)).toBe('H');
      expect(categoriaCorrespondiente(topes.H + 1, 'servicios', topes)).toBeNull();
      expect(categoriaCorrespondiente(topes.H + 1, 'bienes', topes)).toBe('I');
    });
  });

  describe('evaluarSituacion', () => {
    const evaluar = (total: number, categoriaActual: 'C' | 'H' = 'C') =>
      evaluarSituacion({
        categoriaActual,
        actividad: 'servicios',
        movimientos: [{ fecha: '2026-10-01', monto: total }],
        topes,
        referencia: ref,
      });

    it('OK cuando está holgado', () => {
      const s = evaluar(topes.C * 0.5);
      expect(s.nivel).toBe('OK');
      expect(s.porcentajeUso).toBe(50);
      expect(s.categoriaSugerida).toBe('B');
    });

    it('PROXIMO_A_TOPE desde el 85% del tope', () => {
      expect(evaluar(topes.C * 0.85).nivel).toBe('PROXIMO_A_TOPE');
      expect(evaluar(topes.C * 0.84).nivel).not.toBe('PROXIMO_A_TOPE');
    });

    it('RECATEGORIZAR cuando supera el tope, sugiriendo la categoría correcta', () => {
      const s = evaluar(topes.C + 1);
      expect(s.nivel).toBe('RECATEGORIZAR');
      expect(s.categoriaSugerida).toBe('D');
      expect(s.margenDisponible).toBe(-1);
    });

    it('EXCLUSION cuando supera la categoría máxima', () => {
      const s = evaluar(topes.H + 1, 'H');
      expect(s.nivel).toBe('EXCLUSION');
      expect(s.categoriaSugerida).toBeNull();
    });
  });

  it('arma mensajes legibles para cada nivel', () => {
    const s = evaluarSituacion({
      categoriaActual: 'C',
      actividad: 'servicios',
      movimientos: [{ fecha: '2026-10-01', monto: topes.C + 1000 }],
      topes,
      referencia: ref,
    });
    expect(mensajeAlerta('RECATEGORIZAR', 'C', s)).toContain('Debe recategorizarse a D');
  });
});
