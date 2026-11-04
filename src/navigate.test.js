import { expect, test } from 'bun:test'
import { tableAt } from './navigate.js'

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
