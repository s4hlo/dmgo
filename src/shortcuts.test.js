import { describe, expect, test } from 'bun:test'
import { indent, shortcutFor, toggleComment } from './shortcuts.js'

const key = (key, opts = {}) => ({ key, code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, target: { tagName: 'BODY' }, ...opts })
const inArea = { tagName: 'TEXTAREA' }
const inInput = { tagName: 'INPUT' }

describe('shortcutFor', () => {
  test('teclas do canvas fora de campos de texto', () => {
    expect(shortcutFor(key('f'))).toBe('fit')
    expect(shortcutFor(key('F', { shiftKey: true }))).toBe('fitActive')
    expect(shortcutFor(key('m'))).toBe('toggleMinimap')
    expect(shortcutFor(key('+', { shiftKey: true }))).toBe('zoomIn')
    expect(shortcutFor(key('='))).toBe('zoomIn')
    expect(shortcutFor(key('-'))).toBe('zoomOut')
    expect(shortcutFor(key('0'))).toBe('zoomReset')
    expect(shortcutFor(key('/'))).toBe('search')
    expect(shortcutFor(key('?', { shiftKey: true }))).toBe('help')
    expect(shortcutFor(key('x'))).toBe(null)
  })

  test('teclas de uma letra não disparam digitando', () => {
    for (const k of ['f', 'm', '1', '+', '-', '0', '/', '?']) {
      expect(shortcutFor(key(k, { target: inArea }))).toBe(null)
      expect(shortcutFor(key(k, { target: inInput }))).toBe(null)
    }
    expect(shortcutFor(key('f', { target: { tagName: 'DIV', isContentEditable: true } }))).toBe(null)
  })

  test('Ctrl+F e Ctrl+0 ficam com o navegador', () => {
    expect(shortcutFor(key('f', { ctrlKey: true }))).toBe(null)
    expect(shortcutFor(key('0', { ctrlKey: true }))).toBe(null)
  })

  test('desfazer e refazer, menos dentro de <input>', () => {
    expect(shortcutFor(key('z', { ctrlKey: true }))).toBe('undo')
    expect(shortcutFor(key('Z', { ctrlKey: true, shiftKey: true }))).toBe('redo')
    expect(shortcutFor(key('y', { metaKey: true }))).toBe('redo')
    expect(shortcutFor(key('z', { ctrlKey: true, target: inArea }))).toBe('undo')
    expect(shortcutFor(key('z', { ctrlKey: true, target: inInput }))).toBe(null)
  })

  test('Ctrl+B e Ctrl+E em qualquer lugar', () => {
    expect(shortcutFor(key('b', { ctrlKey: true }))).toBe('toggleSide')
    expect(shortcutFor(key('b', { ctrlKey: true, target: inArea }))).toBe('toggleSide')
    expect(shortcutFor(key('e', { ctrlKey: true }))).toBe('toggleFocus')
    expect(shortcutFor(key('e', { metaKey: true, target: inArea }))).toBe('toggleFocus')
  })

  test('número sem modificador troca de banco', () => {
    expect(shortcutFor(key('1'))).toEqual({ bank: 0 })
    expect(shortcutFor(key('9'))).toEqual({ bank: 8 })
    expect(shortcutFor(key('1', { altKey: true }))).toBe(null)
    expect(shortcutFor(key('1', { ctrlKey: true }))).toBe(null)
  })

  test('composição de IME é ignorada', () => {
    expect(shortcutFor(key('f', { isComposing: true }))).toBe(null)
  })
})

describe('indent', () => {
  test('sem seleção de várias linhas, insere dois espaços', () => {
    expect(indent('ab', 1, 1)).toEqual({ text: 'a  b', start: 3, end: 3 })
    expect(indent('abc', 1, 2)).toEqual({ text: 'a  c', start: 3, end: 3 })
  })

  test('várias linhas: indenta todas menos as vazias', () => {
    const t = 'a\n\nb\nc'
    expect(indent(t, 0, 4)).toEqual({ text: '  a\n\n  b\nc', start: 2, end: 8 })
  })

  test('seleção que acaba no começo de uma linha não pega essa linha', () => {
    expect(indent('a\nb\nc', 0, 4).text).toBe('  a\n  b\nc')
  })

  test('Shift+Tab tira até dois espaços de cada linha', () => {
    const t = '    a\n b\nc'
    expect(indent(t, 4, 8, true)).toEqual({ text: '  a\nb\nc', start: 2, end: 5 })
  })

  test('Shift+Tab com o cursor só na linha atual', () => {
    expect(indent('x\n  ab', 5, 5, true)).toEqual({ text: 'x\nab', start: 3, end: 3 })
  })

  test('Shift+Tab não deixa o cursor voltar para a linha anterior', () => {
    expect(indent('x\n  ab', 3, 3, true)).toEqual({ text: 'x\nab', start: 2, end: 2 })
  })
})

describe('toggleComment', () => {
  test('comenta na menor indentação e pula linhas vazias', () => {
    const t = '  a\n\n    b'
    expect(toggleComment(t, 0, t.length).text).toBe('  -- a\n\n  --   b')
  })

  test('descomenta quando todas já são comentário', () => {
    expect(toggleComment('  -- a\n--b', 0, 10).text).toBe('  a\nb')
  })

  test('mistura de comentário e código: comenta tudo', () => {
    expect(toggleComment('-- a\nb', 0, 6).text).toBe('-- -- a\n-- b')
  })

  test('cursor anda junto com a linha', () => {
    expect(toggleComment('ab', 1, 1)).toEqual({ text: '-- ab', start: 4, end: 4 })
    expect(toggleComment('-- ab', 4, 4)).toEqual({ text: 'ab', start: 1, end: 1 })
  })

  test('linha só com espaços não muda', () => {
    expect(toggleComment('  ', 1, 1)).toEqual({ text: '  ', start: 1, end: 1 })
  })
})

test('Ctrl+/ no fluxograma usa %%', () => {
  const on = toggleComment('A --> B\nB --> C', 0, 10, '%%')
  expect(on.text).toBe('%% A --> B\n%% B --> C')
  expect(toggleComment(on.text, 0, on.text.length, '%%').text).toBe('A --> B\nB --> C')
})
