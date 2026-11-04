import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CHAR,
  GROUP_LABEL,
  HEADER,
  NN_CHIP,
  NN_W,
  NOTE_GAP,
  NOTE_W,
  ROW,
  autoLayout,
  groupBoxes,
  key,
  schemaColor,
  schemaOf,
  tableSize,
} from './layout.js'

const STUB = 30 // trecho reto da linha junto à tabela, onde ficam os símbolos

// Símbolos da notação pé de galinha na ponta `p` (dir aponta para fora da tabela).
// many: pé de galinha; optional: bolinha (mínimo zero) em vez de tracinho (mínimo um).
function EndMarker({ p, many, optional }) {
  const { x, y, dir } = p
  const at = (d) => x + dir * d
  const bar = (d) => <line x1={at(d)} x2={at(d)} y1={y - 7} y2={y + 7} />
  if (many) {
    return (
      <g className="marker">
        <path d={`M ${x} ${y - 8} L ${at(16)} ${y} L ${x} ${y + 8}`} />
        {optional ? <circle cx={at(23)} cy={y} r={4.5} /> : bar(22)}
      </g>
    )
  }
  return (
    <g className="marker">
      {bar(8)}
      {optional ? <circle cx={at(18)} cy={y} r={4.5} /> : bar(14)}
    </g>
  )
}

// Balãozinho de comentário; o hover mostra o texto num tooltip.
function NoteIcon({ x, y, text, onShow, onHide }) {
  return (
    <g
      className="note"
      transform={`translate(${x} ${y})`}
      onPointerEnter={(e) => onShow(e, text)}
      onPointerLeave={onHide}
    >
      <rect className="note-hit" x={-4} y={-4} width={NOTE_W + 8} height={NOTE_W + 8} />
      <path d="M2 0h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H6.5L3.5 11.5V9H2a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2z" />
    </g>
  )
}

const CLEARANCE = 14 // folga ao desviar de uma tabela

const cubic = (p0, p1, p2, p3, t) => {
  const u = 1 - t
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3
}

const hits = (rects, x, y) => rects.some((r) => x > r.x1 && x < r.x2 && y > r.y1 && y < r.y2)

// Polilinha ortogonal com cantos arredondados.
function roundedPath(points, radius = 10) {
  let d = `M ${points[0][0]} ${points[0][1]}`
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i - 1]
    const [x, y] = points[i]
    const [nx, ny] = points[i + 1]
    const r = Math.min(radius, Math.hypot(x - px, y - py) / 2, Math.hypot(nx - x, ny - y) / 2)
    const inX = x - Math.sign(x - px) * r
    const inY = y - Math.sign(y - py) * r
    const outX = x + Math.sign(nx - x) * r
    const outY = y + Math.sign(ny - y) * r
    d += ` L ${inX} ${inY} Q ${x} ${y}, ${outX} ${outY}`
  }
  const [lx, ly] = points[points.length - 1]
  return `${d} L ${lx} ${ly}`
}

// Sai reto da tabela (para os símbolos ficarem alinhados) e faz a curva no meio.
// Se a curva atravessar alguma tabela, desvia por cima ou por baixo dela.
function edgePath(a, b, obstacles) {
  const ax = a.x + a.dir * STUB
  const bx = b.x + b.dir * STUB
  const c = Math.max(30, Math.abs(bx - ax) / 2)
  const c1 = ax + a.dir * c
  const c2 = bx + b.dir * c

  let blocked = false
  for (let i = 1; i < 32 && !blocked; i++) {
    const t = i / 32
    blocked = hits(obstacles, cubic(ax, c1, c2, bx, t), cubic(a.y, a.y, b.y, b.y, t))
  }
  if (!blocked) {
    return `M ${a.x} ${a.y} H ${ax} C ${c1} ${a.y}, ${c2} ${b.y}, ${bx} ${b.y} H ${b.x}`
  }

  // Desvio: corredor horizontal acima ou abaixo das tabelas no caminho.
  const left = Math.min(ax, bx)
  const right = Math.max(ax, bx)
  const inSpan = obstacles.filter((r) => r.x2 > left && r.x1 < right)
  const corridor = (dir) => {
    let y = dir < 0 ? Math.min(a.y, b.y) : Math.max(a.y, b.y)
    for (;;) {
      const blocking = inSpan.filter((r) => y > r.y1 && y < r.y2)
      if (!blocking.length) return y
      y = dir < 0
        ? Math.min(...blocking.map((r) => r.y1)) - 1
        : Math.max(...blocking.map((r) => r.y2)) + 1
    }
  }
  const up = corridor(-1)
  const down = corridor(1)
  const cost = (y) => Math.abs(a.y - y) + Math.abs(b.y - y)
  const y = cost(up) <= cost(down) ? up : down

  return roundedPath([
    [a.x, a.y],
    [ax, a.y],
    [ax, y],
    [bx, y],
    [bx, b.y],
    [b.x, b.y],
  ])
}

