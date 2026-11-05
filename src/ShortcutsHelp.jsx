import { useEffect, useRef } from 'react'
import { SHORTCUTS } from './shortcuts.js'

// Painel com a lista de atalhos. Fecha com Esc, com "?" ou clicando fora.
export default function ShortcutsHelp({ onClose }) {
  const boxRef = useRef(null)

  useEffect(() => {
    boxRef.current?.focus()
    const onKey = (e) => {
      if (e.key !== 'Escape' && e.key !== '?') return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    // Na captura, antes do listener de atalhos do App (que reabriria com "?").
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return (
    <div className="shortcuts-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="shortcuts"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        tabIndex={-1}
        ref={boxRef}
      >
        <div className="shortcuts-head">
          <h2 id="shortcuts-title">Atalhos de teclado</h2>
          <button type="button" className="shortcuts-close" onClick={onClose} aria-label="Fechar">
            ×
          </button>
        </div>
        {SHORTCUTS.map((s) => (
          <section key={s.group}>
            <h3>{s.group}</h3>
            <dl>
              {s.items.map((it) => (
                <div key={it.label} className="shortcuts-row">
                  <dt>
                    {it.keys.map((k, i) => (
                      <span key={k}>
                        {i > 0 && '+'}
                        <kbd>{k}</kbd>
                      </span>
                    ))}
                  </dt>
                  <dd>{it.label}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <p className="shortcuts-note">No Mac, Ctrl também vale como ⌘. As teclas de uma letra só funcionam fora do editor e da busca.</p>
      </div>
    </div>
  )
}
