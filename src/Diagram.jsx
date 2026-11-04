import { useEffect, useMemo, useRef, useState } from 'react'

const HEADER = 34
const ROW = 26
const CHAR = 7.8 // largura aproximada de um caractere em 13px monospace
const GAP_X = 120
const GAP_Y = 48
const STUB = 30 // trecho reto da linha junto à tabela, onde ficam os símbolos

const key = (name) => name.toLowerCase()

function tableSize(table) {
  const longest = Math.max(
    table.name.length + 2,
    ...table.columns.map((c) => c.name.length + c.type.length + 4),
  )
  return {
    width: Math.max(180, Math.round(longest * CHAR + 44)),
    height: HEADER + Math.max(1, table.columns.length) * ROW + 4,
  }
}

// Layout em camadas: tabelas referenciadas ficam à esquerda e quem aponta para
// elas vai para a direita. Dentro de cada camada, a ordem segue a altura média
// das tabelas "pai", o que reduz cruzamentos.
function autoLayout(tables, refs) {
  const parents = new Map(tables.map((t) => [key(t.name), new Set()]))
  for (const r of refs) {
    const from = key(r.from.table)
    const to = key(r.to.table)
    if (from !== to) parents.get(from)?.add(to)
  }

  const depth = new Map()
  const visiting = new Set()
  const visit = (k) => {
    if (depth.has(k)) return depth.get(k)
    if (visiting.has(k)) return 0 // ciclo: corta aqui
    visiting.add(k)
    let d = 0
    for (const p of parents.get(k) ?? []) d = Math.max(d, visit(p) + 1)
    visiting.delete(k)
    depth.set(k, d)
    return d
  }

  const layers = []
  for (const t of tables) (layers[visit(key(t.name))] ??= []).push(t)

  const out = {}
  let x = 40
  for (const layer of layers.filter(Boolean)) {
    const center = (t) => {
      const ys = [...parents.get(key(t.name))]
        .map((p) => out[p])
        .filter(Boolean)
        .map((p) => p.y + p.height / 2)
      return ys.length ? ys.reduce((a, b) => a + b) / ys.length : 0
    }
    const ordered = layer
      .map((t, i) => ({ t, i, c: center(t) }))
      .sort((a, b) => a.c - b.c || a.i - b.i)

    let y = 40
    let width = 0
    for (const { t } of ordered) {
      const size = tableSize(t)
      out[key(t.name)] = { x, y, height: size.height }
      y += size.height + GAP_Y
      width = Math.max(width, size.width)
    }
    x += width + GAP_X
  }
  return out
}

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

// Sai reto da tabela (para os símbolos ficarem alinhados) e faz a curva no meio.
function edgePath(a, b) {
  const ax = a.x + a.dir * STUB
  const bx = b.x + b.dir * STUB
  const c = Math.max(30, Math.abs(bx - ax) / 2)
  return `M ${a.x} ${a.y} H ${ax} C ${ax + a.dir * c} ${a.y}, ${bx + b.dir * c} ${b.y}, ${bx} ${b.y} H ${b.x}`
}

export default function Diagram({ schema, positions, onMove }) {
  const svgRef = useRef(null)
  const drag = useRef(null)
  const [view, setView] = useState({ x: 0, y: 0, k: 1 })
  const [hover, setHover] = useState(null)

  const layout = useMemo(() => {
    const auto = autoLayout(schema.tables, schema.refs)
    const map = new Map()
    for (const t of schema.tables) {
      const k = key(t.name)
      map.set(k, { table: t, ...(positions[k] ?? auto[k]), ...tableSize(t) })
    }
    return map
  }, [schema, positions])

  // Zoom com a roda do mouse, centrado no cursor (listener não-passivo).
  useEffect(() => {
    const svg = svgRef.current
    const onWheel = (e) => {
      e.preventDefault()
      const rect = svg.getBoundingClientRect()
      const px = e.clientX - rect.left
      const py = e.clientY - rect.top
      setView((v) => {
        const k = Math.min(3, Math.max(0.2, v.k * Math.exp(-e.deltaY * 0.0015)))
        return { k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k }
      })
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [])

  const onPointerDown = (e, tableKey) => {
    if (e.button !== 0) return
    e.stopPropagation()
    svgRef.current.setPointerCapture(e.pointerId)
    const l = tableKey && layout.get(tableKey)
    drag.current = {
      tableKey,
      sx: e.clientX,
      sy: e.clientY,
      ox: l ? l.x : view.x,
      oy: l ? l.y : view.y,
    }
  }

  const onPointerMove = (e) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.sx
    const dy = e.clientY - d.sy
    if (d.tableKey) onMove(d.tableKey, { x: d.ox + dx / view.k, y: d.oy + dy / view.k })
    else setView((v) => ({ ...v, x: d.ox + dx, y: d.oy + dy }))
  }

  const onPointerUp = () => {
    drag.current = null
  }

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
      hover && (hover === key(r.from.table) || hover === key(r.to.table))
    const fromCol = from.table.columns[fi]
    const singlePk = fromCol.pk && from.table.columns.filter((c) => c.pk).length === 1
    return [
      {
        id: i,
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

  return (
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
        {edges.map(({ id, a, b, active, many, optional }) => (
          <g key={id} className={`edge${active ? ' active' : ''}`}>
            <path d={edgePath(a, b)} />
            <EndMarker p={a} many={many} optional />
            <EndMarker p={b} many={false} optional={optional} />
          </g>
        ))}

        {[...layout.entries()].map(([k, { table, x, y, width, height }]) => (
          <g
            key={k}
            className={`table${hover === k ? ' active' : ''}`}
            transform={`translate(${x} ${y})`}
            onPointerDown={(e) => onPointerDown(e, k)}
            onPointerEnter={() => setHover(k)}
            onPointerLeave={() => setHover(null)}
          >
            <rect className="table-body" width={width} height={height} rx={6} />
            <path
              className="table-header"
              d={`M0 6 a6 6 0 0 1 6 -6 h${width - 12} a6 6 0 0 1 6 6 v${HEADER - 6} h${-width} z`}
            />
            <text className="table-name" x={12} y={HEADER / 2 + 5}>
              {table.name}
            </text>
            {table.columns.map((c, i) => (
              <g key={c.name} transform={`translate(0 ${HEADER + i * ROW})`}>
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
                <text className="col-type" x={width - 12} y={ROW / 2 + 4} textAnchor="end">
                  {c.type}
                </text>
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
  )
}
