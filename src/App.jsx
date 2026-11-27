import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Diagram from './Diagram.jsx'
import Editor from './Editor.jsx'
import Tabs from './Tabs.jsx'
import Warnings from './Warnings.jsx'
import Splitter from './Splitter.jsx'
import ShareMenu from './ShareMenu.jsx'
import ExamplesMenu from './ExamplesMenu.jsx'
import ShortcutsHelp from './ShortcutsHelp.jsx'
import { EXAMPLES, TOUR_SQL } from './examples.js'
import { bankName, hasContent, nextName, withSql } from './banks.js'
import { bankLayout, organize, pinnedArea, schemaColor, schemaOf } from './layout.js'
import { parseSQL } from './parser.js'
import { mermaidKind, nodeAt, parseFlow } from './flowParser.js'
import { parseState } from './stateParser.js'
import { tableAt } from './navigate.js'
import { decodeBanks, encodeBanks, shareUrl } from './share.js'
import { createHistory, push, redo, replace, undo } from './history.js'
import { indent, shortcutFor, toggleComment } from './shortcuts.js'
import './App.css'




function load(name, fallback) {
  try {
    const v = localStorage.getItem(`dmgo:${name}`)
    return v == null ? fallback : JSON.parse(v)
  } catch {
    return fallback
  }
}

function save(name, value) {
  try {
    localStorage.setItem(`dmgo:${name}`, JSON.stringify(value))
  } catch {
    // Armazenamento indisponível: segue sem persistir.
  }
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)

const newBank = (banks, name = nextName(banks, 'Banco', true), sql = '') => ({
  id: newId(),
  name,
  sql,
  visible: true,
  positions: {},
  groups: [],
  collapsed: [], // tabelas mostrando só as chaves
  offset: null, // posicionado pelo Diagram quando aparecer
})

