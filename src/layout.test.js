import { expect, test } from 'bun:test'
import { CHAR, bankLayout, DEFAULT_MAX, GAP_Y, MAX_COLUMN_H, MODES, NN_CHIP, layoutBySchema, layoutGrid, layoutRelations, layoutTables, organize, schemaOf, tableSize } from './layout.js'

const tbl = (name, rows = 1) => ({
  name,
  columns: Array.from({ length: rows }, (_, i) => ({ name: `c${i}`, type: 'INT', default: null, indexed: false })),
})
const ref = (from, to) => ({ from: { table: from, column: 'c0' }, to: { table: to, column: 'c0' } })
// Retângulos de `pos` com o tamanho de cada tabela; usado para checar sobreposição.
const boxes = (tables, pos) => tables.map((t) => ({ k: t.name.toLowerCase(), ...pos[t.name.toLowerCase()], ...tableSize(t) }))
const overlaps = (bs) =>
  bs.some((a, i) => bs.some((b, j) => i < j && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height))

const column = (extra = {}) => ({
  name: 'uma_coluna_com_nome_bem_comprido',
  type: 'VARCHAR(255)',
  default: null,
  indexed: false,
  ...extra,
})
const width = (cols) => tableSize({ name: 't', columns: cols }).width

test('coluna com índice reserva espaço para o chip IX', () => {
  expect(width([column({ indexed: true })]) - width([column()])).toBe(NN_CHIP + 4)
})

test('DEFAULT soma " = valor" à largura', () => {
  const diff = width([column({ default: 'now()' })]) - width([column()])
  expect(Math.abs(diff - ' = now()'.length * CHAR)).toBeLessThanOrEqual(1)
})

test('DEFAULT longo é cortado em DEFAULT_MAX + reticências', () => {
  const diff = width([column({ default: 'x'.repeat(40) })]) - width([column()])
  expect(Math.abs(diff - (3 + DEFAULT_MAX + 1) * CHAR)).toBeLessThanOrEqual(1)
})

test('worldBox une as molduras dos bancos já deslocadas', async () => {
  const { worldBox } = await import('./layout.js')
  const views = [
    { box: { x: -10, y: -20, width: 100, height: 50 }, offset: { x: 0, y: 0 } },
    { box: { x: 0, y: 0, width: 30, height: 30 }, offset: { x: 200, y: 100 } },
  ]
  expect(worldBox(views)).toEqual({ x: -10, y: -20, width: 240, height: 150 })
  expect(worldBox([])).toBeNull()
})

test('fitBox encaixa e centraliza a caixa na área', async () => {
  const { fitBox } = await import('./layout.js')
  // caixa 200x100 numa área 180x120 com margem 10: escala 0,8, sobra vertical centralizada
  expect(fitBox({ x: 100, y: 50, width: 200, height: 100 }, 180, 120, 10)).toEqual({ k: 0.8, x: -70, y: -20 })
})

test('clampSideWidth respeita o mínimo do editor e deixa espaço pro canvas', async () => {
  const { clampSideWidth, SIDE_MIN, CANVAS_MIN } = await import('./layout.js')
  expect(clampSideWidth(500, 1500)).toBe(500)
  expect(clampSideWidth(100, 1500)).toBe(SIDE_MIN)
  expect(clampSideWidth(1400, 1500)).toBe(1500 - CANVAS_MIN)
  // janela estreita demais: o mínimo do editor ganha
  expect(clampSideWidth(400, 500)).toBe(SIDE_MIN)
})

test('tabela recolhida mostra só PK, FK e colunas referenciadas', async () => {
  const { bankLayout, ROW } = await import('./layout.js')
  const c = (name, extra = {}) => ({ name, type: 'INT', default: null, indexed: false, ...extra })
  const schema = {
    tables: [
      { name: 'a', columns: [c('id', { pk: true }), c('codigo', { unique: true }), c('nome')] },
      { name: 'b', columns: [c('id', { pk: true }), c('a_cod', { fk: true }), c('obs'), c('extra')] },
    ],
    refs: [{ from: { table: 'b', column: 'a_cod' }, to: { table: 'a', column: 'codigo' } }],
  }
  const open = bankLayout(schema, [], {})
  const shut = bankLayout(schema, [], {}, ['a', 'b'])
  expect(shut.layout.get('a').table.columns.map((x) => x.name)).toEqual(['id', 'codigo'])
  expect(shut.layout.get('b').table.columns.map((x) => x.name)).toEqual(['id', 'a_cod'])
  expect(shut.layout.get('b').hidden).toBe(2)
  expect(open.layout.get('b').hidden).toBe(0)
  // 4 colunas abertas → 2 colunas + a linha "+2 colunas"
  expect(open.layout.get('b').height - shut.layout.get('b').height).toBe(ROW)
})

