// Parser de fluxograma Mermaid (`flowchart` / `graph`). Entende o subconjunto
// comum: direção, formas de nó, tipos de seta, rótulos, cadeias (A --> B --> C),
// `&` (A & B --> C) e subgraphs aninhados. Linhas de estilo e interação
// (classDef, class, style, linkStyle, click...) são ignoradas sem aviso.
//
// Saída: { kind: 'flow', direction, nodes, edges, subgraphs, warnings }
//   direction: 'TB' | 'BT' | 'LR' | 'RL'
//   nodes: [{ id, label, shape, parent, start, end, spans }]  (spans: todas as menções)
//   edges: [{ from, to, label, line, startHead, endHead, start, end }]
//     line: 'solid' | 'dotted' | 'thick' | 'invisible'; heads: 'arrow' | 'circle' | 'cross' | null
//   subgraphs: [{ id, label, parent, start, end }]  (parent: id do subgraph de fora ou null)
//   warnings: [{ message, start, end }]

const HEADER = /^(flowchart|graph)\b\s*(\w+)?/i
const IGNORED = /^(classDef|class|style|linkStyle|click|accTitle|accDescr|direction)\b/i
const DIRECTIONS = { TB: 'TB', TD: 'TB', BT: 'BT', LR: 'LR', RL: 'RL' }

// Fim do frontmatter `---\n...\n---` do início do texto (0 se não houver).
function frontmatterEnd(text) {
  const m = /^\s*---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/.exec(text)
  return m ? m[0].length : 0
}

