import { useState } from 'react'
import { bankName } from './banks.js'
import {
  BANK_LABEL,
  CHAR,
  GROUP_LABEL,
  HEADER,
  NN_CHIP,
  NOTE_GAP,
  NOTE_W,
  ROW,
  SCHEMA_CHIP_H,
  TOGGLE_W,
  baseName,
  chipsWidth,
  defaultLabel,
  key,
  schemaChipWidth,
  schemaColor,
  schemaOf,
} from './layout.js'

// Alfinete (16×16, só traço): cabeça, corpo e ponta.
export const PIN_PATH = 'M5.5 2h5M6.5 2v4L4.5 9h7L9.5 6V2M8 9v5'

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
// Retorna o caminho (`d`) e o ponto do meio (`mid`), onde fica o rótulo da ação.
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
    return {
      d: `M ${a.x} ${a.y} H ${ax} C ${c1} ${a.y}, ${c2} ${b.y}, ${bx} ${b.y} H ${b.x}`,
      mid: { x: cubic(ax, c1, c2, bx, 0.5), y: (a.y + b.y) / 2 },
    }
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

  return {
    d: roundedPath([
      [a.x, a.y],
      [ax, a.y],
      [ax, y],
      [bx, y],
      [bx, b.y],
      [b.x, b.y],
    ]),
    mid: { x: (ax + bx) / 2, y },
  }
}

// Rótulo curto das ações da FK ("del cascade · upd set null") e o texto completo
// do tooltip. Sem ação (NO ACTION implícito): null.
function actionLabel(r) {
  const parts = [
    r.onDelete && ['del', 'ON DELETE', r.onDelete],
    r.onUpdate && ['upd', 'ON UPDATE', r.onUpdate],
  ].filter(Boolean)
  if (!parts.length) return null
  return {
    short: parts.map(([s, , a]) => `${s} ${a.toLowerCase()}`).join(' · '),
    full: parts.map(([, l, a]) => `${l} ${a}`).join('\n'),
  }
}

const ACTION_CHAR = 6.1 // largura aproximada de um caractere em 10px monospace
const ACTION_H = 16

// Pílula com as ações da FK no meio da linha; o hover mostra o texto completo.
function ActionPill({ at, label, cascade, onShow, onHide }) {
  const w = Math.round(label.short.length * ACTION_CHAR + 12)
  return (
    <g
      className={`edge-action${cascade ? ' cascade' : ''}`}
      transform={`translate(${at.x - w / 2} ${at.y - ACTION_H / 2})`}
      onPointerEnter={(e) => onShow(e, label.full)}
      onPointerLeave={onHide}
    >
      <rect width={w} height={ACTION_H} rx={ACTION_H / 2} />
      <text x={w / 2} y={ACTION_H / 2 + 3.5} textAnchor="middle">
        {label.short}
      </text>
    </g>
  )
}

// Seta do botão de recolher: para baixo (aberta) ou para a direita (recolhida).
function CollapseToggle({ x, y, collapsed, onToggle }) {
  return (
    <g
      className="collapse-toggle"
      transform={`translate(${x} ${y})`}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.stopPropagation()
        onToggle()
      }}
    >
      <title>{collapsed ? 'Mostrar todas as colunas' : 'Mostrar só as chaves'}</title>
      <rect width={TOGGLE_W} height={TOGGLE_W} rx={4} />
      <path d={collapsed ? 'M7 5l4 4-4 4' : 'M5 7l4 4 4-4'} />
    </g>
  )
}


