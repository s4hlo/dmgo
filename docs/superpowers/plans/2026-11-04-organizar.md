# Organizar pelo botão direito Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Organizar tabelas por modo (relações, schema, grade SQL, grade A–Z) e por escopo (schema, banco, todos os bancos) a partir do menu do botão direito.

**Architecture:** Funções puras de layout em `src/layout.js` (cada modo devolve posições a partir de (0,0); `organize` ancora e filtra pelo escopo). O `App` grava o resultado em `bank.positions` num único passo de histórico e lembra `bank.layoutMode`. O menu de contexto do `Diagram` ganha um alvo (`schema` / `bank` / `canvas`) e uma seção de modos.

**Tech Stack:** React 19 + Vite, JavaScript puro (sem TS), `bun test`, `oxlint`.

**Spec:** `docs/superpowers/specs/2026-11-04-organizar-design.md`

## Global Constraints

- Textos da interface e comentários em português, no estilo dos que já existem.
- Modos válidos, exatamente: `'relations' | 'schema' | 'grid-sql' | 'grid-az'`; ausente = `'relations'`.
- Constante `MAX_COLUMN_H = 1400`; distâncias derivadas das existentes: `GAP_X / 2` (sub-colunas e grade), `GAP_Y` (linhas da grade), `GAP_Y * 2` (grade de isoladas abaixo do bloco), `GAP_X * 1.5` (entre camadas de blocos de schema).
- Chaves de tabela sempre via `key(name)` (minúsculas); FKs comparadas por `key(r.from.table)` / `key(r.to.table)`.
- Nada de edição de SQL a partir do canvas.
- Cada ação de organizar = um único `push` no histórico.
- Verificação final de cada task: `bun test` e `bun run lint` sem erros.

## Review Focus

1. **Tabela recolhida** ao organizar: o layout usa o tamanho que está na tela (recolhido), não o completo → teste em Task 4.
2. **FKs para tabelas fora do conjunto** (outro schema, tabela inexistente, nome com outra caixa `Users` vs `users`) são ignoradas sem quebrar e sem criar camadas fantasmas → teste em Task 2.
3. **Escopo vazio** (schema/banco sem tabelas, `keys = []`) devolve `{}` e não grava nada; itens do menu ficam desabilitados → teste em Task 4, verificação manual em Task 7.
4. **Ciclos e autorreferência**: `a→b→a` e `c→c` terminam, sem sobreposição; `c→c` sozinha conta como isolada → teste em Task 2.
5. **Tabela sozinha mais alta que `MAX_COLUMN_H`** não gera sub-coluna vazia nem laço infinito → teste em Task 2.

---

### Task 1: Modo grade e despacho

**Files:**
- Modify: `src/layout.js` (após `layered`)
- Test: `src/layout.test.js`

**Interfaces:**
- Produces:
  - `export const MODES = ['relations', 'schema', 'grid-sql', 'grid-az']`
  - `export function layoutGrid(tables, order /* 'sql' | 'az' */) → { [key]: { x, y } }`
  - `export function layoutTables(tables, refs, mode) → { [key]: { x, y } }`: filtra `refs` para as que ligam duas tabelas de `tables` e despacha. Nesta task, `'relations'` e `'schema'` chamam provisoriamente o `layered` atual (com nós `{ id: key, ...tableSize }`); as Tasks 2 e 3 trocam.

Helper de teste para usar em todo o arquivo (definir uma vez no topo):

```js
const tbl = (name, rows = 1) => ({
  name,
  columns: Array.from({ length: rows }, (_, i) => ({ name: `c${i}`, type: 'INT', default: null, indexed: false })),
})
const ref = (from, to) => ({ from: { table: from, column: 'c0' }, to: { table: to, column: 'c0' } })
// Retângulos de `pos` com o tamanho de cada tabela; usado para checar sobreposição.
const boxes = (tables, pos) => tables.map((t) => ({ k: t.name.toLowerCase(), ...pos[t.name.toLowerCase()], ...tableSize(t) }))
const overlaps = (bs) => bs.some((a, i) => bs.some((b, j) => i < j && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height))
```

- [ ] **Step 1: Testes que falham**

