import { expect, test } from 'bun:test'
import { bankName, sqlTitle, withSql } from './banks.js'

test('editar o SQL desfixa o banco', () => {
  const bank = { sql: 'CREATE TABLE a (id INT);', pinned: { x: 0, y: 0, width: 10, height: 10 } }
  expect(withSql(bank, 'CREATE TABLE b (id INT);')).toEqual({ sql: 'CREATE TABLE b (id INT);', pinned: null })
})

test('SQL igual mantém o banco fixado', () => {
  const bank = { sql: 'x', pinned: { x: 0, y: 0, width: 10, height: 10 } }
  expect(withSql(bank, 'x')).toEqual({ sql: 'x', pinned: bank.pinned })
})

test('comentário TITLE na primeira linha dá nome ao banco', () => {
  expect(sqlTitle('-- TITLE: Loja\nCREATE TABLE a (id INT);')).toBe('Loja')
  expect(sqlTitle('  -- title Loja online  \n')).toBe('Loja online')
  expect(bankName({ name: 'Banco 1', sql: '-- TITLE: Loja' })).toBe('Loja')
})

test('sem TITLE na primeira linha o nome é o da aba', () => {
  expect(sqlTitle('CREATE TABLE a (id INT);\n-- TITLE: Loja')).toBeNull()
  expect(sqlTitle('-- comentário qualquer')).toBeNull()
  expect(sqlTitle('-- TITLE:   ')).toBeNull()
  expect(bankName({ name: 'Banco 1', sql: '' })).toBe('Banco 1')
})

test('fluxograma: %% TITLE ou title do frontmatter', () => {
  expect(sqlTitle('%% TITLE: Fluxo\nflowchart TD')).toBe('Fluxo')
  expect(sqlTitle('---\ntitle: Pedido\n---\nflowchart TD')).toBe('Pedido')
})
