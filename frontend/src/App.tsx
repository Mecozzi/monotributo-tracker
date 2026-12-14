import { useCallback, useEffect, useState } from 'react'
import { api, type Alerta, type Cliente, type Situacion } from './api'
import { BarraUso } from './components/BarraUso'
import { DetalleCliente } from './components/DetalleCliente'
import { FormCliente } from './components/FormCliente'
import { ETIQUETA_NIVEL, pesos } from './formato'

type Fila = { cliente: Cliente; situacion: Situacion | null }

export default function App() {
  const [filas, setFilas] = useState<Fila[]>([])
  const [alertas, setAlertas] = useState<Alerta[]>([])
  const [seleccion, setSeleccion] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    try {
      const [s, a] = await Promise.all([api.situaciones(), api.alertas()])
      setFilas(s)
      setAlertas(a)
      setError(null)
    } catch {
      setError('No se pudo conectar con los servicios. ¿Están levantados billing-service y fiscal-service?')
    }
  }, [])

  useEffect(() => {
    cargar()
    const t = setInterval(cargar, 5000)
    return () => clearInterval(t)
  }, [cargar])

  const actual = filas.find((f) => f.cliente.id === seleccion)
  const nombre = (id: string) => filas.find((f) => f.cliente.id === id)?.cliente.nombre ?? '—'

  return (
    <div className="app">
      <header className="top">
        <h1>Monotributo Tracker</h1>
        <p className="muted">Seguimiento de topes de facturación y alertas de recategorización</p>
      </header>
      {error && <p className="error banner">{error}</p>}

      <main className="grid">
        <aside>
          <FormCliente onCreado={() => setTimeout(cargar, 600)} />
          <div className="card">
            <h2>Alertas recientes</h2>
            <ul className="alertas">
              {alertas.slice(0, 8).map((a) => (
                <li key={a.id}>
                  <span className={`nivel ${a.nivel}`}>{ETIQUETA_NIVEL[a.nivel]}</span>
                  <strong>{nombre(a.clienteId)}</strong>
                  <span>{a.mensaje}</span>
                </li>
              ))}
              {alertas.length === 0 && <li className="muted">Sin alertas</li>}
            </ul>
          </div>
        </aside>

        <section>
          <div className="card">
            <h2>Clientes</h2>
            <table className="clientes">
              <thead><tr><th>Cliente</th><th>Cat.</th><th>Facturado 12m</th><th>Uso del tope</th><th>Estado</th></tr></thead>
              <tbody>
                {filas.map(({ cliente, situacion }) => (
                  <tr key={cliente.id} onClick={() => setSeleccion(cliente.id)}
                    className={cliente.id === seleccion ? 'activa' : ''}>
                    <td>{cliente.nombre}</td>
                    <td>{cliente.categoria}</td>
                    <td>{situacion ? pesos(situacion.total12Meses) : '—'}</td>
                    <td>{situacion ? <BarraUso porcentaje={situacion.porcentajeUso} /> : '—'}</td>
                    <td>{situacion && <span className={`nivel ${situacion.nivel}`}>{ETIQUETA_NIVEL[situacion.nivel]}</span>}</td>
                  </tr>
                ))}
                {filas.length === 0 && <tr><td colSpan={5} className="muted">Registrá tu primer cliente</td></tr>}
              </tbody>
            </table>
          </div>
          {actual && <DetalleCliente cliente={actual.cliente} situacion={actual.situacion} onCambio={cargar} />}
        </section>
      </main>
    </div>
  )
}
