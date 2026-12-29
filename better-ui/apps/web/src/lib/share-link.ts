import { visualAscii } from './confusable'

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const MAX_REST_LEN = 2000
const MAX_SHARE_LINK_LEN = 'freenet://'.length + 64 + MAX_REST_LEN

function decodeBase58(input: string): Uint8Array | null {
  if (!input) return null
  let value = 0n
  for (const ch of input) {
    const digit = BASE58.indexOf(ch)
    if (digit < 0) return null
    value = value * 58n + BigInt(digit)
  }
  const bytes: number[] = []
  while (value > 0n) {
    bytes.push(Number(value % 256n))
    value /= 256n
  }
  bytes.reverse()
  let leading = 0
  for (const ch of input) {
    if (ch !== '1') break
    leading += 1
  }
  return Uint8Array.from([...new Array<number>(leading).fill(0), ...bytes])
}

function encodeBase58(bytes: Uint8Array): string {
  if (bytes.length === 0) return ''
  let value = 0n
  for (const byte of bytes) value = value * 256n + BigInt(byte)
  let out = ''
  while (value > 0n) {
    out = BASE58[Number(value % 58n)] + out
    value /= 58n
  }
  for (const byte of bytes) {
    if (byte !== 0) break
    out = '1' + out
  }
  return out
}

export interface ShareTarget {
  contractId: string
  rest: string
}

export function isAllowedRestByte(b: number): boolean {
  if (b >= 0x30 && b <= 0x39) return true
  if (b >= 0x41 && b <= 0x5a) return true
  if (b >= 0x61 && b <= 0x7a) return true
  return "-._~:/?#[]@!$&'()*+,;=%{}|^".includes(String.fromCharCode(b))
}

export function isDotSegment(segment: string): boolean {
  let decoded = segment
  try {
    decoded = decodeURIComponent(segment)
  } catch {
    return true
  }
  return decoded === '.' || decoded === '..'
}

export function isValidContractId(candidate: string): boolean {
  if (!candidate || candidate.length > 64) return false
  if (!/^[1-9A-HJ-NP-Za-km-z]+$/.test(candidate)) return false
  if (/^1+$/.test(candidate)) return false
  const decoded = decodeBase58(candidate)
  if (!decoded || decoded.length !== 32) return false
  return encodeBase58(decoded) === candidate
}

