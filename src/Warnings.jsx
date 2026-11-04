import { lineOf } from './parser.js'

// Avisos do parser da aba ativa; clicar num aviso seleciona o trecho no editor.
export default function Warnings({ sql, warnings, onReveal }) {
  if (warnings.length === 0) return null
  return (
    <details className="warnings" open>
      <summary>
        {warnings.length} aviso{warnings.length === 1 ? '' : 's'}
      </summary>
      <ul>
        {warnings.map((w, i) => (
          <li key={i}>
            <button type="button" onClick={() => onReveal(w.start, w.end)}>
              <span className="warn-line">Linha {lineOf(sql, w.start)}:</span> {w.message}
            </button>
          </li>
        ))}
      </ul>
    </details>
  )
}
