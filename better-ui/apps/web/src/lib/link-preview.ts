// Resolve a compact preview (title + description) for the first Freenet
// contract link in a message. Contract HTML is untrusted: it is fetched from
// the reader's own node only through the `?__sandbox=1` raw gateway route and
// parsed as text without executing or rendering it.

import {
  betterRiverRoomRoute,
  isValidContractId,
  parseFreenetLink,
  parseFreenetWebUrl,
  parseShareLink,
  trimBareFreenetToken,
} from './freenet-links.ts'

export interface FreenetPreviewTarget {
  contractId: string
  /** Reader-local link destination: `/v1/contract/web/<id><suffix>`. */
  href: string
  /** Same page in the raw gateway form, without the client-side fragment. */
  fetchPath: string
}

export interface PreviewMetadata {
  title?: string
  description?: string
}

export interface LinkPreviewData extends PreviewMetadata {
  href: string
  contractId: string
}

const MAX_TITLE_LEN = 200
const MAX_DESCRIPTION_LEN = 280
const MAX_HEAD_BYTES = 128 * 1024
const PREVIEW_TIMEOUT_MS = 8000
const MAX_CONCURRENT = 4
const SUCCESS_TTL_MS = 10 * 60_000
const FAILURE_TTL_MS = 30_000
const MAX_CACHE_ENTRIES = 200