```js
test('grade: 5 tabelas → 3 colunas e 2 linhas, sem sobreposição', () => {
  const ts = ['a', 'b', 'c', 'd', 'e'].map((n) => tbl(n))
  const pos = layoutGrid(ts, 'sql')
  expect(new Set(Object.values(pos).map((p) => p.x)).size).toBe(3)
  expect(new Set(Object.values(pos).map((p) => p.y)).size).toBe(2)
  expect(pos.a).toEqual({ x: 0, y: 0 })
  expect(overlaps(boxes(ts, pos))).toBe(false)
})

test('grade A–Z ordena por schema (sem schema primeiro) e depois por nome', () => {
  const ts = [tbl('z.b'), tbl('Beta'), tbl('z.a'), tbl('alfa')]
  const order = (pos) => Object.entries(pos).sort(([, p], [, q]) => p.y - q.y || p.x - q.x).map(([k]) => k)
  expect(order(layoutGrid(ts, 'az'))).toEqual(['alfa', 'beta', 'z.a', 'z.b'])
  expect(order(layoutGrid(ts, 'sql'))).toEqual(['z.b', 'beta', 'z.a', 'alfa'])
})

test('layoutTables aceita os 4 modos e devolve todas as chaves', () => {
  const ts = [tbl('a'), tbl('b')]
  for (const m of MODES) expect(Object.keys(layoutTables(ts, [ref('b', 'a')], m)).sort()).toEqual(['a', 'b'])
})
```

- [ ] **Step 2:** `bun test src/layout.test.js` → FAIL (`layoutGrid` / `MODES` não exportados).
- [ ] **Step 3:** Implementar `MODES`, `layoutGrid` (`cols = Math.ceil(Math.sqrt(n))`, preenche linha a linha; largura da coluna = maior largura nela; altura da linha = maior altura nela; espaços `GAP_X / 2` e `GAP_Y`; ordem `'az'` com `localeCompare` em `schemaOf ?? ''` e depois `baseName`, ambos em minúsculas) e `layoutTables`.
- [ ] **Step 4:** `bun test` → PASS; `bun run lint` sem erros.
- [ ] **Step 5:** Commit: `Adiciona modo grade e despacho de modos de layout`.

---

### Task 2: Modo relações (isoladas, quebra de colunas, cruzamentos)

**Files:**
- Modify: `src/layout.js` (`layered`, novo `layoutRelations`, `layoutTables`)
- Test: `src/layout.test.js`

**Interfaces:**
- Consumes: `layoutGrid(tables, 'sql')` (Task 1).
- Produces:
  - `export const MAX_COLUMN_H = 1400`
  - `export function layoutRelations(tables, refs) → { [key]: { x, y } }`
  - `layered(nodes, links)` mantém a assinatura e o retorno `{ id: { x, y, height } }`; continua sendo usado por `autoLayout` e por `layoutBySchema` (Task 3).

- [ ] **Step 1: Testes que falham**

