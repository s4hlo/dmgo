import { useEffect, useRef, useState } from 'react'

// Botão do header que junta tudo que leva o diagrama para fora do app:
// o link (SQL editável dos bancos visíveis) e as imagens (PNG/SVG, só o desenho).
//   onShare()          copia o link
//   onExport(format)   baixa 'png' ou 'svg'
// `label`: texto temporário no lugar de "Compartilhar" (ex.: "Link copiado").
export default function ShareMenu({ label, canShare, canExport, onShare, onExport }) {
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

  const pick = (fn) => () => {
    setOpen(false)
    fn()
  }

  return (
    <div className="share-menu" ref={wrapRef}>
      <button
        type="button"
        className="share-button"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={!canShare && !canExport}
        onClick={() => setOpen((o) => !o)}
      >
        {/* Seta saindo da caixa. */}
        <svg className="share-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M8 10V2M5 5l3-3 3 3M3 8v5.5h10V8" />
        </svg>
        {label ?? 'Compartilhar'}
        <svg className="share-caret" viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">
          <path d="M2.5 4l2.5 2.5L7.5 4" />
        </svg>
      </button>
      {open && (
        <div className="context-menu share-dropdown" role="menu">
          <button
            type="button"
            role="menuitem"
            disabled={!canShare}
            title="Copiar um link com o SQL dos bancos visíveis; quem abrir pode continuar editando"
            onClick={pick(onShare)}
          >
            {/* Elos de corrente. */}
            <svg className="context-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d="M6.5 9.5l3-3M7 4.5l1-1a2.8 2.8 0 0 1 4 4l-1 1M9 11.5l-1 1a2.8 2.8 0 0 1-4-4l1-1" />
            </svg>
            Copiar link editável
          </button>
          <div className="context-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            disabled={!canExport}
            title="Baixar o diagrama como imagem PNG"
            onClick={pick(() => onExport('png'))}
          >
            {/* Moldura com montanha e sol. */}
            <svg className="context-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
              <path d="M2.5 12l3.5-4 3 3 1.5-1.5 3 3" />
              <circle cx="10.5" cy="5.5" r="1" />
            </svg>
            Baixar PNG
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!canExport}
            title="Baixar o diagrama como SVG (vetor, não perde qualidade no zoom)"
            onClick={pick(() => onExport('svg'))}
          >
            {/* Curva de Bézier com as alças. */}
            <svg className="context-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d="M3 12.5C4 6 12 10 13 3.5M3 12.5L7 3M13 3.5L9 13" />
              <circle cx="7" cy="3" r="1" />
              <circle cx="9" cy="13" r="1" />
            </svg>
            Baixar SVG
          </button>
        </div>
      )}
    </div>
  )
}
