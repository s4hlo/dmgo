import { describe, expect, test } from 'bun:test'
import { lineOf, parseSQL } from './parser.js'

const table = (schema, name) => schema.tables.find((t) => t.name === name)
const col = (schema, tableName, name) => table(schema, tableName).columns.find((c) => c.name === name)

describe('comportamento atual', () => {
  test('tabela com PK, NOT NULL e UNIQUE', () => {
    const s = parseSQL('CREATE TABLE u (id SERIAL PRIMARY KEY, email VARCHAR(255) NOT NULL UNIQUE)')
    expect(s.tables[0].columns).toMatchObject([
      { name: 'id', type: 'SERIAL', pk: true, notNull: false, unique: false },
      { name: 'email', type: 'VARCHAR(255)', pk: false, notNull: true, unique: true },
    ])
  })

  test('FK inline e FOREIGN KEY de tabela', () => {
    const s = parseSQL(`
      CREATE TABLE a (id INT PRIMARY KEY);
      CREATE TABLE b (a_id INT REFERENCES a(id));
      CREATE TABLE c (a_id INT, FOREIGN KEY (a_id) REFERENCES a(id));
    `)
    expect(s.refs).toEqual([
      { from: { table: 'b', column: 'a_id' }, to: { table: 'a', column: 'id' } },
      { from: { table: 'c', column: 'a_id' }, to: { table: 'a', column: 'id' } },
    ])
    expect(col(s, 'b', 'a_id').fk).toBe(true)
  })

  test('ALTER TABLE ONLY ... ADD CONSTRAINT ... FOREIGN KEY', () => {
    const s = parseSQL(`
      CREATE TABLE public.a (id integer NOT NULL);
      CREATE TABLE public.b (a_id integer);
      ALTER TABLE ONLY public.a ADD CONSTRAINT a_pkey PRIMARY KEY (id);
      ALTER TABLE ONLY public.b ADD CONSTRAINT b_a_fk FOREIGN KEY (a_id) REFERENCES public.a(id);
    `)
    expect(s.refs).toEqual([
      { from: { table: 'public.b', column: 'a_id' }, to: { table: 'public.a', column: 'id' } },
    ])
    expect(col(s, 'public.a', 'id').pk).toBe(true)
  })

  test('PK composta', () => {
    const s = parseSQL('CREATE TABLE pt (post_id INT, tag_id INT, PRIMARY KEY (post_id, tag_id))')
    expect(s.tables[0].columns.map((c) => c.pk)).toEqual([true, true])
  })

  test('nomes com aspas, crases e colchetes', () => {
    const s = parseSQL(`
      CREATE TABLE "Auth"."Users" (id INT);
      CREATE TABLE \`x\` (id INT);
      CREATE TABLE [y] (id INT);
    `)
    expect(s.tables.map((t) => t.name)).toEqual(['Auth.Users', 'x', 'y'])
  })

  test('referência sem schema acha tabela com schema', () => {
    const s = parseSQL(`
      CREATE TABLE public.users (id INT PRIMARY KEY);
      CREATE TABLE posts (user_id INT REFERENCES users(id));
    `)
    expect(s.refs).toEqual([
      { from: { table: 'posts', column: 'user_id' }, to: { table: 'public.users', column: 'id' } },
    ])
  })

  test('comentários -- acima e no fim da linha', () => {
    const s = parseSQL(`-- Pessoas
CREATE TABLE u (
  -- chave
  id INT,
  name TEXT -- nome completo
);`)
    expect(s.tables[0].comment).toBe('Pessoas')
    expect(col(s, 'u', 'id').comment).toBe('chave')
    expect(col(s, 'u', 'name').comment).toBe('nome completo')
  })

  test('ignora o que não entende', () => {
    const s = parseSQL('CREATE FUNCTION f() RETURNS int AS $$ SELECT 1 $$ LANGUAGE sql; CREATE TABLE t (id INT);')
    expect(s.tables.map((t) => t.name)).toEqual(['t'])
  })
})

