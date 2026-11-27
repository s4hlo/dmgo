import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import Bank from './Bank.jsx'
import FlowBank from './FlowBank.jsx'
import { flowBankLayout } from './flowLayout.js'
import { hasContent } from './banks.js'
import Minimap from './Minimap.jsx'
import { BANK_GAP, BANK_LABEL, BANK_PAD, GROUP_LABEL, GROUP_PAD, MODES, bankLayout, schemaOf, worldBox } from './layout.js'
import { searchTables } from './navigate.js'
import { PIN_PATH } from './Bank.jsx'
import { downloadPng, downloadSvg, exportName, exportSvg } from './export.js'

const MODE_LABELS = {
  relations: 'Por relações',
  schema: 'Por schema',
  'grid-sql': 'Em grade (ordem do SQL)',
  'grid-az': 'Em grade (A–Z)',
}

const MIN_ZOOM = 0.2
const MAX_ZOOM = 3
const FIT_PAD = 40
const clampZoom = (k) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k))

// Vista que enquadra `world` num canvas width×height, sem passar de 100%.
function fitView(world, width, height) {
  if (!world) return { x: 0, y: 0, k: 1 }
  const k = clampZoom(Math.min(1, (width - FIT_PAD * 2) / world.width, (height - FIT_PAD * 2) / world.height))
  return { k, x: (width - world.width * k) / 2 - world.x * k, y: (height - world.height * k) / 2 - world.y * k }
}

const unionBox = (a, b) => {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  }
}

// Num banco fixado, limita o deslocamento (dx, dy) das tabelas `keys` para que
// elas (com a borda do grupo de schema, se houver) fiquem dentro da moldura.
function pinnedLimits(v, keys) {
  const inGroup = new Set(v.groups.flatMap((g) => g.members))
  const ext = keys.map((k) => {
    const l = v.layout.get(k)
    const pad = inGroup.has(k) ? GROUP_PAD : 0
    const top = inGroup.has(k) ? GROUP_PAD + GROUP_LABEL : 0
    return { x1: l.x - pad, y1: l.y - top, x2: l.x + l.width + pad, y2: l.y + l.height + pad }
  })
  const b = v.box
  const range = (lo, hi) => [lo, Math.max(lo, hi)]
  return {
    x: range(b.x + BANK_PAD - Math.min(...ext.map((e) => e.x1)), b.x + b.width - BANK_PAD - Math.max(...ext.map((e) => e.x2))),
    y: range(
      b.y + BANK_LABEL + BANK_PAD - Math.min(...ext.map((e) => e.y1)),
      b.y + b.height - BANK_PAD - Math.max(...ext.map((e) => e.y2)),
    ),
  }
}

const clamp = (n, [lo, hi]) => Math.min(hi, Math.max(lo, n))

const MINIMAP_STORE = 'dmgo:minimapHidden'
function loadMinimapHidden() {
  try {
    return localStorage.getItem(MINIMAP_STORE) === 'true'
  } catch {
    return false
  }
}

// Multiplica o zoom por `factor` mantendo fixo o ponto (px, py) da tela.
const zoomAt = (factor, px, py) => (v) => {
  const k = clampZoom(v.k * factor)
  return { k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k }
}

