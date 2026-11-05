# Organizar pelo botão direito (modos + escopo)

Data: 2026-11-04

Sub-projeto 1 de 3 da organização de diagramas. Os outros dois, cada um com
seu próprio spec, reaproveitam o motor daqui:

2. Seleção múltipla + alinhar/distribuir (inclui "Organizar seleção").
3. Arrumar bancos (molduras lado a lado / empilhadas / em grade).

## Objetivo

Dar opções para organizar as tabelas em vez de um único "Organizar" que só
zera as posições: escolher **como** (modo) e **o quê** (escopo: um schema, um
banco ou todos os bancos visíveis).

Sucesso = clico com o botão direito num schema, num banco ou no fundo do
canvas, escolho um modo e só aquelas tabelas são reposicionadas, num passo só
de desfazer, sem pular de lugar no canvas.

## Fora de escopo

- Seleção múltipla e "Organizar seleção" (sub-projeto 2).
- Posicionar as molduras dos bancos entre si (sub-projeto 3).
- Empurrar tabelas vizinhas quando um bloco organizado cresce (sobreposição é
  aceita; o usuário ajusta arrastando ou organizando o banco inteiro).
- Qualquer edição de SQL a partir do canvas (o SQL é a única fonte de verdade).

## Modos

Funções puras em `src/layout.js`. Todas recebem `tables` (já com o tamanho
calculável por `tableSize`) e `refs`, e devolvem `{ [key]: { x, y } }` com o
canto superior esquerdo do conjunto em (0, 0). Não sabem nada de escopo,
banco ou estado.

### `layoutRelations(tables, refs)`: "Por relações" (padrão)

É o `layered` atual com três mudanças:

1. **Tabelas isoladas** (nenhuma FK de/para outra tabela do conjunto; a
   autorreferência não conta) saem das camadas e vão para uma grade compacta
   (`layoutGrid` com a ordem do SQL) logo abaixo do bloco ligado, separada por
   `GAP_Y * 2`. Se todas forem isoladas, o resultado é só a grade.
2. **Camada alta quebra em colunas.** Ao empilhar uma camada, se a próxima
   tabela fizer a coluna passar de `MAX_COLUMN_H` (constante, 1400), ela começa
   uma nova sub-coluna à direita (distância `GAP_X / 2`). A largura da camada é
   a soma das sub-colunas.
3. **Menos cruzamentos.** Depois da ordenação inicial por baricentro dos
   pais, faz 4 passadas alternadas: da direita para a esquerda, ordenando cada
   camada pelo baricentro dos **filhos**, e da esquerda para a direita, pelo
   dos **pais**. Os empates mantêm a ordem anterior. As posições finais são
   calculadas depois das passadas, com a ordem baseada nos **índices** dentro
   da camada vizinha (não em y), para não depender da altura das tabelas.

### `layoutBySchema(tables, refs)`: "Por schema"

- Particiona as tabelas por `schemaOf`; as sem schema formam o bloco `null`.
- Cada bloco é organizado com `layoutRelations` usando só as FKs internas.
- Cada bloco vira um nó `{ width, height }` com folga para a caixa de grupo
  (`GROUP_PAD` nas bordas e `GROUP_LABEL` no topo), igual ao `autoLayout` de
  hoje para os schemas agrupados. Assim, ligar o "Agrupar" depois não faz as
  caixas se sobreporem.
- Os blocos são posicionados com `layered` (camadas por FKs entre schemas),
  com distância `GAP_X * 1.5` entre camadas de blocos.
- **Não** liga o "Agrupar" (`bank.groups`): as caixas continuam sendo uma
  escolha visual separada.

### `layoutGrid(tables, order)`: "Em grade"

- `order`: `'sql'` (ordem de `tables`, que é a do texto) ou `'az'` (por
  schema, com `null` primeiro, e depois por `baseName`, sem diferenciar
  maiúsculas).