describe('DEFAULT, COMMENT e ADD COLUMN', () => {
  test('DEFAULT simples, com string e com parênteses', () => {
    const s = parseSQL(`CREATE TABLE t (
      a TIMESTAMP DEFAULT now(),
      b TEXT DEFAULT 'a b' NOT NULL,
      c INT DEFAULT (1 + 2),
      d INT
    )`)
    expect(col(s, 't', 'a').default).toBe('now()')
    expect(col(s, 't', 'b')).toMatchObject({ default: "'a b'", notNull: true, type: 'TEXT' })
    expect(col(s, 't', 'c').default).toBe('(1 + 2)')
    expect(col(s, 't', 'd').default).toBeNull()
  })

  test('COMMENT ON TABLE/COLUMN tem prioridade e desfaz aspas duplicadas', () => {
    const s = parseSQL(`
      -- antigo
      CREATE TABLE auth.users (email TEXT);
      COMMENT ON TABLE auth.users IS 'Pessoas';
      COMMENT ON COLUMN auth.users.email IS 'it''s';
    `)
    expect(table(s, 'auth.users').comment).toBe('Pessoas')
    expect(col(s, 'auth.users', 'email').comment).toBe("it's")
  })

  test('COMMENT inline do MySQL', () => {
    const s = parseSQL("CREATE TABLE t (email TEXT COMMENT 'Contato')")
    expect(col(s, 't', 'email')).toMatchObject({ comment: 'Contato', type: 'TEXT' })
  })

  test('ALTER TABLE ADD [COLUMN]', () => {
    const s = parseSQL(`
      CREATE TABLE a (id INT PRIMARY KEY);
      CREATE TABLE t (id INT);
      ALTER TABLE t ADD COLUMN x INT NOT NULL REFERENCES a(id);
      ALTER TABLE t ADD y TEXT;
    `)
    expect(table(s, 't').columns.map((c) => c.name)).toEqual(['id', 'x', 'y'])
    expect(col(s, 't', 'x').notNull).toBe(true)
    expect(s.refs).toEqual([{ from: { table: 't', column: 'x' }, to: { table: 'a', column: 'id' } }])
  })
})

describe('INDEX e ENUM', () => {
  test('CREATE INDEX marca só a primeira coluna', () => {
    const s = parseSQL(`
      CREATE TABLE blog.posts (author_id INT, title TEXT);
      CREATE INDEX ix ON blog.posts (author_id, title);
    `)
    expect(col(s, 'blog.posts', 'author_id').indexed).toBe(true)
    expect(col(s, 'blog.posts', 'title').indexed).toBe(false)
  })

  test('CREATE UNIQUE INDEX sem nome marca indexed e unique', () => {
    const s = parseSQL('CREATE TABLE t (email TEXT); CREATE UNIQUE INDEX ON t (email);')
    expect(col(s, 't', 'email')).toMatchObject({ indexed: true, unique: true })
  })

  test('KEY dentro do CREATE TABLE', () => {
    const s = parseSQL('CREATE TABLE t (a INT, b INT, KEY idx_a (a))')
    expect(col(s, 't', 'a').indexed).toBe(true)
    expect(col(s, 't', 'b').indexed).toBe(false)
  })

  test('CREATE TYPE ... AS ENUM liga os valores às colunas', () => {
    const s = parseSQL(`
      CREATE TYPE public.mood AS ENUM ('ok', 'sad');
      CREATE TABLE t (m mood, n public.MOOD, o TEXT);
    `)
    expect(col(s, 't', 'm').enumValues).toEqual(['ok', 'sad'])
    expect(col(s, 't', 'n').enumValues).toEqual(['ok', 'sad'])
    expect(col(s, 't', 'o').enumValues).toBeNull()
    expect(s.enums).toEqual([{ name: 'public.mood', values: ['ok', 'sad'] }])
  })
})

describe('VIEW', () => {
  test('colunas vêm da lista do SELECT', () => {
    const s = parseSQL('CREATE VIEW v AS SELECT u.id, u.name AS nome, count(*) AS total FROM u')
    expect(table(s, 'v').view).toBe(true)
    expect(table(s, 'v').columns.map((c) => c.name)).toEqual(['id', 'nome', 'total'])
    expect(col(s, 'v', 'id')).toMatchObject({ type: '', pk: false, notNull: false, default: null, indexed: false, enumValues: null })
  })

  test('OR REPLACE com schema e SELECT *', () => {
    const s = parseSQL('CREATE OR REPLACE VIEW s.v AS SELECT * FROM t')
    expect(table(s, 's.v').columns.map((c) => c.name)).toEqual(['*'])
  })

  test('MATERIALIZED VIEW', () => {
    const s = parseSQL('CREATE MATERIALIZED VIEW m AS SELECT DISTINCT a FROM t')
    expect(table(s, 'm')).toMatchObject({ view: true })
    expect(table(s, 'm').columns.map((c) => c.name)).toEqual(['a'])
  })

  test('view não vira alvo de FK', () => {
    const s = parseSQL('CREATE VIEW v AS SELECT 1 AS id; CREATE TABLE t (v_id INT REFERENCES v(id));')
    expect(s.refs).toEqual([])
  })
})

