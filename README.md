# dmgo

Diagrama entidade-relacionamento a partir de DDL SQL. Você escreve (ou cola) os
`CREATE TABLE` no editor e o diagrama se atualiza enquanto você digita. Dá para
ter vários bancos em abas e ver mais de um ao mesmo tempo no canvas.

Uma aba também pode ser um **fluxograma Mermaid** (`flowchart` / `graph`): ele
aparece no mesmo canvas, ao lado dos bancos.

Tudo roda no navegador: o SQL, as posições e as abas ficam no `localStorage`.
Nada é enviado para servidor nenhum.

## Rodando

```sh
bun install
bun run dev     # servidor de desenvolvimento
bun test        # testes (parser, layout, histórico, link, busca)
bun run lint    # oxlint
bun run build   # build de produção em dist/
```

## O que o parser entende

- `CREATE TABLE` com colunas, tipos, `PRIMARY KEY` (de coluna e composta),
  `NOT NULL`, `UNIQUE`, `DEFAULT`, `REFERENCES` e `FOREIGN KEY`.
- `ON DELETE` / `ON UPDATE` das FKs (`CASCADE`, `SET NULL`, `SET DEFAULT`,
  `RESTRICT`): aparecem num rótulo no meio da linha (`CASCADE` em vermelho);
  passar o mouse mostra o texto completo. `NO ACTION` é o padrão e não aparece.
- `ALTER TABLE [ONLY] ... ADD [CONSTRAINT] PRIMARY KEY / FOREIGN KEY` (formato
  do `pg_dump`) e `ALTER TABLE ... ADD [COLUMN]`.
- `CREATE [UNIQUE] INDEX ... ON tabela (colunas)` e `KEY`/`INDEX` dentro do
  `CREATE TABLE`: a primeira coluna do índice ganha o chip **IX**.
- `CREATE TYPE ... AS ENUM (...)`: passar o mouse no tipo mostra os valores.
- `CREATE [OR REPLACE | MATERIALIZED] VIEW ... AS SELECT ...`: aparece tracejada,
  com as colunas da lista do `SELECT`.
- Comentários: `--` e `/* */` logo acima da tabela/coluna ou no fim da linha,
  `COMMENT ON TABLE/COLUMN ... IS '...'` (PostgreSQL) e `COMMENT '...'` (MySQL).
- Nomes com schema (`auth.users`) e com aspas, crases ou colchetes.

O resto (funções, triggers, `INSERT`, `GRANT`...) é ignorado sem quebrar.
Referências para tabelas ou colunas que não existem, tabelas duplicadas e
`CREATE TABLE` que não deu para ler aparecem como **avisos** abaixo do editor;
clicar no aviso seleciona o trecho.

## Fluxogramas (Mermaid)

