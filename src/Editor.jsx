import { useImperativeHandle, useMemo, useRef } from 'react'
import { lineOf } from './parser.js'

const KEYWORDS = new Set(
  `ADD ALTER AND AS ASC AUTO_INCREMENT AUTOINCREMENT BY CASCADE CHECK COLLATE COLUMN COMMENT
  CONSTRAINT CREATE DEFAULT DELETE DESC DROP EXISTS FOREIGN GENERATED IDENTITY IF IN INDEX KEY
  NO NOT NULL ON OR PRIMARY REFERENCES RESTRICT SCHEMA SET TABLE TEMP TEMPORARY TYPE UNIQUE
  UNSIGNED UPDATE USING VIEW ZEROFILL ALWAYS ACTION ENUM WITH WITHOUT ZONE`.split(/\s+/),
)

const TYPES = new Set(
  `BIGINT BIGSERIAL BINARY BIT BLOB BOOL BOOLEAN BYTEA CHAR CHARACTER CIDR DATE DATETIME DECIMAL
  DOUBLE FLOAT FLOAT4 FLOAT8 INET INT INT2 INT4 INT8 INTEGER INTERVAL JSON JSONB LONGTEXT
  MEDIUMINT MEDIUMTEXT MONEY NUMERIC NVARCHAR PRECISION REAL SERIAL SMALLINT SMALLSERIAL TEXT TIME
  TIMESTAMP TIMESTAMPTZ TINYINT TINYTEXT UUID VARBINARY VARCHAR VARYING XML`.split(/\s+/),
)

// Uma alternativa por tipo de token; a ordem importa (comentário antes de "-").
const TOKEN =
  /(--[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|('(?:[^']|'')*'?)|("[^"]*"?|`[^`]*`?|\[[^\]\n]*\]?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][\w$]*)/g

// Fluxograma Mermaid: comentário %%, string, seta (com |rótulo|), palavra-chave.
const FLOW_TOKEN =
  /(%%[^\n]*)|("[^"\n]*"?)|((?:[<ox]?(?:-{2,}|={2,}|-\.+-|~{3,})[>ox]?)(?:\|[^|\n]*\|)?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][\w-]*)/g
const FLOW_KEYWORDS = new Set(
  `flowchart graph subgraph end direction classDef class style linkStyle click TD TB BT LR RL
  stateDiagram stateDiagram-v2 state as note left right of hide`.split(/\s+/),
)

function highlightFlow(text) {
  const out = []
  let last = 0
  for (const m of text.matchAll(FLOW_TOKEN)) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const [tok, comment, string, link, number, word] = m
    const cls = comment
      ? 'comment'
      : string
        ? 'string'
        : link
          ? 'type'
          : number
            ? 'number'
            : word && FLOW_KEYWORDS.has(word)
              ? 'keyword'
              : null
    out.push(cls ? <span key={m.index} className={`tok-${cls}`}>{tok}</span> : tok)
    last = m.index + tok.length
  }
  out.push(text.slice(last))
  return out
}

function highlight(sql) {
  const out = []
  let last = 0
  for (const m of sql.matchAll(TOKEN)) {
    if (m.index > last) out.push(sql.slice(last, m.index))
    const [text, comment, string, quoted, number, word] = m
    let cls = null
    if (comment) cls = 'comment'
    else if (string) cls = 'string'
    else if (quoted) cls = 'ident'
    else if (number) cls = 'number'
    else if (word) {
      const up = word.toUpperCase()
      cls = KEYWORDS.has(up) ? 'keyword' : TYPES.has(up) ? 'type' : null
    }
    out.push(cls ? <span key={m.index} className={`tok-${cls}`}>{text}</span> : text)
    last = m.index + text.length
  }
  out.push(sql.slice(last))
  return out
}

// Textarea transparente sobre um <pre> colorido; os dois rolam juntos.
// `ref` expõe reveal(start, end): foca, seleciona o trecho e rola até ele;
// focus() e isFocused() para o atalho que alterna entre editor e canvas.
// `onCaret(pos)`: posição do cursor ao clicar, selecionar ou digitar.
// `flow`: o texto é um fluxograma Mermaid (muda só o realce).
export default function Editor({ value, flow = false, onChange, onKeyDown, onCaret, ref }) {
  const preRef = useRef(null)
  const areaRef = useRef(null)
  const gutterRef = useRef(null)
  const tokens = useMemo(() => (flow ? highlightFlow(value) : highlight(value)), [value, flow])
  // Sem quebra automática (white-space: pre): uma linha do texto = uma na tela.
  const lineCount = useMemo(() => value.split('\n').length, [value])
  const numbers = useMemo(
    () => Array.from({ length: lineCount }, (_, i) => i + 1).join('\n'),
    [lineCount],
  )

  const syncScroll = (e) => {
    gutterRef.current.scrollTop = e.target.scrollTop
    preRef.current.scrollTop = e.target.scrollTop
    preRef.current.scrollLeft = e.target.scrollLeft
  }

  useImperativeHandle(ref, () => ({
    focus: () => areaRef.current?.focus(),
    isFocused: () => !!areaRef.current && document.activeElement === areaRef.current,
    reveal(start, end) {
      const el = areaRef.current
      if (!el) return
      el.focus({ preventScroll: true })
      el.setSelectionRange(start, end)
      // A linha do início fica no terço de cima da área visível.
      const lineHeight = parseFloat(getComputedStyle(el).lineHeight)
      el.scrollTop = Math.max(0, (lineOf(value, start) - 1) * lineHeight - el.clientHeight / 3)
      el.scrollLeft = 0
      syncScroll({ target: el })
    },
  }))

  return (
    <div className="editor" style={{ '--digits': String(lineCount).length }}>
      <div ref={gutterRef} className="editor-gutter" aria-hidden="true">
        {numbers}
      </div>
      <pre ref={preRef} aria-hidden="true">
        {tokens}
        {/* Garante a última linha vazia com a mesma altura do textarea. */}
        {'\n'}
      </pre>
      <textarea
        ref={areaRef}
        value={value}
        onChange={onChange}
        onKeyDown={onKeyDown}
        onKeyUp={(e) => onCaret?.(e.target.selectionStart)}
        onClick={(e) => onCaret?.(e.target.selectionStart)}
        onSelect={(e) => onCaret?.(e.target.selectionStart)}
        onScroll={syncScroll}
        spellCheck={false}
        aria-label={flow ? 'Editor do fluxograma' : 'Editor SQL'}
      />
    </div>
  )
}
