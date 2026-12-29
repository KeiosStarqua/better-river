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
  return candidate
}

export const INVALID_INVITE_MESSAGE =
  "That doesn't look like a valid invite code or link."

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
