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
