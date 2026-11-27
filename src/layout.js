// Medidas e layout automático do diagrama.

export const HEADER = 34
export const ROW = 26
export const CHAR = 7.8 // largura aproximada de um caractere em 13px monospace
export const GAP_X = 120
export const GAP_Y = 48
export const MARGIN = 40

// Espaço interno da área de um grupo e altura do rótulo com o nome do schema.
export const GROUP_PAD = 20
export const GROUP_LABEL = 26

export const key = (name) => name.toLowerCase()

// "auth.users" → "auth"; tabela sem schema → null.
export function schemaOf(table) {
  const i = table.name.lastIndexOf('.')
  return i === -1 ? null : table.name.slice(0, i)
}

// "auth.users" → "users".
export function baseName(table) {
  return table.name.slice(table.name.lastIndexOf('.') + 1)
}

// Chip com o schema no lado direito do título da tabela.
export const SCHEMA_CHAR = 6.6 // largura aproximada de um caractere em 11px monospace
export const SCHEMA_CHIP_H = 18
export const schemaChipWidth = (schema) => Math.round(schema.length * SCHEMA_CHAR + 14)

// Ícone de balão (comentário) ao lado do nome da tabela ou da coluna.
export const NOTE_W = 12
export const NOTE_GAP = 6

// Chip "NN" (NOT NULL) e o espaço que ele reserva à direita da linha.
export const NN_CHIP = 20
export const NN_W = NN_CHIP + 10

// Coluna fixa à direita para os chips: NN sempre, IX só se a tabela tem índice.
export const chipsWidth = (table) =>
  table.columns.some((c) => c.indexed) ? NN_W + NN_CHIP + 4 : NN_W

// " = valor" desenhado depois do tipo; valores longos são cortados.
export const DEFAULT_MAX = 18
export const defaultLabel = (value) =>
  value == null ? '' : ` = ${value.length > DEFAULT_MAX ? value.slice(0, DEFAULT_MAX) + '…' : value}`

// Botão de recolher/expandir no canto direito do título.
export const TOGGLE_W = 18

// Tabela recolhida: só as colunas que importam para as ligações (PK, FK e as
// referenciadas por alguma FK). `hidden` conta as que ficaram de fora.
export function collapseTable(table, refs) {
  const k = key(table.name)
  const referenced = new Set(refs.filter((r) => key(r.to.table) === k).map((r) => r.to.column))
  const columns = table.columns.filter((c) => c.pk || c.fk || referenced.has(c.name))
  return { ...table, columns, hidden: table.columns.length - columns.length }
}

export function tableSize(table) {
  const chips = chipsWidth(table)
  const rows = table.columns.length + (table.hidden ? 1 : 0) // +1: linha "+N colunas"
  const longest = Math.max(
    baseName(table).length +
      2 +
      TOGGLE_W / CHAR +
      (table.comment ? (NOTE_W + NOTE_GAP) / CHAR : 0) +
      (schemaOf(table) !== null ? (schemaChipWidth(schemaOf(table)) + 12) / CHAR : 0) -
      chips / CHAR, // o título não usa a coluna dos chips

    ...table.columns.map(
      (c) =>
        c.name.length +
        c.type.length +
        defaultLabel(c.default).length +
        4 +
        (c.comment ? (NOTE_W + NOTE_GAP) / CHAR : 0),
    ),
  )
  return {
    // +chips: coluna fixa à direita para os marcadores NN/IX.
    width: Math.max(180, Math.round(longest * CHAR + 44 + chips)),
    height: HEADER + Math.max(1, rows) * ROW + 4,
  }
}

// Altura máxima de uma coluna de camada: passou disso, a camada continua numa
// sub-coluna ao lado em vez de virar uma torre.
export const MAX_COLUMN_H = 1400

