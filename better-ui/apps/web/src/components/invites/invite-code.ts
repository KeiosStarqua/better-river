const MIN_CODE_LENGTH = 20

function percentDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export function extractInviteCode(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  let candidate = trimmed
  try {
    const url = new URL(trimmed)
    const fromQuery = url.searchParams.get('invitation')
    if (fromQuery) {
      candidate = fromQuery
    } else if (url.hash.includes('?invitation=')) {
      const hashQuery = url.hash.slice(url.hash.indexOf('?') + 1)
      const match = hashQuery.match(/(?:^|&)invitation=([^&]+)/)
      if (match) candidate = percentDecode(match[1])
    }
  } catch {
    const match = trimmed.match(/[?&]invitation=([^&#]+)/)
    if (match) candidate = percentDecode(match[1])
  }
  if (candidate.startsWith('river-invite-')) {
    return candidate.length >= MIN_CODE_LENGTH ? candidate : null
  }
  if (candidate.length < MIN_CODE_LENGTH) return null
  if (!/^[1-9A-HJ-NP-Za-km-z]+$/.test(candidate)) return null
  const bytes = decodeBase58(candidate)?.length
  if (bytes === ROOM_KEY_BYTES || bytes === SHORT_ROOM_BYTES) return null
  return candidate
}

// Room owner key (32-byte Ed25519 public key, base58). Links from either
// River's or Better River's web contract carry it as `?room=<key>`; the key
// can also be pasted on its own.
const BASE58_ALPHABET =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const ROOM_KEY_BYTES = 32
const SHORT_ROOM_BYTES = 16

function decodeBase58(value: string): Uint8Array | null {
  let num = 0n
  for (const char of value) {
    const digit = BASE58_ALPHABET.indexOf(char)
    if (digit < 0) return null
    num = num * 58n + BigInt(digit)
  }
  const bytes: number[] = []
  while (num > 0n) {
    bytes.push(Number(num & 0xffn))
    num >>= 8n
  }
  bytes.reverse()
  let zeros = 0
  while (zeros < value.length && value[zeros] === '1') zeros += 1
  return Uint8Array.from([...new Array<number>(zeros).fill(0), ...bytes])
}

export function extractRoomKey(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  const match = trimmed.match(/[?&#]room=([^&#\s]+)/)
  const candidate = match ? percentDecode(match[1]) : trimmed
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,50}$/.test(candidate)) return null
  return decodeBase58(candidate)?.length === ROOM_KEY_BYTES ? candidate : null
}

// A room link or bare value that may be a full key or a short handle. The
// bridge resolves short handles through the generation-1 resolver contract.
export function extractRoomReference(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  const match = trimmed.match(/[?&#]room=([^&#\s]+)/)
  const candidate = match ? percentDecode(match[1]) : trimmed
  if (!/^[1-9A-HJ-NP-Za-km-z]+$/.test(candidate)) return null
  const length = decodeBase58(candidate)?.length
  return length === ROOM_KEY_BYTES || length === SHORT_ROOM_BYTES ? candidate : null
}

export const INVALID_INVITE_MESSAGE =
  "That doesn't look like a valid invite code, room link, or room ID."


export function invitationTextFromScan(raw: string): string {
  const trimmed = raw.trim()
  let candidate = trimmed
  try {
    const url = new URL(trimmed)
    const fromSearch = url.searchParams.get('invitation')
    if (fromSearch) candidate = fromSearch
    else if (url.hash.includes('?invitation=')) {
      const query = url.hash.slice(url.hash.indexOf('?') + 1).split('#')[0] ?? ''
      const match = query.match(/(?:^|&)invitation=([^&]+)/)
      if (match?.[1]) candidate = percentDecode(match[1])
    }
  } catch {
    const match = trimmed.match(/[?&]invitation=([^&#]+)/)
    if (match?.[1]) candidate = percentDecode(match[1])
  }
  return candidate.trim()
}
