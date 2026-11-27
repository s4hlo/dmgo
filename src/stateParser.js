// Parser de diagrama de estados Mermaid (`stateDiagram` / `stateDiagram-v2`).
// Devolve o mesmo formato do parseFlow() (ver flowParser.js), com
// `diagram: 'state'`, para o layout e o desenho dos fluxogramas servirem igual:
//   estado            → nó arredondado (rótulo: descrição ou id)
//   A --> B : texto   → seta com rótulo
//   [*]               → início (círculo cheio) ou fim (círculo com anel), um par por nível
//   state X { ... }   → subgraph; setas para X vão para o início dele (ou o primeiro estado)
//   <<choice>>        → losango; <<fork>> / <<join>> → barra
// Notas, `--` (concorrência), classDef/class/style e `hide empty description`
// são ignorados sem aviso.

import { blank, cleanLabel } from './flowParser.js'

const DIRECTIONS = { TB: 'TB', TD: 'TB', BT: 'BT', LR: 'LR', RL: 'RL' }
const SID = String.raw`\[\*\]|[\p{L}\p{N}_]+(?:[.-][\p{L}\p{N}_]+)*`
const CLS = String.raw`(?::::[\w-]+)?`
const TRANSITION = new RegExp(String.raw`^(${SID})${CLS}\s*-->\s*(${SID})${CLS}\s*(?::\s*(.*))?$`, 'u')
const DESCRIPTION = new RegExp(String.raw`^(${SID})${CLS}\s*:\s*(.*)$`, 'u')
const BARE = new RegExp(String.raw`^(${SID})${CLS}$`, 'u')
const STATE = new RegExp(
  String.raw`^state\s+(?:"([^"]*)"\s+as\s+)?(${SID})${CLS}\s*(?:<<\s*(\w+)\s*>>)?\s*(?::\s*(.*?))?\s*(\{)?$`,
  'u',
)
const IGNORED = /^(classDef|class|style|hide|scale|accTitle|accDescr|click|--$)/i

