export type Categoria = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K'
export type Nivel = 'OK' | 'PROXIMO_A_TOPE' | 'RECATEGORIZAR' | 'EXCLUSION'

export interface Cliente {
  id: string
  nombre: string
  cuit: string
  categoria: Categoria
  actividad: 'servicios' | 'bienes'
}

export interface Situacion {
  clienteId: string
  total12Meses: number
  topeCategoriaActual: number
  porcentajeUso: number
  margenDisponible: number
  categoriaSugerida: Categoria | null
  nivel: Nivel
}

export interface Alerta {
  id: string
  clienteId: string
  nivel: Nivel
  mensaje: string
  creadaEn: string
}

export interface Factura {
  id: string
  numero: number
  puntoDeVenta: number
  fecha: string
  monto: number
  concepto?: string
}

const BILLING = import.meta.env.VITE_BILLING_URL ?? 'http://localhost:3001'
const FISCAL = import.meta.env.VITE_FISCAL_URL ?? 'http://localhost:3002'

async function http<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    const msg = Array.isArray(body.message) ? body.message.join('. ') : body.message
    throw new Error(msg ?? `Error ${res.status}`)
  }
  return res.json() as Promise<T>
}

export const api = {
  crearCliente: (data: Omit<Cliente, 'id'>) =>
    http<Cliente>(`${BILLING}/clientes`, { method: 'POST', body: JSON.stringify(data) }),
  emitirFactura: (clienteId: string, data: { puntoDeVenta: number; fecha: string; monto: number; concepto?: string }) =>
    http<Factura>(`${BILLING}/clientes/${clienteId}/facturas`, { method: 'POST', body: JSON.stringify(data) }),
  facturas: (clienteId: string) => http<Factura[]>(`${BILLING}/clientes/${clienteId}/facturas`),
  situaciones: () => http<{ cliente: Cliente; situacion: Situacion | null }[]>(`${FISCAL}/situacion`),
  alertas: () => http<Alerta[]>(`${FISCAL}/alertas`),
  resumen: (clienteId: string) =>
    http<{ resumen: string; fuente: 'ia' | 'reglas' }>(`${FISCAL}/situacion/${clienteId}/resumen`, { method: 'POST' }),
}
