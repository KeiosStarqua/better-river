import type { Member } from './types'

export const NAME_TAG_SEPARATOR = ' · '
export const NAME_TAKEN_REFUSAL =
  'Someone in this room already uses this name, or one that looks the same. Choose a different name.'
export const NAME_TAKEN_ON_JOIN =
  'Someone in this room already uses your name; others will see a short ID next to it. You can change your name in your member info.'
export const NAME_TAG_TOOLTIP =
  "Start of this member's ID. Shown because another member's name looks the same."
export const LOOKS_TAGGED_TOOLTIP =
  "Start of this member's ID. Shown because this name ends in something that looks like an ID."

export interface NameFolds {
  looks: [string | null, string | null]
  moderator: string | null
}

const ACCENTS: Record<string, string> = {
  à: 'a', á: 'a', â: 'a', ã: 'a', ä: 'a', å: 'a', ā: 'a', ă: 'a', ą: 'a',
  À: 'A', Á: 'A', Â: 'A', Ã: 'A', Ä: 'A', Å: 'A', Ā: 'A', Ă: 'A', Ą: 'A',
  ç: 'c', ć: 'c', ĉ: 'c', ċ: 'c', č: 'c', Ç: 'C', Ć: 'C', Ĉ: 'C', Ċ: 'C', Č: 'C',
  è: 'e', é: 'e', ê: 'e', ë: 'e', ē: 'e', ĕ: 'e', ė: 'e', ę: 'e', ě: 'e',
  È: 'E', É: 'E', Ê: 'E', Ë: 'E', Ē: 'E', Ĕ: 'E', Ė: 'E', Ę: 'E', Ě: 'E',
  ì: 'i', í: 'i', î: 'i', ï: 'i', ĩ: 'i', ī: 'i', ĭ: 'i', į: 'i', ı: 'i',
  Ì: 'I', Í: 'I', Î: 'I', Ï: 'I', Ĩ: 'I', Ī: 'I', Ĭ: 'I', Į: 'I',
  ñ: 'n', ń: 'n', ņ: 'n', ň: 'n', Ñ: 'N', Ń: 'N', Ņ: 'N', Ň: 'N',
  ò: 'o', ó: 'o', ô: 'o', õ: 'o', ö: 'o', ø: 'o', ō: 'o', ŏ: 'o', ő: 'o',
  Ò: 'O', Ó: 'O', Ô: 'O', Õ: 'O', Ö: 'O', Ø: 'O', Ō: 'O', Ŏ: 'O', Ő: 'O',
  ù: 'u', ú: 'u', û: 'u', ü: 'u', ũ: 'u', ū: 'u', ŭ: 'u', ů: 'u', ű: 'u', ų: 'u',
  Ù: 'U', Ú: 'U', Û: 'U', Ü: 'U', Ũ: 'U', Ū: 'U', Ŭ: 'U', Ů: 'U', Ű: 'U', Ų: 'U',
  ý: 'y', ÿ: 'y', ŷ: 'y', Ý: 'Y', Ÿ: 'Y', Ŷ: 'Y',
  ß: 's', æ: 'a', Æ: 'A', œ: 'o', Œ: 'O',
}

const HOMOGLYPHS: Record<string, string> = {
  А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T',
  У: 'Y', Х: 'X', Ѕ: 'S', І: 'I', Ј: 'J', Ү: 'Y', Һ: 'H',
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', ѕ: 's', і: 'i',
  ј: 'j', һ: 'h', ӏ: 'l', ԁ: 'd', ѵ: 'v',
  Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N',
  Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X',
  ο: 'o', ρ: 'p', ν: 'v',
}

function isHiddenChar(code: number, ch: string): boolean {
  if (
    /\p{Cc}|\p{Cf}|\p{Co}|\p{Cs}/u.test(ch) ||
    code === 0x00a9 ||
    code === 0x00ae ||
    (code >= 0x1f000 && code <= 0x1faff) ||
    (code >= 0x2600 && code <= 0x27bf) ||
    (code >= 0x2190 && code <= 0x21ff) ||
    (code >= 0x2300 && code <= 0x23ff) ||
    (code >= 0x2b00 && code <= 0x2bff) ||
    (code >= 0xfe00 && code <= 0xfe0f) ||
    (code >= 0xe0100 && code <= 0xe01ef) ||
    code === 0x200b ||
    code === 0x200e ||
    code === 0x200f ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x206f) ||
    (code >= 0x2460 && code <= 0x24ff) ||
    code === 0x3164 ||
    code === 0x2800
  ) {
    return true
  }
  return false
}