- Colunas: `cols = ceil(sqrt(n))`. As tabelas preenchem linha a linha.
- A largura de cada coluna é a da maior tabela dela; a altura de cada linha é
  a da maior tabela da linha. Espaços: `GAP_X / 2` na horizontal e `GAP_Y` na
  vertical.

### Despacho

```js
// mode: 'relations' | 'schema' | 'grid-sql' | 'grid-az'
export function layoutTables(tables, refs, mode)
```

As FKs são filtradas para as que ligam duas tabelas do conjunto antes de
chamar o modo.

## Escopo e gravação das posições

```js
// Novas posições (relativas ao banco) para as tabelas `keys` do banco,
// ancoradas no canto superior esquerdo de onde elas estão agora.
export function organize(layout, schema, keys, mode)
```

- `layout`: o `Map` de `bankLayout` (posição atual, tamanho e tabela já
  recolhida, se for o caso: organiza com o tamanho que está na tela).
- Calcula `layoutTables` só das tabelas em `keys` e soma a âncora `(minX,
  minY)` das posições atuais delas.
- Devolve `{ [key]: { x, y } }`, que é mesclado em `bank.positions`. As
  tabelas fora de `keys` não mudam.

Escopos:

| Escopo | `keys` |
| --- | --- |
| Schema `s` | tabelas com `schemaOf === s` no banco |
| Banco | todas as tabelas do banco |
| Todos os bancos | para cada banco visível, todas as tabelas dele |

**Banco fixado:** a moldura não muda (como já acontece hoje). As tabelas
são organizadas dentro dela mesmo que passem da borda.

**Desfazer:** cada ação é um único `push` no histórico. "Todos os bancos"
altera todos os bancos visíveis numa única atualização de `banks`.

## Modo lembrado por banco

- Novo campo `bank.layoutMode` (padrão `'relations'` quando ausente; os
  bancos salvos antes não precisam de migração).
- Organizar um banco ou todos os bancos grava o modo usado em `layoutMode` de
  cada banco afetado. Organizar só um schema não grava.
- `bankLayout` passa a usar `layoutMode` para posicionar as tabelas sem
  posição salva (o fallback que hoje é `autoLayout`). Com `'relations'`
  mantém o comportamento atual: o `autoLayout` continua respeitando os
  schemas agrupados, agora usando `layoutRelations` por dentro.
- Botão **Organizar** do cabeçalho: organiza o banco ativo inteiro no
  `layoutMode` dele.
- O link compartilhado leva `layoutMode`: `encodeBanks` passa a incluir o
  campo e `decodeBanks` só aceita um dos 4 valores (qualquer outro = ausente =
  `'relations'`).
- Tabela nova (sem posição salva) recebe a posição que o modo daria a ela no
  layout do banco inteiro; como hoje, pode cair em cima de uma tabela que já
  tem posição salva.

## Menu do botão direito

O menu atual (`src/Diagram.jsx`, `menu = { bankId, x, y }`) passa a ter um
alvo: `menu = { target, x, y }` com

- `{ kind: 'schema', bankId, schema }`: clique na caixa de grupo de um schema
  (`Bank.jsx`, `groups.map`). O `onContextMenu` dela para a propagação.
- `{ kind: 'bank', bankId }`: qualquer outro ponto do banco (como hoje).
- `{ kind: 'canvas' }`: fundo do `<svg>`, fora dos bancos. Abre só se houver
  ao menos um banco visível com tabelas.

Conteúdo:

```
Organizar schema auth        ← título da seção (não clicável)
  Por relações
  Por schema                 ← omitido no alvo schema
  Em grade (ordem do SQL)
  Em grade (A–Z)
──────────────
Recolher tabelas             ← alvos bank e schema (age no banco, como hoje)
Fixar banco                  ← alvos bank e schema, com mais de um banco
```

- Títulos: "Organizar schema `<nome>`", "Organizar banco", "Organizar todos
  os bancos".