describe('posições e avisos', () => {
  test('start/end do comando no texto original, com comentário e CRLF antes', () => {
    const sql = '-- x\r\n\r\nCREATE TABLE t (id INT);'
    const t = parseSQL(sql).tables[0]
    expect(sql.slice(t.start, t.start + 6)).toBe('CREATE')
    expect(sql.slice(t.end - 1, t.end)).toBe(')')
  })

  test('FK para tabela inexistente', () => {
    const sql = 'CREATE TABLE b (a_id INT REFERENCES nada(id));'
    const s = parseSQL(sql)
    expect(s.warnings.map((w) => w.message)).toEqual(['Tabela "nada" não encontrada'])
    expect(s.warnings[0].start).toBe(0)
    expect(s.warnings[0].end).toBe(sql.length - 1)
  })

  test('FK para coluna inexistente', () => {
    const s = parseSQL('CREATE TABLE a (id INT); CREATE TABLE b (a_id INT REFERENCES a(xx));')
    expect(s.warnings.map((w) => w.message)).toEqual(['Coluna "a.xx" não encontrada'])
  })

  test('FK declarada antes da tabela referenciada não gera aviso', () => {
    const s = parseSQL('CREATE TABLE b (a_id INT REFERENCES a(id)); CREATE TABLE a (id INT PRIMARY KEY);')
    expect(s.warnings).toEqual([])
    expect(s.refs.length).toBe(1)
  })

  test('FK para view gera aviso', () => {
    const s = parseSQL('CREATE VIEW v AS SELECT 1 AS id; CREATE TABLE t (v_id INT REFERENCES v(id));')
    expect(s.warnings.map((w) => w.message)).toEqual(['Tabela "v" não encontrada'])
  })

  test('ADD COLUMN antes do CREATE TABLE', () => {
    const s = parseSQL('ALTER TABLE z ADD COLUMN c INT; CREATE TABLE z (id INT);')
    expect(s.warnings.map((w) => w.message)).toEqual(['Tabela "z" não encontrada'])
  })

  test('COMMENT ON e CREATE INDEX em tabela ou coluna inexistente', () => {
    const s = parseSQL(`
      CREATE TABLE t (id INT);
      COMMENT ON TABLE nada IS 'x';
      COMMENT ON COLUMN t.zz IS 'x';
      CREATE INDEX ON t (yy);
    `)
    expect(s.warnings.map((w) => w.message)).toEqual([
      'Tabela "nada" não encontrada',
      'Coluna "t.zz" não encontrada',
      'Coluna "t.yy" não encontrada',
    ])
  })

  test('tabela duplicada mantém a última', () => {
    const s = parseSQL('CREATE TABLE t (a INT); CREATE TABLE t (b INT);')
    expect(s.warnings.map((w) => w.message)).toEqual(['Tabela "t" definida mais de uma vez'])
    expect(s.tables[0].columns.map((c) => c.name)).toEqual(['b'])
  })

  test('CREATE TABLE que não casa', () => {
    const s = parseSQL('CREATE TABLE (id INT);')
    expect(s.warnings.map((w) => w.message)).toEqual(['Não entendi este CREATE TABLE'])
  })

  test('lineOf é base 1', () => {
    expect(lineOf('a\nb\nc', 4)).toBe(3)
    expect(lineOf('a\nb', 0)).toBe(1)
  })
})

