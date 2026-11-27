// Exemplos do menu "Exemplos": cada .sql (ou .mmd, fluxograma Mermaid) de
// src/examples/, carregados em examples.js. O nome do arquivo (sem a extensão)
// vira o nome no menu e o da aba nova.

// O tour mostra tudo que o dmgo entende: vem primeiro no menu e é o SQL de
// quem abre o app pela primeira vez.
export const TOUR = 'Tour do dmgo'

// { './examples/Nome.sql': sql } -> [{ name: 'Nome', sql }]: o tour primeiro,
// o resto em ordem alfabética.
export function exampleList(sqlByPath) {
  return Object.entries(sqlByPath)
    .map(([path, sql]) => ({ name: path.split('/').pop().replace(/\.(sql|mmd)$/i, ''), sql }))
    .sort((a, b) => (b.name === TOUR) - (a.name === TOUR) || a.name.localeCompare(b.name, 'pt-BR'))
}
