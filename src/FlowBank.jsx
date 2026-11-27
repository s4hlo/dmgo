import { useState } from 'react'
import { BankFrame } from './Bank.jsx'
import { GROUP_LABEL, schemaColor } from './layout.js'
import { LINE_H, labelLines } from './flowLayout.js'

// Inclinação das formas de lado torto (fração da altura).
const SKEW = 0.4
const HEX = 0.3
const FLAG = 0.3
const CYL = 8 // altura da elipse do cilindro (raio vertical)

// Contorno de cada forma, em coordenadas do nó (0, 0)–(w, h).
function Shape({ shape, w, h }) {
  const poly = (pts) => <polygon className="flow-shape" points={pts.map((p) => p.join(',')).join(' ')} />
  const s = h * SKEW
  switch (shape) {
    case 'round':
      return <rect className="flow-shape" width={w} height={h} rx={12} />
    case 'stadium':
      return <rect className="flow-shape" width={w} height={h} rx={h / 2} />
    case 'subroutine':
      return (
        <>
          <rect className="flow-shape" width={w} height={h} rx={2} />
          <line className="flow-line" x1={8} x2={8} y1={0} y2={h} />
          <line className="flow-line" x1={w - 8} x2={w - 8} y1={0} y2={h} />
        </>
      )
    case 'cylinder':
      return (
        <>
          <path
            className="flow-shape"
            d={`M0 ${CYL} A${w / 2} ${CYL} 0 0 1 ${w} ${CYL} V${h - CYL} A${w / 2} ${CYL} 0 0 1 0 ${h - CYL} Z`}
          />
          <path className="flow-line" d={`M0 ${CYL} A${w / 2} ${CYL} 0 0 0 ${w} ${CYL}`} />
        </>
      )
    case 'circle':
      return <circle className="flow-shape" cx={w / 2} cy={h / 2} r={w / 2} />
    case 'start':
      return <circle className="flow-solid" cx={w / 2} cy={h / 2} r={w / 2} />
    case 'end':
      return (
        <>
          <circle className="flow-shape" cx={w / 2} cy={h / 2} r={w / 2} />
          <circle className="flow-solid" cx={w / 2} cy={h / 2} r={w / 2 - 5} />
        </>
      )
    case 'fork':
      return <rect className="flow-solid" width={w} height={h} rx={2} />
    case 'double-circle':
      return (
        <>
          <circle className="flow-shape" cx={w / 2} cy={h / 2} r={w / 2} />
          <circle className="flow-line" cx={w / 2} cy={h / 2} r={w / 2 - 5} />
        </>
      )
    case 'diamond':
      return poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]])
    case 'hexagon': {
      const x = h * HEX
      return poly([[x, 0], [w - x, 0], [w, h / 2], [w - x, h], [x, h], [0, h / 2]])
    }
    case 'lean-right':
      return poly([[s, 0], [w, 0], [w - s, h], [0, h]])
    case 'lean-left':
      return poly([[0, 0], [w - s, 0], [w, h], [s, h]])
    case 'trapezoid':
      return poly([[s, 0], [w - s, 0], [w, h], [0, h]])
    case 'trapezoid-alt':
      return poly([[0, 0], [w, 0], [w - s, h], [s, h]])
    case 'flag':
      return poly([[0, 0], [w, 0], [w, h], [0, h], [h * FLAG, h / 2]])
    default:
      return <rect className="flow-shape" width={w} height={h} rx={4} />
  }
}

// Quanto o contorno entra para dentro no meio dos lados esquerdo/direito
// (formas inclinadas): a seta encosta na borda, não na caixa.
function sideInset(shape, h) {
  if (['lean-right', 'lean-left', 'trapezoid', 'trapezoid-alt'].includes(shape)) return (h * SKEW) / 2
  return 0
}