Uma aba cujo texto começa com `flowchart` ou `graph` (sem contar comentários
`%%` e o frontmatter `---`) vira fluxograma. O nome vem de `%% TITLE: Nome` na
primeira linha ou do `title:` do frontmatter. O layout é do
[dagre](https://github.com/dagrejs/dagre), na direção do `flowchart`
(`TD`/`TB`, `LR`, `BT`, `RL`).

- Formas: `[ ]`, `( )`, `([ ])`, `[[ ]]`, `[( )]`, `(( ))`, `((( )))`, `{ }`,
  `{{ }}`, `[/ /]`, `[\ \]`, `[/ \]`, `[\ /]`, `>]` e o novo
  `A@{ shape: ..., label: "..." }`. Rótulo entre aspas e `<br>` funcionam.
- Setas: `-->`, `---`, `-.->`, `-.-`, `==>`, `--o`, `--x`, `<-->`, `~~~`
  (invisível), com rótulo `-->|texto|` ou `-- texto -->`; cadeias
  `A --> B --> C` e `A & B --> C`.
- `subgraph id [Título] ... end`, inclusive aninhado (o `direction` de dentro é
  ignorado). Seta ligada a um subgraph inteiro vira aviso e não é desenhada.
- `classDef`, `class`, `style`, `linkStyle`, `click` e `:::classe` são
  ignorados sem aviso.

Diagramas de estados (`stateDiagram` / `stateDiagram-v2`) também funcionam e
são desenhados do mesmo jeito: `A --> B : texto`, `Id : descrição`,
`state "Descrição" as Id`, `[*]` (início e fim, um par por nível), estados
compostos `state X { ... }` (setas para `X` entram pelo início dele),
`<<choice>>` e `<<fork>>`/`<<join>>`. Notas, `--` (concorrência) e estilos são
ignorados. Um `graph` solto na linha antes do `stateDiagram` é aceito.

Arrastar um nó grava a posição dele, e as setas dele passam a ser curvas
simples. "Layout automático" (botão direito) volta tudo para o dagre. Ctrl+/
comenta com `%%`.

## Usando

- **Abas**: `+` cria um banco, o olho mostra/esconde no canvas, duplo clique
  renomeia, `×` fecha.
- **Exemplos**: abre numa aba nova um dos `.sql` (ou `.mmd`, Mermaid) de `src/examples/`. O
  "Tour do dmgo" (também o SQL de quem abre o app pela primeira vez) mostra
  tudo que o dmgo entende (schemas, ENUM, view, índices, 1:1, N:M,
  autorreferência, comentários...). Para adicionar um exemplo, solte o arquivo
  na pasta: o nome do arquivo vira o nome no menu e na aba, e `bun test`
  confere que ele é lido sem avisos.
- **Canvas**: arraste o fundo para mover, a roda do mouse para zoom, arraste
  tabelas, grupos de schema ou a moldura do banco.
- **Organizar** (botão direito): na caixa de um schema agrupado organiza só
  aquele schema; no banco, o banco inteiro; no fundo do canvas, todos os bancos
  visíveis. As tabelas ficam no mesmo canto em que estavam, nunca em cima de
  outra tabela (se não couberem ali, vão para o lugar livre mais próximo), e
  Ctrl+Z desfaz tudo de uma vez. Os contornos de schema não contam e podem se
  sobrepor. Num banco fixado, tudo fica dentro da moldura e, organizando o
  banco inteiro, as tabelas se espalham para ocupar a moldura toda. Modos:
  - *Por relações*: quem é referenciado à esquerda, quem referencia à direita;
    tabelas sem FK vão para uma grade embaixo.
  - *Por schema*: cada schema vira um bloco, e os blocos se arrumam pelas FKs
    entre schemas.
  - *Em grade*: ignora as FKs, na ordem do SQL ou de A a Z.

  O último modo usado no banco fica salvo, e as tabelas novas entram por ele.
- **Centralizar banco** (botão direito no banco): enquadra só aquele banco na
  tela, sem passar de 100% de zoom.
- **Fixar banco** (botão direito, com mais de um banco na tela): a moldura não
  muda de tamanho nem de lugar. Editar o SQL do banco o desfixa.
- **Só chaves**: a setinha no título de uma tabela (ou um duplo clique nela) esconde as colunas que não
  são PK, FK nem referenciadas por FK (fica uma linha "+N colunas" para abrir
  de novo). "Recolher tabelas", no botão direito do banco, faz isso em todas as tabelas dele.
  A exportação SVG/PNG sai sempre com todas as colunas.
- **Clique numa tabela** para abrir o `CREATE` dela no editor. Com o cursor
  dentro de um comando no editor, a tabela fica destacada no canvas.
- **Busca** (lupa no canto superior esquerdo): Enter vai para o próximo resultado,
  Shift+Enter para o anterior, Esc limpa (e, com o campo vazio, fecha).
- **Minimapa** (canto inferior esquerdo): clique ou arraste para ir até lá.
- **Exportar**: botões SVG e PNG na barra de zoom; exporta todos os bancos
  visíveis no tema atual.
- **Compartilhar**: copia um link com os bancos visíveis dentro da própria URL.
  Quem abrir o link recebe esses bancos como abas novas.

## Atalhos

| Atalho | Ação |
| --- | --- |
| Ctrl/Cmd+Z | Desfazer (digitação, arraste, fechar aba...) |
| Ctrl/Cmd+Shift+Z ou Ctrl+Y | Refazer |
| Tab no editor | Insere dois espaços |
| Duplo clique na aba | Renomear |