```js
test('relações: referenciada à esquerda de quem referencia', () => {
  const pos = layoutRelations([tbl('pedido'), tbl('cliente')], [ref('pedido', 'cliente')])
  expect(pos.cliente.x).toBeLessThan(pos.pedido.x)
})

test('relações: isoladas vão para uma grade abaixo do bloco ligado', () => {
  const ts = [tbl('a', 3), tbl('b', 3), tbl('solta1'), tbl('solta2'), tbl('auto')]
  const pos = layoutRelations(ts, [ref('b', 'a'), ref('auto', 'auto')])
  const bottom = Math.max(pos.a.y + tableSize(ts[0]).height, pos.b.y + tableSize(ts[1]).height)
  for (const k of ['solta1', 'solta2', 'auto']) expect(pos[k].y).toBeGreaterThan(bottom)
})

test('relações: camada com 30 tabelas quebra em sub-colunas até MAX_COLUMN_H', () => {
  const filhas = Array.from({ length: 30 }, (_, i) => tbl(`f${i}`, 4))
  const ts = [tbl('pai'), ...filhas]
  const pos = layoutRelations(ts, filhas.map((t) => ref(t.name, 'pai')))
  const xs = new Set(filhas.map((t) => pos[t.name].x))
  expect(xs.size).toBeGreaterThan(1)
  for (const t of filhas) expect(pos[t.name].y + tableSize(t).height).toBeLessThanOrEqual(MAX_COLUMN_H)
  expect(overlaps(boxes(ts, pos))).toBe(false)
})

test('relações: tabela sozinha mais alta que MAX_COLUMN_H não cria coluna vazia', () => {
  const alta = tbl('alta', 80)
  const pos = layoutRelations([tbl('pai'), alta], [ref('alta', 'pai')])
  expect(pos.alta.y).toBe(0)
})

test('relações: desfaz o cruzamento A→X, B→Y', () => {
  // X e Y vêm na ordem inversa de A e B no SQL.
  const ts = [tbl('y'), tbl('x'), tbl('a'), tbl('b')]
  const pos = layoutRelations(ts, [ref('a', 'x'), ref('b', 'y')])
  expect(Math.sign(pos.a.y - pos.b.y)).toBe(Math.sign(pos.x.y - pos.y.y))
})

test('relações: ciclo e autorreferência terminam sem sobreposição', () => {
  const ts = [tbl('a', 2), tbl('b', 2), tbl('c', 2), tbl('d', 2)]
  const pos = layoutRelations(ts, [ref('a', 'b'), ref('b', 'a'), ref('c', 'c'), ref('d', 'a')])
  expect(Object.keys(pos).sort()).toEqual(['a', 'b', 'c', 'd'])
  expect(overlaps(boxes(ts, pos))).toBe(false)
})

test('relações: FKs para fora do conjunto e com outra caixa são tratadas', () => {
  const ts = [tbl('Users'), tbl('posts')]
  const pos = layoutRelations(ts, [ref('posts', 'USERS'), ref('posts', 'nao_existe')])
  expect(pos.users.x).toBeLessThan(pos.posts.x)
  expect(Object.keys(pos).sort()).toEqual(['posts', 'users'])
})
```

- [ ] **Step 2:** `bun test src/layout.test.js` → os novos testes falham.
- [ ] **Step 3: Mudar `layered`** (mesma assinatura):
  1. Calcular `depth` como hoje; montar `layers` com a ordem inicial atual (baricentro dos pais por índice, na ordem de entrada nos empates).
  2. Mapa de filhos (inverso de `parents`). 4 passadas: alternar direita→esquerda (ordena cada camada pela média dos **índices** dos filhos na camada à direita) e esquerda→direita (pela média dos índices dos pais na camada à esquerda). Sem vizinhos naquela direção: mantém o índice atual. Sort estável.
  3. Posicionar: para cada camada, empilhar; se `y + height > MAX_COLUMN_H` e a sub-coluna atual já tem alguma tabela, abrir nova sub-coluna em `x += larguraDaSubColuna + GAP_X / 2`, `y = 0`. A camada seguinte começa depois da última sub-coluna `+ GAP_X`.
- [ ] **Step 4: `layoutRelations(tables, refs)`**: links por `key()`, só entre tabelas do conjunto. Isolada = sem link com outra tabela (ignorar `from === to`). Ligadas → `layered`. Isoladas → `layoutGrid(isoladas, 'sql')` deslocada para `y = alturaDoBlocoLigado + GAP_Y * 2` (ou `y = 0` se não há ligadas). Em `layoutTables`, `'relations'` passa a chamar `layoutRelations`.
- [ ] **Step 5:** `bun test` → PASS (incluindo os testes antigos de `bankLayout`); `bun run lint`.
- [ ] **Step 6:** Commit: `Melhora o layout por relações: isoladas em grade, colunas quebradas e menos cruzamentos`.

---

### Task 3: Modo por schema e `autoLayout` usando relações

**Files:**
- Modify: `src/layout.js` (`layoutBySchema`, `layoutTables`, `autoLayout`)
- Test: `src/layout.test.js`

**Interfaces:**
- Consumes: `layoutRelations`, `layered` (Task 2).
- Produces: `export function layoutBySchema(tables, refs) → { [key]: { x, y } }`.

- [ ] **Step 1: Testes que falham**