// Moldura de um banco no canvas: caixa, barra do topo com o nome (arrastar a
// barra move o banco) e o alfinete quando fixado. `empty`: texto no lugar do
// conteúdo, ou null. Usada pelos bancos SQL e pelos fluxogramas.
export function BankFrame({ bank, box, selected, pinned, empty, onPointerDown }) {
  return (
    <g className={`bank-frame${selected ? ' selected' : ''}${pinned ? ' pinned' : ''}`}>
      {/* Só a barra do topo move o banco; arrastar o corpo move o canvas. */}
      <rect
        className="bank-box"
        x={box.x}
        y={box.y}
        width={box.width}
        height={box.height}
        rx={14}
        onPointerDown={(e) => onPointerDown(e, null)}
      />
      <rect
        className="bank-head"
        x={box.x}
        y={box.y}
        width={box.width}
        height={BANK_LABEL}
        onPointerDown={(e) => onPointerDown(e, { bank: true })}
      />
      <line x1={box.x} x2={box.x + box.width} y1={box.y + BANK_LABEL} y2={box.y + BANK_LABEL} />
      {pinned && (
        <path className="bank-pin" transform={`translate(${box.x + 12} ${box.y + BANK_LABEL / 2 - 8})`} d={PIN_PATH}>
          <title>Banco fixado</title>
        </path>
      )}
      <text x={box.x + (pinned ? 32 : 16)} y={box.y + BANK_LABEL / 2 + 5}>
        {bankName(bank)}
      </text>
      {empty && (
        <text className="bank-empty" x={box.x + 16} y={box.y + BANK_LABEL + 32}>
          {empty}
        </text>
      )}
    </g>
  )
}