// Canvas com os bancos visíveis. Cada item de `banks` traz o `schema` já
// parseado. Callbacks:
//   onMove(bankId, { tabela: { x, y } })  posições relativas ao banco
//   onMoveBank(bankId, { x, y })          nova origem do banco
//   onPlace({ bankId: { x, y } })         origem escolhida para bancos ainda sem posição
//   onSelect(bankId)                      clique em qualquer parte de um banco
//   onOpenTable(bankId, tabela)           clique (sem arrastar) numa tabela
//   onToggleCollapse(bankId, tabela)      recolhe/expande a tabela (só chaves)
//   onToggleAllCollapsed(bankId)          recolhe/expande todas as tabelas do banco
//   onPin(bankId, box | null)             fixa a moldura do banco (box relativo ao banco) ou solta
// `focus`: { bankId, table } destacada pelo cursor do editor, ou null.
// `fitKey`: mudar o valor enquadra todos os bancos de novo.
// `canvasRef`: recebe { exportAs(format), fit, fitActive, zoomIn, zoomOut, zoomReset,
// openSearch, toggleMinimap, centerTable(bankId, tabela) } para o header baixar
// 'png'/'svg' e para os atalhos de teclado.
export default function Diagram({
  banks,
  activeId,
  focus,
  fitKey = 0,
  onMove,
  onMoveBank,
  onPlace,
  onSelect,
  onOpenTable,
  onToggleCollapse,
  onToggleAllCollapsed,
  onPin,
  onOrganize,
  canvasRef,
}) {
  const svgRef = useRef(null)
  const wrapRef = useRef(null)
  const drag = useRef(null)
  const contentRef = useRef(null)
  const [tip, setTip] = useState(null)
  // Menu do botão direito: { target, x, y } em coordenadas do container.
  // target: { kind: 'schema', bankId, schema } | { kind: 'bank', bankId } | { kind: 'canvas' }.
  const [menu, setMenu] = useState(null)
  const menuRef = useRef(null)
  const [view, setView] = useState({ x: 0, y: 0, k: 1 })
  const [query, setQuery] = useState('')
  const [hit, setHit] = useState(0)
  const [searchOpen, setSearchOpen] = useState(false)
  const searchRef = useRef(null)
  const [minimapHidden, setMinimapHidden] = useState(loadMinimapHidden)
  useEffect(() => {
    try {
      localStorage.setItem(MINIMAP_STORE, String(minimapHidden))
    } catch {
      // Armazenamento indisponível: segue sem persistir.
    }
  }, [minimapHidden])
  const [size, setSize] = useState({ width: 0, height: 0 })
  // Durante a exportação (um render só): tabelas todas abertas e sem o botão de recolher.
  const [exporting, setExporting] = useState(false)

  // Tamanho do canvas, para o minimapa.
  useEffect(() => {
    const svg = svgRef.current
    const ro = new ResizeObserver(() => {
      const { width, height } = svg.getBoundingClientRect()
      setSize({ width, height })
    })
    ro.observe(svg)
    return () => ro.disconnect()
  }, [])

  // Layout de cada banco. Banco sem `offset` vai para a direita do banco
  // mais à direita; o App grava essa posição via onPlace.
  const views = useMemo(() => {
    const out = banks.map((bank) => {
      const v = {
        bank,
        ...(bank.schema.kind === 'flow'
          ? flowBankLayout(bank.schema, bank.positions)
          : bankLayout(bank.schema, bank.groups, bank.positions, exporting ? [] : bank.collapsed, bank.layoutMode)),
      }
      // Banco fixado: a moldura não muda. Na exportação, cresce se preciso para nada ficar cortado.
      if (bank.pinned) v.box = exporting ? unionBox(bank.pinned, v.box) : bank.pinned
      return v
    })
    let right = Math.max(
      -Infinity,
      ...out.filter((v) => v.bank.offset).map((v) => v.bank.offset.x + v.box.x + v.box.width),
    )
    for (const v of out) {
      if (v.bank.offset) {
        v.offset = v.bank.offset
      } else {
        const x = right === -Infinity ? 0 : right + BANK_GAP - v.box.x
        v.offset = { x, y: 0 }
        right = x + v.box.x + v.box.width
      }
    }
    return out
  }, [banks, exporting])

  useEffect(() => {
    const pending = views.filter((v) => !v.bank.offset)
    if (pending.length) onPlace(Object.fromEntries(pending.map((v) => [v.bank.id, v.offset])))
  }, [views, onPlace])

  // Zoom com a roda do mouse, centrado no cursor (listener não-passivo).
  useEffect(() => {
    const svg = svgRef.current
    const onWheel = (e) => {
      e.preventDefault()
      setTip(null)
      setMenu(null)
      const rect = svg.getBoundingClientRect()
      setView(zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top))
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [])

  // Zoom pelos botões: centrado no meio do canvas.
  const zoomCenter = (factor) => {
    const { width, height } = svgRef.current.getBoundingClientRect()
    setView(zoomAt(factor, width / 2, height / 2))
  }

  // Enquadra as molduras de todos os bancos visíveis, sem passar de 100%.
  const fit = () => {
    const { width, height } = svgRef.current.getBoundingClientRect()
    setView(fitView(worldBox(views), width, height))
  }

  // Enquadra só a moldura de um banco, sem passar de 100%.
  const fitBank = (v) => {
    const { width, height } = svgRef.current.getBoundingClientRect()
    setView(fitView(worldBox([v]), width, height))
  }

  // Enquadra ao abrir a página (assim que existir tabela) e a cada novo fitKey.
  const fitted = useRef(null)
  useLayoutEffect(() => {
    if (fitted.current === fitKey || !views.some((v) => v.layout.size > 0)) return
    fitted.current = fitKey
    const { width, height } = svgRef.current.getBoundingClientRect()
    setView(fitView(worldBox(views), width, height))
  }, [views, fitKey])

  // target: null = mover o canvas; { keys } = mover tabelas; { bank: true } = mover o banco.
  const onPointerDown = (e, v, target) => {
    if (e.button !== 0) return
    e.stopPropagation()
    setTip(null)
    if (v) onSelect(v.bank.id)
    // Banco fixado não sai do lugar: arrastar a moldura move o canvas.
    if (target?.bank && v.bank.pinned) target = null
    svgRef.current.setPointerCapture(e.pointerId)
    drag.current = {
      // Sem moldura na tela (um banco só), a fixação não prende as tabelas.
      limits: target?.keys && v.bank.pinned && views.length > 1 ? pinnedLimits(v, target.keys) : null,
      bankId: v?.bank.id,
      keys: target?.keys,
      table: target?.table ?? null,
      bank: target?.bank ? v.offset : null,
      sx: e.clientX,
      sy: e.clientY,
      origins: target?.keys && Object.fromEntries(target.keys.map((k) => [k, v.layout.get(k)])),
      view,
    }
  }

  const onPointerMove = (e) => {
    const d = drag.current
    if (!d) return
    let dx = (e.clientX - d.sx) / view.k
    let dy = (e.clientY - d.sy) / view.k
    if (d.keys) {
      if (d.limits) {
        dx = clamp(dx, d.limits.x)
        dy = clamp(dy, d.limits.y)
      }
      onMove(
        d.bankId,
        Object.fromEntries(d.keys.map((k) => [k, { x: d.origins[k].x + dx, y: d.origins[k].y + dy }])),
      )
    } else if (d.bank) {
      onMoveBank(d.bankId, { x: d.bank.x + dx, y: d.bank.y + dy })
    } else {
      setView((v) => ({ ...v, x: d.view.x + e.clientX - d.sx, y: d.view.y + e.clientY - d.sy }))
    }
  }

  const CLICK_SLOP = 4 // até aqui de movimento ainda conta como clique
  const DOUBLE_MS = 350 // dois cliques na mesma tabela dentro disso = duplo clique

  // O canvas captura o ponteiro no pointerdown, então o dblclick nativo não
  // chega na tabela: o duplo clique é detectado aqui, pelo tempo entre cliques.
  const lastClick = useRef(null)

  const onPointerUp = (e) => {
    const d = drag.current
    drag.current = null
    if (!d?.table || Math.hypot(e.clientX - d.sx, e.clientY - d.sy) >= CLICK_SLOP) return
    const prev = lastClick.current
    const now = e.timeStamp
    if (prev && prev.bankId === d.bankId && prev.table === d.table && now - prev.at < DOUBLE_MS) {
      lastClick.current = null
      // Recolher só existe para tabelas.
      if (views.find((v) => v.bank.id === d.bankId)?.bank.schema.kind !== 'flow') onToggleCollapse(d.bankId, d.table)
      return
    }
    lastClick.current = { bankId: d.bankId, table: d.table, at: now }
    onOpenTable?.(d.bankId, d.table)
  }

  const openMenu = (e, target) => {
    e.preventDefault()
    e.stopPropagation()
    setTip(null)
    if (target.bankId) onSelect(target.bankId)
    const w = wrapRef.current.getBoundingClientRect()
    setMenu({ target, x: e.clientX - w.left, y: e.clientY - w.top })
  }

  // O menu fecha ao clicar fora, com Esc ou se a janela mudar de tamanho.
  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    const onDown = (e) => !menuRef.current?.contains(e.target) && close()
    const onKey = (e) => e.key === 'Escape' && close()
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', close)
    }
  }, [menu])

  // Mantém o menu dentro do canvas.
  useLayoutEffect(() => {
    const el = menuRef.current
    if (!el) return
    const w = wrapRef.current.getBoundingClientRect()
    el.style.left = `${Math.max(4, Math.min(menu.x, w.width - el.offsetWidth - 4))}px`
    el.style.top = `${Math.max(4, Math.min(menu.y, w.height - el.offsetHeight - 4))}px`
    el.querySelector('button:not(:disabled)')?.focus()
  }, [menu])

  const menuView = menu?.target.bankId ? views.find((v) => v.bank.id === menu.target.bankId) : null
  const menuFlow = menuView?.bank.schema.kind === 'flow'
  const menuKeys = menuView && !menuFlow ? menuView.bank.schema.tables.map((t) => t.name.toLowerCase()) : []
  const menuAllCollapsed = menuKeys.length > 0 && menuKeys.every((k) => menuView.bank.collapsed?.includes(k))
  // Seção "Organizar": título, se o alvo tem tabelas e o modo marcado (✓).
  const organizeMenu = (() => {
    if (!menu) return null
    const t = menu.target
    if (t.kind === 'canvas') {
      const modes = new Set(views.map((v) => v.bank.layoutMode ?? 'relations'))
      return {
        title: 'Organizar todos os bancos',
        enabled: views.some((v) => hasContent(v.bank.schema)),
        current: modes.size === 1 ? [...modes][0] : null,
      }
    }
    if (!menuView) return null
    if (menuFlow) return { title: 'Organizar fluxograma', enabled: hasContent(menuView.bank.schema), current: null, flow: true }
    if (t.kind === 'schema') {
      return {
        title: `Organizar schema ${t.schema}`,
        enabled: menuView.bank.schema.tables.some((x) => schemaOf(x) === t.schema),
        current: null,
      }
    }
    return {
      title: 'Organizar banco',
      enabled: menuKeys.length > 0,
      current: menuView.bank.layoutMode ?? 'relations',
    }
  })()

  // Tooltip posicionado logo abaixo do balão, em coordenadas do container.
  const showTip = (e, text) => {
    if (drag.current) return
    const r = e.currentTarget.getBoundingClientRect()
    const w = wrapRef.current.getBoundingClientRect()
    setTip({ text, x: r.left + r.width / 2 - w.left, y: r.bottom - w.top + 4 })
  }
  const hideTip = () => setTip(null)

  // Busca: resultado atual destacado e centralizado (zoom mínimo 0,6).
  const results = useMemo(() => searchTables(views, query), [views, query])
  const current = results.length ? results[((hit % results.length) + results.length) % results.length] : null

  const centerOn = (r) => {
    const { width, height } = svgRef.current.getBoundingClientRect()
    setView((v) => {
      const k = Math.max(v.k, 0.6)
      return { k, x: width / 2 - (r.x + r.width / 2) * k, y: height / 2 - (r.y + r.height / 2) * k }
    })
  }

  const onSearchChange = (e) => {
    const q = e.target.value
    setQuery(q)
    setHit(0)
    const first = searchTables(views, q)[0]
    if (first) centerOn(first)
  }

  const onSearchKey = (e) => {
    if (e.key === 'Escape') {
      // Primeiro Esc limpa; com o campo vazio, fecha de volta para a lupa.
      if (!query) setSearchOpen(false)
      setQuery('')
      setHit(0)
    } else if (e.key === 'Enter' && results.length) {
      const next = hit + (e.shiftKey ? -1 : 1)
      setHit(next)
      centerOn(results[((next % results.length) + results.length) % results.length])
    }
  }

  // Layout do último render, para a exportação ler logo depois do flushSync.
  const viewsRef = useRef(views)
  useLayoutEffect(() => {
    viewsRef.current = views
  }, [views])

  // Abre todas as tabelas e esconde o botão de recolher, copia o SVG e volta
  // ao normal; tudo síncrono, antes de o navegador pintar, então nada pisca.
  const exportAs = (format) => {
    let box, svg
    flushSync(() => setExporting(true))
    try {
      box = worldBox(viewsRef.current)
      const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()
      svg = exportSvg(contentRef.current, box, bg)
    } finally {
      flushSync(() => setExporting(false))
    }
    if (format === 'svg') return downloadSvg(svg, `${exportName()}.svg`)
    const size = svg.match(/width="(\d+)" height="(\d+)"/)
    return downloadPng(svg, Number(size[1]), Number(size[2]), `${exportName()}.png`)
  }

  // Com a busca já aberta, só devolve o foco ao campo.
  const openSearch = () => {
    setSearchOpen(true)
    searchRef.current?.focus()
    searchRef.current?.select()
  }

  // Centraliza a tabela `table` do banco `bankId`, se estiver na tela.
  const centerTable = (bankId, table) => {
    const v = views.find((v) => v.bank.id === bankId)
    const l = v?.layout.get(table)
    if (l) centerOn({ x: l.x + v.offset.x, y: l.y + v.offset.y, width: l.width, height: l.height })
  }

  useImperativeHandle(canvasRef, () => ({
    exportAs,
    fit,
    fitActive: () => {
      const v = views.find((v) => v.bank.id === activeId)
      if (v) fitBank(v)
    },
    toggleMinimap: () => setMinimapHidden((h) => !h),
    centerTable,
    zoomIn: () => zoomCenter(1.2),
    zoomOut: () => zoomCenter(1 / 1.2),
    zoomReset: () => zoomCenter(1 / view.k),
    openSearch,
  }))

  const empty =
    banks.length === 0
      ? 'Nenhum banco visível: clique no olho de uma aba'
      : banks.every((b) => !hasContent(b.schema))
        ? 'Escreva um CREATE TABLE (ou um flowchart Mermaid) no editor'
        : null

  return (
    <div className="diagram-wrap" ref={wrapRef}>
      <svg
        ref={svgRef}
        className="diagram"
        onPointerDown={(e) => onPointerDown(e, null, null)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={(e) => {
          // Fundo do canvas: organizar todos os bancos (se algum tem tabelas).
          if (views.some((v) => hasContent(v.bank.schema))) openMenu(e, { kind: 'canvas' })
          else e.preventDefault()
        }}
      >
        <defs>
          <pattern
            id="grid"
            width={24 * view.k}
            height={24 * view.k}
            x={view.x}
            y={view.y}
            patternUnits="userSpaceOnUse"
          >
            <circle cx={1} cy={1} r={1} className="grid-dot" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#grid)" />

        <g ref={contentRef} transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {views.map((v) =>
            v.bank.schema.kind === 'flow' ? (
              <FlowBank
                key={v.bank.id}
                view={v}
                framed={views.length > 1}
                pinned={!!v.bank.pinned && !exporting}
                selected={v.bank.id === activeId}
                focused={focus?.bankId === v.bank.id ? focus.table : null}
                found={current?.bankId === v.bank.id ? current.table : null}
                onPointerDown={(e, target) => onPointerDown(e, v, target)}
                onContextMenu={(e) => openMenu(e, { kind: 'bank', bankId: v.bank.id })}
              />
            ) : (
            <Bank
              key={v.bank.id}
              view={v}
              framed={views.length > 1}
              pinned={!!v.bank.pinned && !exporting}
              selected={v.bank.id === activeId}
              focused={focus?.bankId === v.bank.id ? focus.table : null}
              found={current?.bankId === v.bank.id ? current.table : null}
              exporting={exporting}
              onPointerDown={(e, target) => onPointerDown(e, v, target)}
              onContextMenu={(e) => openMenu(e, { kind: 'bank', bankId: v.bank.id })}
              onGroupContextMenu={(e, schema) => openMenu(e, { kind: 'schema', bankId: v.bank.id, schema })}
              onToggle={(k) => {
                onSelect(v.bank.id)
                onToggleCollapse(v.bank.id, k)
              }}
              onShowTip={showTip}
              onHideTip={hideTip}
            />
            ),
          )}
        </g>

        {empty && (
          <text className="empty" x="50%" y="50%" textAnchor="middle">
            {empty}
          </text>
        )}
      </svg>

      <Minimap
        views={views}
        view={view}
        size={size}
        hidden={minimapHidden}
        onHiddenChange={setMinimapHidden}
        onCenter={(x, y) =>
          setView((v) => ({ k: v.k, x: size.width / 2 - x * v.k, y: size.height / 2 - y * v.k }))
        }
      />

      {searchOpen ? (
        <div className="search">
          <svg className="search-icon" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <circle cx="6" cy="6" r="4.25" />
            <path d="M9.25 9.25 13 13" />
          </svg>
          <input
            ref={searchRef}
            type="search"
            placeholder="Buscar tabela"
            aria-label="Buscar tabela"
            autoFocus
            value={query}
            onChange={onSearchChange}
            onKeyDown={onSearchKey}
            onBlur={() => !query && setSearchOpen(false)}
          />
          {query.trim() && (
            <span className="search-count">
              {results.length ? `${results.indexOf(current) + 1}/${results.length}` : '0'}
            </span>
          )}
        </div>
      ) : (
        <button type="button" className="search-toggle" onClick={() => setSearchOpen(true)} title="Buscar tabela (/)" aria-label="Buscar tabela">
          <svg className="search-icon" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <circle cx="6" cy="6" r="4.25" />
            <path d="M9.25 9.25 13 13" />
          </svg>
        </button>
      )}

      {organizeMenu && (
        <div className="context-menu" role="menu" ref={menuRef} style={{ left: menu.x, top: menu.y }}>
          <div className="context-title" role="presentation">
            {organizeMenu.title}
          </div>
          {organizeMenu.flow && (
            <button
              type="button"
              role="menuitem"
              disabled={!organizeMenu.enabled}
              onClick={() => {
                onOrganize(menu.target, 'relations')
                setMenu(null)
              }}
            >
              <span className="context-check" aria-hidden="true" />
              Layout automático
            </button>
          )}
          {!organizeMenu.flow && MODES.filter((m) => !(menu.target.kind === 'schema' && m === 'schema')).map((m) => (
            <button
              key={m}
              type="button"
              role="menuitemradio"
              aria-checked={organizeMenu.current === m}
              disabled={!organizeMenu.enabled}
              onClick={() => {
                onOrganize(menu.target, m)
                setMenu(null)
              }}
            >
              <span className="context-check" aria-hidden="true">
                {organizeMenu.current === m ? '✓' : ''}
              </span>
              {MODE_LABELS[m]}
            </button>
          ))}
          {menuView && <div className="context-sep" role="separator" />}
          {menuView && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                fitBank(menuView)
                setMenu(null)
              }}
            >
              {/* Cantos de enquadramento com um ponto no meio. */}
              <svg className="context-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path d="M2 5V2h3M11 2h3v3M14 11v3h-3M5 14H2v-3" />
                <circle cx="8" cy="8" r="1.5" />
              </svg>
              Centralizar banco
            </button>
          )}
          {menuView && !menuFlow && (
            <button
              type="button"
              role="menuitem"
              disabled={menuKeys.length === 0}
              title="Recolhidas, as tabelas mostram só as colunas PK e FK"
              onClick={() => {
                onToggleAllCollapsed(menu.target.bankId)
                setMenu(null)
              }}
            >
              {/* Setas para dentro (recolher) ou para fora (expandir). */}
              <svg className="context-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path d={menuAllCollapsed ? 'M5 6l3-3 3 3M5 10l3 3 3-3' : 'M5 3l3 3 3-3M5 13l3-3 3 3'} />
              </svg>
              {menuAllCollapsed ? 'Expandir tabelas' : 'Recolher tabelas'}
            </button>
          )}
          {/* Só existe moldura (e então o que fixar) com mais de um banco na tela. */}
          {menuView && views.length > 1 && (
            <button
              type="button"
              role="menuitem"
              title="Fixado, o banco não muda de tamanho nem de lugar; as tabelas ainda se movem dentro dele"
              onClick={() => {
                onPin(menu.target.bankId, menuView.bank.pinned ? null : menuView.box)
                setMenu(null)
              }}
            >
              <svg className="context-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path d={PIN_PATH} />
              </svg>
              {menuView.bank.pinned ? 'Soltar banco' : 'Fixar banco'}
            </button>
          )}
        </div>
      )}

      {tip && (
        <div className="note-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
          {tip.text}
        </div>
      )}

      <div className="zoom-bar" role="toolbar" aria-label="Navegação do diagrama">
        <button type="button" onClick={() => zoomCenter(1 / 1.2)} disabled={view.k <= MIN_ZOOM} title="Diminuir zoom (−)">
          −
        </button>
        <button type="button" className="zoom-level" onClick={() => zoomCenter(1 / view.k)} title="Voltar para 100% (0)">
          {Math.round(view.k * 100)}%
        </button>
        <button type="button" onClick={() => zoomCenter(1.2)} disabled={view.k >= MAX_ZOOM} title="Aumentar zoom (+)">
          +
        </button>
        <span className="zoom-sep" />
        <button type="button" onClick={fit} title="Centralizar diagrama (F)">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <path d="M1 5V1h4M9 1h4v4M13 9v4H9M5 13H1V9" />
          </svg>
        </button>
      </div>
    </div>
  )
}
