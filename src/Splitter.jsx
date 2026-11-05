import { useRef } from 'react'
import { clampSideWidth } from './layout.js'

// Divisória entre o editor e o canvas: arrastar muda a largura do editor,
// setas ←/→ ajustam de 20 em 20 px e duplo clique volta ao tamanho padrão.
export default function Splitter({ sideRef, width, onChange, onReset }) {
  const drag = useRef(null)
  const total = () => sideRef.current?.parentElement.getBoundingClientRect().width ?? window.innerWidth
  const current = () => width ?? sideRef.current?.getBoundingClientRect().width ?? 0

  return (
    <div
      className="splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label="Redimensionar editor"
      aria-valuenow={width == null ? undefined : Math.round(width)}
      tabIndex={0}
      title="Arraste para redimensionar (duplo clique volta ao padrão)"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX, width: current() }
        document.body.classList.add('resizing')
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (d) onChange(clampSideWidth(d.width + e.clientX - d.x, total()))
      }}
      onPointerUp={() => {
        drag.current = null
        document.body.classList.remove('resizing')
      }}
      onPointerCancel={() => {
        drag.current = null
        document.body.classList.remove('resizing')
      }}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowLeft' ? -20 : e.key === 'ArrowRight' ? 20 : 0
        if (!step) return
        e.preventDefault()
        onChange(clampSideWidth(current() + step, total()))
      }}
    />
  )
}