// Um banco no canvas: moldura com o nome, grupos de schema, conexões e tabelas.
// `view` vem de bankLayout() mais o `offset` do banco; tudo aqui dentro é
// desenhado em coordenadas relativas ao banco.
// `onPointerDown(e, target)`: target = { keys } move tabelas, { bank: true } move o banco.
// `framed`: desenha a moldura com o nome (só faz sentido com mais de um banco na tela).
// `pinned`: banco fixado; mostra o alfinete antes do nome.
// `focused`: tabela destacada pelo cursor do editor (chave) ou null.
// `found`: tabela atual da busca (chave) ou null.
// `onToggle(chave)`: recolhe/expande a tabela.
// `exporting`: desenho para SVG/PNG, sem o botão de recolher.
// `onContextMenu(e)`: botão direito em qualquer parte do banco.
// `onGroupContextMenu(e, schema)`: botão direito na caixa de um schema agrupado.
export default function Bank({
  view,
  framed,
  pinned,
  selected,
  focused,
  found,
  exporting,
  onPointerDown,
  onToggle,
  onContextMenu,
  onGroupContextMenu,
  onShowTip,
  onHideTip,
}) {
  const { bank, schemas, layout, groups, box, offset } = view
  const schema = bank.schema
  const [hover, setHover] = useState(null)
  const [hoverEdge, setHoverEdge] = useState(null)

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
    const { d, mid } = edgePath(
      a,
      b,
      rects.filter((o) => o.k !== key(r.from.table) && o.k !== key(r.to.table)),
    )
    return [
      {
        id: i,
        d,
        mid,
        action: actionLabel(r),
        cascade: r.onDelete === 'CASCADE',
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
    <g className="bank" transform={`translate(${offset.x} ${offset.y})`} onContextMenu={onContextMenu}>
      {framed && (
        <BankFrame
          bank={bank}
          box={box}
          selected={selected}
          pinned={pinned}
          empty={schema.tables.length === 0 ? 'Sem tabelas' : null}
          onPointerDown={onPointerDown}
        />
      )}

      {groups.map((g) => (
        <g
          key={g.schema}
          className="group"
          style={{ '--group': schemaColor(schemas, g.schema) }}
          onContextMenu={(e) => {
            e.stopPropagation()
            onGroupContextMenu(e, g.schema)
          }}
        >
          {/* Só a faixa do título move o schema; arrastar o corpo move o canvas. */}
          <rect
            className="group-box"
            x={g.x}
            y={g.y}
            width={g.width}
            height={g.height}
            rx={10}
            onPointerDown={(e) => onPointerDown(e, null)}
          />
          <rect
            className="group-head"
            x={g.x}
            y={g.y}
            width={g.width}
            height={GROUP_LABEL}
            onPointerDown={(e) => onPointerDown(e, { keys: g.members })}
          />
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

      {/* Rótulos depois de todas as linhas, para nenhuma linha passar por cima. */}
      {ordered.map(
        ({ id, mid, action, cascade, active }) =>
          action && (
            <g
              key={id}
              className={`edge${active ? ' active' : ''}`}
              onPointerEnter={() => setHoverEdge(id)}
              onPointerLeave={() => setHoverEdge(null)}
            >
              <ActionPill at={mid} label={action} cascade={cascade} onShow={onShowTip} onHide={onHideTip} />
            </g>
          ),
      )}

      {[...layout.entries()].map(([k, { table, x, y, width, height, hidden, collapsed }]) => (
        <g
          key={k}
          className={`table${table.view ? ' view' : ''}${hover === k || linkedTables.has(k) ? ' active' : ''}${focused === k ? ' focused' : ''}${found === k ? ' found' : ''}`}
          transform={`translate(${x} ${y})`}
          onPointerDown={(e) => onPointerDown(e, { keys: [k], table: k })}
          onPointerEnter={() => setHover(k)}
          onPointerLeave={() => setHover(null)}
        >
          <rect className="table-body" width={width} height={height} rx={6} />
          <path
            className="table-header"
            d={`M0 6 a6 6 0 0 1 6 -6 h${width - 12} a6 6 0 0 1 6 6 v${HEADER - 6} h${-width} z`}
          />
          <line className="head-sep" x1={0} x2={width} y1={HEADER} y2={HEADER} />
          <text className="table-name" x={12} y={HEADER / 2 + 5}>
            {baseName(table)}
          </text>
          {schemaOf(table) !== null && (
            <g
              className="schema-chip"
              style={{ '--chip': schemaColor(schemas, schemaOf(table)) }}
              transform={`translate(${width - 10 - (exporting ? 0 : TOGGLE_W + 4) - schemaChipWidth(schemaOf(table))} ${(HEADER - SCHEMA_CHIP_H) / 2})`}
            >
              <rect width={schemaChipWidth(schemaOf(table))} height={SCHEMA_CHIP_H} rx={SCHEMA_CHIP_H / 2} />
              <text x={schemaChipWidth(schemaOf(table)) / 2} y={SCHEMA_CHIP_H / 2 + 4} textAnchor="middle">
                {schemaOf(table)}
              </text>
            </g>
          )}
          {!exporting && (
            <CollapseToggle
              x={width - 8 - TOGGLE_W}
              y={(HEADER - TOGGLE_W) / 2}
              collapsed={collapsed}
              onToggle={() => onToggle(k)}
            />
          )}
          {table.comment && (
            <NoteIcon
              x={12 + baseName(table).length * CHAR + NOTE_GAP}
              y={HEADER / 2 - 6}
              text={table.comment}
              onShow={onShowTip}
              onHide={onHideTip}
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
                  onShow={onShowTip}
                  onHide={onHideTip}
                />
              )}
              <text className="col-type" x={width - 12 - chipsWidth(table)} y={ROW / 2 + 4} textAnchor="end">
                <tspan
                  className={c.enumValues ? 'enum' : undefined}
                  onPointerEnter={c.enumValues ? (e) => onShowTip(e, `Valores: ${c.enumValues.join(', ')}`) : undefined}
                  onPointerLeave={c.enumValues ? onHideTip : undefined}
                >
                  {c.type}
                </tspan>
                {c.default != null && <tspan className="col-default">{defaultLabel(c.default)}</tspan>}
              </text>
              {c.indexed && (
                <g className="ix-chip" transform={`translate(${width - 8 - NN_CHIP * 2 - 4} ${ROW / 2 - 6})`}>
                  <rect width={NN_CHIP} height={12} rx={3} />
                  <text x={NN_CHIP / 2} y={9} textAnchor="middle">IX</text>
                </g>
              )}
              {(c.notNull || c.pk) && (
                <g className="nn-chip" transform={`translate(${width - 8 - NN_CHIP} ${ROW / 2 - 6})`}>
                  <rect width={NN_CHIP} height={12} rx={3} />
                  <text x={NN_CHIP / 2} y={9} textAnchor="middle">NN</text>
                </g>
              )}
            </g>
          ))}
          {hidden > 0 && (
            <g
              className="more-cols"
              transform={`translate(0 ${HEADER + table.columns.length * ROW})`}
              onPointerDown={(e) => {
                if (e.button !== 0) return
                e.stopPropagation()
                onToggle(k)
              }}
            >
              <title>Mostrar todas as colunas</title>
              {table.columns.length > 0 && <line className="row-sep" x1={0} x2={width} y1={0} y2={0} />}
              <rect width={width} height={ROW} />
              <text x={32} y={ROW / 2 + 4}>
                +{hidden} {hidden === 1 ? 'coluna' : 'colunas'}
              </text>
            </g>
          )}
        </g>
      ))}
    </g>
  )
}
