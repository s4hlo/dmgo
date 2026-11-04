// Parser simples de DDL SQL: extrai tabelas, colunas e foreign keys.
// Tolerante: ignora o que não entende em vez de quebrar.

const IDENT = String.raw`(?:"[^"]+"|\x60[^\x60]+\x60|\[[^\]]+\]|[\w$]+)`
const QUALIFIED = String.raw`${IDENT}(?:\s*\.\s*${IDENT})*`

const COLUMN_KEYWORDS =
  'NOT|NULL|PRIMARY|REFERENCES|UNIQUE|DEFAULT|CHECK|CONSTRAINT|AUTO_INCREMENT|AUTOINCREMENT|GENERATED|COLLATE|COMMENT|IDENTITY|ON|UNSIGNED|ZEROFILL|CHARACTER\\s+SET'

// Remove aspas/colchetes de um identificador, preservando "schema.tabela".
export function unquote(name) {
  const parts = []
  let cur = ''
  let quote = null
  for (const c of name) {
    if (quote) {
      if (c === quote) quote = null
      else cur += c
    } else if (c === '"' || c === '`') quote = c
    else if (c === '[') quote = ']'
    else if (c === '.') {
      parts.push(cur.trim())
      cur = ''
    } else cur += c
  }
  parts.push(cur.trim())
  return parts.join('.')
}

const key = (name) => name.toLowerCase()

// Texto de um comentário sem os delimitadores ("--", "/*", "*/" e "*" no início das linhas).
function commentText(raw) {
  if (raw.startsWith('--')) return raw.slice(2).trim()
  return raw
    .slice(2, -2)
    .split('\n')
    .map((l) => l.replace(/^\s*\*?\s?/, '').trimEnd())
    .join('\n')
    .trim()
}

// Troca os comentários por espaços (mantendo as quebras de linha, para as posições
// continuarem batendo com o texto original) e devolve cada um com sua posição.
function scanComments(sql) {
  let out = ''
  const comments = []
  let quote = null
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i]
    if (quote) {
      out += c
      if (c === quote) quote = null
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      quote = c
      out += c
    } else if ((c === '-' && sql[i + 1] === '-') || (c === '/' && sql[i + 1] === '*')) {
      const start = i
      let end
      if (c === '-') {
        end = sql.indexOf('\n', i)
        if (end === -1) end = sql.length
      } else {
        end = sql.indexOf('*/', i + 2)
        end = end === -1 ? sql.length : end + 2
      }
      const raw = sql.slice(start, end)
      out += raw.replace(/[^\n]/g, ' ')
      comments.push({ start, end, text: commentText(raw) })
      i = end - 1
    } else {
      out += c
    }
  }
  return { code: out, comments }
}

// Comentários logo acima de `pos` (sem linha em branco entre eles). Um comentário
// no fim de uma linha com código pertence àquele código, não ao que vem abaixo.
function leadingComment(code, comments, pos) {
  const found = []
  let cur = pos
  for (let j = comments.length - 1; j >= 0; j--) {
    const c = comments[j]
    if (c.end > cur) continue
    const gap = code.slice(c.end, cur)
    if (/\S/.test(gap) || /\n[ \t]*\n/.test(gap)) break
    const lineStart = code.lastIndexOf('\n', c.start - 1) + 1
    if (/\S/.test(code.slice(lineStart, c.start))) break
    found.unshift(c.text)
    cur = c.start
  }
  return found.filter(Boolean).join('\n') || null
}

// Comentário na mesma linha, logo depois de `pos` (ex.: "id INT, -- chave").
function trailingComment(code, comments, pos) {
  const c = comments.find((c) => c.start >= pos && /^[ \t]*,?[ \t]*$/.test(code.slice(pos, c.start)))
  return c?.text || null
}

