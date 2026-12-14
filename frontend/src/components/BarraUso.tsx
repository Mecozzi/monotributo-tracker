import { colorUso } from '../formato'

export function BarraUso({ porcentaje }: { porcentaje: number }) {
  const ancho = Math.min(porcentaje, 100)
  return (
    <div className="barra" role="progressbar" aria-valuenow={porcentaje} aria-valuemin={0} aria-valuemax={100}
      aria-label={`${porcentaje}% del tope`}>
      <div className="barra-relleno" style={{ width: `${ancho}%`, background: colorUso(porcentaje) }} />
      <span className="barra-texto">{porcentaje.toFixed(1)}%</span>
    </div>
  )
}
