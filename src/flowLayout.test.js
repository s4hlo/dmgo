import { expect, test } from 'bun:test'
import { parseFlow } from './flowParser.js'
import { flowBankLayout, labelLines, nodeSize } from './flowLayout.js'

const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

test('rótulo quebra nas \\n e nas palavras longas', () => {
  expect(labelLines('a\nb')).toEqual(['a', 'b'])
  expect(labelLines('uma frase bem comprida que precisa quebrar em duas')).toHaveLength(2)
})

test('losango e círculo são maiores que o retângulo do mesmo texto', () => {
  const rect = nodeSize({ label: 'Decidir', shape: 'rect' })
  const diam = nodeSize({ label: 'Decidir', shape: 'diamond' })
  expect(diam.width).toBeGreaterThan(rect.width)
  expect(diam.height).toBeGreaterThan(rect.height)
  const c = nodeSize({ label: 'X', shape: 'circle' })
  expect(c.width).toBe(c.height)
})

test('TD empilha de cima para baixo e LR da esquerda para a direita', () => {
  const td = flowBankLayout(parseFlow('flowchart TD\nA --> B --> C')).layout
  expect(td.get('A').y).toBeLessThan(td.get('B').y)
  expect(td.get('B').y).toBeLessThan(td.get('C').y)
  const lr = flowBankLayout(parseFlow('flowchart LR\nA --> B')).layout
  expect(lr.get('A').x).toBeLessThan(lr.get('B').x)
  const bt = flowBankLayout(parseFlow('flowchart BT\nA --> B')).layout
  expect(bt.get('A').y).toBeGreaterThan(bt.get('B').y)
})

test('nós não se sobrepõem', () => {
  const flow = parseFlow('flowchart TD\nA --> B & C & D\nB --> E\nC --> E\nD --> F{Fim?}\nE --> F')
  const rects = [...flowBankLayout(flow).layout.values()]
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(overlap(rects[i], rects[j])).toBe(false)
})

test('posições salvas valem; o resto vem do layout automático', () => {
  const flow = parseFlow('flowchart TD\nA --> B')
  const { layout } = flowBankLayout(flow, { A: { x: 500, y: 600 } })
  expect(layout.get('A')).toMatchObject({ x: 500, y: 600 })
  expect(layout.get('B').x).toBeLessThan(500)
})

test('caixa do subgraph envolve os nós dele e a dos aninhados', () => {
  const flow = parseFlow('flowchart TD\nsubgraph ext\nA\nsubgraph int\nB\nend\nend\nA --> B --> C')
  const { layout, groups, box } = flowBankLayout(flow)
  const ext = groups.find((g) => g.id === 'ext')
  const int = groups.find((g) => g.id === 'int')
  expect(groups.map((g) => g.id)).toEqual(['ext', 'int'])
  expect(ext.members.sort()).toEqual(['A', 'B'])
  const inside = (r, b) => r.x >= b.x && r.y >= b.y && r.x + r.width <= b.x + b.width && r.y + r.height <= b.y + b.height
  expect(inside(layout.get('B'), int)).toBe(true)
  expect(inside(int, ext)).toBe(true)
  expect(inside(layout.get('C'), ext)).toBe(false)
  expect(inside(ext, box)).toBe(true)
})

test('fluxograma vazio tem moldura padrão', () => {
  const { layout, box } = flowBankLayout(parseFlow('flowchart TD'))
  expect(layout.size).toBe(0)
  expect(box.width).toBeGreaterThan(0)
})

test('rota do dagre vale até um dos nós da seta ser arrastado', () => {
  const flow = parseFlow('flowchart TD\nA --> B\nB --> C')
  const auto = flowBankLayout(flow)
  expect(Object.keys(auto.routes)).toEqual(['0', '1'])
  expect(auto.routes[0].points.length).toBeGreaterThanOrEqual(2)
  const moved = flowBankLayout(flow, { C: { x: 900, y: 900 } })
  expect(Object.keys(moved.routes)).toEqual(['0'])
})
