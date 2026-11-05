import { expect, test } from 'bun:test'
import { withSql } from './banks.js'

test('editar o SQL desfixa o banco', () => {
  const bank = { sql: 'CREATE TABLE a (id INT);', pinned: { x: 0, y: 0, width: 10, height: 10 } }
  expect(withSql(bank, 'CREATE TABLE b (id INT);')).toEqual({ sql: 'CREATE TABLE b (id INT);', pinned: null })
})

test('SQL igual mantém o banco fixado', () => {
  const bank = { sql: 'x', pinned: { x: 0, y: 0, width: 10, height: 10 } }
  expect(withSql(bank, 'x')).toEqual({ sql: 'x', pinned: bank.pinned })
})