// Layout em camadas de nós genéricos ({ id, width, height }) ligados por
// `links` ([de, para]). Quem é referenciado fica à esquerda e quem referencia
// vai para a direita. A ordem dentro de cada camada segue o baricentro dos
// vizinhos (algumas passadas de ida e volta), o que reduz cruzamentos.
// `gapX`: distância entre camadas; `maxH`: altura em que uma camada quebra em
// sub-colunas. Retorna { id: { x, y, height } } a partir de (0, 0).
function layered(nodes, links, gapX = GAP_X, maxH = MAX_COLUMN_H) {
  const parents = new Map(nodes.map((n) => [n.id, new Set()]))
  const children = new Map(nodes.map((n) => [n.id, new Set()]))
  for (const [from, to] of links) {
    if (from !== to && parents.has(to) && parents.has(from)) {
      parents.get(from).add(to)
      children.get(to).add(from)
    }
  }

  const depth = new Map()
  const visiting = new Set()
  const visit = (id) => {
    if (depth.has(id)) return depth.get(id)
    if (visiting.has(id)) return 0 // ciclo: corta aqui
    visiting.add(id)
    let d = 0
    for (const p of parents.get(id)) d = Math.max(d, visit(p) + 1)
    visiting.delete(id)
    depth.set(id, d)
    return d
  }
  for (const n of nodes) visit(n.id)

  // Nós que não apontam para ninguém vão para a camada logo antes do primeiro
  // nó que os usa, evitando linhas longas atravessando camadas.
  for (const [id, ps] of parents) {
    if (ps.size) continue
    const childDepths = [...children.get(id)].map((c) => depth.get(c))
    if (childDepths.length) depth.set(id, Math.min(...childDepths) - 1)
  }
  // Com ciclos, a regra acima pode dar camada negativa: desloca tudo para 0.
  const minDepth = Math.min(0, ...depth.values())

  const layers = []
  for (const n of nodes) (layers[depth.get(n.id) - minDepth] ??= []).push(n)
  const order = layers.filter(Boolean)

  // Baricentro pelos índices dos vizinhos (pais ou filhos) já ordenados.
  const index = new Map()
  const reindex = (layer) => layer.forEach((n, i) => index.set(n.id, i))
  const sortBy = (layer, neighbours) => {
    const c = (n) => {
      const is = [...neighbours.get(n.id)].filter((m) => index.has(m)).map((m) => index.get(m))
      return is.length ? is.reduce((a, b) => a + b) / is.length : null
    }
    const keyed = layer.map((n, i) => ({ n, i, c: c(n) }))
    // Sem vizinhos naquela direção: mantém a posição atual.
    for (const k of keyed) if (k.c === null) k.c = k.i
    return keyed.sort((a, b) => a.c - b.c || a.i - b.i).map((k) => k.n)
  }
  // Ordem inicial: só pelos pais, da esquerda para a direita.
  index.clear()
  for (let l = 0; l < order.length; l++) {
    if (l > 0) order[l] = sortBy(order[l], parents)
    reindex(order[l])
  }
  for (let pass = 0; pass < 4; pass++) {
    if (pass % 2 === 0) {
      for (let l = order.length - 2; l >= 0; l--) {
        order[l] = sortBy(order[l], children)
        reindex(order[l])
      }
    } else {
      for (let l = 1; l < order.length; l++) {
        order[l] = sortBy(order[l], parents)
        reindex(order[l])
      }
    }
  }

  const out = {}
  let x = 0
  for (const layer of order) {
    let colX = x
    let colW = 0
    let y = 0
    for (const n of layer) {
      // Coluna cheia: começa uma sub-coluna ao lado (nunca deixa uma vazia).
      if (y > 0 && y + n.height > maxH) {
        colX += colW + gapX / 2
        colW = 0
        y = 0
      }
      out[n.id] = { x: colX, y, height: n.height }
      y += n.height + GAP_Y
      colW = Math.max(colW, n.width)
    }
    x = colX + colW + gapX
  }
  return out
}

