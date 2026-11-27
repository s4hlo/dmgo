import { describe, expect, test } from 'bun:test'
import { cleanLabel, frontmatterTitle, isFlow, nodeAt, parseFlow } from './flowParser.js'

const node = (s, id) => s.nodes.find((n) => n.id === id)
const pairs = (s) => s.edges.map((e) => `${e.from}>${e.to}`)

describe('isFlow', () => {
  test('flowchart e graph na primeira linha com conteúdo', () => {
    expect(isFlow('flowchart TD\nA-->B')).toBe(true)
    expect(isFlow('\n\n  graph LR\n')).toBe(true)
    expect(isFlow('%% TITLE: Fluxo\nflowchart LR')).toBe(true)
    expect(isFlow('---\ntitle: Fluxo\n---\nflowchart LR')).toBe(true)
  })
  test('SQL e texto vazio não são', () => {
    expect(isFlow('CREATE TABLE a (id INT);')).toBe(false)
    expect(isFlow('-- graph\nCREATE TABLE a (id INT);')).toBe(false)
    expect(isFlow('')).toBe(false)
    expect(isFlow('graphql')).toBe(false)
  })
})

test('frontmatterTitle', () => {
  expect(frontmatterTitle('---\ntitle: "Meu fluxo"\n---\nflowchart TD')).toBe('Meu fluxo')
  expect(frontmatterTitle('flowchart TD')).toBeNull()
})

test('direção', () => {
  expect(parseFlow('flowchart LR\nA-->B').direction).toBe('LR')
  expect(parseFlow('graph TD\nA-->B').direction).toBe('TB')
  expect(parseFlow('graph\nA-->B').direction).toBe('TB')
  expect(parseFlow('flowchart BT').direction).toBe('BT')
  expect(parseFlow('flowchart XY').warnings).toHaveLength(1)
})

test('formas dos nós', () => {
  const s = parseFlow(`flowchart TD
    a[ret] --> b(red) --> c([pilula]) --> d[[sub]] --> e[(banco)]
    f((circ)) --> g{dec} --> h{{hex}} --> i[/par/] --> j[\\inv\\]
    k[/trap\\] --> l[\\trapi/] --> m>bandeira] --> n(((duplo)))
    o`)
  const shapes = Object.fromEntries(s.nodes.map((n) => [n.id, n.shape]))
  expect(shapes).toEqual({
    a: 'rect', b: 'round', c: 'stadium', d: 'subroutine', e: 'cylinder',
    f: 'circle', g: 'diamond', h: 'hexagon', i: 'lean-right', j: 'lean-left',
    k: 'trapezoid', l: 'trapezoid-alt', m: 'flag', n: 'double-circle', o: 'rect',
  })
  expect(node(s, 'e').label).toBe('banco')
  expect(node(s, 'o').label).toBe('o')
  expect(s.warnings).toEqual([])
})

test('rótulos entre aspas, <br> e markdown', () => {
  const s = parseFlow('flowchart TD\nA["Olá (mundo) [x]"] --> B["linha 1<br/>linha 2"]\nC["`**forte**`"]')
  expect(node(s, 'A').label).toBe('Olá (mundo) [x]')
  expect(node(s, 'B').label).toBe('linha 1\nlinha 2')
  expect(node(s, 'C').label).toBe('forte')
  expect(cleanLabel(' #quot;x#quot; ')).toBe('"x"')
})

test('nova sintaxe @{ shape }', () => {
  const s = parseFlow('flowchart TD\nA@{ shape: diam, label: "Decide" } --> B@{ shape: cyl }')
  expect(node(s, 'A')).toMatchObject({ shape: 'diamond', label: 'Decide' })
  expect(node(s, 'B')).toMatchObject({ shape: 'cylinder', label: 'B' })
})

test('tipos de seta', () => {
  const s = parseFlow(`flowchart LR
    A --> B
    A --- C
    A -.-> D
    A ==> E
    A --o F
    A --x G
    A <--> H
    A ~~~ I
    A ----> J
    A -.- K`)
  const e = Object.fromEntries(s.edges.map((x) => [x.to, [x.line, x.startHead, x.endHead]]))
  expect(e).toEqual({
    B: ['solid', null, 'arrow'],
    C: ['solid', null, null],
    D: ['dotted', null, 'arrow'],
    E: ['thick', null, 'arrow'],
    F: ['solid', null, 'circle'],
    G: ['solid', null, 'cross'],
    H: ['solid', 'arrow', 'arrow'],
    I: ['invisible', null, null],
    J: ['solid', null, 'arrow'],
    K: ['dotted', null, null],
  })
  expect(s.warnings).toEqual([])
})

