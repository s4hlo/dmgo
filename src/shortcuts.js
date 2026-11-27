// Atalhos de teclado: a tabela mostrada no painel "?" e a tradução de um
// keydown numa ação. As funções de texto do editor ficam aqui também, puras.

// Lista exibida no painel de ajuda, na ordem em que aparece.
export const SHORTCUTS = [
  {
    group: 'Canvas',
    items: [
      { keys: ['F'], label: 'Centralizar diagrama' },
      { keys: ['Shift', 'F'], label: 'Centralizar o banco selecionado' },
      { keys: ['+'], label: 'Aumentar zoom' },
      { keys: ['−'], label: 'Diminuir zoom' },
      { keys: ['0'], label: 'Voltar o zoom para 100%' },
      { keys: ['/'], label: 'Buscar tabela' },
      { keys: ['M'], label: 'Mostrar/esconder o minimapa' },
      { keys: ['1…9'], label: 'Ir para o banco 1 a 9' },
    ],
  },
  {
    group: 'Geral',
    items: [
      { keys: ['Ctrl', 'B'], label: 'Mostrar/esconder o SQL' },
      { keys: ['Ctrl', 'E'], label: 'Alternar o foco entre editor e canvas' },
      { keys: ['Ctrl', 'Z'], label: 'Desfazer' },
      { keys: ['Ctrl', 'Shift', 'Z'], label: 'Refazer (ou Ctrl+Y)' },
      { keys: ['?'], label: 'Mostrar estes atalhos' },
    ],
  },
  {
    group: 'Editor SQL',
    items: [
      { keys: ['Tab'], label: 'Indentar (as linhas selecionadas)' },
      { keys: ['Shift', 'Tab'], label: 'Tirar indentação' },
      { keys: ['Ctrl', '/'], label: 'Comentar/descomentar com --' },
      { keys: ['Ctrl', 'Enter'], label: 'Mostrar no canvas a tabela do cursor' },
    ],
  },
]

// Campo de texto com foco: atalhos de uma tecla só ficam desligados.
export const isTyping = (el) =>
  el?.tagName === 'INPUT' || el?.tagName === 'TEXTAREA' || el?.tagName === 'SELECT' || !!el?.isContentEditable

// Ação de um keydown, ou null. Ações: undo, redo, toggleSide, toggleFocus,
// { bank: n } (0-based), fit, fitActive, zoomIn, zoomOut, zoomReset, search,
// toggleMinimap, help. Ctrl+Enter, Tab e Ctrl+/ são do editor (App.onKeyDown).
export function shortcutFor(e) {
  if (e.isComposing) return null
  const mod = e.ctrlKey || e.metaKey
  const k = e.key.toLowerCase()

  if (mod && !e.altKey) {
    // Num <input> (renomear aba, busca) fica o desfazer nativo do navegador.
    if (e.target?.tagName !== 'INPUT') {
      if (k === 'z') return e.shiftKey ? 'redo' : 'undo'
      if (k === 'y' && !e.shiftKey) return 'redo'
    }
    if (k === 'b' && !e.shiftKey) return 'toggleSide'
    if (k === 'e' && !e.shiftKey) return 'toggleFocus'
    return null
  }

  if (e.altKey || isTyping(e.target)) return null
  if (/^[1-9]$/.test(k)) return { bank: Number(k) - 1 }
  if (k === 'f') return e.shiftKey ? 'fitActive' : 'fit'
  if (k === 'm' && !e.shiftKey) return 'toggleMinimap'
  if (k === '+' || k === '=') return 'zoomIn'
  if (k === '-' || k === '_') return 'zoomOut'
  if (k === '0' && !e.shiftKey) return 'zoomReset'
  if (k === '/') return 'search'
  if (k === '?') return 'help'
  return null
}

const INDENT = '  '

// Início e fim (exclusivo) do bloco de linhas tocado pela seleção. Uma
// seleção que termina no começo de uma linha não inclui essa linha.
function lineBlock(text, start, end) {
  const from = text.lastIndexOf('\n', start - 1) + 1
  const last = end > start && text[end - 1] === '\n' ? end - 1 : end
  const nl = text.indexOf('\n', last)
  return { from, to: nl === -1 ? text.length : nl }
}

// Troca as linhas do bloco por `fn(linha)` e ajusta a seleção: o início anda
// com a primeira linha, o fim com o total. Retorna { text, start, end }.
function mapLines(text, start, end, fn) {
  const { from, to } = lineBlock(text, start, end)
  const lines = text.slice(from, to).split('\n')
  const out = lines.map(fn)
  const firstDelta = out[0].length - lines[0].length
  const total = out.join('\n').length - (to - from)
  const s = Math.max(from, start + firstDelta)
  return {
    text: text.slice(0, from) + out.join('\n') + text.slice(to),
    start: s,
    end: Math.max(s, end + total),
  }
}

// Tab: sem quebra de linha na seleção, troca a seleção por dois espaços; com
// várias linhas, indenta todas (menos as vazias). Shift+Tab tira até dois
// espaços do começo de cada linha.
export function indent(text, start, end, outdent = false) {
  if (outdent) return mapLines(text, start, end, (l) => l.slice(Math.min(INDENT.length, /^ */.exec(l)[0].length)))
  if (!text.slice(start, end).includes('\n')) {
    const at = start + INDENT.length
    return { text: text.slice(0, start) + INDENT + text.slice(end), start: at, end: at }
  }
  return mapLines(text, start, end, (l) => (l.trim() ? INDENT + l : l))
}

// Ctrl+/: se todas as linhas não vazias já são comentário (`marker`: "--" no
// SQL, "%%" no fluxograma), tira o comentário; senão comenta todas, na menor
// indentação do bloco.
export function toggleComment(text, start, end, marker = '--') {
  const { from, to } = lineBlock(text, start, end)
  const filled = text.slice(from, to).split('\n').filter((l) => l.trim())
  if (filled.length === 0) return { text, start, end }
  if (filled.every((l) => l.trimStart().startsWith(marker))) {
    return mapLines(text, start, end, (l) => l.replace(new RegExp(`^(\\s*)${marker} ?`), '$1'))
  }
  const pad = Math.min(...filled.map((l) => /^\s*/.exec(l)[0].length))
  return mapLines(text, start, end, (l) => (l.trim() ? `${l.slice(0, pad)}${marker} ${l.slice(pad)}` : l))
}
