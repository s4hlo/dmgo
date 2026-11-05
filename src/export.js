// Exportação do diagrama: SVG standalone (estilos computados inline) e PNG.

const MARGIN = 24
const PROPS = [
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-opacity',
  'opacity',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-anchor',
  'dominant-baseline',
  'text-decoration',
]
// Não vão para o arquivo: áreas invisíveis de hover e os balões de comentário
// (só servem para abrir o tooltip na tela). O botão de recolher tabela nem é
// desenhado no modo exportação do Diagram.
const SKIP = '.edge-hit, .note, .col-hl, title'
// Estados que só fazem sentido na tela (hover, cursor do editor, busca, aba ativa).
const SCREEN_ONLY = ['active', 'focused', 'found', 'selected', 'linked']

export function exportSvg(group, box, background) {
  const clone = group.cloneNode(true)
  clone.removeAttribute('transform')
  // Clone e original têm a mesma ordem de elementos: copia o estilo um a um.
  const src = [group, ...group.querySelectorAll('*')]
  const dst = [clone, ...clone.querySelectorAll('*')]
  const skip = []
  // Tira os estados de tela só enquanto lê os estilos e devolve em seguida.
  const removed = src.flatMap((el) => SCREEN_ONLY.filter((c) => el.classList.contains(c)).map((c) => [el, c]))
  for (const [el, c] of removed) el.classList.remove(c)
  try {
    src.forEach((el, i) => {
      if (el.matches(SKIP)) skip.push(dst[i])
      const cs = getComputedStyle(el)
      dst[i].setAttribute('style', PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(';'))
      dst[i].removeAttribute('class')
    })
  } finally {
    for (const [el, c] of removed) el.classList.add(c)
  }
  for (const el of skip) el.remove()

  const x = box.x - MARGIN
  const y = box.y - MARGIN
  const width = Math.ceil(box.width + MARGIN * 2)
  const height = Math.ceil(box.height + MARGIN * 2)
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}">` +
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${background}"/>` +
    new XMLSerializer().serializeToString(clone) +
    '</svg>'
  )
}

function download(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const downloadSvg = (text, name) => download(new Blob([text], { type: 'image/svg+xml' }), name)

export function downloadPng(text, width, height, name, scale = 2) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }))
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = width * scale
      canvas.height = height * scale
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      canvas.toBlob((blob) => {
        download(blob, name)
        resolve()
      }, 'image/png')
    }
    img.onerror = reject
    img.src = url
  })
}

// "dmgo-2026-11-04" na data local.
export function exportName() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `dmgo-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