// Ponto de saída/entrada no lado `side` do nó e a direção para fora dele.
function port(l, side) {
  const inset = sideInset(l.node.shape, l.height)
  const cx = l.x + l.width / 2
  const cy = l.y + l.height / 2
  switch (side) {
    case 'top':
      return { x: cx, y: l.y, dx: 0, dy: -1 }
    case 'bottom':
      return { x: cx, y: l.y + l.height, dx: 0, dy: 1 }
    case 'left':
      return { x: l.x + (l.node.shape === 'flag' ? l.height * FLAG : inset), y: cy, dx: -1, dy: 0 }
    default:
      return { x: l.x + l.width - inset, y: cy, dx: 1, dy: 0 }
  }
}

// Lados usados por uma seta de `a` para `b`. Segue a direção do fluxo quando
// um nó está todo antes do outro nesse eixo; senão usa o outro eixo.
function sides(a, b, vertical) {
  const below = b.y >= a.y + a.height
  const above = b.y + b.height <= a.y
  const right = b.x >= a.x + a.width
  const left = b.x + b.width <= a.x
  const v = () => (below ? ['bottom', 'top'] : ['top', 'bottom'])
  const hz = () => (right ? ['right', 'left'] : ['left', 'right'])
  if (vertical) {
    if (below || above) return v()
    if (right || left) return hz()
  } else {
    if (right || left) return hz()
    if (below || above) return v()
  }
  return ['right', 'right'] // sobrepostos: sai e entra pela direita
}

const HEAD = 9 // comprimento da ponta de seta

const at = (p0, p1, p2, p3, t) => {
  const u = 1 - t
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3
}

// Caminho da seta entre os nós `a` e `b`: curva que sai perpendicular à borda
// de cada um. Retorna { d, mid, start, end } (start/end: ponta e direção para
// dentro do nó, para desenhar as pontas).
function edgeGeometry(a, b, vertical, startHead, endHead) {
  if (a === b) {
    // Laço pelo lado direito.
    const x = a.x + a.width - sideInset(a.node.shape, a.height)
    const y1 = a.y + a.height / 2 - 10
    const y2 = a.y + a.height / 2 + 10
    const out = 36
    const e = endHead ? HEAD : 0
    return {
      d: `M ${x} ${y1} C ${x + out} ${y1 - 24}, ${x + out + e} ${y2 + 24}, ${x + e} ${y2}`,
      mid: { x: x + out * 0.75, y: (y1 + y2) / 2 },
      start: { x, y: y1, dx: -1, dy: 0 },
      end: { x, y: y2, dx: -1, dy: 0 },
    }
  }
  const [sa, sb] = sides(a, b, vertical)
  const p = port(a, sa)
  const q = port(b, sb)
  // A linha para antes da ponta, para o traço não passar da seta.
  const pa = startHead ? HEAD - 1 : 0
  const pb = endHead ? HEAD - 1 : 0
  const x0 = p.x + p.dx * pa
  const y0 = p.y + p.dy * pa
  const x3 = q.x + q.dx * pb
  const y3 = q.y + q.dy * pb
  const dist = Math.hypot(x3 - x0, y3 - y0)
  const c = Math.max(20, dist / 2.5)
  const x1 = x0 + p.dx * c
  const y1 = y0 + p.dy * c
  const x2 = x3 + q.dx * c
  const y2 = y3 + q.dy * c
  return {
    d: `M ${x0} ${y0} C ${x1} ${y1}, ${x2} ${y2}, ${x3} ${y3}`,
    mid: { x: at(x0, x1, x2, x3, 0.5), y: at(y0, y1, y2, y3, 0.5) },
    // Direção "para dentro do nó" é o contrário da saída da porta.
    start: { x: p.x, y: p.y, dx: -p.dx, dy: -p.dy },
    end: { x: q.x, y: q.y, dx: -q.dx, dy: -q.dy },
  }
}

// Ponto onde a reta do centro do nó `l` em direção a `toward` cruza o
// contorno da forma (losango e círculo exatos; o resto pela caixa).
function clip(l, toward) {
  const cx = l.x + l.width / 2
  const cy = l.y + l.height / 2
  const dx = toward.x - cx
  const dy = toward.y - cy
  if (!dx && !dy) return { x: cx, y: cy }
  const hw = l.width / 2
  const hh = l.height / 2
  let t
  if (l.node.shape === 'diamond') t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh)
  else if (['circle', 'double-circle', 'start', 'end'].includes(l.node.shape)) t = hw / Math.hypot(dx, dy)
  else t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity)
  return { x: cx + dx * t, y: cy + dy * t }
}