test('tabela recolhida sem colunas escondidas fica igual', async () => {
  const { bankLayout } = await import('./layout.js')
  const schema = { tables: [{ name: 'a', columns: [{ name: 'id', type: 'INT', pk: true, default: null }] }], refs: [] }
  const shut = bankLayout(schema, [], {}, ['a'])
  expect(shut.layout.get('a').hidden).toBe(0)
  expect(shut.layout.get('a').height).toBe(bankLayout(schema, [], {}).layout.get('a').height)
})

test('grade: 5 tabelas → 3 colunas e 2 linhas, sem sobreposição', () => {
  const ts = ['a', 'b', 'c', 'd', 'e'].map((n) => tbl(n))
  const pos = layoutGrid(ts, 'sql')
  expect(new Set(Object.values(pos).map((p) => p.x)).size).toBe(3)
  expect(new Set(Object.values(pos).map((p) => p.y)).size).toBe(2)
  expect(pos.a).toEqual({ x: 0, y: 0 })
  expect(overlaps(boxes(ts, pos))).toBe(false)
})

test('grade A–Z ordena por schema (sem schema primeiro) e depois por nome', () => {
  const ts = [tbl('z.b'), tbl('Beta'), tbl('z.a'), tbl('alfa')]
  const order = (pos) => Object.entries(pos).sort(([, p], [, q]) => p.y - q.y || p.x - q.x).map(([k]) => k)
  expect(order(layoutGrid(ts, 'az'))).toEqual(['alfa', 'beta', 'z.a', 'z.b'])
  expect(order(layoutGrid(ts, 'sql'))).toEqual(['z.b', 'beta', 'z.a', 'alfa'])
})

test('layoutTables aceita os 4 modos e devolve todas as chaves', () => {
  const ts = [tbl('a'), tbl('b')]
  for (const m of MODES) expect(Object.keys(layoutTables(ts, [ref('b', 'a')], m)).sort()).toEqual(['a', 'b'])
})

test('relações: referenciada à esquerda de quem referencia', () => {
  const pos = layoutRelations([tbl('pedido'), tbl('cliente')], [ref('pedido', 'cliente')])
  expect(pos.cliente.x).toBeLessThan(pos.pedido.x)
})

test('relações: isoladas vão para uma grade abaixo do bloco ligado', () => {
  const ts = [tbl('a', 3), tbl('b', 3), tbl('solta1'), tbl('solta2'), tbl('auto')]
  const pos = layoutRelations(ts, [ref('b', 'a'), ref('auto', 'auto')])
  const bottom = Math.max(pos.a.y + tableSize(ts[0]).height, pos.b.y + tableSize(ts[1]).height)
  for (const k of ['solta1', 'solta2', 'auto']) expect(pos[k].y).toBeGreaterThan(bottom)
})

test('relações: camada com 30 tabelas quebra em sub-colunas até MAX_COLUMN_H', () => {
  const filhas = Array.from({ length: 30 }, (_, i) => tbl(`f${i}`, 4))
  const ts = [tbl('pai'), ...filhas]
  const pos = layoutRelations(ts, filhas.map((t) => ref(t.name, 'pai')))
  const xs = new Set(filhas.map((t) => pos[t.name].x))
  expect(xs.size).toBeGreaterThan(1)
  for (const t of filhas) expect(pos[t.name].y + tableSize(t).height).toBeLessThanOrEqual(MAX_COLUMN_H)
  expect(overlaps(boxes(ts, pos))).toBe(false)
})

test('relações: tabela sozinha mais alta que MAX_COLUMN_H não cria coluna vazia', () => {
  const alta = tbl('alta', 80)
  const pos = layoutRelations([tbl('pai'), alta], [ref('alta', 'pai')])
  expect(pos.alta.y).toBe(0)
})

test('relações: desfaz o cruzamento A→X, B→Y', () => {
  // X e Y vêm na ordem inversa de A e B no SQL.
  const ts = [tbl('y'), tbl('x'), tbl('a'), tbl('b')]
  const pos = layoutRelations(ts, [ref('a', 'x'), ref('b', 'y')])
  expect(Math.sign(pos.a.y - pos.b.y)).toBe(Math.sign(pos.x.y - pos.y.y))
})