```js
// Caixa de cada schema (bloco null = sem schema) a partir das posições.
const schemaBoxes = (ts, pos) => {
  const m = new Map()
  for (const b of boxes(ts, pos)) {
    const s = schemaOf({ name: b.k })
    const c = m.get(s) ?? { x: Infinity, y: Infinity, x2: -Infinity, y2: -Infinity }
    m.set(s, { x: Math.min(c.x, b.x), y: Math.min(c.y, b.y), x2: Math.max(c.x2, b.x + b.width), y2: Math.max(c.y2, b.y + b.height) })
  }
  return [...m.values()].map((c) => ({ x: c.x, y: c.y, width: c.x2 - c.x, height: c.y2 - c.y }))
}

test('por schema: caixas dos schemas não se cruzam, sem schema é um bloco', () => {
  const ts = [tbl('auth.users'), tbl('loja.pedido'), tbl('log'), tbl('auth.sessao'), tbl('loja.item'), tbl('config')]
  const refs = [ref('auth.sessao', 'auth.users'), ref('loja.pedido', 'auth.users'), ref('loja.item', 'loja.pedido')]
  const pos = layoutBySchema(ts, refs)
  const bs = schemaBoxes(ts, pos)
  expect(bs.length).toBe(3)
  expect(overlaps(bs)).toBe(false)
})

test('por schema: schema referenciado fica à esquerda', () => {
  const pos = layoutBySchema([tbl('loja.pedido'), tbl('auth.users')], [ref('loja.pedido', 'auth.users')])
  expect(pos['auth.users'].x).toBeLessThan(pos['loja.pedido'].x)
})
```

- [ ] **Step 2:** `bun test src/layout.test.js` → FAIL.
- [ ] **Step 3:** Implementar `layoutBySchema`: particionar por `schemaOf` (`null` incluso); cada bloco com `layoutRelations` (FKs internas); nó `{ id: 's:<schema>', width: w + GROUP_PAD * 2, height: h + GROUP_PAD * 2 + GROUP_LABEL }`; blocos com `layered` usando os links entre schemas (distância entre camadas `GAP_X * 1.5`: passar como parâmetro opcional `gapX = GAP_X` em `layered`); posição final = bloco + `GROUP_PAD` / `GROUP_PAD + GROUP_LABEL` + interna. Resultado normalizado para que o mínimo de x e de y das **tabelas** seja 0. Em `layoutTables`, `'schema'` chama `layoutBySchema`.
- [ ] **Step 4:** Em `autoLayout`, trocar o `layered` interno de cada grupo e o externo das tabelas soltas pelo mesmo tratamento de `layoutRelations` (o grupo agrupado continua um nó único). Os testes antigos de `bankLayout` devem continuar passando.
- [ ] **Step 5:** `bun test` → PASS; `bun run lint`.
- [ ] **Step 6:** Commit: `Adiciona o layout por schema`.

---

### Task 4: `organize` e modo no `bankLayout`

**Files:**
- Modify: `src/layout.js` (`organize`, `bankLayout`)
- Modify: `src/Diagram.jsx:121` (passa `bank.layoutMode`)
- Test: `src/layout.test.js`

**Interfaces:**
- Consumes: `layoutTables`, `MODES`.
- Produces:
  - `export function organize(layout, schema, keys, mode) → { [key]: { x, y } }` (`layout` = `bankLayout(...).layout`, `schema` = `{ tables, refs }` parseado).
  - `bankLayout(schema, groupList, positions, collapsed = [], mode = 'relations')`: tabelas sem posição salva usam `autoLayout` quando `mode === 'relations'`, senão `layoutTables(tabelas, refs, mode)` + `MARGIN`.

- [ ] **Step 1: Testes que falham**