function isCombining(ch: string): boolean {
  return /\p{M}/u.test(ch)
}

function foldHomoglyph(ch: string): string {
  return HOMOGLYPHS[ch] ?? ch
}

function presentationForm(code: number): string | null {
  if (code >= 0xff01 && code <= 0xff5e) {
    return String.fromCodePoint(code - 0xfee0)
  }
  return null
}

function skeleton(name: string, visual: boolean): string {
  let out = ''
  for (const ch of name) {
    const code = ch.codePointAt(0) ?? 0
    if (ch === '\u200c' || ch === '\u200d') continue
    if (isHiddenChar(code, ch)) {
      if (/\s/.test(ch)) out += ' '
      continue
    }
    if (/\p{Cf}/u.test(ch) && ch !== '\u200c' && ch !== '\u200d') continue
    const presentation = presentationForm(code)
    if (presentation) {
      out += presentation
      continue
    }
    if (isCombining(ch)) continue
    out += ACCENTS[ch] ?? ch
  }
  out = [...out].map(foldHomoglyph).join('')
  if (visual) {
    out = [...out]
      .map((c) => (c === 'l' || c === 'I' || c === '1' || c === '|' || c === '!' ? '1' : c))
      .join('')
      .toLowerCase()
  } else {
    out = [...out.toLowerCase()]
      .map((c) => (c === 'l' || c === 'I' || c === '1' || c === '|' || c === '!' ? '1' : c))
      .join('')
  }
  out = [...out]
    .map((c) => {
      const folded = foldHomoglyph(c)
      if (folded === c) return c
      return folded === 'l' || folded === 'I' || folded === '1' || folded === '|' || folded === '!'
        ? '1'
        : folded
    })
    .join('')
  out = [...out]
    .map((c) => {
      if (c === '0') return 'o'
      if (c === '5' || c === '$') return 's'
      if (c === '3') return 'e'
      if (c === '@' || c === '4') return 'a'
      if (c === '7') return 't'
      return c
    })
    .join('')
  out = out.replace(/rn/g, 'm').replace(/cl/g, 'd').replace(/vv/g, 'w')
  out = out.replace(/\s+/g, ' ').trim()
  return out
}

export function visualFold(name: string): string {
  return skeleton(name, true)
}

export function caseFold(name: string): string {
  return skeleton(name, false)
}

export function comparisonFolds(name: string): [string, string] {
  return [
    [...visualFold(name)].filter((c) => c !== ' ').join(''),
    [...caseFold(name)].filter((c) => c !== ' ').join(''),
  ]
}

export function foldName(name: string): [string | null, string | null] {
  const [visual, insensitive] = comparisonFolds(name)
  return [visual || null, insensitive || null]
}

export function foldsCollide(a: [string | null, string | null], b: [string | null, string | null]): boolean {
  return Boolean(a[0] && b[0] && (a[0] === b[0] || (a[1] && b[1] && a[1] === b[1])))
}

export function moderatorFold(name: string): string | null {
  let out = ''
  for (const ch of name) {
    for (const lower of ch.toLowerCase()) {
      const mapped =
        lower === 'а' ? 'a'
        : lower === 'е' ? 'e'
        : lower === 'о' ? 'o'
        : lower === 'р' ? 'p'
        : lower === 'с' ? 'c'
        : lower === 'х' ? 'x'
        : lower === 'у' ? 'y'
        : lower === 'і' ? 'i'
        : lower === 'ј' ? 'j'
        : lower
      if (/[\p{L}\p{N}]/u.test(mapped)) out += mapped
    }
  }
  return out || null
}

export function nameFoldsOf(name: string): NameFolds {
  return { looks: foldName(name), moderator: moderatorFold(name) }
}