export function parseState(text) {
  const code = blank(text)
  const warnings = []
  const nodes = new Map()
  const edges = []
  const subgraphs = []
  const descriptions = new Map() // id → [texto], na ordem
  const stack = [] // estados compostos abertos
  let direction = 'TB'
  let seenHeader = false
  let inNote = false

  // Nó do estado `id` mencionado em [start, end); `role`: 'from' | 'to' para o [*].
  const mention = (raw, start, end, role) => {
    const scope = stack.at(-1) ?? null
    let id = raw
    let shape = 'round'
    if (raw === '[*]') {
      id = `${role === 'from' ? '__start' : '__end'}:${scope ?? ''}`
      shape = role === 'from' ? 'start' : 'end'
    }
    const span = { start, end }
    const n = nodes.get(id)
    if (n) n.spans.push(span)
    else nodes.set(id, { id, label: raw === '[*]' ? '' : id, shape, parent: scope, ...span, spans: [span] })
    return id
  }

  let pos = 0
  for (const rawLine of code.split('\n')) {
    const lineStart = pos
    pos += rawLine.length + 1
    const t = rawLine.trim()
    if (!t) continue
    const start = lineStart + rawLine.indexOf(t)
    const end = start + t.length
    const warn = (message) => warnings.push({ message, start, end })

    if (inNote) {
      if (/^end\s+note$/i.test(t)) inNote = false
      continue
    }
    if (!seenHeader) {
      if (/^(flowchart|graph)$/i.test(t)) continue // `graph` solto antes do stateDiagram
      if (!/^stateDiagram(-v2)?$/i.test(t)) warn('Esperava "stateDiagram" na primeira linha')
      seenHeader = true
      continue
    }

    const dir = /^direction\s+(\w+)$/i.exec(t)
    if (dir) {
      const d = DIRECTIONS[dir[1].toUpperCase()]
      if (!d) warn(`Direção "${dir[1]}" desconhecida (use TB, LR, BT ou RL)`)
      else if (!stack.length) direction = d // dentro de um estado composto é ignorada
      continue
    }
    if (t === '}') {
      if (!stack.length) warn('"}" sem "state ... {"')
      else stack.pop()
      continue
    }
    if (/^note\b/i.test(t)) {
      if (!t.includes(':')) inNote = true
      continue
    }
    if (IGNORED.test(t)) continue

    const st = STATE.exec(t)
    if (/^state\b/i.test(t)) {
      if (!st) {
        warn('Não entendi este "state"')
        continue
      }
      const [, quoted, id, kind, desc, open] = st
      if (open) {
        const label = quoted !== undefined ? cleanLabel(quoted) : id
        if (subgraphs.some((s) => s.id === id)) warn(`Estado composto "${id}" definido mais de uma vez`)
        subgraphs.push({ id, label, parent: stack.at(-1) ?? null, start, end })
        stack.push(id)
        continue
      }
      const nid = mention(id, start, end)
      const n = nodes.get(nid)
      if (quoted !== undefined) n.label = cleanLabel(quoted)
      if (desc) (descriptions.get(id) ?? descriptions.set(id, []).get(id)).push(cleanLabel(desc))
      if (kind) {
        const k = kind.toLowerCase()
        if (k === 'choice') {
          n.shape = 'diamond'
          n.label = ''
        } else if (k === 'fork' || k === 'join') {
          n.shape = 'fork'
          n.label = ''
        }
      }
      continue
    }

    const tr = TRANSITION.exec(t)
    if (tr) {
      const from = mention(tr[1], start, start + tr[1].length, 'from')
      const toAt = start + t.indexOf(tr[2], tr[1].length + 1)
      const to = mention(tr[2], toAt, toAt + tr[2].length, 'to')
      const label = tr[3] ? cleanLabel(tr[3]) || null : null
      edges.push({ from, to, label, line: 'solid', startHead: null, endHead: 'arrow', start, end })
      continue
    }
    const de = DESCRIPTION.exec(t)
    if (de && de[1] !== '[*]') {
      mention(de[1], start, end)
      const list = descriptions.get(de[1]) ?? []
      list.push(cleanLabel(de[2]))
      descriptions.set(de[1], list)
      continue
    }
    const bare = BARE.exec(t)
    if (bare && bare[1] !== '[*]') {
      mention(bare[1], start, end)
      continue
    }
    warn('Não entendi esta linha')
  }

  for (const id of stack) {
    const s = subgraphs.find((x) => x.id === id)
    warnings.push({ message: `Faltou o "}" do estado "${id}"`, start: s.start, end: s.end })
  }

  // Descrições: "Id : texto" vira o rótulo (várias, uma por linha). Num
  // estado composto, vira o título da caixa.
  const composite = new Map(subgraphs.map((s) => [s.id, s]))
  for (const [id, list] of descriptions) {
    const text = list.filter(Boolean).join('\n')
    if (!text) continue
    if (composite.has(id)) composite.get(id).label = text
    else if (nodes.has(id) && nodes.get(id).shape === 'round') nodes.get(id).label = text
  }

  // Seta que liga um estado composto inteiro: entra pelo início dele (ou pelo
  // primeiro estado de dentro) e sai pelo fim (ou pelo último).
  for (const id of composite.keys()) nodes.delete(id)
  const inside = (id) => [...nodes.values()].filter((n) => n.parent === id)
  const entry = (id) => (nodes.has(`__start:${id}`) ? `__start:${id}` : inside(id).find((n) => n.shape !== 'end')?.id)
  const exit = (id) => (nodes.has(`__end:${id}`) ? `__end:${id}` : inside(id).filter((n) => n.shape !== 'start').at(-1)?.id)
  const kept = []
  for (const e of edges) {
    const from = composite.has(e.from) ? exit(e.from) : e.from
    const to = composite.has(e.to) ? entry(e.to) : e.to
    if (from && to) kept.push({ ...e, from, to })
    else warnings.push({ message: 'Estado composto vazio não tem onde ligar a seta', start: e.start, end: e.end })
  }

  // Barra de fork/join atravessa o fluxo: deitada em TB/BT, em pé em LR/RL.
  const across = direction === 'TB' || direction === 'BT'
  for (const n of nodes.values()) if (n.shape === 'fork') n.across = across

  warnings.sort((a, b) => a.start - b.start)
  return { kind: 'flow', diagram: 'state', direction, nodes: [...nodes.values()], edges: kept, subgraphs, warnings }
}
