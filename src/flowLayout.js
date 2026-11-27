// Medidas e layout automático (com dagre) dos fluxogramas.

import dagre from '@dagrejs/dagre'
import { CHAR, GROUP_LABEL, GROUP_PAD, MARGIN, frameBox } from './layout.js'

export const LINE_H = 18 // altura de uma linha de rótulo do nó
const WRAP = 26 // caracteres por linha antes de quebrar o rótulo
const PAD_X = 16
const PAD_Y = 11
const MIN_W = 56

// Rótulo em linhas: quebra nas \n e, depois, nas palavras quando passa de WRAP.
export function labelLines(label) {
  const out = []
  for (const para of label.split('\n')) {
    let line = ''
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (line && line.length + 1 + word.length > WRAP) {
        out.push(line)
        line = word
      } else line = line ? `${line} ${word}` : word
    }
    out.push(line)
  }
  return out
}

// Largura e altura do nó: a caixa do texto mais a folga de cada forma.
export function nodeSize(node) {
  // Formas sem texto dos diagramas de estados.
  if (node.shape === 'start') return { width: 20, height: 20 }
  if (node.shape === 'end') return { width: 24, height: 24 }
  if (node.shape === 'fork') return node.across ? { width: 80, height: 8 } : { width: 8, height: 80 }
  if (node.shape === 'diamond' && !node.label) return { width: 30, height: 30 }
  const lines = labelLines(node.label)
  const tw = Math.max(...lines.map((l) => l.length)) * CHAR
  const th = lines.length * LINE_H
  const w = tw + PAD_X * 2
  const h = th + PAD_Y * 2
  const r = (width, height) => ({ width: Math.round(Math.max(MIN_W, width)), height: Math.round(height) })
  switch (node.shape) {
    case 'diamond':
      // Losango com o texto inteiro dentro: diagonais com o dobro da caixa do
      // texto (com folga pequena), o menor losango que ainda a contém.
      return r((tw + 16) * 2, (th + 8) * 2)
    case 'circle': {
      const d = Math.round(Math.max(48, Math.hypot(tw, th) + 16))
      return { width: d, height: d }
    }
    case 'double-circle': {
      const d = Math.round(Math.max(58, Math.hypot(tw, th) + 26))
      return { width: d, height: d }
    }
    case 'hexagon':
      return r(w + h * 0.6, h)
    case 'stadium':
      return r(w + h * 0.5, h)
    case 'cylinder':
      return r(w, h + 16)
    case 'lean-right':
    case 'lean-left':
    case 'trapezoid':
    case 'trapezoid-alt':
      return r(w + h * 0.8, h)
    case 'flag':
      return r(w + h * 0.4, h)
    case 'subroutine':
      return r(w + 16, h)
    default:
      return r(w, h)
  }
}

// Layout automático: posição (canto superior esquerdo) de cada nó, a partir
// de MARGIN, e a rota de cada seta calculada pelo dagre ({ índice: { points,
// label } }; label: centro do rótulo). O resultado fica em cache por
// fluxograma (o parse já é cacheado por texto), então arrastar nós não roda
// o dagre de novo.
const autoCache = new WeakMap()
export function autoFlowLayout(flow) {
  let res = autoCache.get(flow)
  if (!res) {
    res = runDagre(flow)
    autoCache.set(flow, res)
  }
  return res
}

function runDagre(flow) {
  const g = new dagre.graphlib.Graph({ compound: true, multigraph: true })
  const lr = flow.direction === 'LR' || flow.direction === 'RL'
  g.setGraph({
    rankdir: flow.direction,
    nodesep: lr ? 30 : 40,
    // Espaço entre camadas: dá lugar para o rótulo das setas e o título dos subgraphs.
    ranksep: 56,
    edgesep: 20,
  })
  g.setDefaultEdgeLabel(() => ({}))
  for (const s of flow.subgraphs) g.setNode(`sg:${s.id}`, { paddingTop: GROUP_LABEL })
  for (const s of flow.subgraphs) if (s.parent) g.setParent(`sg:${s.id}`, `sg:${s.parent}`)
  for (const n of flow.nodes) {
    g.setNode(n.id, nodeSize(n))
    if (n.parent) g.setParent(n.id, `sg:${n.parent}`)
  }
  flow.edges.forEach((e, i) => {
    if (e.from === e.to) return
    // Rótulo da seta conta como espaço entre as camadas.
    const label = e.label ? { width: e.label.length * 6.6 + 14, height: 18, labelpos: 'c' } : {}
    g.setEdge(e.from, e.to, label, `e${i}`)
  })
  dagre.layout(g)

  const pos = {}
  for (const n of flow.nodes) {
    const p = g.node(n.id)
    pos[n.id] = { x: p.x - p.width / 2, y: p.y - p.height / 2 }
  }
  // Subgraphs ainda precisam caber: o deslocamento conta a caixa deles.
  const extra = flow.subgraphs.length ? GROUP_PAD + GROUP_LABEL : 0
  const xs = Object.values(pos).map((p) => p.x)
  const ys = Object.values(pos).map((p) => p.y)
  const dx = MARGIN + (flow.subgraphs.length ? GROUP_PAD : 0) - Math.min(0, ...xs)
  const dy = MARGIN + extra - Math.min(0, ...ys)
  for (const p of Object.values(pos)) {
    p.x += dx
    p.y += dy
  }
  const routes = {}
  flow.edges.forEach((e, i) => {
    if (e.from === e.to) return
    const ed = g.edge(e.from, e.to, `e${i}`)
    if (!ed?.points) return
    routes[i] = {
      points: ed.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
      label: e.label && ed.x !== undefined ? { x: ed.x + dx, y: ed.y + dy } : null,
    }
  })
  return { pos, routes }
}