```js
const sch = { tables: [tbl('a'), tbl('b'), tbl('x.c'), tbl('x.d')], refs: [ref('b', 'a')] }

test('organize devolve só as chaves pedidas, ancoradas no canto de antes', () => {
  const { layout } = bankLayout(sch, [], { 'x.c': { x: 500, y: 300 }, 'x.d': { x: 900, y: 700 } })
  const pos = organize(layout, sch, ['x.c', 'x.d'], 'grid-sql')
  expect(Object.keys(pos).sort()).toEqual(['x.c', 'x.d'])
  expect(Math.min(pos['x.c'].x, pos['x.d'].x)).toBe(500)
  expect(Math.min(pos['x.c'].y, pos['x.d'].y)).toBe(300)
})

test('organize com escopo vazio devolve {}', () => {
  const { layout } = bankLayout(sch, [], {})
  expect(organize(layout, sch, [], 'relations')).toEqual({})
})

test('organize usa o tamanho recolhido da tabela', () => {
  const big = { tables: [tbl('a', 1), { ...tbl('b', 20), columns: [{ name: 'a_id', type: 'INT', fk: true }, ...tbl('b', 20).columns] }, tbl('c')], refs: [] }
  const { layout } = bankLayout(big, [], {}, ['b'])
  const pos = organize(layout, big, ['a', 'b', 'c'], 'grid-sql')
  // grade 2x2: c fica na linha de baixo, logo abaixo da maior altura da linha 1 (b recolhida).
  expect(pos.c.y - Math.min(...Object.values(pos).map((p) => p.y))).toBe(layout.get('b').height + GAP_Y)
})

test('bankLayout posiciona tabelas sem posição pelo modo', () => {
  const grid = bankLayout(sch, [], {}, [], 'grid-az').layout
  expect(grid.get('a').y).toBe(grid.get('b').y) // mesma linha da grade
})
```

(Exportar `GAP_Y` se ainda não for exportado.)

- [ ] **Step 2:** `bun test src/layout.test.js` → FAIL.
- [ ] **Step 3:** Implementar `organize`: `keys` vazio → `{}`; tabelas = `keys.map((k) => layout.get(k).table)` (já recolhidas); âncora = mínimo de `x`/`y` atuais em `layout`; `layoutTables(...)` + âncora. Acrescentar o parâmetro `mode` em `bankLayout` e passar `bank.layoutMode ?? 'relations'` em `src/Diagram.jsx:121`.
- [ ] **Step 4:** `bun test` → PASS; `bun run lint`.
- [ ] **Step 5:** Commit: `Adiciona organize por escopo e modo de layout por banco`.

---

### Task 5: `layoutMode` no link compartilhado

**Files:**
- Modify: `src/share.js` (`encodeBanks`, `decodeBanks`)
- Test: `src/share.test.js`

**Interfaces:**
- Consumes: `MODES` de `src/layout.js`.
- Produces: banco decodificado ganha `layoutMode` **só** quando o valor é um dos `MODES` (senão a chave fica ausente, para o teste de ida e volta existente continuar igual).

- [ ] **Step 1: Testes que falham**

```js
test('layoutMode vai e volta pelo link', async () => {
  const [b] = await decodeBanks(await encodeBanks([{ ...bank, layoutMode: 'grid-az' }]))
  expect(b.layoutMode).toBe('grid-az')
})

test('layoutMode inválido é descartado', async () => {
  const [b] = await decodeBanks(await encodeBanks([{ ...bank, layoutMode: 'xyz' }]))
  expect('layoutMode' in b).toBe(false)
})
```

- [ ] **Step 2:** `bun test src/share.test.js` → FAIL.
- [ ] **Step 3:** Incluir `layoutMode` no `map` de `encodeBanks`; em `decodeBanks`, `...(MODES.includes(b.layoutMode) ? { layoutMode: b.layoutMode } : {})`.
- [ ] **Step 4:** `bun test` → PASS; `bun run lint`.
- [ ] **Step 5:** Commit: `Leva o modo de layout no link compartilhado`.

---

### Task 6: Ação de organizar no App

**Files:**
- Modify: `src/App.jsx` (`newBank`, novo `onOrganize`, botão "Organizar" ~linha 337, props do `Diagram`)

**Interfaces:**
- Consumes: `organize`, `bankLayout` (Task 4); `parse(sql)` do próprio App.
- Produces (para Task 7): prop do `Diagram` `onOrganize(target, mode)` onde `target` é
  `{ kind: 'schema', bankId, schema }` | `{ kind: 'bank', bankId }` | `{ kind: 'canvas' }`.

- [ ] **Step 1:** Implementar `onOrganize` com `useCallback`, num único `setBanks((bs) => ..., null)`:
  - Bancos afetados: `canvas` → todos com `visible`; senão o `bankId`.
  - Para cada um: `const s = parse(b.sql)`; `const { layout } = bankLayout(s, b.groups, b.positions, b.collapsed ?? [], b.layoutMode ?? 'relations')`; `keys` = todas as chaves do `layout`, ou só as com `schemaOf(l.table) === target.schema` no alvo schema.
  - `positions: { ...b.positions, ...organize(layout, s, keys, mode) }`; nos alvos bank/canvas também `layoutMode: mode`.
  - Banco sem tabelas fica igual (não entra no passo).