// Divide `str` por `sep` apenas no nível zero de parênteses e fora de strings.
// Cada parte vem com sua posição (`start`/`end`) dentro de `str`, já sem espaços nas bordas.
function splitTopLevelPos(str, sep) {
  const parts = []
  let depth = 0
  let quote = null
  let start = 0
  const push = (s, e) => {
    const raw = str.slice(s, e)
    const text = raw.trim()
    if (!text) return
    const from = s + raw.length - raw.trimStart().length
    parts.push({ text, start: from, end: from + text.length })
  }
  for (let i = 0; i < str.length; i++) {
    const c = str[i]
    if (quote) {
      if (c === quote) quote = null
      continue
    }
    if (c === "'" || c === '"' || c === '`') quote = c
    else if (c === '[') quote = ']'
    else if (c === '(') depth++
    else if (c === ')') depth--
    else if (c === sep && depth === 0) {
      push(start, i)
      start = i + 1
    }
  }
  push(start, str.length)
  return parts
}

const splitTopLevel = (str, sep) => splitTopLevelPos(str, sep).map((p) => p.text)

// Retorna o conteúdo entre o primeiro '(' a partir de `from` e o ')' correspondente.
function parenBody(str, from = 0) {
  const open = str.indexOf('(', from)
  if (open === -1) return null
  let depth = 0
  let quote = null
  for (let i = open; i < str.length; i++) {
    const c = str[i]
    if (quote) {
      if (c === quote) quote = null
      continue
    }
    if (c === "'" || c === '"' || c === '`') quote = c
    else if (c === '(') depth++
    else if (c === ')' && --depth === 0) return str.slice(open + 1, i)
  }
  return str.slice(open + 1)
}

const identList = (s) => splitTopLevel(s, ',').map((c) => unquote(c.replace(/\s+(ASC|DESC)\s*$/i, '')))

const FK_RE = new RegExp(
  String.raw`FOREIGN\s+KEY\s*(?:${IDENT}\s*)?\(([^)]*)\)\s*REFERENCES\s+(${QUALIFIED})\s*(?:\(([^)]*)\))?`,
  'i',
)

function parseForeignKey(text, table) {
  const m = text.match(FK_RE)
  if (!m) return []
  const from = identList(m[1])
  const toTable = unquote(m[2])
  const to = m[3] ? identList(m[3]) : []
  return from.map((col, i) => ({
    from: { table, column: col },
    to: { table: toTable, column: to[i] ?? null },
  }))
}

function parseColumn(item, table) {
  const nameMatch = item.match(new RegExp(`^(${IDENT})\\s*`))
  if (!nameMatch) return null
  const name = unquote(nameMatch[1])
  const rest = item.slice(nameMatch[0].length)

  const typeMatch = rest.match(
    new RegExp(String.raw`^(.*?)(?=\s+(?:${COLUMN_KEYWORDS})\b|\s*$)`, 'is'),
  )
  const type = (typeMatch?.[1] || rest.split(/\s+/)[0] || '').replace(/\s+/g, ' ').trim()

  const column = {
    name,
    type,
    pk: /\bPRIMARY\s+KEY\b/i.test(rest),
    notNull: /\bNOT\s+NULL\b/i.test(rest),
    unique: /\bUNIQUE\b/i.test(rest),
  }

  const refMatch = rest.match(
    new RegExp(String.raw`\bREFERENCES\s+(${QUALIFIED})\s*(?:\(\s*(${IDENT})\s*\))?`, 'i'),
  )
  const ref = refMatch
    ? {
        from: { table, column: name },
        to: { table: unquote(refMatch[1]), column: refMatch[2] ? unquote(refMatch[2]) : null },
      }
    : null

  return { column, ref }
}