function isValidRest(rest: string): boolean {
  if (rest.length > MAX_REST_LEN) return false
  if (rest.startsWith('//')) return false
  for (let i = 0; i < rest.length; i += 1) {
    const b = rest.charCodeAt(i)
    if (b > 0x7f || !isAllowedRestByte(b)) return false
    if (rest[i] === '%') {
      const hex = rest.slice(i + 1, i + 3)
      if (!/^[0-9a-fA-F]{2}$/.test(hex)) return false
      const code = parseInt(hex, 16)
      if (code === 0 || code === 10 || code === 13) return false
      i += 2
    }
  }
  const path = rest.split(/[?#]/)[0] ?? ''
  const segments = path.split('/')
  if (segments.some((segment) => segment && isDotSegment(segment))) {
    // A dot segment in the path can climb out of the contract's directory.
    if (path.split('/').some((segment) => isDotSegment(segment))) return false
  }
  return true
}

export function parseShareFragment(raw: string): ShareTarget | null {
  if (!raw) return null
  const splitIdx = raw.search(/[/?#]/)
  const split = splitIdx < 0 ? raw.length : splitIdx
  const id = raw.slice(0, split)
  const rest = raw.slice(split)
  if (!isValidContractId(id) || !isValidRest(rest)) return null
  return { contractId: id, rest }
}

export function parseFreenetOrgOpenUrl(url: string): ShareTarget | null {
  if (url.length > MAX_SHARE_LINK_LEN + 64) return null
  const origin = 'https://freenet.org'
  if (url.slice(0, origin.length).toLowerCase() !== origin) return null
  const after = url.slice(origin.length)
  let raw: string | null = null
  if (after.startsWith('/open#')) raw = after.slice('/open#'.length)
  else if (after.startsWith('/open/#')) raw = after.slice('/open/#'.length)
  if (raw === null) return null
  return parseShareFragment(raw)
}

export function parseFreenetLink(link: string): ShareTarget | null {
  if (link.length > MAX_SHARE_LINK_LEN) return null
  const scheme = 'freenet:'
  if (link.slice(0, scheme.length).toLowerCase() !== scheme) return null
  const rest = link.slice(scheme.length)
  if (rest.startsWith('//')) {
    const target = parseShareFragment(rest.slice(2))
    if (!target) return null
    if (!/[A-Z]/.test(target.contractId)) return null
    return target
  }
  if (rest.startsWith('/')) return null
  return parseShareFragment(rest)
}

export function parseShareLink(text: string): ShareTarget | null {
  return parseFreenetOrgOpenUrl(text) ?? parseFreenetLink(text)
}

export function localPathForShareTarget(target: ShareTarget): string {
  return `/v1/contract/web/${target.contractId}${target.rest}`
}

export function rewriteFreenetHref(href: string): string | null {
  const target = parseShareLink(href)
  if (!target) return null
  return localPathForShareTarget(target)
}

function queryValues(href: string, name: string): string[] {
  const beforeFragment = href.split('#')[0] ?? href
  const qIdx = beforeFragment.indexOf('?')
  if (qIdx < 0) return []
  const query = beforeFragment.slice(qIdx + 1)
  const out: string[] = []
  for (const pair of query.split('&')) {
    const eq = pair.indexOf('=')
    const rawKey = eq < 0 ? pair : pair.slice(0, eq)
    const rawVal = eq < 0 ? '' : pair.slice(eq + 1)
    let key = rawKey
    let val = rawVal
    try {
      key = decodeURIComponent(rawKey.replace(/\+/g, ' '))
      val = decodeURIComponent(rawVal.replace(/\+/g, ' '))
    } catch {
      // keep raw
    }
    if (key === name) out.push(val)
  }
  return out
}

function idRuns(text: string): Array<{ run: string; claim: boolean }> {
  const seen = visualAscii(text)
  const lower = seen.toLowerCase()
  const runs: Array<{ run: string; claim: boolean }> = []
  const flush = (start: number, end: number) => {
    const run = seen.slice(start, end)
    const len = [...run].length
    const hasUpper = /[A-Z]/.test(run)
    const idLikeShort = /[0-9]/.test(run) || /[A-Z]/.test(run.slice(1))
    let before = lower.slice(0, start).split('').reverse().filter((c) => c !== ' ')
    while (before[0] === '/') before = before.slice(1)
    const prefix = before.slice(0, 'freenet:'.length).reverse().join('')
    const afterMarker = prefix === 'freenet:'
    const claim = (len >= 32 && hasUpper) || (len >= 8 && afterMarker && idLikeShort)
    runs.push({ run, claim })
  }
  let start: number | null = null
  let i = 0
  while (i < seen.length) {
    const ch = seen[i] ?? ''
    const isRunChar = /[A-Za-z0-9]/.test(ch) || ch === '\uFFFD'
    if (isRunChar && start === null) start = i
    else if (!isRunChar && start !== null) {
      flush(start, i)
      start = null
    }
    i += 1
  }
  if (start !== null) flush(start, seen.length)
  return runs
}

function claimedIds(label: string): string[] {
  return idRuns(label)
    .filter((r) => r.claim)
    .map((r) => r.run)
}

function claimedRooms(label: string): string[] {
  const runs = idRuns(label)
  const firstClaim = runs.findIndex((r) => r.claim)
  if (firstClaim < 0) return []
  return runs
    .slice(firstClaim + 1)
    .filter((r) => {
      if (r.claim) return false
      const len = [...r.run].length
      return (
        len >= 12 ||
        (len >= 8 && (/[0-9]/.test(r.run) || /[A-Z]/.test(r.run.slice(1))))
      )
    })
    .map((r) => r.run)
}

/**
 * True if the visible label contradicts the destination contract/room. Markdown
 * labels can otherwise masquerade as a link to a different room.
 */
export function labelClaimsContradict(
  labels: string[],
  href: string,
): boolean {
  const destinationTarget = parseShareLink(href)
  const destId = destinationTarget?.contractId ?? null
  const rewritten = rewriteFreenetHref(href) ?? href
  const contractClaims = labels.flatMap(claimedIds)
  if (contractClaims.length > 0) {
    if (!destId) return true
    if (contractClaims.some((claim) => !destId.startsWith(claim))) return true
  }
  const rooms = queryValues(rewritten, 'room')
  if (queryValues(rewritten, 'invitation').length > 0) {
    if (labels.some((label) => claimedRooms(label).length > 0)) return true
  }
  if (rooms.length === 0) return false
  for (const label of labels) {
    for (const claim of claimedRooms(label)) {
      if (
        rooms.some(
          (room) =>
            !room.startsWith(claim) ||
            (claim.length < 12 && claim.length < room.length),
        )
      ) {
        return true
      }
    }
  }
  return false
}
