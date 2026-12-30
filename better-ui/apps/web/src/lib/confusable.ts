import type { Member } from './types'

const HOMOGLYPHS: Record<string, string> = {
  // Cyrillic
  А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T',
  У: 'Y', Х: 'X', І: 'I', Ј: 'J', Ѕ: 'S', Ԁ: 'D', Һ: 'H', ӏ: 'I', Ԛ: 'Q', Ԝ: 'W',
  а: 'a', в: 'b', е: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't',
  у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', ԁ: 'd', һ: 'h', ԛ: 'q', ԝ: 'w',
  // Greek
  Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O',
  Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X', α: 'a', β: 'b', ε: 'e', ι: 'i', κ: 'k', ν: 'v',
  ο: 'o', ρ: 'p', τ: 't', υ: 'u', χ: 'x',
  // Digit / punctuation lookalikes
  '0': 'o', '1': 'l', '5': 's', '|': 'l', '!': 'i',
}

export function visualAscii(value: string): string {
  let out = ''
  for (const ch of value.normalize('NFKD')) {
    if (/\p{M}/u.test(ch)) continue
    const code = ch.codePointAt(0) ?? 0
    if (
      /\p{Cc}|\p{Cf}|\p{Co}/u.test(ch) ||
      (code >= 0x1f000 && code <= 0x1faff) ||
      (code >= 0x2600 && code <= 0x27bf) ||
      (code >= 0x2190 && code <= 0x21ff) ||
      (code >= 0x2300 && code <= 0x23ff) ||
      (code >= 0x2b00 && code <= 0x2bff) ||
      (code >= 0xfe00 && code <= 0xfe0f) ||
      (code >= 0xe0100 && code <= 0xe01ef)
    ) {
      continue
    }
    out += HOMOGLYPHS[ch] ?? ch
  }
  return out
}

export function skeleton(name: string): string {
  return visualAscii(name)
    .toLowerCase()
    .replace(/rn/g, 'm')
    .replace(/\s+/g, '')
}

export const IMPERSONATION_WARNING_GLYPH = '⚠'

export interface ImpersonationWarning {
  tooltip: string
  label: string
  impersonatedName: string
  role: 'owner' | 'deputy'
  flaggedPrivilege: 'owner' | 'deputy' | null
}

export function impersonationTooltip(
  role: 'owner' | 'deputy',
  flaggedPrivilege: 'owner' | 'deputy' | null,
): string {
  if (flaggedPrivilege) {
    return "Name conflict: this member's name is visually the same as another member's who also has privileges in this room. Both are real; check the member ID shown on hover to tell them apart."
  }
  return role === 'owner'
    ? "Impersonation warning: this member is NOT the room owner, but their name closely resembles the owner's. The real owner has a crown icon in the member list and an OWNER tag on their messages."
    : 'Impersonation warning: this member is NOT a moderator, but their name closely resembles one. A real moderator has a shield icon next to their name and a DEPUTY tag on their messages.'
}

const PLACEHOLDER_NAMES = new Set(['Unknown', 'Unnamed', 'unknown'])

export function impersonationWarnings(
  members: Member[],
): Map<string, ImpersonationWarning> {
  const privileged = new Map<string, Member[]>()
  for (const member of members) {
    if (!member.isOwner && !member.isDeputy) continue
    const nameSkeleton = skeleton(member.displayName)
    if (!nameSkeleton) continue
    const list = privileged.get(nameSkeleton)
    if (list) list.push(member)
    else privileged.set(nameSkeleton, [member])
  }
  const warnings = new Map<string, ImpersonationWarning>()
  for (const member of members) {
    if (member.isSelf) continue
    if (!member.displayName || PLACEHOLDER_NAMES.has(member.displayName)) continue
    const target = skeleton(member.displayName)
    if (!target) continue
    const other = privileged.get(target)?.find((candidate) => candidate.id !== member.id)
    if (!other) continue
    const role: 'owner' | 'deputy' = other.isOwner ? 'owner' : 'deputy'
    const flaggedPrivilege = member.isOwner
      ? 'owner'
      : member.isDeputy
        ? 'deputy'
        : null
    const tooltip = impersonationTooltip(role, flaggedPrivilege)
    warnings.set(member.id, {
      tooltip,
      label: tooltip.split(':')[0] ?? 'Impersonation warning',
      impersonatedName: other.displayName,
      role,
      flaggedPrivilege,
    })
  }
  return warnings
}

export function warningForMember(
  member: Member,
  members: Member[],
): ImpersonationWarning | null {
  return impersonationWarnings(members).get(member.id) ?? null
}