function moderatorMatch(a: NameFolds, b: NameFolds): boolean {
  return Boolean(a.moderator && a.moderator === b.moderator)
}

function sameName(a: NameFolds, b: NameFolds): boolean {
  return moderatorMatch(a, b) || foldsCollide(a.looks, b.looks)
}

function takes(candidate: NameFolds, current: NameFolds | null, other: NameFolds): boolean {
  if (moderatorMatch(candidate, other)) {
    return !current || !moderatorMatch(current, other)
  }
  return sameName(candidate, other) && (!current || !sameName(current, other))
}

export function isPlaceholderName(name: string): boolean {
  return name === 'Unknown' || name === 'Unnamed' || name.startsWith('[Encrypted:')
}

type NameMember = Pick<Member, 'id' | 'displayName'>

function usableMembers(members: NameMember[]): Array<{ id: string; folds: NameFolds }> {
  return members
    .filter((member) => !isPlaceholderName(member.displayName))
    .map((member) => ({ id: member.id, folds: nameFoldsOf(member.displayName) }))
}

export function nameRefused(
  candidate: string,
  me: string | null,
  members: NameMember[],
): boolean {
  const mine = nameFoldsOf(candidate)
  if (!mine.looks[0]) return false
  const all = usableMembers(members)
  const current = me ? all.find((member) => member.id === me)?.folds ?? null : null
  return all.some((member) => member.id !== me && takes(mine, current, member.folds))
}

export function nameTakenByAnother(
  candidate: string,
  me: string | null,
  members: NameMember[],
): boolean {
  const mine = foldName(candidate)
  if (!mine[0]) return false
  return usableMembers(members).some(
    (member) => member.id !== me && foldsCollide(mine, member.folds.looks),
  )
}

function isInvisibleInTag(code: number): boolean {
  return (
    code === 0x00ad ||
    code === 0x034f ||
    code === 0x061c ||
    code === 0x180e ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x2064) ||
    (code >= 0x2066 && code <= 0x206f) ||
    code === 0xfeff ||
    (code >= 0x0300 && code <= 0x036f) ||
    (code >= 0x0483 && code <= 0x0489) ||
    (code >= 0x1ab0 && code <= 0x1aff) ||
    (code >= 0x1dc0 && code <= 0x1dff) ||
    (code >= 0x20d0 && code <= 0x20ff) ||
    (code >= 0xfe00 && code <= 0xfe0f) ||
    (code >= 0xfe20 && code <= 0xfe2f) ||
    (code >= 0xe0100 && code <= 0xe01ef)
  )
}

export function looksTagged(name: string): boolean {
  const chars = [...name].filter((ch) => !isInvisibleInTag(ch.codePointAt(0) ?? 0))
  while (chars.length > 0 && /\s/.test(chars[chars.length - 1] ?? '')) chars.pop()
  const isTagChar = (ch: string) => /[A-Z0-9]/.test(ch) || /\p{Lu}/u.test(ch)
  const isNameChar = (ch: string) => /[\p{L}]/u.test(ch) || /[0-9]/.test(ch)
  let end = chars.length
  while (end > 0 && isTagChar(chars[end - 1] ?? '')) end -= 1
  const tagLen = chars.length - end
  let sepEnd = end
  while (sepEnd > 0 && !isNameChar(chars[sepEnd - 1] ?? '')) sepEnd -= 1
  const separator = chars.slice(sepEnd, end)
  return (
    tagLen >= 4 &&
    tagLen <= 13 &&
    separator.some((ch) => !/[\p{L}0-9\s]/u.test(ch))
  )
}

export function tagTooltip(name: string): string {
  return looksTagged(name) ? LOOKS_TAGGED_TOOLTIP : NAME_TAG_TOOLTIP
}

export function tagReason(name: string): string {
  return looksTagged(name)
    ? 'because this name ends in something that looks like an ID.'
    : "because another member's name looks the same."
}

export function tagged(name: string, tag: string | null | undefined): string {
  return tag ? `${name}${NAME_TAG_SEPARATOR}${tag}` : name
}