test('rótulos nas setas', () => {
  const s = parseFlow(`flowchart LR
    A -->|sim| B
    A -- não --> C
    A -. talvez .-> D
    A == com força ==> E
    A -->|"com | barra"| F`)
  const labels = Object.fromEntries(s.edges.map((x) => [x.to, [x.label, x.line]]))
  expect(labels.B).toEqual(['sim', 'solid'])
  expect(labels.C).toEqual(['não', 'solid'])
  expect(labels.D).toEqual(['talvez', 'dotted'])
  expect(labels.E).toEqual(['com força', 'thick'])
  expect(s.nodes.map((n) => n.id).sort()).toEqual(['A', 'B', 'C', 'D', 'E', 'F'])
})

test('cadeias, & e ;', () => {
  const s = parseFlow('flowchart TD\nA --> B --> C\nD & E --> F & G; H --> I')
  expect(pairs(s)).toEqual(['A>B', 'B>C', 'D>F', 'D>G', 'E>F', 'E>G', 'H>I'])
})

test('redefinir um nó com forma vale a definição', () => {
  const sql = 'flowchart TD\nA --> B\nB{Decide}'
  const s = parseFlow(sql)
  expect(node(s, 'B')).toMatchObject({ shape: 'diamond', label: 'Decide' })
  expect(sql.slice(node(s, 'B').start, node(s, 'B').end)).toBe('B{Decide}')
  expect(node(s, 'B').spans).toHaveLength(2)
})

test('subgraphs aninhados', () => {
  const s = parseFlow(`flowchart TD
    subgraph ext [Externo]
      A --> B
      subgraph int
        direction LR
        C
      end
    end
    subgraph "Com espaço"
      D
    end
    B --> C --> D --> E`)
  expect(s.subgraphs.map((g) => [g.id, g.label, g.parent])).toEqual([
    ['ext', 'Externo', null],
    ['int', 'int', 'ext'],
    ['Com espaço', 'Com espaço', null],
  ])
  expect(node(s, 'A').parent).toBe('ext')
  expect(node(s, 'C').parent).toBe('int')
  expect(node(s, 'D').parent).toBe('Com espaço')
  expect(node(s, 'E').parent).toBeNull()
  expect(s.warnings).toEqual([])
})

test('estilo, classes, click e comentários são ignorados', () => {
  const s = parseFlow(`flowchart TD
    %% comentário
    A:::quente --> B %% no fim
    classDef quente fill:#f96
    class A quente
    style B fill:#bbf,stroke:#333
    linkStyle 0 stroke:#f00
    click A "https://example.com"`)
  expect(pairs(s)).toEqual(['A>B'])
  expect(s.warnings).toEqual([])
})

test('avisos', () => {
  const s = parseFlow('flowchart TD\nA --> \nend\nsubgraph x\nB[aberto\n???')
  const msgs = s.warnings.map((w) => w.message)
  expect(msgs).toContain('Faltou o nó depois da seta')
  expect(msgs).toContain('"end" sem "subgraph"')
  expect(msgs).toContain('Faltou o "end" do subgraph "x"')
  expect(msgs.some((m) => m.startsWith('Faltou fechar'))).toBe(true)
  expect(msgs).toContain('Não entendi esta linha')
})

test('seta para um subgraph vira aviso e não cria nó', () => {
  const s = parseFlow('flowchart TD\nA --> g\nsubgraph g\nB\nend')
  expect(s.edges).toEqual([])
  expect(s.nodes.map((n) => n.id)).toEqual(['A', 'B'])
  expect(s.warnings).toHaveLength(1)
})

test('nodeAt acha o nó pela posição de qualquer menção', () => {
  const text = 'flowchart TD\nA --> B\nB --> C'
  const s = parseFlow(text)
  expect(nodeAt(s.nodes, text.indexOf('A'))).toBe('A')
  expect(nodeAt(s.nodes, text.lastIndexOf('B'))).toBe('B')
  expect(nodeAt(s.nodes, 0)).toBeNull()
})
