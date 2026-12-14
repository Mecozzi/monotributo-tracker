/**
 * Topes anuales de ingresos brutos por categoría del Monotributo.
 *
 * IMPORTANTE: son VALORES DE EJEMPLO para el proyecto. ARCA actualiza los topes
 * periódicamente; antes de usar esto en serio hay que cargar la tabla vigente.
 * Se pueden reemplazar sin tocar código con la variable de entorno TOPES_JSON,
 * por ejemplo: TOPES_JSON='{"A":8000000,"B":12000000,...}'
 */
export type Categoria = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K';
export type Actividad = 'servicios' | 'bienes';

export const ORDEN_CATEGORIAS: Categoria[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'];

const TOPES_EJEMPLO: Record<Categoria, number> = {
  A: 8_000_000,
  B: 12_000_000,
  C: 17_000_000,
  D: 22_000_000,
  E: 26_000_000,
  F: 33_000_000,
  G: 40_000_000,
  H: 60_000_000,
  I: 67_000_000,
  J: 77_000_000,
  K: 94_000_000,
};

/** Última categoría habilitada para prestación de servicios (configurable). */
export const MAX_CATEGORIA_SERVICIOS: Categoria = (process.env.MAX_CATEGORIA_SERVICIOS as Categoria) ?? 'H';

export function cargarTopes(): Record<Categoria, number> {
  if (!process.env.TOPES_JSON) return TOPES_EJEMPLO;
  const custom = JSON.parse(process.env.TOPES_JSON) as Partial<Record<Categoria, number>>;
  return { ...TOPES_EJEMPLO, ...custom };
}
