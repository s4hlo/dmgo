// Funções puras que ligam o texto do editor às tabelas do canvas.

import { key } from './layout.js'

// Tabela (chave) cujo comando contém a posição `pos` do SQL, ou null.
export function tableAt(tables, pos) {
  const t = tables.find((t) => t.start <= pos && pos <= t.end)
  return t ? key(t.name) : null
}

// Tabelas (e nós de fluxograma) dos bancos visíveis cujo nome contém `query` (sem diferenciar
// maiúsculas). `views` vem do Diagram ({ bank, offset, layout }); o resultado
// tem coordenadas do mundo, em ordem de banco, depois y, depois x.
export function searchTables(views, query) {
  const q = query.trim().toLowerCase()
  if (!q) return []
  return views.flatMap((v) =>
    [...v.layout.entries()]
      // Tabela pelo nome; nó de fluxograma pelo rótulo ou pelo id.
      .filter(([k, l]) => (l.table ? l.table.name : `${l.node.label} ${k}`).toLowerCase().includes(q))
      .map(([k, l]) => ({
        bankId: v.bank.id,
        table: k,
        x: l.x + v.offset.x,
        y: l.y + v.offset.y,
        width: l.width,
        height: l.height,
      }))
      .sort((a, b) => a.y - b.y || a.x - b.x),
  )
}
