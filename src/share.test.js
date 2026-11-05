import { expect, test } from 'bun:test'
import { decodeBanks, encodeBanks } from './share.js'

const bank = {
  id: 'x1',
  name: 'Banco ção 🚀',
  sql: "CREATE TABLE açúcar (id INT); -- 🎉 'aspas'",
  visible: true,
  positions: { 'açúcar': { x: 10, y: 20 } },
  groups: ['auth'],
  collapsed: ['açúcar'],
  offset: { x: 5, y: 6 },
}

test('ida e volta preserva os campos e descarta id/offset', async () => {
  const encoded = await encodeBanks([bank])
  expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/)
  expect(await decodeBanks(encoded)).toEqual([
    { name: bank.name, sql: bank.sql, visible: true, positions: bank.positions, groups: ['auth'], collapsed: ['açúcar'] },
  ])
})

test('texto que não decodifica rejeita', async () => {
  await expect(decodeBanks('lixo')).rejects.toThrow()
})

test('versão desconhecida rejeita', async () => {
  const bytes = new Blob([JSON.stringify({ v: 2, banks: [] })]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  const buf = new Uint8Array(await new Response(bytes).arrayBuffer())
  const b64 = btoa(String.fromCharCode(...buf)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  await expect(decodeBanks(b64)).rejects.toThrow()
})

test('posições inválidas vindas do link são descartadas', async () => {
  const encoded = await encodeBanks([{ ...bank, positions: { a: { x: 1, y: 2 }, b: { x: 'x', y: 2 }, c: null } }])
  expect((await decodeBanks(encoded))[0].positions).toEqual({ a: { x: 1, y: 2 } })
})

test('link antigo sem "collapsed" abre com tudo expandido', async () => {
  const { collapsed: _, ...old } = bank
  expect((await decodeBanks(await encodeBanks([old])))[0].collapsed).toEqual([])
})

test('layoutMode vai e volta pelo link', async () => {
  const [b] = await decodeBanks(await encodeBanks([{ ...bank, layoutMode: 'grid-az' }]))
  expect(b.layoutMode).toBe('grid-az')
})

test('layoutMode inválido é descartado', async () => {
  const [b] = await decodeBanks(await encodeBanks([{ ...bank, layoutMode: 'xyz' }]))
  expect('layoutMode' in b).toBe(false)
})
