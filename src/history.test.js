import { describe, expect, test } from 'bun:test'
import { createHistory, isAppUndoTarget, push, redo, replace, undo } from './history.js'

describe('histórico', () => {
  test('push, undo e redo', () => {
    let h = createHistory('a')
    h = push(h, 'b', null, 0)
    h = push(h, 'c', null, 10)
    expect(h.present).toBe('c')
    h = undo(h)
    expect(h.present).toBe('b')
    h = undo(h)
    expect(h.present).toBe('a')
    expect(undo(h)).toEqual(h)
    h = redo(h)
    expect(h.present).toBe('b')
  })

  test('mesma chave em menos de 1000 ms vira um passo só', () => {
    let h = createHistory('')
    h = push(h, 'o', 'sql:1', 0)
    h = push(h, 'ol', 'sql:1', 500)
    h = push(h, 'olá', 'sql:1', 1400)
    expect(h.past).toEqual([''])
    expect(undo(h).present).toBe('')
  })

  test('1000 ms ou mais separa os passos', () => {
    let h = createHistory('')
    h = push(h, 'o', 'sql:1', 0)
    h = push(h, 'ol', 'sql:1', 1000)
    expect(h.past).toEqual(['', 'o'])
  })

  test('chave diferente ou null separa os passos', () => {
    let h = createHistory(0)
    h = push(h, 1, 'sql:1', 0)
    h = push(h, 2, 'sql:2', 10)
    h = push(h, 3, null, 20)
    h = push(h, 4, null, 30)
    expect(h.past).toEqual([0, 1, 2, 3])
  })

  test('undo quebra o agrupamento', () => {
    let h = createHistory('')
    h = push(h, 'a', 'sql:1', 0)
    h = undo(h)
    h = push(h, 'b', 'sql:1', 10)
    expect(h.past).toEqual([''])
    expect(h.present).toBe('b')
  })

  test('limite de 100 passos', () => {
    let h = createHistory(0)
    for (let i = 1; i <= 150; i++) h = push(h, i, null, i)
    expect(h.past.length).toBe(100)
    expect(h.past[0]).toBe(50)
  })

  test('push depois de undo apaga o redo', () => {
    let h = createHistory('a')
    h = push(h, 'b', null, 0)
    h = undo(h)
    h = push(h, 'c', null, 10)
    expect(h.future).toEqual([])
    expect(redo(h)).toEqual(h)
  })

  test('push do mesmo valor não muda nada', () => {
    const h = createHistory('a')
    expect(push(h, 'a', null, 0)).toBe(h)
  })
})

describe('replace', () => {
  test('troca o presente sem criar passo nem apagar o redo', () => {
    let h = createHistory('a')
    h = push(h, 'b', null, 0)
    h = undo(h)
    h = replace(h, 'a2')
    expect(h.present).toBe('a2')
    expect(h.past).toEqual([])
    expect(redo(h).present).toBe('b')
  })
})

describe('isAppUndoTarget', () => {
  test('input fica com o undo nativo', () => {
    expect(isAppUndoTarget({ tagName: 'INPUT' })).toBe(false)
  })
  test('textarea e sem foco usam o histórico do app', () => {
    expect(isAppUndoTarget({ tagName: 'TEXTAREA' })).toBe(true)
    expect(isAppUndoTarget(null)).toBe(true)
  })
})
