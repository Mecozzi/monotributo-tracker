import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BarraUso } from './components/BarraUso'
import { colorUso, ETIQUETA_NIVEL, pesos } from './formato'

describe('formato', () => {
  it('formatea pesos argentinos sin decimales', () => {
    expect(pesos(1500000).replace(/\s/g, ' ')).toMatch(/\$ ?1\.500\.000/)
  })

  it('elige el color según el uso del tope', () => {
    expect(colorUso(50)).toBe('var(--verde)')
    expect(colorUso(85)).toBe('var(--amarillo)')
    expect(colorUso(101)).toBe('var(--rojo)')
  })

  it('tiene etiqueta para cada nivel', () => {
    expect(ETIQUETA_NIVEL.RECATEGORIZAR).toBe('Recategorizar')
  })
})

describe('<BarraUso />', () => {
  it('muestra el porcentaje y no desborda el 100%', () => {
    render(<BarraUso porcentaje={130} />)
    const barra = screen.getByRole('progressbar')
    expect(barra.getAttribute('aria-valuenow')).toBe('130')
    expect(screen.getByText('130.0%')).toBeTruthy()
    const relleno = barra.firstElementChild as HTMLElement
    expect(relleno.style.width).toBe('100%')
  })
})
