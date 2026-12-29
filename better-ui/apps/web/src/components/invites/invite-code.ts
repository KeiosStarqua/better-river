const CODE_PATTERN = /river-invite-[A-Za-z0-9_-]+/
const MIN_CODE_LENGTH = 20

export function extractInviteCode(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  const match = trimmed.match(CODE_PATTERN)
  const code = match ? match[0] : trimmed
  if (!code.startsWith('river-invite-')) return null
  if (code.length < MIN_CODE_LENGTH) return null
  return code
}

export const INVALID_INVITE_MESSAGE =
  "That doesn't look like a valid invite code or link."