const MIN_ZOOM = 0.2
const MAX_ZOOM = 3
const FIT_PAD = 40
const clampZoom = (k) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k))

// Multiplica o zoom por `factor` mantendo fixo o ponto (px, py) da tela.
const zoomAt = (factor, px, py) => (v) => {
  const k = clampZoom(v.k * factor)
  return { k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k }
}

export default function Diagram({ schema, schemas, grouped, schemaColors, positions, onMove }) {
  const svgRef = useRef(null)
  const wrapRef = useRef(null)
  const drag = useRef(null)
  const [tip, setTip] = useState(null)
  const [view, setView] = useState({ x: 0, y: 0, k: 1 })
  const [hover, setHover] = useState(null)
  const [hoverEdge, setHoverEdge] = useState(null)

  const layout = useMemo(() => {
    const auto = autoLayout(schema.tables, schema.refs, grouped)
    const map = new Map()
    for (const t of schema.tables) {
      const k = key(t.name)
      map.set(k, { table: t, ...(positions[k] ?? auto[k]), ...tableSize(t) })
    }
    return map
  }, [schema, grouped, positions])

  const groups = useMemo(() => groupBoxes(layout, grouped), [layout, grouped])

  // Zoom com a roda do mouse, centrado no cursor (listener não-passivo).
  useEffect(() => {
    const svg = svgRef.current
    const onWheel = (e) => {
      e.preventDefault()
      setTip(null)
      const rect = svg.getBoundingClientRect()
      setView(zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top))
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [])

  // Zoom pelos botões: centrado no meio do canvas.
  const zoomCenter = (factor) => {
    const { width, height } = svgRef.current.getBoundingClientRect()
    setView(zoomAt(factor, width / 2, height / 2))
  }

  // Enquadra todas as tabelas (e caixas de grupo) no canvas, sem passar de 100%.
  const fit = () => {
    const items = [...layout.values(), ...groups]
    if (items.length === 0) return setView({ x: 0, y: 0, k: 1 })
    const x1 = Math.min(...items.map((l) => l.x))
    const y1 = Math.min(...items.map((l) => l.y))
    const x2 = Math.max(...items.map((l) => l.x + l.width))
    const y2 = Math.max(...items.map((l) => l.y + l.height))
    const { width, height } = svgRef.current.getBoundingClientRect()
    const k = clampZoom(Math.min(1, (width - FIT_PAD * 2) / (x2 - x1), (height - FIT_PAD * 2) / (y2 - y1)))
    setView({ k, x: (width - (x2 - x1) * k) / 2 - x1 * k, y: (height - (y2 - y1) * k) / 2 - y1 * k })
  }

  // `keys`: tabelas a mover (uma tabela ou todas de um grupo); null = mover o canvas.
  const onPointerDown = (e, keys) => {
    if (e.button !== 0) return
    e.stopPropagation()
    setTip(null)
    svgRef.current.setPointerCapture(e.pointerId)
    drag.current = {
      keys,
      sx: e.clientX,
      sy: e.clientY,
      origins: keys && Object.fromEntries(keys.map((k) => [k, layout.get(k)])),
      view,
    }
  }

  const onPointerMove = (e) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.sx
    const dy = e.clientY - d.sy
    if (d.keys) {
      onMove(
        Object.fromEntries(
          d.keys.map((k) => [k, { x: d.origins[k].x + dx / view.k, y: d.origins[k].y + dy / view.k }]),
        ),
      )
    } else {
      setView((v) => ({ ...v, x: d.view.x + dx, y: d.view.y + dy }))
    }
  }

  const onPointerUp = () => {
    drag.current = null
  }

  // Tooltip posicionado logo abaixo do balão, em coordenadas do container.
  const showTip = (e, text) => {
    if (drag.current) return
    const r = e.currentTarget.getBoundingClientRect()
    const w = wrapRef.current.getBoundingClientRect()
    setTip({ text, x: r.left + r.width / 2 - w.left, y: r.bottom - w.top + 4 })
  }
  const hideTip = () => setTip(null)

  const colorOf = (table) => {
    const s = schemaOf(table)
    return s !== null && (schemaColors || grouped.has(s)) ? schemaColor(schemas, s) : undefined
  }

  const rects = [...layout.entries()].map(([k, l]) => ({
    k,
    x1: l.x - CLEARANCE,
    y1: l.y - CLEARANCE,
    x2: l.x + l.width + CLEARANCE,
    y2: l.y + l.height + CLEARANCE,
  }))

  const edges = schema.refs.flatMap((r, i) => {
    const from = layout.get(key(r.from.table))
    const to = layout.get(key(r.to.table))
    if (!from || !to) return []
    const fi = from.table.columns.findIndex((c) => c.name === r.from.column)
    const ti = to.table.columns.findIndex((c) => c.name === r.to.column)
    const fy = from.y + HEADER + fi * ROW + ROW / 2
    const ty = to.y + HEADER + ti * ROW + ROW / 2

    let a, b
    if (from === to) {
      // Auto-relacionamento: laço pelo lado direito.
      a = { x: from.x + from.width, y: fy, dir: 1 }
      b = { x: to.x + to.width, y: ty, dir: 1 }
    } else if (to.x > from.x + from.width) {
      a = { x: from.x + from.width, y: fy, dir: 1 }
      b = { x: to.x, y: ty, dir: -1 }
    } else if (to.x + to.width < from.x) {
      a = { x: from.x, y: fy, dir: -1 }
      b = { x: to.x + to.width, y: ty, dir: 1 }
    } else {
      // Sobrepostas na horizontal: sai e entra pelo mesmo lado.
      a = { x: from.x + from.width, y: fy, dir: 1 }
      b = { x: to.x + to.width, y: ty, dir: 1 }
    }
    const active =
      hoverEdge === i || (hover && (hover === key(r.from.table) || hover === key(r.to.table)))
    const fromCol = from.table.columns[fi]
    const singlePk = fromCol.pk && from.table.columns.filter((c) => c.pk).length === 1
    return [
      {
        id: i,
        d: edgePath(
          a,
          b,
          rects.filter((o) => o.k !== key(r.from.table) && o.k !== key(r.to.table)),
        ),
        a,
        b,
        active,
        // FK única (UNIQUE ou PK simples) vira 1:1; senão é N:1.
        many: !(fromCol.unique || singlePk),
        // FK que aceita NULL: o lado referenciado é "zero ou um".
        optional: !(fromCol.notNull || fromCol.pk),
      },
    ]
  })

  // Conexão sob o mouse: destaca as duas colunas ligadas por ela.
  const hovered = hoverEdge !== null ? schema.refs[hoverEdge] : null
  const linked = new Set(
    hovered ? [`${key(hovered.from.table)}.${hovered.from.column}`, `${key(hovered.to.table)}.${hovered.to.column}`] : [],
  )
  const linkedTables = new Set(hovered ? [key(hovered.from.table), key(hovered.to.table)] : [])

  // A conexão destacada é desenhada por último, por cima das outras.
  const ordered = [...edges.filter((e) => !e.active), ...edges.filter((e) => e.active)]

  return (
    <div className="diagram-wrap" ref={wrapRef}>
      <svg
        ref={svgRef}
        className="diagram"
        onPointerDown={(e) => onPointerDown(e, null)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <defs>
          <pattern
            id="grid"
            width={24 * view.k}
            height={24 * view.k}
            x={view.x}
            y={view.y}
            patternUnits="userSpaceOnUse"
          >
            <circle cx={1} cy={1} r={1} className="grid-dot" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#grid)" />

        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {groups.map((g) => (
            <g
              key={g.schema}
              className="group"
              style={{ '--group': schemaColor(schemas, g.schema) }}
              onPointerDown={(e) => onPointerDown(e, g.members)}
            >
              <rect x={g.x} y={g.y} width={g.width} height={g.height} rx={10} />
              <text x={g.x + 14} y={g.y + GROUP_LABEL / 2 + 9}>
                {g.schema}
              </text>
            </g>
          ))}

          {ordered.map(({ id, d, a, b, active, many, optional }) => (
            <g
              key={id}
              className={`edge${active ? ' active' : ''}`}
              onPointerEnter={() => setHoverEdge(id)}
              onPointerLeave={() => setHoverEdge(null)}
            >
              <path className="edge-hit" d={d} />
              <path d={d} />
              <EndMarker p={a} many={many} optional />
              <EndMarker p={b} many={false} optional={optional} />
            </g>
          ))}

          {[...layout.entries()].map(([k, { table, x, y, width, height }]) => (
            <g
              key={k}
              className={`table${hover === k || linkedTables.has(k) ? ' active' : ''}`}
              transform={`translate(${x} ${y})`}
              onPointerDown={(e) => onPointerDown(e, [k])}
              onPointerEnter={() => setHover(k)}
              onPointerLeave={() => setHover(null)}
            >
              <rect className="table-body" width={width} height={height} rx={6} />
              <path
                className="table-header"
                style={{ fill: colorOf(table) }}
                d={`M0 6 a6 6 0 0 1 6 -6 h${width - 12} a6 6 0 0 1 6 6 v${HEADER - 6} h${-width} z`}
              />
              <text className="table-name" x={12} y={HEADER / 2 + 5}>
                {table.name}
              </text>
              {table.comment && (
                <NoteIcon
                  x={12 + table.name.length * CHAR + NOTE_GAP}
                  y={HEADER / 2 - 6}
                  text={table.comment}
                  onShow={showTip}
                  onHide={hideTip}
                />
              )}
              {table.columns.map((c, i) => (
                <g
                  key={c.name}
                  className={linked.has(`${k}.${c.name}`) ? 'linked' : undefined}
                  transform={`translate(0 ${HEADER + i * ROW})`}
                >
                  {linked.has(`${k}.${c.name}`) && (
                    <rect className="col-hl" x={1} width={width - 2} height={ROW} />
                  )}
                  {i > 0 && <line className="row-sep" x1={0} x2={width} y1={0} y2={0} />}
                  {c.pk && c.fk ? (
                    <>
                      <text className="badge pk" x={8} y={ROW / 2 - 1}>PK</text>
                      <text className="badge fk" x={8} y={ROW / 2 + 9}>FK</text>
                    </>
                  ) : (
                    (c.pk || c.fk) && (
                      <text className={c.pk ? 'badge pk' : 'badge fk'} x={8} y={ROW / 2 + 4}>
                        {c.pk ? 'PK' : 'FK'}
                      </text>
                    )
                  )}
                  <text
                    className={`col-name${c.pk ? ' pk' : ''}`}
                    x={32}
                    y={ROW / 2 + 4}
                  >
                    {c.name}
                  </text>
                  {c.comment && (
                    <NoteIcon
                      x={32 + c.name.length * CHAR + NOTE_GAP}
                      y={ROW / 2 - 6}
                      text={c.comment}
                      onShow={showTip}
                      onHide={hideTip}
                    />
                  )}
                  <text className="col-type" x={width - 12 - NN_W} y={ROW / 2 + 4} textAnchor="end">
                    {c.type}
                  </text>
                  {(c.notNull || c.pk) && (
                    <g className="nn-chip" transform={`translate(${width - 8 - NN_CHIP} ${ROW / 2 - 6})`}>
                      <rect width={NN_CHIP} height={12} rx={3} />
                      <text x={NN_CHIP / 2} y={9} textAnchor="middle">NN</text>
                    </g>
                  )}
                </g>
              ))}
            </g>
          ))}
        </g>

        {schema.tables.length === 0 && (
          <text className="empty" x="50%" y="50%" textAnchor="middle">
            Escreva um CREATE TABLE no editor
          </text>
        )}
      </svg>

      {tip && (
        <div className="note-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
          {tip.text}
        </div>
      )}

      <div className="zoom-bar" role="toolbar" aria-label="Navegação do diagrama">
        <button type="button" onClick={() => zoomCenter(1 / 1.2)} disabled={view.k <= MIN_ZOOM} title="Diminuir zoom">
          −
        </button>
        <button type="button" className="zoom-level" onClick={() => zoomCenter(1 / view.k)} title="Voltar para 100%">
          {Math.round(view.k * 100)}%
        </button>
        <button type="button" onClick={() => zoomCenter(1.2)} disabled={view.k >= MAX_ZOOM} title="Aumentar zoom">
          +
        </button>
        <span className="zoom-sep" />
        <button type="button" onClick={fit} title="Centralizar diagrama">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <path d="M1 5V1h4M9 1h4v4M13 9v4H9M5 13H1V9" />
          </svg>
        </button>
      </div>
    </div>
  )
}
