import { useEffect, useRef, useState } from 'react'

// Botão "Exemplos" do header: lista os .sql de src/examples/.
// onPick(example) abre o escolhido numa aba nova.
export default function ExamplesMenu({ examples, onPick }) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)

  // Fecha ao clicar fora ou com Esc.
  useEffect(() => {
    if (!open) return
    const onDown = (e) => !wrapRef.current?.contains(e.target) && setOpen(false)
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const pick = (example) => () => {
    setOpen(false)
    onPick(example)
  }

  return (
    <div className="share-menu" ref={wrapRef}>
      <button
        type="button"
        className="share-button"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Abrir um SQL de exemplo numa aba nova"
        disabled={examples.length === 0}
        onClick={() => setOpen((o) => !o)}
      >
        Exemplos
        <svg className="share-caret" viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">
          <path d="M2.5 4l2.5 2.5L7.5 4" />
        </svg>
      </button>
      {open && (
        <div className="context-menu share-dropdown" role="menu">
          {examples.map((ex) => (
            <button key={ex.name} type="button" role="menuitem" onClick={pick(ex)}>
              {ex.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
