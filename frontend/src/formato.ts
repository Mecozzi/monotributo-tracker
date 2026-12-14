import type { Nivel } from './api'

export const pesos = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n)

export const ETIQUETA_NIVEL: Record<Nivel, string> = {
  OK: 'En regla',
  PROXIMO_A_TOPE: 'Cerca del tope',
  RECATEGORIZAR: 'Recategorizar',
  EXCLUSION: 'Riesgo de exclusión',
}

/** Color de la barra según el porcentaje de uso del tope. */
export const colorUso = (porcentaje: number) =>
  porcentaje > 100 ? 'var(--rojo)' : porcentaje >= 85 ? 'var(--amarillo)' : 'var(--verde)'