// Modos de organizar: por relações (camadas), por schema e em grade (ordem
// do SQL ou A–Z).
export const MODES = ['relations', 'schema', 'grid-sql', 'grid-az']

// Nós ({ id, width, height }) em grade de ~√n colunas, na ordem recebida,
// preenchida linha a linha. Cada coluna tem a largura do maior nó dela e cada
// linha a altura do maior nó da linha.
// `limits` ({ width, height }, opcional): só largura → usa menos colunas se
// passar dela; largura e altura → o número de colunas que cabe e cujo formato
// mais se parece com o da área.
function gridNodes(nodes, limits = {}) {
  const sizeWith = (c) => {
    const w = []
    const h = []
    nodes.forEach((n, i) => {
      w[i % c] = Math.max(w[i % c] ?? 0, n.width)
      h[Math.floor(i / c)] = Math.max(h[Math.floor(i / c)] ?? 0, n.height)
    })
    const sum = (xs, gap) => xs.reduce((a, b) => a + b, 0) + (xs.length - 1) * gap
    return { width: sum(w, GAP_X / 2), height: sum(h, GAP_Y) }
  }
  const maxW = limits.width ?? Infinity
  const maxH = limits.height ?? Infinity
  let cols = Math.ceil(Math.sqrt(nodes.length))
  if (Number.isFinite(maxW) && Number.isFinite(maxH) && nodes.length) {
    const target = Math.log(maxW / maxH)
    let best = null
    for (let c = 1; c <= nodes.length; c++) {
      const g = sizeWith(c)
      if (g.width > maxW || g.height > maxH) continue
      const d = Math.abs(Math.log(g.width / g.height) - target)
      if (!best || d < best.d) best = { d, c }
    }
    if (best) cols = best.c
  }
  while (cols > 1 && sizeWith(cols).width > maxW) cols--
  const colW = []
  const rowH = []
  nodes.forEach((n, i) => {
    const c = i % cols
    const r = Math.floor(i / cols)
    colW[c] = Math.max(colW[c] ?? 0, n.width)
    rowH[r] = Math.max(rowH[r] ?? 0, n.height)
  })
  const out = {}
  nodes.forEach((n, i) => {
    let x = 0
    for (let j = 0; j < i % cols; j++) x += colW[j] + GAP_X / 2
    let y = 0
    for (let j = 0; j < Math.floor(i / cols); j++) y += rowH[j] + GAP_Y
    out[n.id] = { x, y }
  })
  return out
}

// Nós ligados em camadas (layered) e os isolados, sem ligação com outro nó,
// numa grade logo abaixo. Retorna { id: { x, y } } a partir de (0, 0).
function relationsNodes(nodes, links, gapX = GAP_X, maxH = MAX_COLUMN_H) {
  const ids = new Set(nodes.map((n) => n.id))
  const inside = links.filter(([a, b]) => a !== b && ids.has(a) && ids.has(b))
  const linked = new Set(inside.flat())
  const connected = nodes.filter((n) => linked.has(n.id))
  const isolated = nodes.filter((n) => !linked.has(n.id))

  const out = {}
  let bottom = 0
  if (connected.length) {
    for (const [id, p] of Object.entries(layered(connected, inside, gapX, maxH))) {
      out[id] = { x: p.x, y: p.y }
      bottom = Math.max(bottom, p.y + p.height)
    }
  }
  const top = connected.length ? bottom + GAP_Y * 2 : 0
  for (const [id, p] of Object.entries(gridNodes(isolated))) out[id] = { x: p.x, y: top + p.y }
  return out
}

const tableNode = (t) => ({ id: key(t.name), ...tableSize(t) })
const tableLinks = (refs) => refs.map((r) => [key(r.from.table), key(r.to.table)])

