import { useEffect, useMemo, useState } from 'react'
import Diagram from './Diagram.jsx'
import { parseSQL } from './parser.js'
import './App.css'

const SAMPLE = `-- Escreva seu DDL aqui. O diagrama atualiza enquanto você digita.

CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT now()
);

-- 1:N  um usuário escreve muitos posts.
-- A FK fica no lado "muitos" (posts.author_id).
CREATE TABLE posts (
  id SERIAL PRIMARY KEY,
  author_id INT NOT NULL REFERENCES users(id),
  title VARCHAR(200) NOT NULL,
  body TEXT,
  published_at TIMESTAMP
);

-- N:1  muitos comentários pertencem a um post.
-- É o mesmo tipo de relação, lida a partir do outro lado.
CREATE TABLE comments (
  id SERIAL PRIMARY KEY,
  post_id INT NOT NULL,
  body TEXT NOT NULL,
  FOREIGN KEY (post_id) REFERENCES posts(id)
);

-- N:M  um post tem muitas tags e uma tag está em muitos posts.
-- SQL não tem N:M direto: usa-se uma tabela de junção com duas FKs.
CREATE TABLE tags (
  id SERIAL PRIMARY KEY,
  name VARCHAR(50) NOT NULL UNIQUE
);

CREATE TABLE post_tags (
  post_id INT NOT NULL REFERENCES posts(id),
  tag_id INT NOT NULL REFERENCES tags(id),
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

  const schema = useMemo(() => parseSQL(sql), [sql])

  useEffect(() => save('sql', sql), [sql])
  useEffect(() => save('positions', positions), [positions])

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
        <button type="button" onClick={() => setPositions({})}>
          Organizar
        </button>
      </header>
      <main>
        <textarea
          className="editor"
          value={sql}
          onChange={(e) => setSql(e.target.value)}
          onKeyDown={onKeyDown}
          spellCheck={false}
          aria-label="Editor SQL"
        />
        <Diagram
          schema={schema}
          positions={positions}
          onMove={(k, pos) => setPositions((p) => ({ ...p, [k]: pos }))}
        />
      </main>
    </div>
  )
}