test('relações: ciclo e autorreferência terminam sem sobreposição', () => {
  const ts = [tbl('a', 2), tbl('b', 2), tbl('c', 2), tbl('d', 2)]
  const pos = layoutRelations(ts, [ref('a', 'b'), ref('b', 'a'), ref('c', 'c'), ref('d', 'a')])
  expect(Object.keys(pos).sort()).toEqual(['a', 'b', 'c', 'd'])
  expect(overlaps(boxes(ts, pos))).toBe(false)
})

test('relações: FKs para fora do conjunto e com outra caixa são tratadas', () => {
  const ts = [tbl('Users'), tbl('posts')]
  const pos = layoutRelations(ts, [ref('posts', 'USERS'), ref('posts', 'nao_existe')])
  expect(pos.users.x).toBeLessThan(pos.posts.x)
  expect(Object.keys(pos).sort()).toEqual(['posts', 'users'])
})

// Caixa de cada schema (bloco null = sem schema) a partir das posições.
const schemaBoxes = (ts, pos) => {
  const m = new Map()
  for (const b of boxes(ts, pos)) {
    const s = schemaOf({ name: b.k })
    const c = m.get(s) ?? { x: Infinity, y: Infinity, x2: -Infinity, y2: -Infinity }
    m.set(s, { x: Math.min(c.x, b.x), y: Math.min(c.y, b.y), x2: Math.max(c.x2, b.x + b.width), y2: Math.max(c.y2, b.y + b.height) })
  }
  return [...m.values()].map((c) => ({ x: c.x, y: c.y, width: c.x2 - c.x, height: c.y2 - c.y }))
}

test('por schema: caixas dos schemas não se cruzam, sem schema é um bloco', () => {
  const ts = [tbl('auth.users'), tbl('loja.pedido'), tbl('log'), tbl('auth.sessao'), tbl('loja.item'), tbl('config')]
  const refs = [ref('auth.sessao', 'auth.users'), ref('loja.pedido', 'auth.users'), ref('loja.item', 'loja.pedido')]
  const pos = layoutBySchema(ts, refs)
  const bs = schemaBoxes(ts, pos)
  expect(bs.length).toBe(3)
  expect(overlaps(bs)).toBe(false)
  expect(Math.min(...Object.values(pos).map((p) => p.x))).toBe(0)
  expect(Math.min(...Object.values(pos).map((p) => p.y))).toBe(0)
})

test('por schema: schema referenciado fica à esquerda', () => {
  const pos = layoutBySchema([tbl('loja.pedido'), tbl('auth.users')], [ref('loja.pedido', 'auth.users')])
  expect(pos['auth.users'].x).toBeLessThan(pos['loja.pedido'].x)
})

const sch = { tables: [tbl('a'), tbl('b'), tbl('x.c'), tbl('x.d')], refs: [ref('b', 'a')] }

test('organize devolve só as chaves pedidas, ancoradas no canto de antes', () => {
  const { layout } = bankLayout(sch, [], { 'x.c': { x: 500, y: 300 }, 'x.d': { x: 900, y: 700 } })
  const pos = organize(layout, sch, ['x.c', 'x.d'], 'grid-sql')
  expect(Object.keys(pos).sort()).toEqual(['x.c', 'x.d'])
  expect(Math.min(pos['x.c'].x, pos['x.d'].x)).toBe(500)
  expect(Math.min(pos['x.c'].y, pos['x.d'].y)).toBe(300)
})

test('organize com escopo vazio devolve {}', () => {
  const { layout } = bankLayout(sch, [], {})
  expect(organize(layout, sch, [], 'relations')).toEqual({})
})

test('organize usa o tamanho recolhido da tabela', () => {
  const b = { ...tbl('b', 20) }
  b.columns = [{ name: 'a_id', type: 'INT', default: null, indexed: false, fk: true }, ...b.columns]
  const big = { tables: [tbl('a', 1), b, tbl('c')], refs: [] }
  const { layout } = bankLayout(big, [], {}, ['b'])
  const pos = organize(layout, big, ['a', 'b', 'c'], 'grid-sql')
  // grade 2x2: c fica na linha de baixo, logo abaixo da maior altura da linha 1 (b recolhida).
  expect(pos.c.y - Math.min(...Object.values(pos).map((p) => p.y))).toBe(layout.get('b').height + GAP_Y)
})

test('bankLayout posiciona tabelas sem posição pelo modo', () => {
  const grid = bankLayout(sch, [], {}, [], 'grid-az').layout
  expect(grid.get('a').y).toBe(grid.get('b').y) // mesma linha da grade
})

