// Port of ui/src/util/share_link.rs and the Freenet URL parts of
// ui/src/components/conversation/markdown.rs so Better UI resolves share links
// and gateway URLs the same way the Dioxus client does.

const MAX_CANDIDATE_ID_LEN = 64
const MAX_REST_LEN = 2000
const CONTRACT_KEY_BYTES = 32
const BASE58_ALPHABET =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const JOINED = '\uFFFD'

// Old Atlas links redirect to Better Atlas home.
const ATLAS_CONTRACT_ID = '771DvtPMwt2PumPyrFvsz7fpvU1gogcmb5qtS1yYEEH9'
const BETTER_ATLAS_CONTRACT_ID = 'BEeYvUNfgk9344Pkraep2wFk745FUM9Zx2jibQ3UFgqy'
const BETTER_ATLAS_PATH = `/v1/contract/web/${BETTER_ATLAS_CONTRACT_ID}/#/`

// Original River's web container. Its room links use the same room keys as
// Better River, so they can open in-app instead of loading River's UI.
const RIVER_WEB_CONTRACT_ID = 'raAqMhMG7KUpXBU2SxgCQ3Vh4PYjttxdSWd9ftV7RLv'

function isRedirectedContract(contractId: string): boolean {
  return contractId === ATLAS_CONTRACT_ID
}

export interface ShareTarget {
  contractId: string
  rest: string
  localPath: string
}

export interface FreenetWebUrl {
  contractId: string
  suffix: string
  absolutePath: string
}

export interface NodeDestination {
  id: string | null
}

function decodedQueryValue(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '))
  } catch {
    return value
  }
}

function roomFromRest(rest: string): string | null {
  const queryStart = rest.indexOf('?')
  if (queryStart < 0) return null
  const query = rest.slice(queryStart + 1).split('#', 1)[0] ?? ''
  for (const pair of query.split('&')) {
    const eq = pair.indexOf('=')
    if (eq < 0) continue
    if (decodedQueryValue(pair.slice(0, eq)) !== 'room') continue
    const room = decodedQueryValue(pair.slice(eq + 1))
    if (!/^[1-9A-HJ-NP-Za-km-z]+$/.test(room)) continue
    const length = decodeBase58(room)?.length
    if (length === 32 || length === 16) return room
  }
  return null
}

/** Better River room hash route for a link pointing at original River. */
export function betterRiverRoomRoute(href: string): string | null {
  const share = parseShareLink(href)
  if (share) {
    if (share.contractId !== RIVER_WEB_CONTRACT_ID) return null
    const room = roomFromRest(share.rest)
    return room ? `#/room/${room}` : null
  }
  const web = parseFreenetWebUrl(href.startsWith('//') ? `http:${href}` : href)
  if (web) {
    if (web.contractId !== RIVER_WEB_CONTRACT_ID) return null
    const room = roomFromRest(web.suffix)
    return room ? `#/room/${room}` : null
  }
  const relative = /^\/v[12]\/contract\/web\/([1-9A-HJ-NP-Za-km-z]+)(.*)$/.exec(href)
  if (relative?.[1] !== RIVER_WEB_CONTRACT_ID) return null
  const room = roomFromRest(relative[2] ?? '')
  return room ? `#/room/${room}` : null
}

export interface ResolveAnchorInput {
  href: string
  labelText: string
  hasLabelMarkup: boolean
  title?: string
  behindGateway: boolean
}

export interface ResolvedAnchor {
  href: string
  label?: string
  title?: string
}

export function isBehindFreenetGateway(pathname: string): boolean {
  return (
    pathname.startsWith('/v1/contract/web/') ||
    pathname.startsWith('/v2/contract/web/')
  )
}

function isBase58Char(c: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]$/.test(c)
}

function decodeBase58(input: string): Uint8Array | null {
  let zeros = 0
  while (zeros < input.length && input[zeros] === '1') zeros += 1
  let num = 0n
  for (const c of input) {
    const digit = BASE58_ALPHABET.indexOf(c)
    if (digit < 0) return null
    num = num * 58n + BigInt(digit)
  }
  const bytes: number[] = []
  while (num > 0n) {
    bytes.push(Number(num & 0xffn))
    num >>= 8n
  }
  bytes.reverse()
  return Uint8Array.from([...new Array<number>(zeros).fill(0), ...bytes])
}

