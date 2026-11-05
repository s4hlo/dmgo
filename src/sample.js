// SQL do botão "Exemplo": um pouco de tudo que o dmgo entende.
export const SAMPLE = `-- Exemplo do dmgo: um pouco de tudo que o diagrama entende.
-- Edite à vontade; o diagrama atualiza enquanto você digita.
-- Dicas: clique numa tabela para ir ao SQL dela, Ctrl+Z desfaz,
-- "Agrupar" (no topo) junta as tabelas de cada schema numa caixa e a
-- setinha no título de uma tabela (ou duplo clique nela, ou "Só chaves")
-- esconde o que não é PK/FK.

CREATE SCHEMA auth;
CREATE SCHEMA loja;

-- ENUM: passe o mouse no tipo da coluna para ver os valores.
CREATE TYPE loja.status_pedido AS ENUM ('aberto', 'pago', 'enviado', 'cancelado');

-- Pessoas que acessam o sistema.
CREATE TABLE auth.usuarios (
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE, -- usado no login
  nome VARCHAR(120) NOT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT now()
);

-- 1:1  a FK é a própria PK, então cada usuário tem no máximo um perfil.
CREATE TABLE auth.perfis (
  usuario_id INT PRIMARY KEY REFERENCES auth.usuarios(id) ON DELETE CASCADE,
  bio TEXT,
  avatar_url TEXT
);

-- Autorreferência: uma categoria pode ter uma categoria pai.
CREATE TABLE loja.categorias (
  id SERIAL PRIMARY KEY,
  nome VARCHAR(80) NOT NULL,
  pai_id INT REFERENCES loja.categorias(id) ON DELETE SET NULL -- NULL = categoria raiz (bolinha = opcional)
);

CREATE TABLE loja.produtos (
  id SERIAL PRIMARY KEY,
  categoria_id INT NOT NULL REFERENCES loja.categorias(id),
  sku VARCHAR(32) NOT NULL UNIQUE,
  nome VARCHAR(200) NOT NULL,
  preco NUMERIC(10, 2) NOT NULL DEFAULT 0,
  ativo BOOLEAN NOT NULL DEFAULT true
);

-- N:1 entre schemas: todo pedido (loja) tem um cliente (auth).
CREATE TABLE loja.pedidos (
  id SERIAL PRIMARY KEY,
  cliente_id INT NOT NULL REFERENCES auth.usuarios(id),
  status loja.status_pedido NOT NULL DEFAULT 'aberto',
  criado_em TIMESTAMP NOT NULL DEFAULT now()
);

-- N:M  pedidos e produtos via tabela de junção com PK composta.
CREATE TABLE loja.itens_pedido (
  pedido_id INT NOT NULL,
  produto_id INT NOT NULL,
  quantidade INT NOT NULL DEFAULT 1,
  preco_unitario NUMERIC(10, 2) NOT NULL,
  PRIMARY KEY (pedido_id, produto_id),
  -- ON DELETE / ON UPDATE aparecem no meio da linha; CASCADE fica em vermelho.
  FOREIGN KEY (pedido_id) REFERENCES loja.pedidos(id) ON DELETE CASCADE
);

-- FK adicionada depois, no estilo do pg_dump.
ALTER TABLE ONLY loja.itens_pedido
  ADD CONSTRAINT itens_produto_fk FOREIGN KEY (produto_id) REFERENCES loja.produtos(id);

-- Coluna adicionada depois.
ALTER TABLE loja.pedidos ADD COLUMN cupom VARCHAR(20);

-- Índices viram o chip IX na primeira coluna.
CREATE INDEX pedidos_cliente_ix ON loja.pedidos (cliente_id, criado_em);
CREATE INDEX produtos_nome_ix ON loja.produtos (nome);

-- Comentários também podem vir de COMMENT ON (balão ao lado do nome).
COMMENT ON TABLE loja.pedidos IS 'Uma linha por compra finalizada no site.';
COMMENT ON COLUMN loja.produtos.sku IS 'Código interno do estoque.';

-- Views aparecem tracejadas, com as colunas do SELECT.
CREATE VIEW loja.resumo_pedidos AS
SELECT p.id, u.nome AS cliente, p.status, sum(i.quantidade * i.preco_unitario) AS total
FROM loja.pedidos p
JOIN auth.usuarios u ON u.id = p.cliente_id
JOIN loja.itens_pedido i ON i.pedido_id = p.id
GROUP BY p.id, u.nome, p.status;

-- Tire o "-- " da linha abaixo para ver um aviso (a tabela loja.cupons não existe):
-- ALTER TABLE loja.pedidos ADD COLUMN cupom_id INT REFERENCES loja.cupons(id);
`
