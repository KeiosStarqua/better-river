import test from 'node:test'
import assert from 'node:assert/strict'
import {
  entryScriptFromHtml,
  startVersionWatch,
} from '../src/lib/version-check.ts'

const RAW_INDEX = `<!doctype html><html><head><link rel="stylesheet" href="/v1/contract/web/HY5/assets/index-abc.css"><script type="module" async="" src="/v1/contract/web/HY5/assets/index-OldHash123.js"></script></head><body></body></html>`
const SHELL = `<html><body><iframe id="app" src="/v1/contract/web/HY5/"></iframe></body></html>`

test('extracts the entry script hash from the raw index', () => {
  assert.equal(entryScriptFromHtml(RAW_INDEX), 'assets/index-OldHash123.js')
  assert.equal(
    entryScriptFromHtml(
      `<script src="/v1/contract/web/HY5/assets/index-New_hash-9.js"></script>`,
    ),
    'assets/index-New_hash-9.js',
  )
})

test('ignores stylesheets, shells and unrelated HTML', () => {
  assert.equal(entryScriptFromHtml(SHELL), null)
  assert.equal(
    entryScriptFromHtml(
      `<script type="module" src="/src/main.tsx"></script>`,
    ),
    null,
  )
  assert.equal(entryScriptFromHtml(''), null)
})

function fakeBrowser(currentSrc, htmlByUrl) {
  let visibilityListener = null
  const doc = {
    visibilityState: 'visible',
    querySelectorAll: () => [{ getAttribute: () => currentSrc }],
    addEventListener: (name, fn) => {
      if (name === 'visibilitychange') visibilityListener = fn
    },
    removeEventListener: () => {
      visibilityListener = null
    },
  }
  const win = {
    setInterval: () => 1,
    clearInterval: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  }
  const fetchImpl = async (url, init) => {
    assert.equal(url, '/v1/contract/web/HY5/index.html?__sandbox=1')
    assert.equal(init.cache, 'no-store')
    return { ok: true, text: async () => htmlByUrl }
  }
  return { doc, win, fetchImpl, visibility: () => visibilityListener?.() }
}

test('notifies once when index.html points at a new entry script', async () => {
  const current = '/v1/contract/web/HY5/assets/index-OldHash123.js'
  const { doc, win, fetchImpl } = fakeBrowser(current, RAW_INDEX)
  let calls = 0
  const stop = startVersionWatch(
    () => {
      calls += 1
    },
    { doc, win, fetchImpl, baseUrl: '/v1/contract/web/HY5/', intervalMs: 50 },
  )
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(calls, 0)
  stop()

  const browser = fakeBrowser(
    current,
    `<script src="/v1/contract/web/HY5/assets/index-NewHash456.js"></script>`,
  )
  const stopTwo = startVersionWatch(
    () => {
      calls += 1
    },
    {
      doc: browser.doc,
      win: browser.win,
      fetchImpl: browser.fetchImpl,
      baseUrl: '/v1/contract/web/HY5/',
      intervalMs: 50,
    },
  )
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(calls, 1)
  browser.visibility?.()
  await Promise.resolve()
  assert.equal(calls, 1)
  stopTwo()
})

test('a failing fetch leaves the banner hidden', async () => {
  const browser = fakeBrowser(
    '/v1/contract/web/HY5/assets/index-OldHash123.js',
    RAW_INDEX,
  )
  let calls = 0
  startVersionWatch(
    () => {
      calls += 1
    },
    {
      doc: browser.doc,
      win: browser.win,
      fetchImpl: async () => {
        throw new Error('offline')
      },
      baseUrl: '/v1/contract/web/HY5/',
      intervalMs: 50,
    },
  )
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(calls, 0)
})
