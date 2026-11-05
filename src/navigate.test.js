import { describe, expect, test } from 'bun:test'
import { searchTables, tableAt } from './navigate.js'

const tables = [
  { name: 'Auth.Users', start: 10, end: 40 },
  { name: 'posts', start: 50, end: 80 },
]

test('posição dentro de um comando', () => {
  expect(tableAt(tables, 20)).toBe('auth.users')
})

test('bordas start e end contam', () => {
  expect(tableAt(tables, 50)).toBe('posts')
  expect(tableAt(tables, 40)).toBe('auth.users')
})

test('entre comandos não acha nada', () => {
  expect(tableAt(tables, 45)).toBeNull()
  expect(tableAt(tables, 0)).toBeNull()
})

describe('searchTables', () => {
  const view = (bankId, offset, tables) => ({
    bank: { id: bankId },
    offset,
    layout: new Map(tables.map(([name, x, y]) => [name.toLowerCase(), { table: { name }, x, y, width: 100, height: 50 }])),
  })
  const views = [
    view('a', { x: 0, y: 0 }, [['auth.users', 10, 200], ['posts', 300, 10]]),
    view('b', { x: 1000, y: 0 }, [['users', 0, 0]]),
  ]

  test('substring sem diferenciar maiúsculas, em coordenadas do mundo', () => {
    expect(searchTables(views, 'USER')).toEqual([
      { bankId: 'a', table: 'auth.users', x: 10, y: 200, width: 100, height: 50 },
      { bankId: 'b', table: 'users', x: 1000, y: 0, width: 100, height: 50 },
    ])
  })

  test('ordem: banco, depois y, depois x', () => {
    expect(searchTables(views, 's').map((r) => r.table)).toEqual(['posts', 'auth.users', 'users'])
  })

  test('busca vazia não acha nada', () => {
    expect(searchTables(views, '  ')).toEqual([])
  })
})