describe('correções da revisão final', () => {
  test('ALTER TABLE de sequência (pg_dump OWNER TO) não gera aviso', () => {
    const s = parseSQL('CREATE TABLE public.users (id integer); ALTER TABLE public.users_id_seq OWNER TO postgres;')
    expect(s.warnings).toEqual([])
  })

  test('índices com expressão, opclass, COLLATE e NULLS não geram aviso falso', () => {
    const s = parseSQL(`
      CREATE TABLE public.users (email text, nome text, criado timestamp);
      CREATE INDEX a ON public.users USING btree (lower((email)::text));
      CREATE INDEX b ON public.users USING btree (nome varchar_pattern_ops);
      CREATE INDEX c ON public.users (nome COLLATE "C");
      CREATE INDEX d ON public.users (criado NULLS FIRST);
    `)
    expect(s.warnings).toEqual([])
    expect(col(s, 'public.users', 'nome').indexed).toBe(true)
    expect(col(s, 'public.users', 'criado').indexed).toBe(true)
    expect(col(s, 'public.users', 'email').indexed).toBe(false)
  })

  test('GENERATED BY DEFAULT AS IDENTITY não é DEFAULT', () => {
    const s = parseSQL('CREATE TABLE t (id integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY)')
    expect(col(s, 't', 'id')).toMatchObject({ default: null, pk: true, type: 'integer' })
  })

  test('palavra DEFAULT dentro de string não conta', () => {
    const s = parseSQL("CREATE TABLE t (x INT COMMENT 'the default value')")
    expect(col(s, 't', 'x')).toMatchObject({ default: null, comment: 'the default value' })
  })

  test('ALTER ADD CONSTRAINT DEFAULT (SQL Server) e ADD PARTITION não viram coluna', () => {
    const s = parseSQL(`
      CREATE TABLE [dbo].[T] ([x] INT);
      ALTER TABLE [dbo].[T] ADD CONSTRAINT [DF_T_x] DEFAULT ((0)) FOR [x];
      ALTER TABLE [dbo].[T] ADD PARTITION (PARTITION p1 VALUES LESS THAN (10));
    `)
    expect(table(s, 'dbo.T').columns.map((c) => c.name)).toEqual(['x'])
  })
})

describe('ON DELETE e ON UPDATE', () => {
  const ref = (s, table) => s.refs.find((r) => r.from.table === table)

  test('inline, FOREIGN KEY de tabela e ALTER TABLE', () => {
    const s = parseSQL(`
      CREATE TABLE a (id INT PRIMARY KEY);
      CREATE TABLE b (a_id INT REFERENCES a(id) ON DELETE CASCADE);
      CREATE TABLE c (a_id INT, FOREIGN KEY (a_id) REFERENCES a(id) ON UPDATE CASCADE ON DELETE SET NULL);
      CREATE TABLE d (a_id INT NOT NULL);
      ALTER TABLE ONLY d ADD CONSTRAINT d_fk FOREIGN KEY (a_id) REFERENCES a(id) ON DELETE RESTRICT;
    `)
    expect(ref(s, 'b')).toMatchObject({ onDelete: 'CASCADE' })
    expect(ref(s, 'b').onUpdate).toBeUndefined()
    expect(ref(s, 'c')).toMatchObject({ onDelete: 'SET NULL', onUpdate: 'CASCADE' })
    expect(ref(s, 'd')).toMatchObject({ onDelete: 'RESTRICT' })
  })

  test('minúsculas, quebra de linha e SET DEFAULT', () => {
    const s = parseSQL(`
      CREATE TABLE a (id INT PRIMARY KEY);
      CREATE TABLE b (a_id INT references a(id) on delete
        set   default);
    `)
    expect(ref(s, 'b').onDelete).toBe('SET DEFAULT')
  })

  test('NO ACTION é o padrão e não aparece', () => {
    const s = parseSQL(`
      CREATE TABLE a (id INT PRIMARY KEY);
      CREATE TABLE b (a_id INT REFERENCES a(id) ON DELETE NO ACTION);
    `)
    expect(ref(s, 'b').onDelete).toBeUndefined()
  })

  test('FK composta: todas as colunas levam a ação', () => {
    const s = parseSQL(`
      CREATE TABLE a (x INT, y INT, PRIMARY KEY (x, y));
      CREATE TABLE b (x INT, y INT, FOREIGN KEY (x, y) REFERENCES a(x, y) ON DELETE CASCADE);
    `)
    expect(s.refs.map((r) => r.onDelete)).toEqual(['CASCADE', 'CASCADE'])
  })

  test('não confunde com o DEFAULT da coluna', () => {
    const s = parseSQL(`
      CREATE TABLE a (id INT PRIMARY KEY);
      CREATE TABLE b (a_id INT DEFAULT 1 REFERENCES a(id) ON DELETE SET DEFAULT);
    `)
    expect(col(s, 'b', 'a_id').default).toBe('1')
    expect(ref(s, 'b').onDelete).toBe('SET DEFAULT')
  })
})
