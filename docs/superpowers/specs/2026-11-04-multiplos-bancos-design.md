# Vários bancos no mesmo canvas

Data: 2026-11-04

## Objetivo

Poder olhar para dois (ou mais) bancos ao mesmo tempo no mesmo canvas, cada um
com o seu próprio SQL, sem misturar tudo num texto só.

Sucesso = consigo ter vários bancos em abas, escolher quais aparecem no canvas,
ver cada um numa moldura com o nome e posicionar um ao lado do outro para
comparar; tudo persiste ao recarregar.

## Fora de escopo

- Relações (FKs) entre bancos diferentes.
- Importar/exportar arquivos `.sql` do disco (pode vir depois, preenchendo uma aba).
- Reordenar abas arrastando.

## Modelo de dados

O estado do app deixa de ser um `sql` único e passa a ser:

```js
banks: [
  {
    id: string,          // gerado (ex.: crypto.randomUUID()), estável
    name: string,        // "Banco 1", editável
    sql: string,
    visible: boolean,    // aparece no canvas?
    positions: { [tableKey]: { x, y } },  // RELATIVAS à origem do banco
    groups: string[],    // schemas agrupados neste banco
    offset: { x, y } | null,  // posição do banco no canvas; null = ainda não posicionado
  },
]
activeId: string         // aba em edição
schemaColors: boolean    // opção global (já existe)
```

Persistência no localStorage: `dmgo:banks`, `dmgo:activeId`, `dmgo:schemaColors`.

### Migração

Se `dmgo:banks` não existir, cria um banco "Banco 1" com `sql`, `positions` e
`groups` lidos das chaves antigas (`dmgo:sql`, `dmgo:positions`, `dmgo:groups`),
`visible: true` e `offset: { x: 0, y: 0 }`. Sem chaves antigas, usa o SQL de
exemplo (`SAMPLE`). As chaves antigas não são apagadas.

## Editor e abas

- Novo componente `Tabs.jsx`, acima do editor (só na coluna do editor).
- Cada aba: nome, botão olho (alterna `visible`, `aria-pressed`), botão × (fecha).
- Clicar na aba a torna ativa; o editor mostra o `sql` dela.
- Duplo clique no nome → input inline para renomear; Enter/blur confirma,
  Esc cancela; nome vazio volta ao anterior.
- Botão "+" cria banco vazio ("Banco N", N = menor número livre), `visible: true`,
  `offset: null`, e o torna ativo.
- Fechar: se o `sql` não for vazio (após trim), pede `confirm()`. Ao fechar a
  ativa, ativa a vizinha (a da direita, senão a da esquerda). Fechar a última
  aba cria um banco vazio novo no lugar (sempre existe ao menos um banco).

## Canvas

- `Diagram` passa a receber a lista de bancos visíveis (cada um já com o
  `schema` parseado) em vez de um schema só.
- Cada banco é desenhado num `<g transform="translate(offset)">` contendo:
  moldura (retângulo com borda e rótulo com o nome no topo) e, dentro, tudo o
  que é desenhado hoje (grupos de schema, linhas, tabelas, hover).
- Chaves internas (hover, arraste, tooltip) passam a incluir o id do banco,
  para que tabelas de mesmo nome em bancos diferentes não colidam.
- Desvio de obstáculos das linhas considera só as tabelas do próprio banco.
- Moldura: caixa que envolve as tabelas (e caixas de grupo) do banco com uma
  margem fixa (`BANK_PAD`) e altura extra para o rótulo (`BANK_LABEL`), calculada
  a partir das posições atuais. Banco sem tabelas mostra uma moldura mínima
  com o nome.
- Arrastar pela área do rótulo/moldura (fora das tabelas) move o banco
  (atualiza `offset`). Arrastar uma tabela move só a tabela (posição relativa).
  Arrastar o fundo do canvas continua fazendo pan.
- Banco com `offset: null` ao ficar visível: recebe offset à direita do banco
  visível mais à direita (`maxRight + BANK_GAP`, y = 0). Isso é resolvido no
  App ao tornar visível / criar, e gravado no estado.
- "Centralizar" (fit) enquadra as molduras de todos os bancos visíveis.
- Cores por schema e cores de grupo continuam calculadas por banco (lista de
  schemas do próprio banco).

## Cabeçalho

Vale para a **aba ativa**: contagem de tabelas/relações, chips "Agrupar",
botão "Exemplo" (substitui o SQL da aba ativa e zera suas posições) e
"Organizar" (zera as posições da aba ativa, mantendo o offset).
"Cores por schema" é global.

## Arquivos

- `src/App.jsx` — estado de bancos, migração, persistência, ações de abas,
  cabeçalho ligado à aba ativa.
- `src/Tabs.jsx` — novo; barra de abas.
- `src/Diagram.jsx` — renderiza vários bancos, moldura, arraste de banco, fit.
- `src/layout.js` — `bankBox` (caixa de um banco) e constantes `BANK_PAD`,
  `BANK_LABEL`, `BANK_GAP`.
- `src/App.css` — estilos das abas e da moldura.

## Verificação

O projeto não tem testes automatizados. Verificar com `bun run lint`,
`bun run build` e no navegador:

1. Abrir com o localStorage antigo → aparece "Banco 1" com o SQL e posições de antes.
2. Criar segundo banco, colar SQL → aparece ao lado do primeiro, em moldura própria.
3. Tabelas com o mesmo nome nos dois bancos → hover/arraste independentes.
4. Esconder/mostrar pelo olho; arrastar moldura; arrastar tabela dentro dela.
5. Renomear, fechar (com confirmação), fechar a última aba.
6. Recarregar a página → tudo restaurado.
