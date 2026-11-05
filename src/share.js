// Link compartilhável: bancos em JSON, comprimidos (deflate-raw) e em base64url,
// no hash da URL (#b=...). Nada sai do navegador.

import { MODES } from './layout.js'

const VERSION = 1

const pipe = async (bytes, stream) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer())

function toBase64Url(bytes) {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text) {
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

export async function encodeBanks(banks) {
  const payload = {
    v: VERSION,
    banks: banks.map(({ name, sql, visible, positions, groups, collapsed, layoutMode }) => ({
      name,
      sql,
      visible,
      positions,
      groups,
      collapsed,
      layoutMode,
    })),
  }
  const json = new TextEncoder().encode(JSON.stringify(payload))
  return toBase64Url(await pipe(json, new CompressionStream('deflate-raw')))
}

const isNum = (n) => typeof n === 'number' && Number.isFinite(n)

function validPositions(positions) {
  if (!positions || typeof positions !== 'object') return {}
  return Object.fromEntries(
    Object.entries(positions)
      .filter(([, p]) => isNum(p?.x) && isNum(p?.y))
      .map(([k, p]) => [k, { x: p.x, y: p.y }]),
  )
}

// Lança erro se o texto não for um link válido desta versão.
export async function decodeBanks(text) {
  const json = await pipe(fromBase64Url(text), new DecompressionStream('deflate-raw'))
  const payload = JSON.parse(new TextDecoder().decode(json))
  if (payload?.v !== VERSION || !Array.isArray(payload.banks)) throw new Error('Link de versão desconhecida')
  return payload.banks.map((b) => {
    if (typeof b?.sql !== 'string') throw new Error('Banco sem SQL')
    return {
      name: typeof b.name === 'string' && b.name ? b.name : 'Banco',
      sql: b.sql,
      visible: b.visible !== false,
      positions: validPositions(b.positions),
      groups: Array.isArray(b.groups) ? b.groups.filter((g) => typeof g === 'string') : [],
      collapsed: Array.isArray(b.collapsed) ? b.collapsed.filter((k) => typeof k === 'string') : [],
      ...(MODES.includes(b.layoutMode) ? { layoutMode: b.layoutMode } : {}),
    }
  })
}

export const shareUrl = (hash) => `${location.origin}${location.pathname}#b=${hash}`
