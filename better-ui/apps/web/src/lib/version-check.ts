// Detect a new Better River deploy by comparing the entry script hash in the
// running page with the one the local node now serves for index.html.

const ENTRY_SCRIPT_RE = /assets\/index-[A-Za-z0-9_-]+\.js/
const UPDATE_CHECK_INTERVAL_MS = 60_000
const FETCH_TIMEOUT_MS = 8_000

/** Entry script path (`assets/index-<hash>.js`) referenced by raw HTML. */
export function entryScriptFromHtml(html: string): string | null {
  // The Freenet shell wraps the app in an iframe instead of serving index.html.
  if (/<iframe\b[^>]*\bid=["']app["']/i.test(html)) return null
  const tagRe = /<script\b[^>]*>/gi
  let tag: RegExpExecArray | null
  while ((tag = tagRe.exec(html)) !== null) {
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(tag[0])?.[1]
    const entry = src ? ENTRY_SCRIPT_RE.exec(src)?.[0] : null
    if (entry) return entry
  }
  return null
}

export function entryScriptFromDocument(doc: Document): string | null {
  for (const script of doc.querySelectorAll('script[src]')) {
    const src = script.getAttribute('src') ?? ''
    const entry = ENTRY_SCRIPT_RE.exec(src)?.[0]
    if (entry) return entry
  }
  return null
}

async function fetchEntryScript(
  url: string,
  fetchImpl: typeof fetch,
): Promise<string | null> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const response = await fetchImpl(url, {
      cache: 'no-store',
      signal: controller.signal,
      headers: { Accept: 'text/html' },
    })
    if (!response.ok) return null
    return entryScriptFromHtml(await response.text())
  } catch {
    return null
  } finally {
    clearTimeout(timeout)
  }
}

/**
 * Poll the node's raw index.html and call `onNewVersion` once the entry script
 * hash differs from the running page's. Returns a cleanup function.
 */
export function startVersionWatch(
  onNewVersion: () => void,
  options: {
    doc?: Document
    win?: Window
    fetchImpl?: typeof fetch
    intervalMs?: number
    baseUrl?: string
  } = {},
): () => void {
  const doc = options.doc ?? document
  const win = options.win ?? window
  const fetchImpl = options.fetchImpl ?? fetch
  const baseUrl = options.baseUrl ?? import.meta.env.BASE_URL
  const intervalMs = options.intervalMs ?? UPDATE_CHECK_INTERVAL_MS
  const current = entryScriptFromDocument(doc)
  if (!current) return () => {}

  const url = `${baseUrl}index.html?__sandbox=1`
  let stopped = false
  let checking = false
  let interval = 0

  function stop() {
    stopped = true
    if (interval) win.clearInterval(interval)
    doc.removeEventListener('visibilitychange', onVisible)
    win.removeEventListener('focus', onVisible)
  }

  async function check() {
    if (stopped || checking) return
    checking = true
    try {
      const latest = await fetchEntryScript(url, fetchImpl)
      if (!stopped && latest && latest !== current) {
        stop()
        onNewVersion()
      }
    } finally {
      checking = false
    }
  }

  function onVisible() {
    if (doc.visibilityState === 'visible') void check()
  }

  interval = win.setInterval(() => void check(), intervalMs)
  doc.addEventListener('visibilitychange', onVisible)
  win.addEventListener('focus', onVisible)
  void check()
  return stop
}