// `offset`: posição do comando no texto original; `notes` acha os comentários em volta.
function parseCreateTable(stmt, offset, notes) {
  const head = stmt.match(
    new RegExp(
      String.raw`^CREATE\s+(?:OR\s+REPLACE\s+)?(?:(?:GLOBAL|LOCAL)\s+)?(?:TEMP(?:ORARY)?\s+|UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(${QUALIFIED})\s*\(`,
      'i',
    ),
  )
  if (!head) return null
  const name = unquote(head[1])
  const body = parenBody(stmt, head[0].length - 1) ?? ''

  const table = { name, columns: [], comment: notes.before(offset) }
  const refs = []
  const pkCols = []

  const bodyStart = offset + head[0].length
  for (const part of splitTopLevelPos(body, ',')) {
    let item = part.text
    item = item.replace(new RegExp(`^CONSTRAINT\\s+${IDENT}\\s+`, 'i'), '')
    if (/^PRIMARY\s+KEY\b/i.test(item)) {
      pkCols.push(...identList(parenBody(item) ?? ''))
    } else if (/^FOREIGN\s+KEY\b/i.test(item)) {
      refs.push(...parseForeignKey(item, name))
    } else if (/^(UNIQUE|KEY|INDEX|CHECK|FULLTEXT|SPATIAL|EXCLUDE|LIKE)\b/i.test(item)) {
      // Restrições que não afetam o diagrama.
      if (/^UNIQUE\b/i.test(item)) {
        const cols = identList(parenBody(item) ?? '')
        if (cols.length === 1) table.uniqueCols = [...(table.uniqueCols ?? []), cols[0]]
      }
    } else {
      const parsed = parseColumn(item, name)
      if (!parsed) continue
      parsed.column.comment =
        notes.before(bodyStart + part.start) ?? notes.after(bodyStart + part.end)
      table.columns.push(parsed.column)
      if (parsed.ref) refs.push(parsed.ref)
    }
  }

  for (const col of table.columns) {
    if (pkCols.some((c) => key(c) === key(col.name))) col.pk = true
    if (table.uniqueCols?.some((c) => key(c) === key(col.name))) col.unique = true
  }
  delete table.uniqueCols

  return { table, refs }
}

function parseAlterTable(stmt) {
  const head = stmt.match(
    new RegExp(String.raw`^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(${QUALIFIED})\s+`, 'i'),
  )
  if (!head) return null
  const table = unquote(head[1])
  const refs = []
  const pk = []
  for (let action of splitTopLevel(stmt.slice(head[0].length), ',')) {
    action = action
      .replace(/^ADD\s+/i, '')
      .replace(new RegExp(`^CONSTRAINT\\s+${IDENT}\\s+`, 'i'), '')
    if (/^FOREIGN\s+KEY\b/i.test(action)) refs.push(...parseForeignKey(action, table))
    else if (/^PRIMARY\s+KEY\b/i.test(action)) pk.push(...identList(parenBody(action) ?? ''))
  }
  return { table, refs, pk }
}

export function parseSQL(sql) {
  const tables = new Map()
  const rawRefs = []

  const { code, comments } = scanComments(sql)
  const notes = {
    before: (pos) => leadingComment(code, comments, pos),
    after: (pos) => trailingComment(code, comments, pos),
  }

  for (const { text: stmt, start } of splitTopLevelPos(code, ';')) {
    if (/^CREATE\s/i.test(stmt)) {
      const res = parseCreateTable(stmt, start, notes)
      if (!res) continue
      tables.set(key(res.table.name), res.table)
      rawRefs.push(...res.refs)
    } else if (/^ALTER\s/i.test(stmt)) {
      const res = parseAlterTable(stmt)
      if (!res) continue
      rawRefs.push(...res.refs)
      const t = tables.get(key(res.table))
      for (const col of t?.columns ?? []) {
        if (res.pk.some((c) => key(c) === key(col.name))) col.pk = true
      }
    }
  }

  const findTable = (name) =>
    tables.get(key(name)) ??
    // Permite referenciar "users" quando a tabela foi criada como "public.users" e vice-versa.
    [...tables.values()].find(
      (t) => key(t.name.split('.').pop()) === key(name.split('.').pop()),
    )
  const findCol = (t, name) => t.columns.find((c) => key(c.name) === key(name))

  const refs = []
  for (const r of rawRefs) {
    const fromT = findTable(r.from.table)
    const toT = findTable(r.to.table)
    if (!fromT || !toT) continue
    const fromC = findCol(fromT, r.from.column)
    const toC = r.to.column ? findCol(toT, r.to.column) : toT.columns.find((c) => c.pk)
    if (!fromC || !toC) continue
    fromC.fk = true
    refs.push({
      from: { table: fromT.name, column: fromC.name },
      to: { table: toT.name, column: toC.name },
    })
  }

  return { tables: [...tables.values()], refs }
}
