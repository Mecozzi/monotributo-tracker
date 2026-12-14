import { useState } from 'react'
import { api, type Categoria } from '../api'

const CATEGORIAS: Categoria[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K']

export function FormCliente({ onCreado }: { onCreado: () => void }) {
  const [nombre, setNombre] = useState('')
  const [cuit, setCuit] = useState('')
  const [categoria, setCategoria] = useState<Categoria>('A')
  const [actividad, setActividad] = useState<'servicios' | 'bienes'>('servicios')
  const [error, setError] = useState<string | null>(null)

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    try {
      await api.crearCliente({ nombre, cuit: cuit.replace(/\D/g, ''), categoria, actividad })
      setNombre('')
      setCuit('')
      onCreado()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <form className="card form" onSubmit={enviar}>
      <h2>Nuevo cliente</h2>
      <input placeholder="Nombre y apellido" value={nombre} onChange={(e) => setNombre(e.target.value)} required />
      <input placeholder="CUIT (11 dígitos)" value={cuit} onChange={(e) => setCuit(e.target.value)} required />
      <div className="fila">
        <label>
          Categoría
          <select value={categoria} onChange={(e) => setCategoria(e.target.value as Categoria)}>
            {CATEGORIAS.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>
          Actividad
          <select value={actividad} onChange={(e) => setActividad(e.target.value as 'servicios' | 'bienes')}>
            <option value="servicios">Servicios</option>
            <option value="bienes">Venta de bienes</option>
          </select>
        </label>
      </div>
      <button type="submit">Registrar</button>
      {error && <p className="error">{error}</p>}
    </form>
  )
}