const unit = (from, to) => {
  const len = Math.hypot(to.x - from.x, to.y - from.y) || 1
  return { dx: (to.x - from.x) / len, dy: (to.y - from.y) / len }
}

// Seta pela rota do dagre (`route.points`): pontas cortadas no contorno real
// das formas e curva suave pelos pontos do meio.
function routeGeometry(route, a, b, startHead, endHead) {
  const pts = route.points.map((p) => ({ ...p }))
  const n = pts.length
  pts[0] = clip(a, n > 2 ? pts[1] : { x: b.x + b.width / 2, y: b.y + b.height / 2 })
  pts[n - 1] = clip(b, n > 2 ? pts[n - 2] : { x: a.x + a.width / 2, y: a.y + a.height / 2 })
  const end = { ...pts[n - 1], ...unit(pts[n - 2], pts[n - 1]) }
  const start = { ...pts[0], ...unit(pts[1], pts[0]) }
  // A linha para antes da ponta, para o traço não passar da seta.
  const draw = pts.map((p) => ({ ...p }))
  if (endHead) {
    draw[n - 1].x -= end.dx * (HEAD - 1)
    draw[n - 1].y -= end.dy * (HEAD - 1)
  }
  if (startHead) {
    draw[0].x -= start.dx * (HEAD - 1)
    draw[0].y -= start.dy * (HEAD - 1)
  }
  let d = `M ${draw[0].x} ${draw[0].y}`
  for (let i = 1; i < n - 1; i++) {
    const p = draw[i]
    const q = draw[i + 1]
    const m = i === n - 2 ? q : { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }
    d += ` Q ${p.x} ${p.y}, ${m.x} ${m.y}`
  }
  if (n === 2) d += ` L ${draw[1].x} ${draw[1].y}`
  const mid = route.label ?? draw[Math.floor(n / 2)]
  return { d, mid, start, end }
}

// Ponta de seta em `p` (encostada na borda, apontando para dentro do nó).
function Head({ p, kind }) {
  if (!kind) return null
  const { x, y, dx, dy } = p
  const px = -dy
  const py = dx
  if (kind === 'circle') {
    return <circle className="flow-head-circle" cx={x - dx * 5} cy={y - dy * 5} r={4} />
  }
  if (kind === 'cross') {
    const cx = x - dx * 6
    const cy = y - dy * 6
    const r = 4
    return (
      <path
        className="flow-head-cross"
        d={`M ${cx - r} ${cy - r} L ${cx + r} ${cy + r} M ${cx - r} ${cy + r} L ${cx + r} ${cy - r}`}
      />
    )
  }
  const bx = x - dx * HEAD
  const by = y - dy * HEAD
  return (
    <path
      className="flow-head"
      d={`M ${x} ${y} L ${bx + px * 4.5} ${by + py * 4.5} L ${bx - px * 4.5} ${by - py * 4.5} Z`}
    />
  )
}

const LABEL_CHAR = 6.6
const LABEL_H = 18

