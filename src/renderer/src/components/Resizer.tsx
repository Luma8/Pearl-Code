import { useRef } from 'react'

/** Divisória arrastável; também responde às setas do teclado. */
export function Resizer({ axis, value, min, max, onChange, invert, unit }: {
  axis: 'x' | 'y'
  value: number
  min: number
  max: number
  onChange: (value: number) => void
  invert?: boolean
  /** Quanto o valor muda a cada pixel arrastado. */
  unit?: () => number
}) {
  const start = useRef({ at: 0, value: 0 })
  const apply = (next: number) => onChange(Math.round(Math.min(max, Math.max(min, next))))
  const sign = invert ? -1 : 1
  return (
    <div
      className={`resizer ${axis}`}
      role="separator"
      tabIndex={0}
      aria-label="Redimensionar"
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-valuenow={value}
      onPointerDown={(e) => {
        start.current = { at: axis === 'x' ? e.clientX : e.clientY, value }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        apply(start.current.value + sign * ((axis === 'x' ? e.clientX : e.clientY) - start.current.at) * (unit?.() ?? 1))
      }}
      onKeyDown={(e) => {
        if (e.key === (axis === 'x' ? 'ArrowRight' : 'ArrowDown')) apply(value + sign * 20)
        if (e.key === (axis === 'x' ? 'ArrowLeft' : 'ArrowUp')) apply(value - sign * 20)
      }}
    />
  )
}