function encodeBase58(bytes: Uint8Array): string {
  let zeros = 0
  while (zeros < bytes.length && bytes[zeros] === 0) zeros += 1
  let num = 0n
  for (const byte of bytes) num = num * 256n + BigInt(byte)
  let encoded = ''
  while (num > 0n) {
    encoded = BASE58_ALPHABET[Number(num % 58n)] + encoded
    num /= 58n
  }
  return '1'.repeat(zeros) + encoded
}

export function isValidContractId(candidate: string): boolean {
  if (
    candidate.length === 0 ||
    candidate.length > MAX_CANDIDATE_ID_LEN ||
    !/^[1-9A-HJ-NP-Za-km-z]+$/.test(candidate) ||
    /^1+$/.test(candidate)
  ) {
    return false
  }
  const decoded = decodeBase58(candidate)
  return (
    decoded !== null &&
    decoded.length === CONTRACT_KEY_BYTES &&
    encodeBase58(decoded) === candidate
  )
}

export function isDotSegment(segment: string): boolean {
  const s = segment.toLowerCase()
  return (
    s === '.' ||
    s === '%2e' ||
    s === '..' ||
    s === '.%2e' ||
    s === '%2e.' ||
    s === '%2e%2e'
  )
}

function isAllowedRestByte(code: number): boolean {
  const c = String.fromCharCode(code)
  return (
    /^[A-Za-z0-9]$/.test(c) ||
    "-._~:/?#[]@!$&'()*+,;=%{}|^".includes(c)
  )
}

