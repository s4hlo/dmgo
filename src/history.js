// Histórico de desfazer/refazer, imutável. Edições seguidas com a mesma chave
// (ex.: digitar no mesmo banco, arrastar a mesma tabela) viram um passo só
// enquanto o intervalo entre elas for menor que COALESCE_MS.

const COALESCE_MS = 1000
const LIMIT = 100

export const createHistory = (present) => ({ past: [], present, future: [], key: null, at: 0 })

export function push(h, next, key, now) {
  if (next === h.present) return h
  if (key !== null && key === h.key && now - h.at < COALESCE_MS) {
    return { ...h, present: next, future: [], at: now }
  }
  return { past: [...h.past, h.present].slice(-LIMIT), present: next, future: [], key, at: now }
}

// Troca o presente sem virar um passo (ex.: posição automática de um banco novo).
export const replace = (h, next) => (next === h.present ? h : { ...h, present: next })

export function undo(h) {
  if (h.past.length === 0) return h
  return {
    past: h.past.slice(0, -1),
    present: h.past[h.past.length - 1],
    future: [h.present, ...h.future],
    key: null,
    at: 0,
  }
}

export function redo(h) {
  if (h.future.length === 0) return h
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), key: null, at: 0 }
}

// Ctrl+Z num <input> (renomear aba, busca) fica com o desfazer nativo do navegador.
export const isAppUndoTarget = (el) => el?.tagName !== 'INPUT'