// Por relações: tabelas ligadas em camadas e as isoladas em grade abaixo.
// `maxH`: altura em que as camadas quebram em sub-colunas.
export function layoutRelations(tables, refs, maxH = MAX_COLUMN_H) {
  return relationsNodes(tables.map(tableNode), tableLinks(refs), GAP_X, maxH)
}

// Grade de tabelas. `order`: 'sql' (ordem recebida) ou 'az' (schema, sem
// schema primeiro, e depois nome). `limits`: espaço disponível (ver gridNodes).
export function layoutGrid(tables, order, limits = {}) {
  const list = [...tables]
  if (order === 'az') {
    const sortKey = (t) => [(schemaOf(t) ?? '').toLowerCase(), baseName(t).toLowerCase()]
    list.sort((a, b) => {
      const [sa, na] = sortKey(a)
      const [sb, nb] = sortKey(b)
      return sa.localeCompare(sb) || na.localeCompare(nb)
    })
  }
  return gridNodes(list.map(tableNode), limits)
}

// Tabelas em blocos: `blockOf(t)` dá o id do bloco ou null (tabela solta).
// Cada bloco é organizado por relações por dentro e vira um nó com folga para
// a caixa de grupo (GROUP_PAD e GROUP_LABEL); blocos e tabelas soltas são
// então organizados por relações entre si. Retorna { key: { x, y } }.
function blockLayout(tables, refs, blockOf, gapX = GAP_X) {
  const links = tableLinks(refs)
  const nodeOf = new Map(tables.map((t) => [key(t.name), blockOf(t) ?? key(t.name)]))
  const members = new Map()
  for (const t of tables) {
    const b = blockOf(t)
    if (b !== null) (members.get(b) ?? members.set(b, []).get(b)).push(t)
  }

  const inner = {}
  const blockNodes = []
  for (const [b, ts] of members) {
    const pos = layoutRelations(ts, refs)
    let width = 0
    let height = 0
    for (const t of ts) {
      const { width: w, height: h } = tableSize(t)
      const p = pos[key(t.name)]
      inner[key(t.name)] = p
      width = Math.max(width, p.x + w)
      height = Math.max(height, p.y + h)
    }
    blockNodes.push({ id: b, width: width + GROUP_PAD * 2, height: height + GROUP_PAD * 2 + GROUP_LABEL })
  }

  const outer = relationsNodes(
    [...tables.filter((t) => blockOf(t) === null).map(tableNode), ...blockNodes],
    links.map(([a, b]) => [nodeOf.get(a), nodeOf.get(b)]).filter(([a, b]) => a !== undefined && b !== undefined),
    gapX,
  )

  const out = {}
  for (const t of tables) {
    const k = key(t.name)
    const b = blockOf(t)
    out[k] =
      b === null
        ? outer[k]
        : { x: outer[b].x + GROUP_PAD + inner[k].x, y: outer[b].y + GROUP_PAD + GROUP_LABEL + inner[k].y }
  }
  return out
}

// Por schema: cada schema (e as tabelas sem schema) é um bloco.
export function layoutBySchema(tables, refs) {
  const pos = blockLayout(tables, refs, (t) => `s:${schemaOf(t) ?? ''}`, GAP_X * 1.5)
  const xs = Object.values(pos).map((p) => p.x)
  const ys = Object.values(pos).map((p) => p.y)
  const dx = xs.length ? Math.min(...xs) : 0
  const dy = ys.length ? Math.min(...ys) : 0
  return Object.fromEntries(Object.entries(pos).map(([k, p]) => [k, { x: p.x - dx, y: p.y - dy }]))
}

