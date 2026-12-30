import { existsSync, readFileSync } from 'node:fs'
import {
  test as base,
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test'
import { fileURLToPath } from 'node:url'

export type TestOrigin = { contractId: string; token: string; key?: string }
export type Origins = { main: TestOrigin; fresh: TestOrigin; visitor: TestOrigin }

const ORIGINS_FILE = () =>
  process.env.E2E_ORIGINS_FILE || fileURLToPath(new URL('./.e2e-origins.json', import.meta.url))

export function loadOrigins(): Origins {
  const file = ORIGINS_FILE()
  if (!existsSync(file)) {
    throw new Error(`missing ${file}; run via Playwright (globalSetup provisions isolated test origins)`)
  }
  return JSON.parse(readFileSync(file, 'utf8')) as Origins
}

export interface AppSession {
  context: BrowserContext
  page: Page
  errors: string[]
  origin: TestOrigin
  close: () => Promise<void>
}

export interface OpenAppOptions {
  origins?: Origins
  origin?: keyof Origins | TestOrigin
  viewport?: { width: number; height: number }
  initScripts?: Array<string | { fn: (...args: any[]) => unknown; arg?: unknown }>
  goto?: string | null
  waitConnected?: boolean
  hasTouch?: boolean
  isMobile?: boolean
  deviceScaleFactor?: number
  userAgent?: string
  storageState?: Awaited<ReturnType<BrowserContext['storageState']>>
}

export const APP_URL = process.env.BR_APP_URL || 'http://localhost:3000'

const KNOWN_NOISE = [
  /tree hydrated but some attributes/i,
  /favicon/i,
  /\[vite\]/i,
  /React DevTools/i,
  /Download the React DevTools/i,
]

export function appErrors(errors: string[]): string[] {
  return errors.filter((line) => !KNOWN_NOISE.some((pattern) => pattern.test(line)))
}

export async function waitConnected(page: Page, timeout = 30_000) {
  await page.waitForFunction(
    () => {
      const el = document.querySelector('[data-testid="connection-status"]')
      return el?.getAttribute('title') === 'Network: Connected'
    },
    null,
    { timeout },
  )
}

export async function openApp(browser: Browser, options: OpenAppOptions = {}): Promise<AppSession> {
  const origins = options.origins ?? loadOrigins()
  const origin = typeof options.origin === 'object'
    ? options.origin
    : origins[options.origin ?? 'main']
  const context = await browser.newContext({
    viewport: options.viewport ?? { width: 1280, height: 800 },
    permissions: ['clipboard-read', 'clipboard-write'],
    hasTouch: options.hasTouch,
    isMobile: options.isMobile,
    deviceScaleFactor: options.deviceScaleFactor,
    userAgent: options.userAgent,
    storageState: options.storageState,
    locale: 'en-US',
    timezoneId: 'UTC',
  })
  await context.addInitScript((token: string) => {
    ;(window as unknown as { __FREENET_AUTH_TOKEN__?: string }).__FREENET_AUTH_TOKEN__ = token
  }, origin.token)
  for (const script of options.initScripts ?? []) {
    if (typeof script === 'string') await context.addInitScript({ content: script })
    else await context.addInitScript(script.fn as (...args: any[]) => any, script.arg)
  }
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`)
  })
  const target = options.goto ?? '/'
  await page.goto(`${APP_URL}${target}`, { waitUntil: 'domcontentloaded' })
  if (options.waitConnected !== false) {
    await waitConnected(page)
    if (target === '/') {
      // With joined rooms the index route redirects to the first room shortly
      // after becoming Connected; wait for that to settle so callers clicking
      // rail links do not race the redirect.
      await page.waitForFunction(
        () => {
          const hash = window.location.hash
          if (hash.startsWith('#/room/')) {
            return Boolean(document.querySelector('[data-testid="message-input"]'))
          }
          if (hash.startsWith('#/public-room')) {
            return Boolean(document.querySelector('[data-testid="viewed-room"]'))
          }
          const empty = document.querySelector('[data-testid="home-empty"]')
          return (empty?.textContent ?? '').includes('No rooms yet')
        },
        null,
        { timeout: 30_000 },
      )
    }
  }
  const close = async () => {
    await context.close().catch(() => {})
  }
  return { context, page, errors, origin, close }
}

export const test = base.extend<{
  origins: Origins
  openApp: (options?: OpenAppOptions) => Promise<AppSession>
  app: AppSession
  freshApp: AppSession
}>({
  origins: async ({}, use) => {
    await use(loadOrigins())
  },
  openApp: async ({ browser, origins }, use) => {
    await use((options = {}) => openApp(browser, { ...options, origins }))
  },
  app: async ({ openApp }, use) => {
    const session = await openApp({ origin: 'main' })
    await use(session)
    await session.close()
  },
  freshApp: async ({ openApp }, use) => {
    const session = await openApp({ origin: 'fresh' })
    await use(session)
    await session.close()
  },
})

export { expect }

// ---------- UI interaction helpers ----------

export function uniqueName(prefix: string): string {
  return `${prefix} ${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

export function roomIdFromUrl(page: Page): string {
  const match = page.url().match(/#\/room\/([^/?#]+)/) || page.url().match(/\/room\/([^/?#]+)/)
  if (!match) throw new Error(`no room id in URL: ${page.url()}`)
  return decodeURIComponent(match[1])
}

export interface CreateRoomOptions {
  name?: string
  description?: string
  topic?: string
  maxMembers?: number
  listInDiscover?: boolean
  inviteOnly?: boolean
  private?: boolean
  openFromHome?: boolean
}

export async function createRoom(page: Page, options: CreateRoomOptions = {}) {
  const name = options.name ?? uniqueName('E2E Room')
  await page.locator(options.openFromHome ? '[data-testid="home-create-room"]' : '[data-testid="create-room-button"]').click()
  const modal = page.locator('[data-testid="create-room-modal"]')
  await expect(modal).toBeVisible()
  await page.locator('[data-testid="create-room-name-input"]').fill(name)
  if (options.description) await page.locator('[data-testid="create-room-description-input"]').fill(options.description)
  await page
    .locator(`[data-testid="create-room-privacy-${options.private ? 'private' : 'public'}"]`)
    .locator('xpath=ancestor::label[1]')
    .click()
  await page
    .locator(`[data-testid="create-room-admission-${options.inviteOnly ? 'invite_only' : 'open'}"]`)
    .locator('xpath=ancestor::label[1]')
    .click()
  if (options.maxMembers !== undefined) await page.locator('[data-testid="create-room-max-members-input"]').fill(String(options.maxMembers))
  if (options.listInDiscover) await page.locator('[data-testid="create-room-list-in-discover-checkbox"]').check()
  await page.locator('[data-testid="create-room-submit"]').click()
  await expect(modal).toBeHidden({ timeout: 30_000 })
  await page.waitForURL(/#\/room\//, { timeout: 30_000 })
  await expect(page.locator('h1').filter({ hasText: name }).first()).toBeVisible({ timeout: 15_000 })
  return { id: roomIdFromUrl(page), name }
}

export async function openRoomByName(page: Page, name: string) {
  const row = page.locator('[data-testid^="room-item-"]').filter({ hasText: name }).first()
  await expect(row).toBeVisible({ timeout: 15_000 })
  await row.click()
  await expect(page).toHaveURL(/#\/room\//, { timeout: 15_000 })
  const id = decodeURIComponent((await row.getAttribute('data-testid'))!.replace(/^room-item-/, ''))
  return id
}

export async function sendMessage(page: Page, body: string) {
  const input = page.locator('[data-testid="message-input"]')
  await expect(input).toBeVisible({ timeout: 15_000 })
  await input.fill(body)
  await page.locator('[data-testid="send-message-button"]').click()
  const row = page.locator('[data-testid^="message-item-"]').filter({ hasText: body }).last()
  await expect(row).toBeVisible({ timeout: 30_000 })
  // The bridge renders a pending `outbox-<n>` row first and replaces its id once
  // the signed delta commits; callers need the committed message id.
  await page.waitForFunction(
    (text) => {
      const rows = Array.from(document.querySelectorAll('[data-testid^="message-item-"]'))
      return rows.some(
        (el) =>
          !(el.getAttribute('data-testid') ?? '').startsWith('message-item-outbox-') &&
          (el.textContent ?? '').includes(text),
      )
    },
    body,
    { timeout: 30_000 },
  )
  const committed = page
    .locator('[data-testid^="message-item-"]:not([data-testid^="message-item-outbox-"])')
    .filter({ hasText: body })
    .last()
  const testId = await committed.getAttribute('data-testid')
  return testId!.replace(/^message-item-/, '')
}

export function messageRow(page: Page, messageId: string) {
  return page.locator(`[data-testid="message-item-${messageId}"]`)
}

export async function gotoHashRoute(page: Page, route: string) {
  await page.goto(`${APP_URL}/#${route}`, { waitUntil: 'domcontentloaded' })
  await waitConnected(page)
}