// Título do frontmatter (`title: Nome`), ou null.
export function frontmatterTitle(text) {
  const end = frontmatterEnd(text)
  if (!end) return null
  const m = /^[ \t]*title[ \t]*:[ \t]*(.*)$/m.exec(text.slice(0, end))
  const t = m && m[1].trim().replace(/^(["'])(.*)\1$/, '$2')
  return t || null
}

// Troca comentários `%%` por espaços (mantém as posições) e tira o frontmatter.
export function blank(text) {
  const fm = frontmatterEnd(text)
  let out = ' '.repeat(fm) + text.slice(fm)
  out = out.replace(/%%[^\n]*/g, (c) => ' '.repeat(c.length))
  return out
}

const STATE_HEADER = /^stateDiagram(-v2)?\b/i

// Tipo de diagrama Mermaid do texto: 'flowchart', 'state' ou null (SQL).
// Vale a primeira linha com conteúdo (sem contar comentários `%%` e o
// frontmatter). Um `graph` sozinho logo antes de `stateDiagram` (erro comum
// ao colar) conta como diagrama de estados.
export function mermaidKind(text) {
  const lines = blank(text)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  if (!lines.length) return null
  if (STATE_HEADER.test(lines[0])) return 'state'
  if (/^(flowchart|graph)$/i.test(lines[0]) && STATE_HEADER.test(lines[1] ?? '')) return 'state'
  return HEADER.test(lines[0]) ? 'flowchart' : null
}

// O texto é um diagrama Mermaid (fluxograma ou de estados)?
export const isFlow = (text) => mermaidKind(text) !== null

// Divide em comandos por quebra de linha e `;`, fora de aspas e colchetes.
function statements(code) {
  const out = []
  let start = 0
  let depth = 0
  let quote = false
  const flush = (end) => {
    const raw = code.slice(start, end)
    const lead = raw.length - raw.trimStart().length
    const text = raw.trim()
    if (text) out.push({ text, start: start + lead, end: start + lead + text.length })
  }
  for (let i = 0; i < code.length; i++) {
    const c = code[i]
    if (quote) {
      if (c === '"') quote = false
      else if (c === '\n') quote = false // aspas sem fechar não engolem o resto
    } else if (c === '"') quote = true
    else if ('[({'.includes(c)) depth++
    else if (')]}'.includes(c)) depth = Math.max(0, depth - 1)
    if (c === '\n' || (c === ';' && !quote && depth === 0)) {
      if (c === '\n') depth = 0
      flush(i)
      start = i + 1
    }
  }
  flush(code.length)
  return out
}

// Rótulo como aparece no desenho: sem aspas, <br> vira quebra de linha,
// sem a marcação de string markdown (`**negrito**`).
export function cleanLabel(raw) {
  let s = raw.trim()
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1)
  if (s.length >= 2 && s.startsWith('`') && s.endsWith('`')) s = s.slice(1, -1).replace(/\*\*|\*|__/g, '')
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/#quot;/g, '"')
    .replace(/#amp;/g, '&')
    .replace(/#lt;/g, '<')
    .replace(/#gt;/g, '>')
    .trim()
}

// Formas: abertura, fechamentos aceitos e nome. Ordem: aberturas mais longas primeiro.
const SHAPES = [
  ['(((', [')))'], 'double-circle'],
  ['((', ['))'], 'circle'],
  ['([', ['])'], 'stadium'],
  ['[[', [']]'], 'subroutine'],
  ['[(', [')]'], 'cylinder'],
  ['[/', ['/]', '\\]'], 'lean-right'],
  ['[\\', ['\\]', '/]'], 'lean-left'],
  ['{{', ['}}'], 'hexagon'],
  ['(', [')'], 'round'],
  ['[', [']'], 'rect'],
  ['{', ['}'], 'diamond'],
  ['>', [']'], 'flag'],
]
// Trapézios: [/ \] e [\ /].
const TRAPEZOID = { 'lean-right\\]': 'trapezoid', 'lean-left/]': 'trapezoid-alt' }

// Nomes do `@{ shape: ... }` para as formas que o dmgo desenha.
const NEW_SHAPES = {
  rect: 'rect', rectangle: 'rect', proc: 'rect', process: 'rect',
  rounded: 'round', event: 'round',
  stadium: 'stadium', pill: 'stadium', terminal: 'stadium',
  subproc: 'subroutine', subroutine: 'subroutine', 'framed-rectangle': 'subroutine',
  cyl: 'cylinder', cylinder: 'cylinder', database: 'cylinder', db: 'cylinder',
  circle: 'circle', circ: 'circle',
  'dbl-circ': 'double-circle', 'double-circle': 'double-circle',
  diam: 'diamond', diamond: 'diamond', decision: 'diamond', question: 'diamond',
  hex: 'hexagon', hexagon: 'hexagon', prepare: 'hexagon',
  'lean-r': 'lean-right', 'lean-right': 'lean-right', 'in-out': 'lean-right',
  'lean-l': 'lean-left', 'lean-left': 'lean-left', 'out-in': 'lean-left',
  'trap-b': 'trapezoid', trapezoid: 'trapezoid', priority: 'trapezoid',
  'trap-t': 'trapezoid-alt', 'inv-trapezoid': 'trapezoid-alt', manual: 'trapezoid-alt',
  odd: 'flag', 'flag': 'flag',
}

const ID = /^[\p{L}\p{N}_]+(?:[-.][\p{L}\p{N}_]+)*/u
const HEADS = { '>': 'arrow', '<': 'arrow', o: 'circle', x: 'cross' }
const LINES = { '-': 'solid', '=': 'thick', '.': 'dotted', '~': 'invisible' }

// Seta com texto no meio: `-- texto -->`, `== texto ==>`, `-. texto .->`.
const TEXT_LINK = /^\s*([<ox])?(--|==|-\.)\s+(.+?)\s*(-{2,}|={2,}|\.-+)([>ox])?(?=[\s\p{L}\p{N}_"&]|$)/u
// Seta simples: `-->`, `---`, `-.->`, `==>`, `--o`, `<-->`, `~~~`...
const LINK = /^\s*([<ox])?(-{2,}|={2,}|-\.+-|~{3,})([>ox])?/
const PIPE_TEXT = /^\s*\|("[^"]*"|[^|]*)\|/

function lineOfLink(s) {
  if (s.includes('.')) return 'dotted'
  return LINES[s[0]]
}

// Lê uma cadeia de nós e setas a partir de `stmt` (texto e posição).
// Retorna { mentions: [{ id, label?, shape?, start, end }], edges } ou { error: mensagem }.
function parseChain(text, offset) {
  let i = 0
  const rest = () => text.slice(i)
  const skipWs = () => {
    while (i < text.length && /\s/.test(text[i])) i++
  }
  const mentions = []

  const readNode = () => {
    skipWs()
    const m = ID.exec(rest())
    if (!m) return null
    const start = i
    i += m[0].length
    const node = { id: m[0], start: offset + start }
    // `@{ shape: x, label: "y" }`
    if (text.startsWith('@{', i)) {
      const close = text.indexOf('}', i)
      if (close < 0) return { error: 'Faltou fechar o "@{"' }
      const body = text.slice(i + 2, close)
      const shape = /\bshape\s*:\s*([\w-]+)/.exec(body)
      const label = /\blabel\s*:\s*("(?:[^"]*)"|[^,}]+)/.exec(body)
      node.shape = (shape && NEW_SHAPES[shape[1].toLowerCase()]) || 'rect'
      if (label) node.label = cleanLabel(label[1])
      i = close + 1
    } else {
      for (const [open, closes, shape] of SHAPES) {
        if (!text.startsWith(open, i)) continue
        let j = i + open.length
        let body
        // Rótulo entre aspas pode ter qualquer coisa, até o fechamento.
        const q = /^\s*"/.exec(text.slice(j))
        if (q) {
          const endQ = text.indexOf('"', j + q[0].length)
          if (endQ < 0) return { error: 'Faltou fechar as aspas do rótulo' }
          body = text.slice(j, endQ + 1)
          j = endQ + 1
          while (j < text.length && /\s/.test(text[j])) j++
        }
        let found = null
        for (const c of closes) {
          const at = body !== undefined ? (text.startsWith(c, j) ? j : -1) : text.indexOf(c, j)
          if (at >= 0 && (found === null || at < found.at)) found = { at, c }
        }
        if (!found) return { error: `Faltou fechar o "${open}" do nó ${node.id}` }
        if (body === undefined) body = text.slice(j, found.at)
        node.shape = TRAPEZOID[shape + found.c] ?? shape
        node.label = cleanLabel(body)
        i = found.at + found.c.length
        break
      }
    }
    // Classe no fim (`:::destaque`): ignorada.
    const cls = /^:::[\w-]+/.exec(rest())
    if (cls) i += cls[0].length
    node.end = offset + i
    mentions.push(node)
    return node
  }

  const readGroup = () => {
    const first = readNode()
    if (!first || first.error) return first
    const group = [first]
    for (;;) {
      const amp = /^\s*&/.exec(rest())
      if (!amp) return group
      i += amp[0].length
      const n = readNode()
      if (!n) return { error: 'Faltou um nó depois do "&"' }
      if (n.error) return n
      group.push(n)
    }
  }

  const readLink = () => {
    const start = i
    let m = TEXT_LINK.exec(rest())
    if (m) {
      i += m[0].length
      const close = m[4]
      const line = m[2] === '==' ? 'thick' : m[2] === '-.' || close.startsWith('.') ? 'dotted' : 'solid'
      return { line, startHead: m[1] ? HEADS[m[1]] : null, endHead: m[5] ? HEADS[m[5]] : null, label: cleanLabel(m[3]), start }
    }
    m = LINK.exec(rest())
    if (!m) return null
    i += m[0].length
    const link = {
      line: lineOfLink(m[2]),
      startHead: m[1] ? HEADS[m[1]] : null,
      endHead: m[3] ? HEADS[m[3]] : null,
      label: null,
      start,
    }
    const p = PIPE_TEXT.exec(rest())
    if (p) {
      i += p[0].length
      link.label = cleanLabel(p[1]) || null
    }
    return link
  }

  const edges = []
  let left = readGroup()
  if (!left) return { error: 'Não entendi esta linha' }
  if (left.error) return left
  for (;;) {
    skipWs()
    if (i >= text.length) break
    const link = readLink()
    if (!link) return { error: 'Não entendi esta linha' }
    const right = readGroup()
    if (!right) return { error: 'Faltou o nó depois da seta' }
    if (right.error) return right
    for (const a of left) {
      for (const b of right) {
        const { start, ...rest } = link
        edges.push({ from: a.id, to: b.id, ...rest, start: offset + start, end: offset + i })
      }
    }
    left = right
  }
  return { mentions, edges }
}

// `subgraph id [Título]`, `subgraph "Título"` ou `subgraph Título com espaços`.
function parseSubgraphHead(rest) {
  const s = rest.trim()
  if (!s) return null
  const m = /^([\p{L}\p{N}_-]+)\s*\[(.*)\]$/u.exec(s)
  if (m) return { id: m[1], label: cleanLabel(m[2]) }
  if (s.startsWith('"')) {
    const label = cleanLabel(s)
    return { id: label, label }
  }
  return { id: s, label: s }
}

export function parseFlow(text) {
  const code = blank(text)
  const warnings = []
  const nodes = new Map()
  const edges = []
  const subgraphs = []
  const stack = [] // subgraphs abertos (ids)
  let direction = 'TB'
  let seenHeader = false

  for (const st of statements(code)) {
    const warn = (message) => warnings.push({ message, start: st.start, end: st.end })
    let t = st.text
    let offset = st.start
    if (!seenHeader) {
      const h = HEADER.exec(t)
      if (!h) {
        warn('Esperava "flowchart" ou "graph" na primeira linha')
        seenHeader = true
        continue
      }
      seenHeader = true
      if (h[2]) {
        const d = DIRECTIONS[h[2].toUpperCase()]
        if (d) direction = d
        else warn(`Direção "${h[2]}" desconhecida (use TD, LR, BT ou RL)`)
      }
      const after = t.slice(h[0].length)
      if (!after.trim()) continue
      offset += t.length - after.trimStart().length
      t = after.trim()
    }

    if (IGNORED.test(t)) continue
    const sub = /^subgraph\b(.*)$/i.exec(t)
    if (sub) {
      const head = parseSubgraphHead(sub[1])
      if (!head) {
        warn('Subgraph sem nome')
        continue
      }
      if (subgraphs.some((s) => s.id === head.id)) warn(`Subgraph "${head.id}" definido mais de uma vez`)
      subgraphs.push({ ...head, parent: stack.at(-1) ?? null, start: st.start, end: st.end })
      stack.push(head.id)
      continue
    }
    if (/^end$/i.test(t)) {
      if (!stack.length) warn('"end" sem "subgraph"')
      else stack.pop()
      continue
    }

    const res = parseChain(t, offset)
    if (res.error) {
      warn(res.error)
      continue
    }
    for (const m of res.mentions) {
      const span = { start: m.start, end: m.end }
      const n = nodes.get(m.id)
      if (!n) {
        nodes.set(m.id, {
          id: m.id,
          label: m.label ?? m.id,
          shape: m.shape ?? 'rect',
          parent: stack.at(-1) ?? null,
          explicit: !!m.shape,
          ...span,
          spans: [span],
        })
      } else {
        n.spans.push(span)
        if (m.shape) {
          // Redefinir com forma vale a última; a posição passa a ser a da definição.
          if (!n.explicit) Object.assign(n, span)
          n.shape = m.shape
          n.label = m.label ?? m.id
          n.explicit = true
        }
      }
    }
    edges.push(...res.edges)
  }

  for (const id of stack) {
    const s = subgraphs.find((x) => x.id === id)
    warnings.push({ message: `Faltou o "end" do subgraph "${id}"`, start: s.start, end: s.end })
  }

  // Seta para um subgraph (A --> grupo): o dmgo não desenha; o nó fantasma sai.
  const groupIds = new Set(subgraphs.map((s) => s.id))
  const kept = []
  for (const e of edges) {
    if (groupIds.has(e.from) || groupIds.has(e.to)) {
      warnings.push({ message: 'Seta ligada a um subgraph não é desenhada', start: e.start, end: e.end })
    } else kept.push(e)
  }
  for (const id of groupIds) {
    const n = nodes.get(id)
    if (n && !n.explicit) nodes.delete(id)
  }

  warnings.sort((a, b) => a.start - b.start)
  return {
    kind: 'flow',
    direction,
    nodes: [...nodes.values()].map((n) => {
      delete n.explicit
      return n
    }),
    edges: kept,
    subgraphs,
    warnings,
  }
}

// Nó cuja menção contém a posição `pos` do texto, ou null.
export function nodeAt(nodes, pos) {
  const n = nodes.find((n) => n.spans.some((s) => s.start <= pos && pos <= s.end))
  return n ? n.id : null
}