const CANDIDATE_RE =
  /(?<![A-Za-z0-9])(?:https?:\/\/|freenet:(?:\/\/)?)[^\s<>"'`]+/gi

function countChar(value: string, char: string): number {
  let count = 0
  for (const c of value) if (c === char) count += 1
  return count
}

function stripCode(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, (match) => ' '.repeat(match.length))
    .replace(/`[^`\n]*`/g, (match) => ' '.repeat(match.length))
}

function trimHttpUrl(raw: string): string {
  let url = raw
  while (url.length > 0) {
    const last = url[url.length - 1]!
    if (!/[.,;:!?)\]'"”’]/.test(last)) break
    if (last === ')' && countChar(url, '(') >= countChar(url, ')')) break
    url = url.slice(0, -1)
  }
  return url
}

function buildTarget(
  contractId: string,
  href: string,
  openHref = href,
): FreenetPreviewTarget {
  const withoutHash = href.split('#', 1)[0] ?? href
  const fetchPath = /[?&]__sandbox=/.test(withoutHash)
    ? withoutHash
    : `${withoutHash}${withoutHash.includes('?') ? '&' : '?'}__sandbox=1`
  return { contractId, href: openHref, fetchPath }
}

/** First Freenet contract link in message text, ignoring code spans. */
export function findFreenetPreviewTarget(text: string): FreenetPreviewTarget | null {
  const stripped = stripCode(text)
  const re = new RegExp(CANDIDATE_RE.source, CANDIDATE_RE.flags)
  let match: RegExpExecArray | null
  while ((match = re.exec(stripped)) !== null) {
    const raw = match[0]
    const isFreenetScheme = /^freenet:/i.test(raw)
    const token = isFreenetScheme ? trimBareFreenetToken(raw) : trimHttpUrl(raw)
    if (!token) continue
    if (isFreenetScheme) {
      const target = parseFreenetLink(token)
      if (target && isValidContractId(target.contractId)) {
        return buildTarget(
          target.contractId,
          target.localPath,
          betterRiverRoomRoute(token) ?? target.localPath,
        )
      }
      continue
    }
    const share = parseShareLink(token)
    if (share && isValidContractId(share.contractId)) {
      return buildTarget(
        share.contractId,
        share.localPath,
        betterRiverRoomRoute(token) ?? share.localPath,
      )
    }
    const web = parseFreenetWebUrl(token)
    if (web && isValidContractId(web.contractId)) {
      return buildTarget(
        web.contractId,
        web.absolutePath,
        betterRiverRoomRoute(token) ?? web.absolutePath,
      )
    }
  }
  return null
}

function decodeEntities(value: string): string {
  return value.replace(
    /&(?:#(\d+)|#x([0-9A-Fa-f]+)|([a-zA-Z]+));/g,
    (entity, dec?: string, hex?: string, named?: string) => {
      if (dec) {
        const code = Number.parseInt(dec, 10)
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity
      }
      if (hex) {
        const code = Number.parseInt(hex, 16)
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity
      }
      switch (named?.toLowerCase()) {
        case 'amp':
          return '&'
        case 'lt':
          return '<'
        case 'gt':
          return '>'
        case 'quot':
          return '"'
        case 'apos':
          return "'"
        case 'nbsp':
          return ' '
        case 'mdash':
          return '—'
        case 'ndash':
          return '–'
        case 'hellip':
          return '…'
        case 'rsquo':
          return '’'
        case 'lsquo':
          return '‘'
        case 'ldquo':
          return '“'
        case 'rdquo':
          return '”'
        default:
          return entity
      }
    },
  )
}

function normalizeText(raw: string, max: number): string | undefined {
  const flat = decodeEntities(raw).replace(/\s+/g, ' ').trim()
  if (!flat) return undefined
  const chars = [...flat]
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : flat
}

function parseMetaTags(html: string): Map<string, string> {
  const metas = new Map<string, string>()
  const tagRe = /<meta\b[^>]*>/gi
  let tag: RegExpExecArray | null
  while ((tag = tagRe.exec(html)) !== null) {
    const attrs = new Map<string, string>()
    const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g
    let attr: RegExpExecArray | null
    while ((attr = attrRe.exec(tag[0])) !== null) {
      attrs.set(attr[1]!.toLowerCase(), attr[2] ?? attr[3] ?? attr[4] ?? '')
    }
    const key = (attrs.get('name') ?? attrs.get('property') ?? '').toLowerCase()
    const content = attrs.get('content')
    if (key && content !== undefined && !metas.has(key)) metas.set(key, content)
  }
  return metas
}

/** Extract title/description from the raw contract HTML head. */
export function parsePreviewMetadata(html: string): PreviewMetadata | null {
  // A gateway shell instead of raw contract HTML has no contract metadata.
  if (/<iframe\b[^>]*\bid=["']app["']/i.test(html)) return null
  // Gateway-injected scripts/comments can contain literal <title>/<meta> text
  // before the contract's own head; ignore them.
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(cleaned)
  const metas = parseMetaTags(cleaned)
  const title =
    normalizeText(titleMatch?.[1] ?? '', MAX_TITLE_LEN) ??
    normalizeText(metas.get('og:title') ?? '', MAX_TITLE_LEN)
  const description =
    normalizeText(metas.get('description') ?? '', MAX_DESCRIPTION_LEN) ??
    normalizeText(metas.get('og:description') ?? '', MAX_DESCRIPTION_LEN)
  if (!title && !description) return null
  return {
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
  }
}

async function readHeadPrefix(response: Response): Promise<string | null> {
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
  if (
    !contentType.includes('text/html') &&
    !contentType.includes('application/xhtml+xml')
  ) {
    return null
  }
  const body = response.body
  if (!body) return (await response.text()).slice(0, MAX_HEAD_BYTES)
  const reader = body.getReader()
  const decoder = new TextDecoder('utf-8')
  let text = ''
  let bytes = 0
  try {
    while (bytes < MAX_HEAD_BYTES) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      text += decoder.decode(value, { stream: true })
      if (/<\/head\s*>|<body[\s>]/i.test(text)) break
    }
  } finally {
    try {
      await reader.cancel()
    } catch {
      // The stream may already be closed.
    }
  }
  return text.slice(0, MAX_HEAD_BYTES)
}

interface CacheEntry {
  value: PreviewMetadata | null
  expires: number
}

const cache = new Map<string, CacheEntry>()
const inflight = new Map<string, Promise<PreviewMetadata | null>>()
const waiters: Array<() => void> = []
let active = 0

async function acquireSlot(): Promise<void> {
  if (active < MAX_CONCURRENT) {
    active += 1
    return
  }
  await new Promise<void>((resolve) => waiters.push(resolve))
}

function releaseSlot(): void {
  active -= 1
  const next = waiters.shift()
  if (next) {
    active += 1
    next()
  }
}

async function requestPreview(fetchPath: string): Promise<PreviewMetadata | null> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), PREVIEW_TIMEOUT_MS)
  try {
    const response = await fetch(fetchPath, {
      signal: controller.signal,
      headers: { Accept: 'text/html' },
    })
    if (!response.ok) return null
    const head = await readHeadPrefix(response)
    return head ? parsePreviewMetadata(head) : null
  } catch {
    return null
  } finally {
    clearTimeout(timeout)
  }
}

function remember(key: string, value: PreviewMetadata | null): void {
  if (cache.has(key)) cache.delete(key)
  cache.set(key, {
    value,
    expires: Date.now() + (value ? SUCCESS_TTL_MS : FAILURE_TTL_MS),
  })
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
}

function toData(
  meta: PreviewMetadata | null,
  target: FreenetPreviewTarget,
): LinkPreviewData | null {
  if (!meta) return null
  return { ...meta, href: target.href, contractId: target.contractId }
}

/** Cached preview if present and fresh (`undefined` when it must be fetched). */
export function cachedFreenetPreview(
  target: FreenetPreviewTarget,
): LinkPreviewData | null | undefined {
  const cached = cache.get(target.fetchPath)
  if (!cached || cached.expires <= Date.now()) return undefined
  return toData(cached.value, target)
}

/** Fetch (with in-memory cache + concurrency cap) a link preview. */
export function fetchFreenetPreview(
  target: FreenetPreviewTarget,
): Promise<LinkPreviewData | null> {
  const key = target.fetchPath
  const cached = cache.get(key)
  if (cached && cached.expires > Date.now()) {
    return Promise.resolve(toData(cached.value, target))
  }
  const running = inflight.get(key)
  if (running) return running.then((meta) => toData(meta, target))
  const task = (async (): Promise<PreviewMetadata | null> => {
    await acquireSlot()
    try {
      return await requestPreview(key)
    } finally {
      releaseSlot()
    }
  })()
  inflight.set(key, task)
  return task.then((meta) => {
    remember(key, meta)
    inflight.delete(key)
    return toData(meta, target)
  })
}