function isValidRest(rest: string): boolean {
  if (rest.length > MAX_REST_LEN) return false
  for (let i = 0; i < rest.length; i += 1) {
    const code = rest.charCodeAt(i)
    if (code > 0x7e || !isAllowedRestByte(code)) return false
  }
  if (rest.startsWith('//')) return false
  for (let i = 0; i < rest.length; i += 1) {
    if (rest[i] !== '%') continue
    const hex = rest.slice(i + 1, i + 3)
    if (!/^[0-9A-Fa-f]{2}$/.test(hex)) return false
    const decoded = Number.parseInt(hex, 16)
    if (decoded <= 0x1f || decoded === 0x7f) return false
  }
  const pathPart = rest.split(/[?#]/, 1)[0] ?? ''
  return !pathPart.split('/').some(isDotSegment)
}

export function parseShareFragment(raw: string): ShareTarget | null {
  if (!raw) return null
  const match = /[/?#]/.exec(raw)
  const split = match ? match.index : raw.length
  const contractId = raw.slice(0, split)
  const rest = raw.slice(split)
  if (!isValidContractId(contractId) || !isValidRest(rest)) return null
  if (isRedirectedContract(contractId)) {
    return {
      contractId: BETTER_ATLAS_CONTRACT_ID,
      rest: '/#/',
      localPath: BETTER_ATLAS_PATH,
    }
  }
  return {
    contractId,
    rest,
    localPath: `/v1/contract/web/${contractId}${rest}`,
  }
}

export function parseFreenetOrgOpenUrl(url: string): ShareTarget | null {
  const origin = 'https://freenet.org'
  if (url.length < origin.length) return null
  if (url.slice(0, origin.length).toLowerCase() !== origin) return null
  const afterOrigin = url.slice(origin.length)
  let raw: string | undefined
  if (afterOrigin.startsWith('/open#')) raw = afterOrigin.slice('/open#'.length)
  else if (afterOrigin.startsWith('/open/#')) raw = afterOrigin.slice('/open/#'.length)
  return raw === undefined ? null : parseShareFragment(raw)
}

export function parseFreenetLink(link: string): ShareTarget | null {
  if (link.length < 'freenet:'.length) return null
  if (link.slice(0, 'freenet:'.length).toLowerCase() !== 'freenet:') return null
  const rest = link.slice('freenet:'.length)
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

export function parseFreenetWebUrl(url: string): FreenetWebUrl | null {
  const schemeEnd = url.indexOf('://')
  if (schemeEnd < 0) return null
  const scheme = url.slice(0, schemeEnd).toLowerCase()
  if (scheme !== 'http' && scheme !== 'https') return null
  const afterScheme = url.slice(schemeEnd + 3)
  let pathOffset = -1
  for (let i = 0; i < afterScheme.length; i += 1) {
    if ('/?#\\'.includes(afterScheme[i])) {
      pathOffset = i
      break
    }
  }
  if (pathOffset < 0 || pathOffset === 0 || afterScheme[pathOffset] !== '/') {
    return null
  }
  for (let i = 0; i < afterScheme.length; i += 1) {
    const code = afterScheme.charCodeAt(i)
    if (code <= 0x20 || code === 0x7f) return null
  }
  const path = afterScheme.slice(pathOffset)
  let afterMarker: string
  if (path.startsWith('/v1/contract/web/')) {
    afterMarker = path.slice('/v1/contract/web/'.length)
  } else if (path.startsWith('/v2/contract/web/')) {
    afterMarker = path.slice('/v2/contract/web/'.length)
  } else {
    return null
  }
  let idEnd = 0
  while (idEnd < afterMarker.length && isBase58Char(afterMarker[idEnd])) idEnd += 1
  if (idEnd !== 43 && idEnd !== 44) return null
  const suffix = afterMarker.slice(idEnd)
  if (suffix && !'/?#'.includes(suffix[0])) return null
  if (suffix.includes('\\') || suffixHasDotdotSegment(suffix)) return null
  const contractId = afterMarker.slice(0, idEnd)
  if (isRedirectedContract(contractId)) {
    return {
      contractId: BETTER_ATLAS_CONTRACT_ID,
      suffix: '/#/',
      absolutePath: BETTER_ATLAS_PATH,
    }
  }
  return {
    contractId,
    suffix,
    absolutePath: path,
  }
}

function suffixHasDotdotSegment(suffix: string): boolean {
  const pathOnly = suffix.split(/[?#]/, 1)[0] ?? ''
  return pathOnly.split(/[/\\]/).some(isDotSegment)
}

export function rewriteFreenetHref(url: string): string | null {
  if (url.startsWith('//')) return rewriteFreenetHref(`http:${url}`)
  return parseFreenetWebUrl(url)?.absolutePath ?? null
}

function roomLinkKey(suffix: string): string | null {
  if (!suffix.startsWith('/?room=')) return null
  const key = suffix.slice('/?room='.length)
  return isValidContractId(key) ? key : null
}

// `did:<method>:<id>` ids are 32-byte base58 keys too, but a DID in a path is
// an identity, not a second Freenet contract named by the label.
function maskDidIds(text: string): string {
  return text.replace(
    /\bdid:[a-z0-9]+:[1-9A-HJ-NP-Za-km-z]+/gi,
    (match) => ' '.repeat(match.length),
  )
}

// A contract id in an app route's fragment (`/#/h/<id>/slug`) is a path
// parameter of the destination webapp, not a second contract named by it.
function maskFragmentRouteIds(text: string): string {
  const hash = text.indexOf('#')
  if (hash < 0) return text
  const tail = text.slice(hash + 1).replace(/[1-9A-HJ-NP-Za-km-z]+/g, (run) =>
    isValidContractId(run) ? ' '.repeat(run.length) : run,
  )
  return text.slice(0, hash + 1) + tail
}

function suffixNamesAContract(suffix: string): boolean {
  let seen = ''
  let i = 0
  while (i < suffix.length) {
    const escape = suffix.slice(i, i + 3)
    if (/^%[0-9A-Fa-f]{2}$/.test(escape)) {
      seen += ' '
      i += 3
    } else {
      seen += suffix[i]
      i += 1
    }
  }
  return maskDidIds(maskFragmentRouteIds(seen))
    .split(/[^1-9A-HJ-NP-Za-km-z]+/)
    .some((run) => isValidContractId(run))
}

export function beautifyFreenetLabel(url: string): string | null {
  const parsed = parseFreenetWebUrl(url)
  if (!parsed) return null
  if (/[<>"]/.test(parsed.suffix)) return null
  const idPrefix = parsed.contractId.slice(0, 8)
  const key = roomLinkKey(parsed.suffix)
  if (key) return `freenet:${idPrefix}/?room=${key.slice(0, 12)}`
  const suffixSeen = parsed.suffix.normalize('NFKC').toLowerCase()
  if (
    suffixSeen.includes('freenet') ||
    suffixSeen.includes('contract/web') ||
    suffixNamesAContract(parsed.suffix)
  ) {
    return null
  }
  const suffix = parsed.suffix === '/' ? '' : parsed.suffix
  return `freenet:${idPrefix}${suffix}`
}

function hasSchemeAndAuthority(href: string): boolean {
  const colon = href.indexOf('://')
  if (colon < 0) return false
  return /^[A-Za-z][A-Za-z0-9+.-]*$/.test(href.slice(0, colon))
}

function isRelativeHref(href: string): boolean {
  if (href.startsWith('//')) return false
  const match = /[/?#]/.exec(href)
  const firstDelimiter = match ? match.index : href.length
  return !href.slice(0, firstDelimiter).includes(':')
}

export function nodeDestination(href: string | null | undefined): NodeDestination | null {
  if (!href) return null
  let absolute: string | null = null
  if (href.startsWith('//')) absolute = `http:${href}`
  else if (hasSchemeAndAuthority(href)) absolute = href
  if (absolute) {
    const parsed = parseFreenetWebUrl(absolute)
    if (parsed) return { id: parsed.contractId }
    return absolute.includes('/contract/web/') ? { id: null } : null
  }
  const schemeMatch = /^https?:/i.exec(href)
  let relative: string | null = null
  if (schemeMatch) relative = href.slice(schemeMatch[0].length)
  else if (isRelativeHref(href)) relative = href
  if (relative === null) return null
  const path = relative.split(/[?#]/, 1)[0] ?? ''
  if (path.split('/').some(isDotSegment)) return { id: null }
  for (const marker of ['/v1/contract/web/', '/v2/contract/web/']) {
    if (relative.startsWith(marker)) {
      const id = relative.slice(marker.length).split(/[/?#]/, 1)[0] ?? ''
      return { id: id || null }
    }
  }
  return { id: null }
}

export function pastedUrlPosesBeforeItsPath(url: string): boolean {
  const decoded = decodeHtmlText(url)
  const split = decoded.indexOf('://')
  if (split < 0) return false
  const afterScheme = decoded.slice(split + 3)
  const markers = ['/v1/contract/web/', '/v2/contract/web/']
    .map((marker) => afterScheme.indexOf(marker))
    .filter((index) => index >= 0)
  let headEnd: number
  if (markers.length > 0) {
    headEnd = Math.min(...markers)
  } else {
    const delimiter = /[/?#]/.exec(afterScheme)
    headEnd = delimiter ? delimiter.index : afterScheme.length
  }
  const head = afterScheme.slice(0, headEnd)
  return head.includes('@') || labelClaimedIds(head).length > 0
}

function plainAbsoluteUrl(url: string): boolean {
  if (!hasSchemeAndAuthority(url) || url.includes('%')) return false
  const split = url.indexOf('://')
  const rest = url.slice(split + 3)
  const slash = rest.indexOf('/')
  const afterAuthority = slash >= 0 ? rest.slice(slash) : ''
  const path = afterAuthority.split(/[?#]/, 1)[0] ?? ''
  return !path.split('/').some(isDotSegment)
}

function decodeHtmlText(value: string): string {
  return value.replace(
    /&(?:#(\d+)|#x([0-9A-Fa-f]+)|(amp|lt|gt|quot));/g,
    (match, dec?: string, hex?: string, named?: string) => {
      if (dec) {
        const code = Number.parseInt(dec, 10)
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
      }
      if (hex) {
        const code = Number.parseInt(hex, 16)
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
      }
      switch (named) {
        case 'amp':
          return '&'
        case 'lt':
          return '<'
        case 'gt':
          return '>'
        case 'quot':
          return '"'
        default:
          return match
      }
    },
  )
}

function isSeparatingNonAscii(c: string): boolean {
  const cp = c.codePointAt(0) ?? 0
  return (
    /\s/.test(c) ||
    /[\p{P}\p{S}]/u.test(c) ||
    (cp >= 0x2e00 && cp <= 0x30ff) ||
    (cp >= 0x3130 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7ff) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xffef) ||
    (cp >= 0x1f000 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3ffff)
  )
}

function labelSeenText(inner: string): string {
  const decoded = decodeHtmlText(inner)
  // Decode numeric references hidden inside prose labels too, then fold
  // full-width forms and strip invisible/format characters.
  const folded = decoded.normalize('NFKC').replace(/[\p{Cf}]/gu, '')
  const visibleSpace = (c: string) =>
    c === ' ' ||
    c === '\t' ||
    c === '\u00A0' ||
    c === '\u1680' ||
    (c >= '\u2000' && c <= '\u2005') ||
    c === '\u2007' ||
    c === '\u2008' ||
    c === '\u3000'
  let out = ''
  let i = 0
  while (i < folded.length) {
    const c = folded[i]
    if (c.charCodeAt(0) < 0x80) {
      if (visibleSpace(c) || (c.charCodeAt(0) >= 0x20 && c.charCodeAt(0) !== 0x7f)) {
        out += c
      }
      i += 1
      continue
    }
    if (/\s/.test(c)) {
      if (visibleSpace(c)) out += c
      i += 1
      continue
    }
    let end = i
    while (
      end < folded.length &&
      folded.charCodeAt(end) >= 0x80 &&
      !/\s/.test(folded[end])
    ) {
      if (isSeparatingNonAscii(folded[end]!)) break
      end += 1
    }
    if (end === i) {
      out += ' '
      i += 1
      continue
    }
    const prevAlnum = out.length > 0 && /[A-Za-z0-9]/.test(out[out.length - 1]!)
    const next = folded[end]
    const nextAlnum = next !== undefined && /[A-Za-z0-9]/.test(next)
    out += prevAlnum && nextAlnum ? JOINED : ' '
    i = end
  }
  return out
}

function afterFreenetMarker(text: string, start: number): boolean {
  let i = start - 1
  while (i >= 0 && text[i] === JOINED) i -= 1
  while (i >= 0 && text[i] === '/') i -= 1
  const expected = 'freenet:'
  for (let k = expected.length - 1; k >= 0; k -= 1) {
    while (i >= 0 && text[i] === JOINED) i -= 1
    if (i < 0 || text[i]!.toLowerCase() !== expected[k]) return false
    i -= 1
  }
  return true
}

function labelRuns(inner: string): Array<[string, boolean]> {
  const seen = maskDidIds(labelSeenText(inner))
  const text = /^freenet:/i.test(seen) ? maskFragmentRouteIds(seen) : seen
  const runs: Array<[string, boolean]> = []
  const inRun = (c: string) =>
    c === JOINED || /^[A-Za-z0-9]$/.test(c)
  let runStart = -1
  const flush = (start: number, end: number) => {
    const run = text.slice(start, end)
    const len = [...run].length
    const hasUpper = /[A-Z]/.test(run)
    const rest = [...run].slice(1).join('')
    const idLikeShort =
      /[0-9]/.test(run) || run.includes(JOINED) || /[A-Z]/.test(rest)
    const afterMarker = afterFreenetMarker(text, start)
    const claim =
      (len >= 32 && hasUpper) ||
      (len >= 8 && afterMarker && idLikeShort)
    runs.push([run, claim])
  }
  for (let i = 0; i < text.length; i += 1) {
    if (inRun(text[i]!)) {
      if (runStart < 0) runStart = i
    } else if (runStart >= 0) {
      flush(runStart, i)
      runStart = -1
    }
  }
  if (runStart >= 0) flush(runStart, text.length)
  return runs
}

export function labelClaimedIds(inner: string): string[] {
  return labelRuns(inner)
    .filter(([, claim]) => claim)
    .map(([run]) => run)
}

function labelClaimedRooms(inner: string): string[] {
  const idLike = (run: string): boolean => {
    const chars = [...run]
    return (
      chars.length >= 12 ||
      (chars.length >= 8 &&
        (chars.some((c) => /[0-9]/.test(c) || c === JOINED) ||
          /[A-Z]/.test(chars.slice(1).join(''))))
    )
  }
  const runs = labelRuns(inner)
  const firstClaim = runs.findIndex(([, claim]) => claim)
  if (firstClaim < 0) return []
  return runs
    .slice(firstClaim + 1)
    .filter(([run, claim]) => !claim && idLike(run))
    .map(([run]) => run)
}

function formDecode(value: string): string {
  const bytes = new TextEncoder().encode(value)
  const out: number[] = []
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i]!
    if (b === 0x25 && i + 2 < bytes.length) {
      const hex = String.fromCharCode(bytes[i + 1]!, bytes[i + 2]!)
      if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
        out.push(Number.parseInt(hex, 16))
        i += 2
        continue
      }
    }
    out.push(b === 0x2b ? 0x20 : b)
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(Uint8Array.from(out))
}

function queryValues(href: string, name: string): string[] {
  const decoded = decodeHtmlText(href)
  const beforeFragment = decoded.split('#', 1)[0] ?? decoded
  const queryStart = beforeFragment.indexOf('?')
  if (queryStart < 0) return []
  const query = beforeFragment.slice(queryStart + 1)
  const values: string[] = []
  for (const pair of query.split('&')) {
    const eq = pair.indexOf('=')
    const key = eq < 0 ? pair : pair.slice(0, eq)
    const value = eq < 0 ? '' : pair.slice(eq + 1)
    if (formDecode(key) === name) values.push(formDecode(value))
  }
  return values
}

export function labelContradictsDestination(
  inner: string,
  title: string | undefined,
  destId: string | null,
): boolean {
  const claims = labelClaimedIds(inner)
  if (title) claims.push(...labelClaimedIds(title))
  if (claims.length === 0) return false
  if (destId === null) return true
  return claims.some((claim) => !destId.startsWith(claim))
}

export function labelRoomsContradictDestination(
  texts: string[],
  href: string,
): boolean {
  const claims = texts.flatMap(labelClaimedRooms)
  if (claims.length === 0) return false
  const rewritten = rewriteFreenetHref(href)
  const target = rewritten ?? href
  if (queryValues(target, 'invitation').length > 0) return true
  const rooms = queryValues(target, 'room')
  return claims.some((claim) =>
    rooms.some(
      (room) =>
        !room.startsWith(claim) ||
        ([...claim].length < 12 && [...claim].length < [...room].length),
    ),
  )
}

function isSafeHref(href: string): boolean {
  if (!href) return false
  if (/^(https?:\/\/|mailto:)/i.test(href)) return true
  if (href.startsWith('//')) {
    return /^\/\/[^/\s]/.test(href)
  }
  return isRelativeHref(href)
}

export function resolveAnchor(input: ResolveAnchorInput): ResolvedAnchor | null {
  const originalHref = input.href
  const labelText = input.labelText
  if (input.behindGateway && !input.hasLabelMarkup) {
    const labelHref = decodeHtmlText(labelText)
    const target = parseShareLink(labelHref)
    if (target) {
      return {
        href: betterRiverRoomRoute(labelHref) ?? target.localPath,
        title: undefined,
      }
    }
  }
  let href = originalHref
  if (input.behindGateway) {
    const dest = nodeDestination(originalHref)
    const bare =
      labelText === originalHref && hasSchemeAndAuthority(labelText)
    if (dest) {
      const texts = input.title ? [labelText, input.title] : [labelText]
      const unlink = bare
        ? (dest.id === null && !plainAbsoluteUrl(labelText)) ||
          pastedUrlPosesBeforeItsPath(labelText) ||
          (input.title
            ? labelContradictsDestination(input.title, undefined, dest.id) ||
              labelRoomsContradictDestination([input.title], originalHref)
            : false)
        : labelContradictsDestination(labelText, input.title, dest.id) ||
          labelRoomsContradictDestination(texts, originalHref)
      if (unlink) return null
    }
    href = rewriteFreenetHref(originalHref) ?? originalHref
  }
  const roomRoute =
    betterRiverRoomRoute(href) ?? betterRiverRoomRoute(originalHref)
  if (roomRoute) {
    href = roomRoute
  } else {
    const share = parseShareLink(href)
    if (share?.localPath === BETTER_ATLAS_PATH) href = BETTER_ATLAS_PATH
    else {
      for (const marker of ['/v1/contract/web/', '/v2/contract/web/']) {
        if (!href.startsWith(marker)) continue
        const id = href.slice(marker.length).split(/[/?#]/, 1)[0] ?? ''
        if (isRedirectedContract(id)) href = BETTER_ATLAS_PATH
        break
      }
    }
  }
  let label: string | undefined
  if (labelText === originalHref) {
    const beautified = beautifyFreenetLabel(originalHref)
    if (beautified) label = beautified
  }
  if (!isSafeHref(href)) return null
  return { href, label, title: input.title }
}

export function trimBareFreenetToken(raw: string): string {
  let token = raw
  const openParens = [...token].filter((c) => c === '(').length
  let closeParens = [...token].filter((c) => c === ')').length
  while (token.length > 0) {
    const last = token[token.length - 1]!
    const prev = token.length >= 2 ? token[token.length - 2]! : ''
    const unbalancedParen = last === ')' && closeParens > openParens
    const dotInSegment = last === '.' && (prev === '/' || prev === '.')
    const foreignPunctuation =
      last.charCodeAt(0) >= 0x80 && !/[\p{L}\p{N}]/u.test(last)
    if (
      (`!"',.:;?_~*`.includes(last) && !dotInSegment) ||
      unbalancedParen ||
      foreignPunctuation
    ) {
      token = token.slice(0, -1)
      if (last === ')') closeParens -= 1
    } else {
      break
    }
  }
  return token
}
