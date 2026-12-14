import { useEffect, useState } from 'react'
import { api, type Cliente, type Factura, type Situacion } from '../api'
import { ETIQUETA_NIVEL, pesos } from '../formato'
import { BarraUso } from './BarraUso'

interface Props {
  cliente: Cliente
  situacion: Situacion | null
  onCambio: () => void
}

const hoy = () => new Date().toISOString().slice(0, 10)

export function DetalleCliente({ cliente, situacion, onCambio }: Props) {
  const [facturas, setFacturas] = useState<Factura[]>([])
  const [monto, setMonto] = useState('')
  const [fecha, setFecha] = useState(hoy())
  const [resumen, setResumen] = useState<{ resumen: string; fuente: string } | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setResumen(null)
    api.facturas(cliente.id).then(setFacturas).catch(() => setFacturas([]))
  }, [cliente.id, situacion?.total12Meses])

  const emitir = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    try {
      await api.emitirFactura(cliente.id, { puntoDeVenta: 1, fecha, monto: Number(monto) })
      setMonto('')
      // El fiscal-service procesa el evento de forma asíncrona: refrescamos en un instante.
      setTimeout(onCambio, 600)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const pedirResumen = async () => {
    setCargando(true)
    try {
      setResumen(await api.resumen(cliente.id))
    } finally {
      setCargando(false)
    }
  }

  return (
    <section className="card detalle">
      <header>
        <h2>{cliente.nombre}</h2>
        <span className="muted">CUIT {cliente.cuit} · Categoría {cliente.categoria} · {cliente.actividad}</span>
      </header>

      {situacion && (
        <div className="metricas">
          <div><span className="muted">Facturado 12 meses</span><strong>{pesos(situacion.total12Meses)}</strong></div>
          <div><span className="muted">Tope categoría {cliente.categoria}</span><strong>{pesos(situacion.topeCategoriaActual)}</strong></div>
          <div><span className="muted">Margen</span><strong>{pesos(situacion.margenDisponible)}</strong></div>
          <div><span className="muted">Estado</span><strong className={`nivel ${situacion.nivel}`}>{ETIQUETA_NIVEL[situacion.nivel]}</strong></div>
        </div>
      )}
      {situacion && <BarraUso porcentaje={situacion.porcentajeUso} />}

      <div className="resumen">
        <button onClick={pedirResumen} disabled={cargando}>{cargando ? 'Generando…' : '✨ Resumen con IA'}</button>
        {resumen && <p>{resumen.resumen} <span className="muted">({resumen.fuente === 'ia' ? 'generado con IA' : 'generado por reglas'})</span></p>}
      </div>

      <form className="fila" onSubmit={emitir}>
        <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} required />
        <input type="number" min="1" step="0.01" placeholder="Monto ARS" value={monto} onChange={(e) => setMonto(e.target.value)} required />
        <button type="submit">Emitir factura C</button>
      </form>
      {error && <p className="error">{error}</p>}

      <table>
        <thead><tr><th>N°</th><th>Fecha</th><th>Monto</th></tr></thead>
        <tbody>
          {facturas.map((f) => (
            <tr key={f.id}>
              <td>{String(f.puntoDeVenta).padStart(4, '0')}-{String(f.numero).padStart(8, '0')}</td>
              <td>{f.fecha}</td>
              <td>{pesos(f.monto)}</td>
            </tr>
          ))}
          {facturas.length === 0 && <tr><td colSpan={3} className="muted">Sin facturas todavía</td></tr>}
        </tbody>
      </table>
    </section>
  )
}