- No alvo canvas, o menu tem só a seção Organizar.
- O modo atual do banco (`layoutMode`) aparece marcado (`aria-checked` /
  ✓) nos alvos bank e canvas (no canvas, só se todos os bancos visíveis
  tiverem o mesmo modo).
- Os itens de modo usam `role="menuitemradio"`. Os de seção são
  `role="presentation"`.
- O banco ou schema sem tabelas desabilita os itens de modo.
- Fechar, posicionar dentro do canvas e focar o primeiro item continuam como
  hoje (o foco vai para o primeiro item **habilitado**).

`Diagram` recebe um novo callback `onOrganize(target, mode)`; o `App` resolve
`keys`, chama `organize` com o `bankLayout` do banco e grava.

## Arquivos

- `src/layout.js`: `layoutRelations`, `layoutBySchema`, `layoutGrid`,
  `layoutTables`, `organize`, constante `MAX_COLUMN_H`; `layered` ganha a
  quebra de colunas e as passadas de cruzamento; `bankLayout` recebe o modo.
- `src/layout.test.js`: testes dos modos e de `organize`.
- `src/Diagram.jsx`: alvo do menu, menu no fundo do canvas, seção Organizar,
  `onOrganize`.
- `src/Bank.jsx`: `onContextMenu` na caixa de grupo com o alvo schema.
- `src/App.jsx`: `onOrganize`, `layoutMode`, botão do cabeçalho usando o
  modo.
- `src/share.js` e `src/share.test.js`: `layoutMode` no link e validação.
- `src/App.css`: título de seção e marcação do item ativo no menu.
- `README.md`: seção "Usando" → explicar o botão direito e os modos.

## Testes (`bun test`)

`layoutGrid`
- 5 tabelas → 3 colunas, 2 linhas; nenhuma sobreposição.
- `'az'` ordena por schema e depois por nome; `'sql'` mantém a ordem.

`layoutRelations`
- Referenciada fica à esquerda de quem referencia (como hoje).
- Tabelas isoladas ficam abaixo do bloco ligado, nunca entre as camadas.
- Camada com 30 tabelas ocupa mais de uma sub-coluna e nenhuma sub-coluna
  passa de `MAX_COLUMN_H` (exceto se uma tabela sozinha já passar).
- Caso clássico de cruzamento (A→X, B→Y com a ordem inicial invertida) termina
  sem cruzamento.
- Nenhuma sobreposição entre tabelas em um esquema com ciclo e
  autorreferência.

`layoutBySchema`
- Tabelas de um mesmo schema ficam contíguas: a caixa de cada schema não
  cruza a de outro.
- Tabelas sem schema formam o próprio bloco.

`organize`
- Só as chaves pedidas aparecem no resultado.
- O canto superior esquerdo do conjunto organizado é igual ao de antes.

`share`
- `layoutMode` sobrevive a `encodeBanks` → `decodeBanks`; valor inválido vira
  ausente.

## Verificação manual

`bun run lint`, `bun test`, `bun run build` e no navegador, com o Exemplo
(tem schemas) e com dois bancos visíveis:

1. Botão direito na caixa de um schema → "Organizar schema X": só ele muda;
   Ctrl+Z volta tudo em um passo.
2. Botão direito no banco → cada um dos 4 modos; o ✓ acompanha o modo.
3. Botão direito no fundo → "Organizar todos os bancos": todos os bancos
   visíveis mudam; um Ctrl+Z desfaz todos.
4. Botão "Organizar" do cabeçalho usa o último modo do banco.
5. Digitar um `CREATE TABLE` novo num banco em modo grade: a tabela nova é
   posicionada pela grade (pode sobrepor uma existente, como hoje).
6. Banco fixado: a moldura não muda ao organizar.
7. Recarregar: posições e modo restaurados; o link compartilhado mantém o modo.