// Posições de `tables` (a partir de 0,0) no modo pedido; só contam as FKs
// entre tabelas do conjunto. `limits` ({ width, height }, opcional): espaço
// disponível; a grade e as relações se ajustam a ele quando possível.
export function layoutTables(tables, refs, mode, limits = {}) {
  const ids = new Set(tables.map((t) => key(t.name)))
  const inside = refs.filter((r) => ids.has(key(r.from.table)) && ids.has(key(r.to.table)))
  if (mode === 'grid-sql') return layoutGrid(tables, 'sql', limits)
  if (mode === 'grid-az') return layoutGrid(tables, 'az', limits)
  if (mode === 'schema') return layoutBySchema(tables, inside)
  return layoutRelations(tables, inside, Math.min(MAX_COLUMN_H, limits.height ?? Infinity))
}

// Posição automática de cada tabela. Schemas em `grouped` são organizados
// internamente e depois tratados como um único bloco no layout geral.
export function autoLayout(tables, refs, grouped) {
  const blockOf = (t) => {
    const s = schemaOf(t)
    return s !== null && grouped.has(s) ? `g:${s}` : null
  }
  const pos = blockLayout(tables, refs, blockOf)
  return Object.fromEntries(Object.entries(pos).map(([k, p]) => [k, { x: MARGIN + p.x, y: MARGIN + p.y }]))
}

// Caixa de cada grupo: envolve as tabelas do schema na posição atual.
export function groupBoxes(layout, grouped) {
  const boxes = new Map()
  for (const [k, l] of layout) {
    const s = schemaOf(l.table)
    if (s === null || !grouped.has(s)) continue
    const b = boxes.get(s) ?? { schema: s, x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity, members: [] }
    b.x1 = Math.min(b.x1, l.x)
    b.y1 = Math.min(b.y1, l.y)
    b.x2 = Math.max(b.x2, l.x + l.width)
    b.y2 = Math.max(b.y2, l.y + l.height)
    b.members.push(k)
    boxes.set(s, b)
  }
  return [...boxes.values()].map((b) => ({
    schema: b.schema,
    members: b.members,
    x: b.x1 - GROUP_PAD,
    y: b.y1 - GROUP_PAD - GROUP_LABEL,
    width: b.x2 - b.x1 + GROUP_PAD * 2,
    height: b.y2 - b.y1 + GROUP_PAD * 2 + GROUP_LABEL,
  }))
}

const PALETTE = ['#3b6fd8', '#2f9e6e', '#8b5cf6', '#d9822b', '#d94c7a', '#0e9fb0']

// Cor estável por schema (mesma ordem da lista de schemas).
export function schemaColor(schemas, schema) {
  return PALETTE[schemas.indexOf(schema) % PALETTE.length]
}

// Moldura de cada banco no canvas: margem interna, altura do rótulo com o nome
// e distância entre bancos posicionados automaticamente.
export const BANK_PAD = 24
export const BANK_LABEL = 30
export const BANK_GAP = 80
const EMPTY_BANK = { width: 260, height: 90 }

// Layout completo de um banco, em coordenadas relativas à origem dele:
// posição de cada tabela, caixas dos grupos de schema e a moldura do banco.
// `collapsed`: chaves das tabelas recolhidas (só PK/FK aparecem).
// `mode`: modo de organizar das tabelas que ainda não têm posição salva.
export function bankLayout(schema, groupList, positions, collapsed = [], mode = 'relations') {
  const grouped = new Set(groupList)
  const shut = new Set(collapsed)
  const schemas = [...new Set(schema.tables.map(schemaOf).filter((s) => s !== null))]
  const tables = schema.tables.map((t) =>
    shut.has(key(t.name)) ? collapseTable(t, schema.refs) : { ...t, hidden: 0 },
  )
  const auto =
    mode === 'relations' || !MODES.includes(mode)
      ? autoLayout(tables, schema.refs, grouped)
      : Object.fromEntries(
          Object.entries(layoutTables(tables, schema.refs, mode)).map(([k, p]) => [k, { x: MARGIN + p.x, y: MARGIN + p.y }]),
        )
  const layout = new Map()
  for (const t of tables) {
    const k = key(t.name)
    layout.set(k, { table: t, hidden: t.hidden, collapsed: shut.has(k), ...(positions[k] ?? auto[k]), ...tableSize(t) })
  }
  const groups = groupBoxes(layout, grouped)

  const box = frameBox([...layout.values(), ...groups])
  return { schemas, grouped, layout, groups, box }
}