// Caixa de cada subgraph em volta dos nós e dos subgraphs de dentro (na
// posição atual). `members`: todos os nós de dentro, inclusive os dos
// subgraphs aninhados; arrastar o título move todos.
export function subgraphBoxes(flow, layout) {
  const kids = new Map(flow.subgraphs.map((s) => [s.id, []]))
  for (const s of flow.subgraphs) if (s.parent && kids.has(s.parent)) kids.get(s.parent).push(s.id)
  const direct = new Map(flow.subgraphs.map((s) => [s.id, []]))
  for (const n of flow.nodes) if (n.parent && direct.has(n.parent)) direct.get(n.parent).push(n.id)

  const boxes = new Map()
  const depthOf = (id) => {
    let d = 0
    for (let s = flow.subgraphs.find((x) => x.id === id); s?.parent; s = flow.subgraphs.find((x) => x.id === s.parent)) d++
    return d
  }
  const build = (id, seen = new Set()) => {
    if (boxes.has(id)) return boxes.get(id)
    if (seen.has(id)) return null
    seen.add(id)
    const s = flow.subgraphs.find((x) => x.id === id)
    const rects = direct.get(id).map((k) => layout.get(k)).filter(Boolean)
    const members = [...direct.get(id)]
    for (const c of kids.get(id)) {
      const b = build(c, seen)
      if (!b) continue
      rects.push(b)
      members.push(...b.members)
    }
    if (!rects.length) return null
    const x1 = Math.min(...rects.map((r) => r.x))
    const y1 = Math.min(...rects.map((r) => r.y))
    const x2 = Math.max(...rects.map((r) => r.x + r.width))
    const y2 = Math.max(...rects.map((r) => r.y + r.height))
    const box = {
      id,
      label: s.label,
      depth: depthOf(id),
      members,
      x: x1 - GROUP_PAD,
      y: y1 - GROUP_PAD - GROUP_LABEL,
      width: x2 - x1 + GROUP_PAD * 2,
      height: y2 - y1 + GROUP_PAD * 2 + GROUP_LABEL,
    }
    boxes.set(id, box)
    return box
  }
  for (const s of flow.subgraphs) build(s.id)
  // De fora para dentro: os de dentro são desenhados por cima.
  return [...boxes.values()].sort((a, b) => a.depth - b.depth)
}

// Layout completo de um fluxograma, no mesmo formato do bankLayout():
// { schemas, grouped, layout: Map(id → { node, x, y, width, height }), groups, box },
// mais `routes` (rotas do dagre das setas que ainda valem, por índice).
export function flowBankLayout(flow, positions = {}) {
  const { pos: auto, routes: autoRoutes } = autoFlowLayout(flow)
  const layout = new Map()
  for (const n of flow.nodes) layout.set(n.id, { node: n, ...(positions[n.id] ?? auto[n.id]), ...nodeSize(n) })
  const groups = subgraphBoxes(flow, layout)
  // Rota do dagre só para as setas cujos dois nós continuam onde ele os pôs;
  // com um deles arrastado, o FlowBank desenha uma curva própria.
  const moved = (id) => positions[id] && (positions[id].x !== auto[id]?.x || positions[id].y !== auto[id]?.y)
  const routes = {}
  flow.edges.forEach((e, i) => {
    if (autoRoutes[i] && !moved(e.from) && !moved(e.to)) routes[i] = autoRoutes[i]
  })
  return { schemas: [], grouped: new Set(), layout, groups, routes, box: frameBox([...layout.values(), ...groups]) }
}
