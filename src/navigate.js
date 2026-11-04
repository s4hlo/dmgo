// Funções puras que ligam o texto do editor às tabelas do canvas.

import { key } from './layout.js'

// Tabela (chave) cujo comando contém a posição `pos` do SQL, ou null.
export function tableAt(tables, pos) {
  const t = tables.find((t) => t.start <= pos && pos <= t.end)
  return t ? key(t.name) : null
}