- [ ] **Step 2:** Botão "Organizar" do cabeçalho: `onOrganize({ kind: 'bank', bankId: active.id }, active.layoutMode ?? 'relations')` em vez de zerar `positions`.
- [ ] **Step 3:** Passar `onOrganize` para `<Diagram>`. `newBank` não precisa do campo (ausente = padrão).
- [ ] **Step 4:** `bun test`, `bun run lint`, `bun run build` sem erros; no navegador, o botão do cabeçalho reorganiza o banco ativo e Ctrl+Z volta em um passo.
- [ ] **Step 5:** Commit: `Organiza pelo modo do banco gravando posições num passo de desfazer`.

---

### Task 7: Menu do botão direito com alvo e seção Organizar

**Files:**
- Modify: `src/Diagram.jsx` (estado `menu`, `openMenu`, `<svg>` ~linha 363, menu ~linha 455)
- Modify: `src/Bank.jsx` (`groups.map` ~linha 330; nova prop `onGroupContextMenu(e, schema)`)
- Modify: `src/App.css` (título de seção e item marcado)
- Modify: `README.md` (seção "Usando")

**Interfaces:**
- Consumes: `onOrganize(target, mode)` (Task 6), `MODES`.

Rótulos exatos dos modos: `relations` → "Por relações", `schema` → "Por schema", `grid-sql` → "Em grade (ordem do SQL)", `grid-az` → "Em grade (A–Z)". Títulos: "Organizar schema `<nome>`", "Organizar banco", "Organizar todos os bancos".

- [ ] **Step 1:** `menu` passa a ser `{ target, x, y }`. `openMenu(e, target)`; bank continua chamando `onSelect(bankId)`. Em `Bank.jsx`, o `<g>`/`<rect>` da caixa de grupo ganha `onContextMenu={(e) => { e.stopPropagation(); onGroupContextMenu(e, g.schema) }}`; em `Diagram`, isso abre `{ kind: 'schema', bankId, schema }`.
- [ ] **Step 2:** `onContextMenu` no `<svg>` do canvas abre `{ kind: 'canvas' }` só se algum banco visível tiver tabelas (senão `preventDefault` e nada). Os bancos já param a propagação em `openMenu`.
- [ ] **Step 3:** Renderizar a seção: título com `role="presentation"` (classe `context-title`); um `<button role="menuitemradio" aria-checked>` por modo (omitir `'schema'` no alvo schema), desabilitado se o alvo não tem tabelas; ✓ no modo do banco (alvo bank) ou no modo comum a todos os visíveis (alvo canvas; nenhum se forem diferentes; nunca no alvo schema). Clique → `onOrganize(menu.target, mode)` e fecha. Separador `<hr className="context-sep">` antes de "Recolher tabelas"/"Fixar banco", que continuam só nos alvos bank/schema, usando `menu.target.bankId`.
- [ ] **Step 4:** O `useLayoutEffect` de foco passa a focar `button:not(:disabled)`.
- [ ] **Step 5:** CSS: `.context-title` (texto menor, cor secundária, sem hover), `.context-sep`, marca do item com `aria-checked="true"`, nos tokens de tema claro/escuro já usados por `.context-menu`.
- [ ] **Step 6:** README, em "Usando": trocar a explicação de "Organizar" por: botão direito na caixa de um schema, no banco ou no fundo do canvas → escolher o modo (descrever os quatro em uma linha cada); o botão "Organizar" do topo repete o último modo do banco.
- [ ] **Step 7: Verificação** — `bun test`, `bun run lint`, `bun run build`; no navegador, com o Exemplo e dois bancos visíveis, os 7 passos de "Verificação manual" do spec, mais: botão direito num banco vazio mostra os modos desabilitados; Esc fecha; o foco cai no primeiro modo habilitado.
- [ ] **Step 8:** Commit: `Organiza pelo botão direito no schema, no banco ou no canvas`.
