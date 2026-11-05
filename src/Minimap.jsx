import { useEffect, useRef, useState } from 'react'
import { fitBox, worldBox } from './layout.js'

const W = 180
const H = 120
const PAD = 6
const MIN_CANVAS = 480
const STORE = 'dmgo:minimapHidden'

function loadHidden() {
  try {
    return localStorage.getItem(STORE) === 'true'
  } catch {
    return false
  }
}

// Visão geral do canvas: molduras, tabelas e a área visível. Clicar ou
// arrastar chama onCenter(x, y) com o ponto do mundo sob o ponteiro.
// O hover mostra um botão para escondê-lo; escondido, fica só um botão para reabrir.
export default function Minimap({ views, view, size, onCenter }) {
  // Durante o arraste a escala fica congelada (a área visível muda a cada passo).
  const dragging = useRef(null)
  const [hidden, setHidden] = useState(loadHidden)
  useEffect(() => {
    try {
      localStorage.setItem(STORE, String(hidden))
    } catch {
      // Armazenamento indisponível: segue sem persistir.
    }
  }, [hidden])
  const world = worldBox(views)
  // Canvas estreito: o minimapa ficaria embaixo da barra de zoom.
  if (!world || size.width < MIN_CANVAS || !views.some((v) => v.layout.size > 0)) return null

  if (hidden) {
    return (
      <button
        type="button"
        className="minimap-show"
        onClick={() => setHidden(false)}
        aria-label="Mostrar minimapa"
        title="Mostrar minimapa"
      >
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <rect x="1.5" y="3" width="13" height="10" rx="1.5" />
          <rect x="4" y="5.5" width="5" height="4" rx="0.5" />
        </svg>
      </button>
    )
  }

  // Área visível do canvas em coordenadas do mundo.
  const vis = { x: -view.x / view.k, y: -view.y / view.k, width: size.width / view.k, height: size.height / view.k }
  const x1 = Math.min(world.x, vis.x)
  const y1 = Math.min(world.y, vis.y)
  const all = {
    x: x1,
    y: y1,
    width: Math.max(world.x + world.width, vis.x + vis.width) - x1,
    height: Math.max(world.y + world.height, vis.y + vis.height) - y1,
  }
  const t = fitBox(all, W, H, PAD)
  const rect = (b, className) => (
    <rect
      className={className}
      x={t.x + b.x * t.k}
      y={t.y + b.y * t.k}
      width={b.width * t.k}
      height={b.height * t.k}
    />
  )

  const center = (e, f) => {
    const r = e.currentTarget.getBoundingClientRect()
    onCenter((e.clientX - r.left - f.x) / f.k, (e.clientY - r.top - f.y) / f.k)
  }

  return (
    <div className="minimap">
      <svg
        width={W}
        height={H}
        role="img"
        aria-label="Minimapa"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          dragging.current = t
          center(e, t)
        }}
        onPointerMove={(e) => dragging.current && center(e, dragging.current)}
        onPointerUp={() => (dragging.current = null)}
        onPointerCancel={() => (dragging.current = null)}
      >
        {views.map((v) => (
          <g key={v.bank.id}>
            {views.length > 1 &&
              rect({ ...v.box, x: v.box.x + v.offset.x, y: v.box.y + v.offset.y }, 'minimap-bank')}
            {[...v.layout.entries()].map(([k, l]) => (
              <g key={k}>{rect({ ...l, x: l.x + v.offset.x, y: l.y + v.offset.y }, 'minimap-table')}</g>
            ))}
          </g>
        ))}
        {rect(vis, 'minimap-view')}
      </svg>
      <button
        type="button"
        className="minimap-hide"
        onClick={() => setHidden(true)}
        aria-label="Esconder minimapa"
        title="Esconder minimapa"
      >
        <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
          <path d="M3 3l6 6M9 3l-6 6" />
        </svg>
      </button>
    </div>
  )
}
