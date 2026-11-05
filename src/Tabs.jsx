import { useState } from 'react'
import { sqlTitle } from './banks.js'

function EyeIcon({ open }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" />
      <circle cx="8" cy="8" r="2" />
      {!open && <path d="M2 14 14 2" />}
    </svg>
  )
}

// Nome da aba; duplo clique vira um input. Enter/blur confirma, Esc cancela.
// Com "-- TITLE: ..." na primeira linha do SQL, o nome vem de lá e não edita.
function TabName({ name, title, onRename }) {
  const [editing, setEditing] = useState(null)

  if (title) {
    return (
      <span className="tab-name" title="Nome definido pelo -- TITLE na primeira linha do SQL">
        {title}
      </span>
    )
  }

  if (editing === null) {
    return (
      <span className="tab-name" onDoubleClick={() => setEditing(name)} title="Duplo clique para renomear">
        {name}
      </span>
    )
  }

  const commit = () => {
    const v = editing.trim()
    if (v && v !== name) onRename(v)
    setEditing(null)
  }
  return (
    <input
      className="tab-input"
      value={editing}
      size={Math.max(4, editing.length)}
      autoFocus
      onFocus={(e) => e.target.select()}
      onChange={(e) => setEditing(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        else if (e.key === 'Escape') setEditing(null)
      }}
      aria-label="Nome do banco"
    />
  )
}

// Uma aba por banco: nome, olho (mostrar no canvas) e fechar; "+" cria outro.
export default function Tabs({ banks, activeId, onSelect, onToggle, onRename, onClose, onAdd, warningCounts = {} }) {
  return (
    <div className="tabs" role="tablist" aria-label="Bancos">
      {banks.map((b) => (
        <div
          key={b.id}
          className="tab"
          role="tab"
          aria-selected={b.id === activeId}
          onClick={() => onSelect(b.id)}
        >
          <button
            type="button"
            className="tab-btn"
            aria-pressed={b.visible}
            title={b.visible ? 'Esconder do canvas' : 'Mostrar no canvas'}
            onClick={(e) => {
              e.stopPropagation()
              onToggle(b.id)
            }}
          >
            <EyeIcon open={b.visible} />
          </button>
          <TabName name={b.name} title={sqlTitle(b.sql)} onRename={(name) => onRename(b.id, name)} />
          {warningCounts[b.id] > 0 && (
            <span className="tab-warn" title={`${warningCounts[b.id]} aviso${warningCounts[b.id] === 1 ? '' : 's'}`}>
              {warningCounts[b.id]}
            </span>
          )}
          <button
            type="button"
            className="tab-btn"
            title="Fechar banco"
            onClick={(e) => {
              e.stopPropagation()
              onClose(b.id)
            }}
          >
            ×
          </button>
        </div>
      ))}
      <button type="button" className="tab-add" title="Novo banco" onClick={onAdd}>
        +
      </button>
    </div>
  )
}
