import { describe, expect, test } from 'bun:test'
import { parseSQL } from './parser.js'
import { mermaidKind, parseFlow } from './flowParser.js'
import { parseState } from './stateParser.js'
import { readdirSync, readFileSync } from 'node:fs'
import { TOUR, exampleList } from './exampleList.js'

const dir = new URL('./examples/', import.meta.url)
const SAMPLE = readFileSync(new URL(`${TOUR}.sql`, dir), 'utf8')
import { nextName, sqlTitle } from './banks.js'

describe('tour', () => {
  const s = parseSQL(SAMPLE)
  const tables = s.tables.filter((t) => !t.view)
  const cols = tables.flatMap((t) => t.columns.map((c) => ({ ...c, table: t })))

  test('é lido sem nenhum aviso', () => {
    expect(s.warnings).toEqual([])
  })

  test('cobre schemas, ENUM, view e índice', () => {
    const schemas = new Set(tables.map((t) => t.name.split('.')[0]))
    expect(schemas.size).toBeGreaterThanOrEqual(2)
    expect(s.enums.length).toBeGreaterThanOrEqual(1)
    expect(cols.some((c) => c.enumValues)).toBe(true)
    expect(s.tables.some((t) => t.view && t.columns.length > 1)).toBe(true)
    expect(cols.some((c) => c.indexed)).toBe(true)
  })

  test('cobre os tipos de relação', () => {
    const colOf = (r) => cols.find((c) => c.table.name === r.from.table && c.name === r.from.column)
    // autorreferência
    expect(s.refs.some((r) => r.from.table === r.to.table)).toBe(true)
    // 1:1 (FK que é a PK simples) e opcional (FK que aceita NULL)
    expect(s.refs.some((r) => colOf(r).pk && colOf(r).table.columns.filter((c) => c.pk).length === 1)).toBe(true)
    expect(s.refs.some((r) => !colOf(r).notNull && !colOf(r).pk)).toBe(true)
    // ON DELETE
    expect(s.refs.some((r) => r.onDelete === 'CASCADE')).toBe(true)
    expect(s.refs.some((r) => r.onDelete === 'SET NULL')).toBe(true)
    // PK composta (tabela de junção N:M)
    expect(tables.some((t) => t.columns.filter((c) => c.pk).length >= 2)).toBe(true)
  })

  test('cobre DEFAULT, UNIQUE, comentários e ADD COLUMN', () => {
    expect(cols.some((c) => c.default)).toBe(true)
    expect(cols.some((c) => c.unique)).toBe(true)
    expect(tables.some((t) => t.comment)).toBe(true)
    expect(cols.some((c) => c.comment)).toBe(true)
    expect(cols.some((c) => c.name === 'cupom')).toBe(true)
  })

  test('a linha comentada do final gera exatamente um aviso quando ativada', () => {
    const lines = SAMPLE.trimEnd().split('\n')
    const last = lines[lines.length - 1]
    expect(last.startsWith('-- ')).toBe(true)
    const active = [...lines.slice(0, -1), last.slice(3)].join('\n')
    expect(parseSQL(active).warnings.length).toBe(1)
  })
})

describe('nextName', () => {
  test('menor número livre, sem número quando o nome base está livre', () => {
    expect(nextName([], 'Exemplo')).toBe('Exemplo')
    expect(nextName([{ name: 'Exemplo' }], 'Exemplo')).toBe('Exemplo 2')
    expect(nextName([{ name: 'Exemplo' }, { name: 'Exemplo 3' }], 'Exemplo')).toBe('Exemplo 2')
  })

  test('bancos comuns continuam "Banco N"', () => {
    expect(nextName([], 'Banco', true)).toBe('Banco 1')
    expect(nextName([{ name: 'Banco 1' }], 'Banco', true)).toBe('Banco 2')
  })
})

describe('exemplos em src/examples', () => {
  test('nome vem do arquivo; tour primeiro, o resto em ordem alfabética', () => {
    const list = exampleList({
      './examples/b-2.sql': 'B',
      [`./examples/${TOUR}.sql`]: 'T',
      './examples/Alfa.SQL': 'A',
    })
    expect(list).toEqual([
      { name: TOUR, sql: 'T' },
      { name: 'Alfa', sql: 'A' },
      { name: 'b-2', sql: 'B' },
    ])
  })

  for (const file of readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.mmd'))) {
    test(`${file} é um diagrama Mermaid lido sem nenhum aviso e tem nós`, () => {
      const text = readFileSync(new URL(file, dir), 'utf8')
      const kind = mermaidKind(text)
      expect(kind).not.toBeNull()
      const s = (kind === 'state' ? parseState : parseFlow)(text)
      expect(s.warnings).toEqual([])
      expect(s.nodes.length).toBeGreaterThan(0)
    })
  }

  for (const file of readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.sql'))) {
    test(`${file} é lido sem nenhum aviso e tem tabelas`, () => {
      const s = parseSQL(readFileSync(new URL(file, dir), 'utf8'))
      expect(s.warnings).toEqual([])
      expect(s.tables.length).toBeGreaterThan(0)
    })
  }
})

test('todo exemplo começa com TITLE igual ao nome do arquivo', () => {
  for (const f of readdirSync(dir).filter((f) => /\.(sql|mmd)$/.test(f))) {
    expect(sqlTitle(readFileSync(new URL(f, dir), 'utf8'))).toBe(f.replace(/\.(sql|mmd)$/, ''))
  }
})
