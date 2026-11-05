// Nome de aba novo: o menor livre entre "base", "base 2", "base 3"...
// Com `numbered`, começa em "base 1" (ex.: "Banco 1", "Banco 2").
export function nextName(banks, base, numbered = false) {
  const names = new Set(banks.map((b) => b.name))
  if (!numbered && !names.has(base)) return base
  let n = numbered ? 1 : 2
  while (names.has(`${base} ${n}`)) n++
  return `${base} ${n}`
}