// Bancos salvos; na primeira vez, o SQL antigo (chaves sql/positions/groups) vira o "Banco 1".
function initialBanks() {
  const saved = load('banks', null)
  if (Array.isArray(saved) && saved.length) return saved
  return [
    {
      id: newId(),
      name: 'Banco 1',
      sql: load('sql', TOUR_SQL),
      visible: true,
      positions: load('positions', {}),
      groups: load('groups', []),
      offset: { x: 0, y: 0 },
    },
  ]
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

// Cache do parse por texto: mover tabelas não reparseia nenhum banco.
// Texto que começa com `flowchart`/`graph` é fluxograma Mermaid, com
// `stateDiagram` é diagrama de estados (desenhado como fluxograma); o resto é SQL.
const PARSERS = { flowchart: parseFlow, state: parseState }
const parsed = new Map()
function parse(sql) {
  let schema = parsed.get(sql)
  if (!schema) {
    schema = (PARSERS[mermaidKind(sql)] ?? parseSQL)(sql)
    parsed.set(sql, schema)
    if (parsed.size > 50) parsed.delete(parsed.keys().next().value)
  }
  return schema
}

export default function App() {
  // `banks` vive num histórico; `key` agrupa edições seguidas num passo só de desfazer.
  const [hist, setHist] = useState(() => createHistory(initialBanks()))
  const banks = hist.present
  const setBanks = useCallback(
    (fn, key = null) => setHist((h) => push(h, fn(h.present), key, Date.now())),
    [],
  )
  const [activeId, setActiveId] = useState(() => load('activeId', null))
  const editorRef = useRef(null)
  const sideRef = useRef(null)
  const canvasRef = useRef(null)
  // Largura do editor em px; null = padrão do CSS (38%).
  const [sideWidth, setSideWidth] = useState(() => load('sideWidth', null))
  useEffect(() => save('sideWidth', sideWidth), [sideWidth])
  // Painel do SQL (abas, editor e avisos) recolhido: o canvas ocupa a tela toda.
  const [sideHidden, setSideHidden] = useState(() => load('sideHidden', false))
  useEffect(() => save('sideHidden', sideHidden), [sideHidden])
  // Cursor do editor ({ bankId, pos }) e trecho a selecionar quando a aba abrir.
  const [caret, setCaret] = useState(null)
  const pendingReveal = useRef(null)

  const active = banks.find((b) => b.id === activeId) ?? banks[0]
  const schema = parse(active.sql)
  const flow = schema.kind === 'flow'
  const schemas = useMemo(
    () => (schema.kind === 'flow' ? [] : [...new Set(schema.tables.map(schemaOf).filter((s) => s !== null))]),
    [schema],
  )
  const grouped = new Set(active.groups)
  const viewCount = flow ? 0 : schema.tables.filter((t) => t.view).length
  const tableCount = flow ? 0 : schema.tables.length - viewCount
  // Item do texto (tabela ou nó) que contém a posição `pos`, ou null.
  const itemAt = (s, pos) => (s.kind === 'flow' ? nodeAt(s.nodes, pos) : tableAt(s.tables, pos))

  const warningCounts = Object.fromEntries(banks.map((b) => [b.id, parse(b.sql).warnings.length]))

  const visible = useMemo(
    () => banks.filter((b) => b.visible).map((b) => ({ ...b, schema: parse(b.sql) })),
    [banks],
  )

  // A seleção espera o Editor da aba certa estar montado (roda após cada render).
  useEffect(() => {
    const p = pendingReveal.current
    if (!p || p.bankId !== active.id || !editorRef.current) return
    pendingReveal.current = null
    editorRef.current.reveal(p.start, p.end)
  })

  const focus =
    caret && caret.bankId === active.id
      ? { bankId: active.id, table: itemAt(schema, caret.pos) }
      : null

  const openTable = (bankId, tableKey) => {
    const bank = banks.find((b) => b.id === bankId)
    const s = bank && parse(bank.sql)
    const t = s && (s.kind === 'flow' ? s.nodes.find((n) => n.id === tableKey) : s.tables.find((t) => t.name.toLowerCase() === tableKey))
    if (!t) return
    pendingReveal.current = { bankId, start: t.start, end: t.end }
    setActiveId(bankId)
    setCaret({ bankId, pos: t.start })
  }

  useEffect(() => save('banks', banks), [banks])
  useEffect(() => save('activeId', active.id), [active.id])

  const update = (id, fn, key = null) =>
    setBanks((bs) => bs.map((b) => (b.id === id ? { ...b, ...fn(b) } : b)), key)
  const updateActive = (fn, key = null) => update(active.id, fn, key)

  // Atalhos globais (a tabela fica em shortcuts.js). O listener é um só; a
  // ref aponta sempre para o handler do último render, com o estado atual.
  const [helpOpen, setHelpOpen] = useState(false)
  const closeHelp = useCallback(() => setHelpOpen(false), [])
  const onShortcut = useRef(null)
  onShortcut.current = (e) => {
    const action = shortcutFor(e)
    if (!action) return
    const canvas = canvasRef.current
    if (action.bank !== undefined) {
      if (!banks[action.bank]) return
      setActiveId(banks[action.bank].id)
    } else if (action === 'undo') setHist(undo)
    else if (action === 'redo') setHist(redo)
    else if (action === 'toggleSide') setSideHidden((h) => !h)
    else if (action === 'toggleFocus') toggleFocus()
    else if (action === 'help') setHelpOpen(true)
    else if (action === 'search') canvas?.openSearch()
    else canvas?.[action]() // fit, fitActive, zoomIn, zoomOut, zoomReset, toggleMinimap
    e.preventDefault()
  }
  // Ctrl+E: do editor vai para o canvas (tira o foco, e as teclas de uma letra
  // passam a valer); de qualquer outro lugar vai para o editor, abrindo o painel.
  const focusEditor = useRef(false)
  const toggleFocus = () => {
    if (editorRef.current?.isFocused()) {
      document.activeElement.blur()
      return
    }
    if (sideHidden) {
      focusEditor.current = true // o Editor ainda vai montar
      setSideHidden(false)
    } else editorRef.current?.focus()
  }
  useEffect(() => {
    if (!focusEditor.current || !editorRef.current) return
    focusEditor.current = false
    editorRef.current.focus()
  })
  useEffect(() => {
    const onKey = (e) => onShortcut.current(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Agrupar reorganiza as tabelas do banco. Desagrupar só tira a caixa: a
  // posição atual de todas as tabelas fica gravada, então nada se mexe.
  const toggleGroup = (s) =>
    updateActive((b) => {
      if (!b.groups.includes(s)) return { groups: [...b.groups, s], positions: {} }
      const { layout } = bankLayout(parse(b.sql), b.groups, b.positions, b.collapsed ?? [], b.layoutMode)
      const positions = Object.fromEntries([...layout].map(([k, l]) => [k, { x: l.x, y: l.y }]))
      return { groups: b.groups.filter((x) => x !== s), positions }
    })

  // Recolher uma tabela (só PK/FK) ou todas as do banco ativo de uma vez.
  const toggleCollapse = useCallback(
    (id, k) =>
      setBanks((bs) =>
        bs.map((b) => {
          if (b.id !== id) return b
          const cur = b.collapsed ?? []
          return { ...b, collapsed: cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k] }
        }),
      ),
    [setBanks],
  )
  const toggleAllCollapsed = useCallback(
    (id) =>
      setBanks((bs) =>
        bs.map((b) => {
          if (b.id !== id) return b
          const s = parse(b.sql)
          if (s.kind === 'flow') return b
          const keys = s.tables.map((t) => t.name.toLowerCase())
          const all = keys.length > 0 && keys.every((k) => b.collapsed?.includes(k))
          return { ...b, collapsed: all ? [] : keys }
        }),
      ),
    [setBanks],
  )

  // Abrir um link #b=...: os bancos dele entram como abas novas.
  useEffect(() => {
    if (!location.hash.startsWith('#b=')) return
    const data = location.hash.slice(3)
    history.replaceState(null, '', location.pathname + location.search)
    decodeBanks(data).then(
      (shared) => {
        if (shared.length === 0) return
        const fresh = shared.map((b) => ({ ...b, id: newId(), offset: null }))
        setBanks((bs) => [...bs, ...fresh])
        setActiveId(fresh[0].id)
      },
      () => window.alert('Link inválido: não deu para ler os bancos.'),
    )
  }, [setBanks])

  const [shareLabel, setShareLabel] = useState(null)
  const share = async () => {
    const url = shareUrl(await encodeBanks(banks.filter((b) => b.visible)))
    try {
      await navigator.clipboard.writeText(url)
      const kb = Math.round(url.length / 1024)
      setShareLabel(url.length > 8000 ? `Link copiado (grande: ${kb} KB)` : 'Link copiado')
    } catch {
      window.prompt('Copie o link:', url)
    }
    setTimeout(() => setShareLabel(null), 2000)
  }

  // "Exemplos" abre o SQL escolhido numa aba nova e enquadra o canvas.
  const [fitKey, setFitKey] = useState(0)
  const loadExample = (example) => {
    const bank = newBank(banks, nextName(banks, example.name), example.sql)
    setBanks((bs) => [...bs, bank])
    setActiveId(bank.id)
    setFitKey((k) => k + 1)
  }

  const addBank = () => {
    const bank = newBank(banks)
    setBanks((bs) => [...bs, bank])
    setActiveId(bank.id)
  }

  const closeBank = (id) => {
    const i = banks.findIndex((b) => b.id === id)
    const bank = banks[i]
    if (bank.sql.trim() && !window.confirm(`Fechar "${bankName(bank)}"? O SQL dele será perdido.`)) return
    const rest = banks.filter((b) => b.id !== id)
    if (rest.length === 0) {
      const fresh = newBank([])
      setBanks(() => [fresh])
      setActiveId(fresh.id)
      return
    }
    setBanks(() => rest)
    if (id === active.id) setActiveId((rest[i] ?? rest[i - 1]).id)
  }

  const onMove = useCallback(
    (id, updates) =>
      setBanks(
        (bs) => bs.map((b) => (b.id === id ? { ...b, positions: { ...b.positions, ...updates } } : b)),
        `move:${id}`,
      ),
    [setBanks],
  )
  const onMoveBank = useCallback(
    (id, offset) => setBanks((bs) => bs.map((b) => (b.id === id ? { ...b, offset } : b)), `bank:${id}`),
    [setBanks],
  )
  // Organiza as tabelas do alvo no modo pedido, gravando as posições num passo
  // só de desfazer. Alvo: { kind: 'schema', bankId, schema } | { kind: 'bank',
  // bankId } | { kind: 'canvas' } (todos os bancos visíveis).
  const onOrganize = useCallback(
    (target, mode) =>
      setBanks((bs) =>
        bs.map((b) => {
          const hit = target.kind === 'canvas' ? b.visible : b.id === target.bankId
          if (!hit) return b
          const s = parse(b.sql)
          if (!hasContent(s)) return b
          // Fluxograma: organizar é voltar para o layout automático (dagre).
          if (s.kind === 'flow') return target.kind === 'schema' ? b : { ...b, positions: {} }
          const { layout } = bankLayout(s, b.groups, b.positions, b.collapsed ?? [], b.layoutMode)
          const keys = [...layout.keys()].filter(
            (k) => target.kind !== 'schema' || schemaOf(layout.get(k).table) === target.schema,
          )
          if (keys.length === 0) return b
          return {
            ...b,
            positions: { ...b.positions, ...organize(layout, s, keys, mode, pinnedArea(b.pinned)) },
            ...(target.kind === 'schema' ? {} : { layoutMode: mode }),
          }
        }),
      ),
    [setBanks],
  )
  const onPin = useCallback(
    (id, pinned) => setBanks((bs) => bs.map((b) => (b.id === id ? { ...b, pinned } : b))),
    [setBanks],
  )
  // Posição automática de banco novo: não é um passo de desfazer.
  const onPlace = useCallback(
    (offsets) =>
      setHist((h) => replace(h, h.present.map((b) => (offsets[b.id] ? { ...b, offset: offsets[b.id] } : b)))),
    [],
  )

  // Editor: Tab/Shift+Tab indentam e Ctrl+/ comenta as linhas da seleção;
  // Ctrl+Enter centraliza no canvas a tabela onde está o cursor.
  const onKeyDown = (e) => {
    const el = e.target
    const { selectionStart: s, selectionEnd: end } = el
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
      e.preventDefault()
      const t = itemAt(schema, s)
      if (t) canvasRef.current?.centerTable(active.id, t)
      return
    }
    let out
    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) out = indent(active.sql, s, end, e.shiftKey)
    else if (e.key === '/' && (e.ctrlKey || e.metaKey) && !e.altKey) out = toggleComment(active.sql, s, end, flow ? '%%' : '--')
    else return
    e.preventDefault()
    if (out.text !== active.sql) updateActive((b) => withSql(b, out.text), `sql:${active.id}`)
    requestAnimationFrame(() => el.setSelectionRange(out.start, out.end))
  }

  return (
    <div className="app">
      <header>
        <button
          type="button"
          className="side-toggle"
          onClick={() => setSideHidden((h) => !h)}
          aria-pressed={!sideHidden}
          aria-label={sideHidden ? 'Mostrar o SQL' : 'Esconder o SQL'}
          title={`${sideHidden ? 'Mostrar o SQL' : 'Esconder o SQL'} (Ctrl+B)`}
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <rect x="1.5" y="2.5" width="13" height="11" rx="2" />
            <line x1="6" y1="2.5" x2="6" y2="13.5" />
            {!sideHidden && <rect className="fill" x="1.5" y="2.5" width="4.5" height="11" rx="2" />}
          </svg>
        </button>
        <h1>dmgo</h1>
        <span className="stats">
          {bankName(active)}:{' '}
          {flow ? (
            <>
              {schema.diagram === 'state' ? (
                <>
                  {plural(schema.nodes.filter((n) => n.label).length, 'estado', 'estados')} ·{' '}
                  {plural(schema.edges.length, 'transição', 'transições')}
                </>
              ) : (
                <>
                  {plural(schema.nodes.length, 'nó', 'nós')} · {plural(schema.edges.length, 'ligação', 'ligações')}
                </>
              )}
            </>
          ) : (
            <>
              {plural(tableCount, 'tabela', 'tabelas')} ·{' '}
              {viewCount > 0 && <>{plural(viewCount, 'view', 'views')} · </>}
              {plural(schema.refs.length, 'relação', 'relações')}
            </>
          )}
        </span>
        {schemas.length > 0 && (
          <div className="groups" role="group" aria-label="Agrupar por schema">
            <span>Agrupar:</span>
            {schemas.map((s) => (
              <button
                key={s}
                type="button"
                className="chip"
                aria-pressed={grouped.has(s)}
                style={{ '--group': schemaColor(schemas, s) }}
                onClick={() => toggleGroup(s)}
              >
                {s}
              </button>
            ))}
          </div>
        )}
        <ShareMenu
          label={shareLabel}
          canShare={visible.length > 0}
          canExport={visible.some((b) => hasContent(b.schema))}
          onShare={share}
          onExport={(format) => canvasRef.current?.exportAs(format)}
        />
      </header>
      <main>
        {!sideHidden && (
          <div className="side" ref={sideRef} style={sideWidth ? { width: sideWidth } : undefined}>
            <Tabs
              banks={banks}
              activeId={active.id}
              onSelect={setActiveId}
              onToggle={(id) => update(id, (b) => ({ visible: !b.visible }))}
              onRename={(id, name) => update(id, () => ({ name }))}
              onClose={closeBank}
              onAdd={addBank}
              warningCounts={warningCounts}
            />
            <Editor
              key={active.id}
              value={active.sql}
              flow={flow}
              onChange={(e) => updateActive((b) => withSql(b, e.target.value), `sql:${active.id}`)}
              onKeyDown={onKeyDown}
              onCaret={(pos) => setCaret({ bankId: active.id, pos })}
              ref={editorRef}
            />
            <Warnings
              sql={active.sql}
              warnings={schema.warnings}
              onReveal={(start, end) => editorRef.current?.reveal(start, end)}
            />
          </div>
        )}
        {!sideHidden && (
          <Splitter sideRef={sideRef} width={sideWidth} onChange={setSideWidth} onReset={() => setSideWidth(null)} />
        )}
        <Diagram
          banks={visible}
          activeId={active.id}
          focus={focus}
          fitKey={fitKey}
          onSelect={setActiveId}
          onOpenTable={openTable}
          onMove={onMove}
          onMoveBank={onMoveBank}
          onPlace={onPlace}
          onToggleCollapse={toggleCollapse}
          onToggleAllCollapsed={toggleAllCollapsed}
          onPin={onPin}
          onOrganize={onOrganize}
          canvasRef={canvasRef}
        />
        {/* Temporário: fora do caminho até ganhar um lugar definitivo. */}
        <div className="examples-corner">
          <ExamplesMenu examples={EXAMPLES} onPick={loadExample} />
          <button
            type="button"
            className="share-button help-button"
            onClick={() => setHelpOpen(true)}
            title="Atalhos de teclado (?)"
            aria-label="Atalhos de teclado"
          >
            ?
          </button>
        </div>
      </main>
      {helpOpen && <ShortcutsHelp onClose={closeHelp} />}
    </div>
  )
}
