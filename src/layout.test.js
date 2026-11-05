import { expect, test } from 'bun:test'
import { CHAR, DEFAULT_MAX, NN_CHIP, tableSize } from './layout.js'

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
