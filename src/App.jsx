import { useEffect, useMemo, useState } from 'react'
import Diagram from './Diagram.jsx'
import Editor from './Editor.jsx'
import { schemaColor, schemaOf } from './layout.js'
import { parseSQL } from './parser.js'
import './App.css'

const SAMPLE = `-- Escreva seu DDL aqui. O diagrama atualiza enquanto você digita.

-- Dois schemas: "auth" guarda os usuários e "blog" guarda o conteúdo.
CREATE SCHEMA auth;
CREATE SCHEMA blog;

CREATE TABLE auth.users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT now()
);

-- 1:N dentro do mesmo schema: um usuário tem muitas sessões.
CREATE TABLE auth.sessions (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES auth.users(id),
  expires_at TIMESTAMP NOT NULL
);

-- 1:N entre schemas: um usuário (auth) escreve muitos posts (blog).
-- A FK fica no lado "muitos" (blog.posts.author_id).
CREATE TABLE blog.posts (
  id SERIAL PRIMARY KEY,
  author_id INT NOT NULL REFERENCES auth.users(id),
  title VARCHAR(200) NOT NULL,
  body TEXT,
  published_at TIMESTAMP
);

-- N:1  muitos comentários pertencem a um post.
-- É o mesmo tipo de relação, lida a partir do outro lado.
CREATE TABLE blog.comments (
  id SERIAL PRIMARY KEY,
  post_id INT NOT NULL,
  body TEXT NOT NULL,
  FOREIGN KEY (post_id) REFERENCES blog.posts(id)
);

-- N:M  um post tem muitas tags e uma tag está em muitos posts.
-- SQL não tem N:M direto: usa-se uma tabela de junção com duas FKs.
CREATE TABLE blog.tags (
  id SERIAL PRIMARY KEY,
  name VARCHAR(50) NOT NULL UNIQUE
);

CREATE TABLE blog.post_tags (
  post_id INT NOT NULL REFERENCES blog.posts(id),
  tag_id INT NOT NULL REFERENCES blog.tags(id),
  PRIMARY KEY (post_id, tag_id)
);
`

function load(name, fallback) {
  try {
    const v = localStorage.getItem(`dmgo:${name}`)
    return v == null ? fallback : JSON.parse(v)
  } catch {
    return fallback
  }
}

function save(name, value) {
  try {
    localStorage.setItem(`dmgo:${name}`, JSON.stringify(value))
  } catch {
    // Armazenamento indisponível: segue sem persistir.
  }
}

export default function App() {
  const [sql, setSql] = useState(() => load('sql', SAMPLE))
  const [positions, setPositions] = useState(() => load('positions', {}))
  const [groupedList, setGroupedList] = useState(() => load('groups', []))
  const [schemaColors, setSchemaColors] = useState(() => load('schemaColors', false))

  const schema = useMemo(() => parseSQL(sql), [sql])
  const schemas = useMemo(
    () => [...new Set(schema.tables.map(schemaOf).filter((s) => s !== null))],
    [schema],
  )
  const grouped = useMemo(() => new Set(groupedList), [groupedList])

  useEffect(() => save('sql', sql), [sql])
  useEffect(() => save('positions', positions), [positions])
  useEffect(() => save('groups', groupedList), [groupedList])
  useEffect(() => save('schemaColors', schemaColors), [schemaColors])

  // Agrupar/desagrupar muda o layout, então as tabelas são reorganizadas.
  const toggleGroup = (s) => {
    setGroupedList((list) => (list.includes(s) ? list.filter((x) => x !== s) : [...list, s]))
    setPositions({})
  }

  const onKeyDown = (e) => {
    if (e.key !== 'Tab') return
    e.preventDefault()
    const el = e.target
    const { selectionStart: s, selectionEnd: end } = el
    setSql(sql.slice(0, s) + '  ' + sql.slice(end))
    requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2))
  }

  return (
    <div className="app">
      <header>
        <h1>dmgo</h1>
        <span className="stats">
          {schema.tables.length} tabela{schema.tables.length === 1 ? '' : 's'} ·{' '}
          {schema.refs.length} relaç{schema.refs.length === 1 ? 'ão' : 'ões'}
        </span>
        {schemas.length > 0 && (
          <button
            type="button"
            className="toggle"
            aria-pressed={schemaColors}
            title="Colorir as tabelas pelo schema"
            onClick={() => setSchemaColors((v) => !v)}
          >
            Cores por schema
          </button>
        )}
        {schemas.length > 0 && (
          <div className="groups" role="group" aria-label="Agrupar por schema">
            <span>Agrupar:</span>
            {schemas.map((s) => (
              <button
                key={s}
                type="button"
                className="chip"
                aria-pressed={grouped.has(s)}
                style={{ '--group': schemaColor(schemas, s) }}
                onClick={() => toggleGroup(s)}
              >
                {s}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={() => {
            setSql(SAMPLE)
            setPositions({})
          }}
        >
          Exemplo
        </button>
        <button type="button" onClick={() => setPositions({})}>
          Organizar
        </button>
      </header>
      <main>
        <Editor value={sql} onChange={(e) => setSql(e.target.value)} onKeyDown={onKeyDown} />
        <Diagram
          schema={schema}
          schemas={schemas}
          grouped={grouped}
          schemaColors={schemaColors}
          positions={positions}
          onMove={(updates) => setPositions((p) => ({ ...p, ...updates }))}
        />
      </main>
    </div>
  )
}