// Moldura de um banco em volta dos retângulos `items` ({ x, y, width, height }).
export function frameBox(items) {
  if (items.length === 0) return { x: 0, y: 0, ...EMPTY_BANK }
  const x1 = Math.min(...items.map((l) => l.x))
  const y1 = Math.min(...items.map((l) => l.y))
  const x2 = Math.max(...items.map((l) => l.x + l.width))
  const y2 = Math.max(...items.map((l) => l.y + l.height))
  return {
    x: x1 - BANK_PAD,
    y: y1 - BANK_PAD - BANK_LABEL,
    width: x2 - x1 + BANK_PAD * 2,
    height: y2 - y1 + BANK_PAD * 2 + BANK_LABEL,
  }
}

// Área útil de um banco fixado (moldura menos margens e rótulo); null se não fixado.
export const pinnedArea = (box) =>
  box && {
    x: box.x + BANK_PAD,
    y: box.y + BANK_LABEL + BANK_PAD,
    width: box.width - BANK_PAD * 2,
    height: box.height - BANK_LABEL - BANK_PAD * 2,
  }

// Folga mínima entre tabelas ao procurar um lugar livre.
const CLEAR = GAP_Y / 2

const hits = (a, b) =>
  a.x < b.x + b.width + CLEAR && b.x < a.x + a.width + CLEAR && a.y < b.y + b.height + CLEAR && b.y < a.y + a.height + CLEAR
const inside = (r, area) =>
  !area || (r.x >= area.x && r.y >= area.y && r.x + r.width <= area.x + area.width && r.y + r.height <= area.y + area.height)

// Afasta os retângulos a partir do canto da área (só aumenta os espaços entre
// eles, então nada passa a se sobrepor) até o conjunto encostar na borda
// direita e na de baixo da área.
function stretch(rects, area) {
  const scale = (pos, size, start, end) => {
    let f = Infinity
    for (const r of rects) if (r[pos] > start) f = Math.min(f, (end - r[size] - start) / (r[pos] - start))
    return Number.isFinite(f) && f > 1 ? f : 1
  }
  const fx = scale('x', 'width', area.x, area.x + area.width)
  const fy = scale('y', 'height', area.y, area.y + area.height)
  return rects.map((r) => ({ ...r, x: area.x + (r.x - area.x) * fx, y: area.y + (r.y - area.y) * fy }))
}