// Retângulos atuais + novos de um banco depois de organize (tabelas fora de `pos` ficam onde estavam).
const after = (layout, pos) =>
  [...layout.entries()].map(([k, l]) => ({ k, width: l.width, height: l.height, ...(pos[k] ?? { x: l.x, y: l.y }) }))

test('organizar um schema não cai em cima das outras tabelas', () => {
  const s = {
    tables: [tbl('x.a', 6), tbl('x.b', 6), tbl('x.c', 6), tbl('x.d', 6), tbl('vizinha', 3), tbl('outra', 3)],
    refs: [],
  }
  // x.* empilhadas numa coluna; vizinha logo à direita da primeira, outra logo abaixo.
  const positions = {
    'x.a': { x: 0, y: 0 },
    'x.b': { x: 0, y: 220 },
    'x.c': { x: 0, y: 440 },
    'x.d': { x: 0, y: 660 },
    vizinha: { x: 230, y: 0 },
    outra: { x: 230, y: 300 },
  }
  const { layout } = bankLayout(s, ['x'], positions)
  const pos = organize(layout, s, ['x.a', 'x.b', 'x.c', 'x.d'], 'grid-sql')
  expect(Object.keys(pos).sort()).toEqual(['x.a', 'x.b', 'x.c', 'x.d'])
  expect(overlaps(after(layout, pos))).toBe(false)
})

test('banco fixado: tudo organizado fica dentro da área', () => {
  const ts = Array.from({ length: 9 }, (_, i) => tbl(`t${i}`, 3))
  const s = { tables: ts, refs: ts.slice(1).map((t) => ref(t.name, 't0')) }
  const { layout } = bankLayout(s, [], {}, [], 'grid-sql')
  // Área que comporta a grade 3x3 atual, mas não a coluna única de relações.
  const xs = [...layout.values()]
  const bounds = {
    x: Math.min(...xs.map((l) => l.x)),
    y: Math.min(...xs.map((l) => l.y)),
    width: Math.max(...xs.map((l) => l.x + l.width)) - Math.min(...xs.map((l) => l.x)),
    height: Math.max(...xs.map((l) => l.y + l.height)) - Math.min(...xs.map((l) => l.y)),
  }
  for (const m of MODES) {
    const pos = organize(layout, s, [...layout.keys()], m, bounds)
    expect(Object.keys(pos).length).toBe(9)
    const rs = after(layout, pos)
    expect(overlaps(rs)).toBe(false)
    for (const r of rs) {
      expect(r.x).toBeGreaterThanOrEqual(bounds.x)
      expect(r.y).toBeGreaterThanOrEqual(bounds.y)
      expect(r.x + r.width).toBeLessThanOrEqual(bounds.x + bounds.width)
      expect(r.y + r.height).toBeLessThanOrEqual(bounds.y + bounds.height)
    }
  }
})

test('banco fixado sem espaço: não mexe em nada', () => {
  const s = { tables: [tbl('a', 3), tbl('b', 3)], refs: [] }
  const { layout } = bankLayout(s, [], {})
  expect(organize(layout, s, ['a', 'b'], 'relations', { x: 0, y: 0, width: 100, height: 100 })).toEqual({})
})

test('banco fixado organizado inteiro aproveita a área toda', () => {
  const ts = Array.from({ length: 6 }, (_, i) => tbl(`t${i}`, 3))
  const s = { tables: ts, refs: [ref('t1', 't0'), ref('t2', 't0')] }
  const { layout } = bankLayout(s, [], {})
  // Área larga e baixa, bem maior que o necessário.
  const bounds = { x: 0, y: 0, width: 2400, height: 700 }
  for (const m of MODES) {
    const pos = organize(layout, s, [...layout.keys()], m, bounds)
    const rs = after(layout, pos)
    expect(overlaps(rs)).toBe(false)
    const x1 = Math.min(...rs.map((r) => r.x))
    const y1 = Math.min(...rs.map((r) => r.y))
    const x2 = Math.max(...rs.map((r) => r.x + r.width))
    const y2 = Math.max(...rs.map((r) => r.y + r.height))
    expect([m, x1, y1]).toEqual([m, 0, 0])
    expect([m, Math.round(x2)]).toEqual([m, 2400])
    expect([m, Math.round(y2)]).toEqual([m, 700])
  }
})

test('grade num banco fixado largo usa mais colunas', () => {
  const ts = Array.from({ length: 6 }, (_, i) => tbl(`t${i}`, 3))
  const pos = layoutGrid(ts, 'sql', { width: 2400, height: 300 })
  expect(new Set(Object.values(pos).map((p) => p.y)).size).toBe(1)
})
