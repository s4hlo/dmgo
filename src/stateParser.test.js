import { expect, test } from 'bun:test'
import { mermaidKind } from './flowParser.js'
import { parseState } from './stateParser.js'

const node = (s, id) => s.nodes.find((n) => n.id === id)
const pairs = (s) => s.edges.map((e) => `${e.from}>${e.to}`)

test('mermaidKind', () => {
  expect(mermaidKind('stateDiagram-v2\n[*] --> A')).toBe('state')
  expect(mermaidKind('%% x\nstateDiagram\n')).toBe('state')
  expect(mermaidKind('graph\nstateDiagram-v2\n[*] --> A')).toBe('state')
  expect(mermaidKind('graph TD\nA --> B')).toBe('flowchart')
  expect(mermaidKind('graph\nA --> B')).toBe('flowchart')
  expect(mermaidKind('CREATE TABLE a (id INT);')).toBeNull()
})

test('estados, transições com rótulo, descrições e direção', () => {
  const s = parseState(`stateDiagram-v2
    direction LR
    [*] --> Open
    Open --> InDev: Start Progress
    InDev-->Done:fim
    Done --> [*]
    InDev: In Development
    state "Pronto pra subir" as Ready
    Ready : segunda linha`)
  expect(s.kind).toBe('flow')
  expect(s.diagram).toBe('state')
  expect(s.direction).toBe('LR')
  expect(s.warnings).toEqual([])
  expect(pairs(s)).toEqual(['__start:>Open', 'Open>InDev', 'InDev>Done', 'Done>__end:'])
  expect(s.edges.map((e) => e.label)).toEqual([null, 'Start Progress', 'fim', null])
  expect(node(s, 'InDev').label).toBe('In Development')
  expect(node(s, 'Open')).toMatchObject({ label: 'Open', shape: 'round' })
  expect(node(s, '__start:').shape).toBe('start')
  expect(node(s, '__end:').shape).toBe('end')
  // Com descrição depois de "state ... as", a descrição vale.
  expect(node(s, 'Ready').label).toBe('segunda linha')
})

test('estado composto vira subgraph com início e fim próprios', () => {
  const s = parseState(`stateDiagram-v2
    [*] --> Ativo
    state Ativo {
      direction LR
      [*] --> Rodando
      Rodando --> Pausado
      Pausado --> [*]
    }
    Ativo --> Fim
    Ativo : Ligado`)
  expect(s.direction).toBe('TB')
  expect(s.subgraphs).toEqual([expect.objectContaining({ id: 'Ativo', label: 'Ligado', parent: null })])
  expect(node(s, 'Rodando').parent).toBe('Ativo')
  expect(node(s, 'Ativo')).toBeUndefined()
  expect(pairs(s)).toEqual([
    '__start:>__start:Ativo',
    '__start:Ativo>Rodando',
    'Rodando>Pausado',
    'Pausado>__end:Ativo',
    '__end:Ativo>Fim',
  ])
  expect(s.warnings).toEqual([])
})

test('choice, fork e join', () => {
  const s = parseState(`stateDiagram-v2
    state decide <<choice>>
    state divide <<fork>>
    A --> decide
    decide --> divide: sim
    divide --> B`)
  expect(node(s, 'decide')).toMatchObject({ shape: 'diamond', label: '' })
  expect(node(s, 'divide')).toMatchObject({ shape: 'fork', across: true })
})

test('notas, concorrência, estilos e comentários são ignorados', () => {
  const s = parseState(`stateDiagram-v2
    %% comentário
    A --> B
    note right of A : uma nota
    note left of B
      várias
      linhas
    end note
    classDef ruim fill:#f00
    class A ruim
    B:::ruim --> C
    hide empty description`)
  expect(pairs(s)).toEqual(['A>B', 'B>C'])
  expect(s.warnings).toEqual([])
})

test('avisos', () => {
  const s = parseState('stateDiagram-v2\nA --> B\n}\nstate X {\n???')
  const msgs = s.warnings.map((w) => w.message)
  expect(msgs).toContain('"}" sem "state ... {"')
  expect(msgs).toContain('Não entendi esta linha')
  expect(msgs).toContain('Faltou o "}" do estado "X"')
})

test('o exemplo colado com `graph` antes do stateDiagram-v2 funciona', () => {
  const s = parseState(`graph
stateDiagram-v2
    direction LR
    [*] --> Open
    Open --> InDev: Start Progress
    InDev --> Open: Stop Progress
    InDev: In Development`)
  expect(s.warnings).toEqual([])
  expect(s.direction).toBe('LR')
  expect(node(s, 'InDev').label).toBe('In Development')
  expect(s.edges).toHaveLength(3)
})