// Novas posições (relativas ao banco) para as tabelas `keys`, no modo `mode`.
// Os contornos de schema não contam; as outras tabelas do banco são
// obstáculos. O bloco organizado tenta ficar no canto onde as tabelas estavam;
// se encostar em outra tabela, vai para o lugar livre mais próximo; se nenhum
// lugar comporta o bloco, as tabelas são encaixadas uma a uma. `bounds`
// ({ x, y, width, height }, banco fixado): tudo tem de ficar dentro; sem
// espaço, devolve {} (nada se move). Banco fixado organizado inteiro (sem
// obstáculos): começa no canto da área e se espalha até ocupá-la toda.
// `layout` é o de bankLayout: usa o
// tamanho que está na tela (tabela recolhida inclusive).
export function organize(layout, schema, keys, mode, bounds = null) {
  const targets = new Set(keys.filter((k) => layout.has(k)))
  if (targets.size === 0) return {}
  const items = [...targets].map((k) => layout.get(k))
  const obstacles = [...layout.entries()].filter(([k]) => !targets.has(k)).map(([, l]) => l)
  const free = (r) => inside(r, bounds) && !obstacles.some((o) => hits(r, o))

  const fill = bounds && obstacles.length === 0
  let ax = fill ? bounds.x : Math.min(...items.map((l) => l.x))
  let ay = fill ? bounds.y : Math.min(...items.map((l) => l.y))
  if (bounds) {
    ax = Math.max(bounds.x, ax)
    ay = Math.max(bounds.y, ay)
  }
  const pos = layoutTables(
    items.map((l) => l.table),
    schema.refs,
    mode,
    bounds ? { width: bounds.x + bounds.width - ax, height: bounds.y + bounds.height - ay } : {},
  )
  const rects = Object.entries(pos).map(([k, p]) => ({ k, ...p, width: layout.get(k).width, height: layout.get(k).height }))

  // Pontos candidatos: o canto de antes, o canto da área e logo depois de
  // cada obstáculo (à direita e abaixo), combinados.
  const spots = (placed) => {
    const xs = [ax, ...placed.map((o) => o.x + o.width + CLEAR)]
    const ys = [ay, ...placed.map((o) => o.y + o.height + CLEAR)]
    if (bounds) {
      xs.push(bounds.x)
      ys.push(bounds.y)
    }
    return xs.flatMap((x) => ys.map((y) => ({ x, y })))
  }

  // 1) O bloco inteiro, no lugar livre mais perto do canto de antes.
  let best = null
  for (const { x, y } of spots(obstacles)) {
    const moved = rects.map((r) => ({ ...r, x: x + r.x, y: y + r.y }))
    if (!moved.every(free)) continue
    const d = Math.hypot(x - ax, y - ay)
    if (!best || d < best.d) best = { d, moved }
  }
  const result = (rs) => Object.fromEntries((fill ? stretch(rs, bounds) : rs).map((r) => [r.k, { x: r.x, y: r.y }]))
  if (best) return result(best.moved)

  // 2) Uma a uma, na ordem do modo (coluna e depois linha), no lugar livre
  // mais acima e depois mais à esquerda.
  const placed = [...obstacles]
  const out = []
  for (const r of [...rects].sort((a, b) => a.x - b.x || a.y - b.y)) {
    let spot = null
    for (const { x, y } of spots(placed)) {
      const c = { x, y, width: r.width, height: r.height }
      if (!inside(c, bounds) || placed.some((o) => hits(c, o))) continue
      if (!spot || y < spot.y || (y === spot.y && x < spot.x)) spot = c
    }
    if (!spot) return {}
    placed.push(spot)
    out.push({ ...spot, k: r.k })
  }
  return result(out)
}

// Caixa (coordenadas do mundo) que envolve as molduras de todos os bancos
// já deslocados pelo offset; null se não há banco.
export function worldBox(views) {
  if (views.length === 0) return null
  const boxes = views.map((v) => ({ ...v.box, x: v.box.x + v.offset.x, y: v.box.y + v.offset.y }))
  const x1 = Math.min(...boxes.map((b) => b.x))
  const y1 = Math.min(...boxes.map((b) => b.y))
  const x2 = Math.max(...boxes.map((b) => b.x + b.width))
  const y2 = Math.max(...boxes.map((b) => b.y + b.height))
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 }
}

// Transformação mundo → área width×height (com margem `pad`) que encaixa `box`
// inteira e centralizada: ponto p vira (x + p.x * k, y + p.y * k).
export function fitBox(box, width, height, pad = 0) {
  const k = Math.min((width - pad * 2) / box.width, (height - pad * 2) / box.height)
  return {
    k,
    x: pad + (width - pad * 2 - box.width * k) / 2 - box.x * k,
    y: pad + (height - pad * 2 - box.height * k) / 2 - box.y * k,
  }
}

// Largura do painel do editor ao arrastar a divisória.
export const SIDE_MIN = 280
export const CANVAS_MIN = 320
export const clampSideWidth = (width, total) => Math.max(SIDE_MIN, Math.min(width, total - CANVAS_MIN))
