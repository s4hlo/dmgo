import { frontmatterTitle } from './flowParser.js'

// Nome de aba novo: o menor livre entre "base", "base 2", "base 3"...
// Com `numbered`, começa em "base 1" (ex.: "Banco 1", "Banco 2").
export function nextName(banks, base, numbered = false) {
  const names = new Set(banks.map((b) => b.name))
  if (!numbered && !names.has(base)) return base
  let n = numbered ? 1 : 2
  while (names.has(`${base} ${n}`)) n++
  return `${base} ${n}`
}

// Mudança no SQL de um banco: editar o texto desfixa o banco (tabelas novas
// ou maiores podem não caber na moldura fixada).
export const withSql = (bank, sql) => ({ sql, pinned: sql === bank.sql ? bank.pinned : null })

// "-- TITLE: Nome" (ou "-- TITLE Nome") na primeira linha do SQL dá nome ao
// banco; num fluxograma vale "%% TITLE: Nome" ou o `title:` do frontmatter.
// Sem isso, null e vale o nome da aba.
export function sqlTitle(sql) {
  const m = /^\s*(?:--|%%)\s*TITLE\b\s*:?\s*(.*)$/i.exec(sql.split('\n', 1)[0])
  const title = m && m[1].trim()
  return title || frontmatterTitle(sql)
}

// O banco tem algo para desenhar (tabelas ou nós)?
export const hasContent = (schema) => (schema.kind === 'flow' ? schema.nodes : schema.tables).length > 0

export const bankName = (bank) => sqlTitle(bank.sql) ?? bank.name
