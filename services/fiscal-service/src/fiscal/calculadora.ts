import { Actividad, Categoria, MAX_CATEGORIA_SERVICIOS, ORDEN_CATEGORIAS } from './topes';

export type NivelAlerta = 'OK' | 'PROXIMO_A_TOPE' | 'RECATEGORIZAR' | 'EXCLUSION';

export interface Movimiento {
  fecha: string; // YYYY-MM-DD
  monto: number;
}

export interface Situacion {
  total12Meses: number;
  topeCategoriaActual: number;
  porcentajeUso: number; // 0..100+
  margenDisponible: number; // puede ser negativo
  categoriaSugerida: Categoria | null; // null => supera todas las categorías (exclusión)
  nivel: NivelAlerta;
}

/** Umbral a partir del cual avisamos que el cliente se acerca al tope. */
export const UMBRAL_AVISO = 0.85;

const redondear = (n: number) => Math.round(n * 100) / 100;

/** Suma la facturación de los últimos 12 meses (incluye el día de referencia, excluye fechas futuras). */
export function totalUltimos12Meses(movimientos: Movimiento[], referencia: Date): number {
  const fin = new Date(Date.UTC(referencia.getUTCFullYear(), referencia.getUTCMonth(), referencia.getUTCDate()));
  const inicio = new Date(fin);
  inicio.setUTCFullYear(inicio.getUTCFullYear() - 1);

  const total = movimientos
    .filter((m) => {
      const f = new Date(`${m.fecha}T00:00:00Z`);
      return f > inicio && f <= fin;
    })
    .reduce((acc, m) => acc + m.monto, 0);
  return redondear(total);
}

/** Categorías habilitadas según la actividad. */
export function categoriasHabilitadas(actividad: Actividad): Categoria[] {
  if (actividad === 'bienes') return ORDEN_CATEGORIAS;
  return ORDEN_CATEGORIAS.slice(0, ORDEN_CATEGORIAS.indexOf(MAX_CATEGORIA_SERVICIOS) + 1);
}

/** Menor categoría cuyo tope cubre el total. null si no entra en ninguna. */
export function categoriaCorrespondiente(
  total: number,
  actividad: Actividad,
  topes: Record<Categoria, number>,
): Categoria | null {
  return categoriasHabilitadas(actividad).find((c) => total <= topes[c]) ?? null;
}

export function evaluarSituacion(params: {
  categoriaActual: Categoria;
  actividad: Actividad;
  movimientos: Movimiento[];
  topes: Record<Categoria, number>;
  referencia?: Date;
}): Situacion {
  const { categoriaActual, actividad, movimientos, topes } = params;
  const total = totalUltimos12Meses(movimientos, params.referencia ?? new Date());
  const tope = topes[categoriaActual];
  const sugerida = categoriaCorrespondiente(total, actividad, topes);
  const uso = tope > 0 ? (total / tope) * 100 : 0;

  let nivel: NivelAlerta = 'OK';
  if (sugerida === null) nivel = 'EXCLUSION';
  else if (total > tope) nivel = 'RECATEGORIZAR';
  else if (total >= tope * UMBRAL_AVISO) nivel = 'PROXIMO_A_TOPE';

  return {
    total12Meses: total,
    topeCategoriaActual: tope,
    porcentajeUso: redondear(uso),
    margenDisponible: redondear(tope - total),
    categoriaSugerida: sugerida,
    nivel,
  };
}

export function mensajeAlerta(nivel: NivelAlerta, categoriaActual: Categoria, s: Situacion): string {
  const pesos = (n: number) => `$${n.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`;
  switch (nivel) {
    case 'PROXIMO_A_TOPE':
      return `Usó el ${s.porcentajeUso}% del tope de la categoría ${categoriaActual}. Margen disponible: ${pesos(s.margenDisponible)}.`;
    case 'RECATEGORIZAR':
      return `Superó el tope de la categoría ${categoriaActual} (${pesos(s.total12Meses)} en 12 meses). Debe recategorizarse a ${s.categoriaSugerida}.`;
    case 'EXCLUSION':
      return `Facturó ${pesos(s.total12Meses)} en 12 meses y supera la categoría máxima habilitada: riesgo de exclusión del régimen.`;
    default:
      return `Situación normal (${s.porcentajeUso}% del tope).`;
  }
}