// Um fluxograma no canvas: moldura, subgraphs, setas e nós. Mesmas props do
// Bank (ver Bank.jsx); `view` vem de flowBankLayout() mais o `offset`.
export default function FlowBank({
  view,
  framed,
  pinned,
  selected,
  focused,
  found,
  onPointerDown,
  onContextMenu,
}) {
  const { bank, layout, groups, routes, box, offset } = view
  const flow = bank.schema
  const [hover, setHover] = useState(null)
  const [hoverEdge, setHoverEdge] = useState(null)
  const vertical = flow.direction === 'TB' || flow.direction === 'BT'
  const groupIds = groups.map((g) => g.id)

  const edges = flow.edges.flatMap((e, i) => {
    const a = layout.get(e.from)
    const b = layout.get(e.to)
    if (!a || !b || e.line === 'invisible') return []
    const g = routes[i]
      ? routeGeometry(routes[i], a, b, e.startHead, e.endHead)
      : edgeGeometry(a, b, vertical, e.startHead, e.endHead)
    const active = hoverEdge === i || hover === e.from || hover === e.to
    return [{ ...e, ...g, id: i, active }]
  })
  const hovered = hoverEdge !== null ? flow.edges[hoverEdge] : null
  const linked = new Set(hovered ? [hovered.from, hovered.to] : [])
  const ordered = [...edges.filter((e) => !e.active), ...edges.filter((e) => e.active)]

  return (
    <g className="bank flow" transform={`translate(${offset.x} ${offset.y})`} onContextMenu={onContextMenu}>
      {framed && (
        <BankFrame
          bank={bank}
          box={box}
          selected={selected}
          pinned={pinned}
          empty={flow.nodes.length === 0 ? 'Sem nós' : null}
          onPointerDown={onPointerDown}
        />
      )}

      {groups.map((g) => (
        <g key={g.id} className="group" style={{ '--group': schemaColor(groupIds, g.id) }}>
          <rect
            className="group-box"
            x={g.x}
            y={g.y}
            width={g.width}
            height={g.height}
            rx={10}
            onPointerDown={(e) => onPointerDown(e, null)}
          />
          {/* Só a faixa do título move o subgraph; arrastar o corpo move o canvas. */}
          <rect
            className="group-head"
            x={g.x}
            y={g.y}
            width={g.width}
            height={GROUP_LABEL}
            onPointerDown={(e) => onPointerDown(e, { keys: g.members })}
          />
          <text x={g.x + 14} y={g.y + GROUP_LABEL / 2 + 9}>
            {g.label}
          </text>
        </g>
      ))}

      {ordered.map((e) => (
        <g
          key={e.id}
          className={`edge flow-edge ${e.line}${e.active ? ' active' : ''}`}
          onPointerEnter={() => setHoverEdge(e.id)}
          onPointerLeave={() => setHoverEdge(null)}
        >
          <path className="edge-hit" d={e.d} />
          <path className="flow-stroke" d={e.d} />
          <Head p={e.end} kind={e.endHead} />
          <Head p={e.start} kind={e.startHead} />
        </g>
      ))}

      {/* Rótulos depois de todas as linhas, para nenhuma linha passar por cima. */}
      {ordered.map(
        (e) =>
          e.label && (
            <g
              key={e.id}
              className={`edge flow-edge-label${e.active ? ' active' : ''}`}
              onPointerEnter={() => setHoverEdge(e.id)}
              onPointerLeave={() => setHoverEdge(null)}
            >
              {(() => {
                const lines = e.label.split('\n')
                const w = Math.round(Math.max(...lines.map((l) => l.length)) * LABEL_CHAR + 12)
                const h = LABEL_H + (lines.length - 1) * 13
                return (
                  <g transform={`translate(${e.mid.x - w / 2} ${e.mid.y - h / 2})`}>
                    <rect width={w} height={h} rx={4} />
                    {lines.map((l, j) => (
                      <text key={j} x={w / 2} y={12.5 + j * 13} textAnchor="middle">
                        {l}
                      </text>
                    ))}
                  </g>
                )
              })()}
            </g>
          ),
      )}

      {[...layout.entries()].map(([id, l]) => {
        const lines = labelLines(l.node.label)
        // Cilindro: o texto desce um pouco para fugir da elipse do topo.
        const cy = l.height / 2 + (l.node.shape === 'cylinder' ? CYL / 2 : 0)
        const top = cy - ((lines.length - 1) * LINE_H) / 2
        return (
          <g
            key={id}
            className={`flow-node${hover === id || linked.has(id) ? ' active' : ''}${focused === id ? ' focused' : ''}${found === id ? ' found' : ''}`}
            transform={`translate(${l.x} ${l.y})`}
            onPointerDown={(e) => onPointerDown(e, { keys: [id], table: id })}
            onPointerEnter={() => setHover(id)}
            onPointerLeave={() => setHover(null)}
          >
            <Shape shape={l.node.shape} w={l.width} h={l.height} />
            {lines.map((line, j) => (
              <text key={j} x={l.width / 2} y={top + j * LINE_H + 4.5} textAnchor="middle">
                {line}
              </text>
            ))}
          </g>
        )
      })}
    </g>
  )
}
