import { b64uDecode, b64uEncode, decodeReference } from '@better-river/media'

export const ROOM_IMAGE_SCHEME = 'brm'

const TOKEN_RE = /^[A-Za-z0-9_-]+$/
const MARKER_RE = /!\[[^\]\n]*\]\(brm:[A-Za-z0-9_-]+\)/g

/**
 * Encode a FreeMedia private reference as a room message marker. The
 * descriptor carries the media key, so it must only travel inside the room
 * message (encrypted by River in private rooms), never in a public Freeimg link.
 */
export function encodeRoomImageMarker(reference: Record<string, unknown>): string {
  const desc = decodeReference(reference)
  if (desc.mode !== 'private') throw new Error('Room images must use private FreeMedia mode')
  const token = b64uEncode(new TextEncoder().encode(JSON.stringify(reference)))
  return `![image](${ROOM_IMAGE_SCHEME}:${token})`
}

export function decodeRoomImageToken(token: string): Record<string, unknown> {
  if (!TOKEN_RE.test(token)) throw new Error('Invalid room image token')
  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder().decode(b64uDecode(token)))
  } catch {
    throw new Error('Invalid room image token')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid room image token')
  }
  const desc = decodeReference(parsed)
  if (desc.mode !== 'private') throw new Error('Room images must use private FreeMedia mode')
  return parsed as Record<string, unknown>
}

export function parseRoomImageSource(
  src: string,
): { token: string; reference: Record<string, unknown> } | null {
  const prefix = `${ROOM_IMAGE_SCHEME}:`
  if (!src.startsWith(prefix)) return null
  const token = src.slice(prefix.length)
  try {
    return { token, reference: decodeRoomImageToken(token) }
  } catch {
    return null
  }
}

export function stripRoomImageMarkers(text: string): string {
  return text.replace(MARKER_RE, '[Image]')
}
