import type { Page } from '@playwright/test'
import {
  appErrors,
  createRoom,
  expect,
  messageRow,
  sendMessage,
  test,
  uniqueName,
  waitConnected,
} from '../fixtures'

interface TranslationMockConfig {
  defaultDetected?: string
  detectByText?: Record<string, string>
  translatePrefix?: string
  availability?: string
  failFirstCreate?: boolean
  activationFirstCreate?: boolean
  failWorker?: boolean
}

function installTranslationMock(arg: TranslationMockConfig) {
  const detectByText = arg.detectByText ?? {}
  const defaultDetected = arg.defaultDetected ?? 'fr'
  const prefix = arg.translatePrefix ?? '[tr] '
  const mock = {
    cfg: arg,
    detectCalls: [] as string[],
    translateCalls: [] as string[],
    createCalls: [] as Array<{ sourceLanguage?: string; targetLanguage?: string }>,
    availabilityCalls: 0,
    createCount: 0,
  }
  ;(window as unknown as { __translationMock: typeof mock }).__translationMock = mock

  class MockLanguageDetector {
    static async create() {
      return new MockLanguageDetector()
    }
    async detect(text: string) {
      mock.detectCalls.push(text)
      const language = Object.prototype.hasOwnProperty.call(detectByText, text)
        ? detectByText[text]
        : defaultDetected
      if (!language) return []
      return [{ detectedLanguage: language, confidence: 0.99 }]
    }
    destroy() {}
  }
  Object.defineProperty(globalThis, 'LanguageDetector', {
    configurable: true,
    value: MockLanguageDetector,
  })

  class MockTranslator {
    static async availability(options: { sourceLanguage?: string; targetLanguage?: string }) {
      mock.availabilityCalls += 1
      mock.createCalls.push({
        sourceLanguage: options?.sourceLanguage,
        targetLanguage: options?.targetLanguage,
      })
      return arg.availability ?? 'available'
    }
    static async create(options: { sourceLanguage?: string; targetLanguage?: string }) {
      mock.createCalls.push({
        sourceLanguage: options?.sourceLanguage,
        targetLanguage: options?.targetLanguage,
      })
      mock.createCount += 1
      if (arg.activationFirstCreate && mock.createCount === 1) {
        throw new Error('Language pack download requires user activation')
      }
      if (arg.failFirstCreate && mock.createCount === 1) {
        throw new Error('Mock translation failed')
      }
      return {
        async translate(text: string) {
          mock.translateCalls.push(text)
          return `${prefix}${text}`
        },
        destroy() {},
      }
    }
  }
  Object.defineProperty(globalThis, 'Translator', {
    configurable: true,
    value: MockTranslator,
  })

  if (arg.failWorker) {
    class MockWorker {
      listeners: Record<string, (event: unknown) => void> = {}
      addEventListener(type: string, fn: (event: unknown) => void) {
        this.listeners[type] = fn
      }
      postMessage() {
        const onError = this.listeners.error
        if (onError) queueMicrotask(() => onError({ message: 'mock worker failure' }))
      }
      terminate() {}
    }
    Object.defineProperty(globalThis, 'Worker', {
      configurable: true,
      value: MockWorker,
    })
  }
}

function translationScript(config: TranslationMockConfig) {
  return { fn: installTranslationMock, arg: config }
}

async function openSettings(page: Page) {
  const link = page.locator('[data-testid="rail-settings-link"]')
  const panel = page.locator('[data-testid="settings-page"]')
  // On first load with an existing active room, the index route can redirect
  // to that room just after connect; retry the click if it won the race.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await link.click()
    try {
      await expect(panel).toBeVisible({ timeout: 3_000 })
      return
    } catch {
      // retry once the startup redirect has settled
    }
  }
  await expect(panel).toBeVisible({ timeout: 30_000 })
}

function settingsErrors(errors: string[]): string[] {
  return appErrors(errors).filter(
    (line) => !/Hydration failed because the server rendered HTML/i.test(line),
  )
}

async function enableTranslation(page: Page, target: string) {
  await openSettings(page)
  const toggle = page.locator('[data-testid="settings-translation-enabled"]')
  if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await page.locator('[data-testid="settings-translation-target"]').selectOption(target)
  await expect(page.locator('[data-testid="settings-translation-target"]')).toHaveValue(target)
}

async function currentIdentityName(page: Page): Promise<string> {
  const button = page.locator('[data-testid="identity-menu-button"]')
  const label = await button.getAttribute('aria-label')
  const match = label?.match(/: (.*) \(@/)
  if (match) return match[1]
  const text = await button.innerText()
  return text.split('\n')[0].trim()
}

async function createAndSwitchIdentity(page: Page, name: string) {
  const modal = page.locator('[data-testid="switch-identity-modal"]')
  await page.locator('[data-testid="identity-menu-button"]').click()
  await page.locator('[data-testid="identity-switch-button"]').click()
  await expect(modal).toBeVisible()
  await page.locator('[data-testid="new-identity-name-input"]').fill(name)
  await page.locator('[data-testid="create-identity-button"]').click()
  await expect(modal).toContainText(name, { timeout: 15_000 })
  await page.keyboard.press('Escape')
  await expect(modal).toBeHidden()
  await expect
    .poll(() => currentIdentityName(page), { timeout: 15_000 })
    .toBe(name)
}

async function switchBackToIdentity(page: Page, name: string) {
  const modal = page.locator('[data-testid="switch-identity-modal"]')
  await page.locator('[data-testid="identity-menu-button"]').click()
  await page.locator('[data-testid="identity-switch-button"]').click()
  await expect(modal).toBeVisible()
  // A freshly created room has exactly two identities: current + kept owner.
  // Select the kept row by its Switch button rather than by display name.
  const switchButtons = modal.locator('[data-testid^="switch-identity-"]')
  await expect(switchButtons).toHaveCount(1)
  await switchButtons.first().click()
  await expect(modal).toBeHidden({ timeout: 15_000 })
  await expect
    .poll(() => currentIdentityName(page), { timeout: 15_000 })
    .toBe(name)
}

async function sendCommitted(page: Page, body: string): Promise<string> {
  await sendMessage(page, body)
  await expect(page.locator('[data-testid^="message-item-outbox-"]')).toHaveCount(0, {
    timeout: 20_000,
  })
  const rows = page.locator('[data-testid^="message-item-"]').filter({ hasText: body })
  await expect(rows.last()).toBeVisible()
  const testId = await rows.last().getAttribute('data-testid')
  return testId!.replace(/^message-item-/, '')
}

interface RoomWithIncoming {
  roomId: string
  roomName: string
  ownId: string
  incomingIds: string[]
  ownerName: string
  otherName: string
}

async function createRoomWithIncoming(
  page: Page,
  ownText: string,
  incomingTexts: string[],
): Promise<RoomWithIncoming> {
  const roomName = uniqueName('Translate Room')
  const { id: roomId } = await createRoom(page, { name: roomName })
  await expect(page.locator('[data-testid="identity-menu-button"]')).toHaveAttribute(
    'aria-label',
    new RegExp(`^Your identity in ${roomName}:`),
  )
  const ownerName = await currentIdentityName(page)
  const ownId = await sendCommitted(page, ownText)
  const otherName = uniqueName('Translator Other')
  await createAndSwitchIdentity(page, otherName)
  const incomingIds: string[] = []
  for (const text of incomingTexts) incomingIds.push(await sendCommitted(page, text))
  await switchBackToIdentity(page, ownerName)
  return { roomId, roomName, ownId, incomingIds, ownerName, otherName }
}

async function returnToRoom(page: Page, roomId: string, roomName: string) {
  await page.locator(`[data-testid="room-item-${roomId}"]`).click()
  await expect(page.locator('h1').filter({ hasText: roomName }).first()).toBeVisible({
    timeout: 15_000,
  })
}

async function mockCalls(page: Page) {
  return page.evaluate(() => {
    const mock = (
      window as unknown as {
        __translationMock: {
          detectCalls: string[]
          translateCalls: string[]
          createCalls: Array<{ sourceLanguage?: string; targetLanguage?: string }>
        }
      }
    ).__translationMock
    return {
      detectCalls: mock.detectCalls.slice(),
      translateCalls: mock.translateCalls.slice(),
      createCalls: mock.createCalls.slice(),
    }
  })
}

test.describe('on-device translation', () => {
  test('settings detect the native engine, enable/target persist across reload', async ({
    openApp,
  }) => {
    const session = await openApp({
      origin: 'main',
      initScripts: [translationScript({})],
    })
    const { page } = session
    try {
      await openSettings(page)
      const engine = page.locator('[data-testid="settings-translation-engine"]')
      await expect(engine).toContainText('Browser Translator API (on-device)')
      await expect(page.locator('[data-testid="settings-translation-iframe-note"]')).toHaveCount(0)
      await expect(page.locator('[data-testid="settings-translation-insecure-note"]')).toHaveCount(0)

      const toggle = page.locator('[data-testid="settings-translation-enabled"]')
      await expect(toggle).toHaveAttribute('aria-checked', 'false')
      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-checked', 'true')
      await page.locator('[data-testid="settings-translation-target"]').selectOption('vi')
      const stored = await page.evaluate(() =>
        window.localStorage.getItem('better-river-translation-settings'),
      )
      expect(JSON.parse(stored ?? '{}')).toEqual({ enabled: true, targetLanguage: 'vi' })

      await page.reload({ waitUntil: 'domcontentloaded' })
      await waitConnected(page)
      await expect(page.locator('[data-testid="settings-page"]')).toBeVisible()
      await expect(page.locator('[data-testid="settings-translation-enabled"]')).toHaveAttribute(
        'aria-checked',
        'true',
      )
      await expect(page.locator('[data-testid="settings-translation-target"]')).toHaveValue('vi')
      await expect(page.locator('[data-testid="settings-translation-engine"]')).toContainText(
        'Browser Translator API (on-device)',
      )
      expect(settingsErrors(session.errors)).toEqual([])
    } finally {
      await session.close()
    }
  })

  test('translates incoming messages, toggles original, skips own and already-target, dedupes', async ({
    openApp,
  }) => {
    const ownText = 'Mon message personnel a moi'
    const frenchText = 'Bonjour tout le monde depuis Paris'
    const vietText = 'Xin chao moi nguoi o day'
    const duplicateText = 'Merci beaucoup pour votre aide'
    const prefix = '[vi] '
    const session = await openApp({
      origin: 'main',
      initScripts: [
        translationScript({
          defaultDetected: 'fr',
          detectByText: {
            [ownText]: 'fr',
            [frenchText]: 'fr',
            [vietText]: 'vi',
            [duplicateText]: 'fr',
          },
          translatePrefix: prefix,
        }),
      ],
    })
    const { page } = session
    try {
      const setup = await createRoomWithIncoming(page, ownText, [
        frenchText,
        vietText,
        duplicateText,
        duplicateText,
      ])
      const [frenchId, vietId, dup1Id, dup2Id] = setup.incomingIds
      await enableTranslation(page, 'vi')
      await returnToRoom(page, setup.roomId, setup.roomName)

      // Incoming foreign message is translated with status + Show original toggle.
      const frenchRow = messageRow(page, frenchId)
      await expect(frenchRow).toContainText(`${prefix}${frenchText}`, { timeout: 20_000 })
      const status = page.locator(`[data-testid="message-translation-status-${frenchId}"]`)
      await expect(status).toBeVisible()
      await expect(status).toContainText('Translated from French')
      const toggle = page.locator(`[data-testid="message-translation-toggle-${frenchId}"]`)
      await expect(toggle).toHaveText('Show original')
      await toggle.click()
      await expect(frenchRow).toContainText(frenchText)
      await expect(frenchRow).not.toContainText(`${prefix}${frenchText}`)
      await expect(toggle).toHaveText('Show translation')
      await toggle.click()
      await expect(frenchRow).toContainText(`${prefix}${frenchText}`)
      await expect(toggle).toHaveText('Show original')

      // Own message is skipped: no translation UI and no detect/translate calls.
      await expect(page.locator(`[data-testid="message-translation-status-${setup.ownId}"]`)).toHaveCount(0)
      await expect(messageRow(page, setup.ownId)).toContainText(ownText)

      // Message already in target language stays untouched: no status, no translate call.
      await expect(page.locator(`[data-testid="message-translation-status-${vietId}"]`)).toHaveCount(0)
      await expect(messageRow(page, vietId)).toContainText(vietText)

      // Duplicate text shares one detection and one translation.
      await expect(messageRow(page, dup1Id)).toContainText(`${prefix}${duplicateText}`)
      await expect(messageRow(page, dup2Id)).toContainText(`${prefix}${duplicateText}`)
      await expect(page.locator(`[data-testid="message-translation-status-${dup1Id}"]`)).toBeVisible()
      await expect(page.locator(`[data-testid="message-translation-status-${dup2Id}"]`)).toBeVisible()

      const calls = await mockCalls(page)
      expect(calls.detectCalls).not.toContain(ownText)
      expect(calls.translateCalls).not.toContain(ownText)
      expect(calls.translateCalls).not.toContain(vietText)
      expect(calls.detectCalls).toContain(vietText)
      expect(calls.translateCalls.filter((text) => text === frenchText)).toHaveLength(1)
      expect(calls.detectCalls.filter((text) => text === duplicateText)).toHaveLength(1)
      expect(calls.translateCalls.filter((text) => text === duplicateText)).toHaveLength(1)

      expect(settingsErrors(session.errors)).toEqual([])
    } finally {
      await session.close()
    }
  })

  test('translation error state shows Retry and recovers on retry', async ({ openApp }) => {
    const otherText = 'Le message qui echoue une fois'
    const prefix = '[ok] '
    const session = await openApp({
      origin: 'main',
      initScripts: [
        translationScript({
          defaultDetected: 'fr',
          detectByText: { [otherText]: 'fr' },
          translatePrefix: prefix,
          failFirstCreate: true,
          failWorker: true,
        }),
      ],
    })
    const { page } = session
    try {
      const setup = await createRoomWithIncoming(page, 'Mon message sans erreur', [otherText])
      const messageId = setup.incomingIds[0]
      await enableTranslation(page, 'en')
      await returnToRoom(page, setup.roomId, setup.roomName)

      const error = page.locator(`[data-testid="message-translation-error-${messageId}"]`)
      await expect(error).toBeVisible({ timeout: 20_000 })
      await expect(error).toContainText('Translation unavailable')
      await expect(messageRow(page, messageId)).toContainText(otherText)

      const retry = page.locator(`[data-testid="message-translation-retry-${messageId}"]`)
      await expect(retry).toHaveText('Retry')
      await retry.click()
      await expect(
        page.locator(`[data-testid="message-translation-status-${messageId}"]`),
      ).toBeVisible({ timeout: 20_000 })
      await expect(messageRow(page, messageId)).toContainText(`${prefix}${otherText}`)
      await expect(error).toHaveCount(0)

      expect(settingsErrors(session.errors)).toEqual([])
    } finally {
      await session.close()
    }
  })

  test('direct messages reuse translation with dm testids', async ({ openApp }) => {
    const ownRoomText = 'Mon message dans le salon'
    const otherRoomText = 'Un autre message dans le salon'
    const dmText = 'Bonjour en message prive'
    const prefix = '[dm] '
    const session = await openApp({
      origin: 'main',
      initScripts: [
        translationScript({
          defaultDetected: 'fr',
          detectByText: { [dmText]: 'fr' },
          translatePrefix: prefix,
        }),
      ],
    })
    const { page } = session
    try {
      const roomName = uniqueName('DM Translate Room')
      const { id: roomId } = await createRoom(page, { name: roomName })
      await expect(page.locator('[data-testid="identity-menu-button"]')).toHaveAttribute(
        'aria-label',
        new RegExp(`^Your identity in ${roomName}:`),
      )
      const ownerName = await currentIdentityName(page)
      const ownMsgId = await sendCommitted(page, ownRoomText)

      const otherName = uniqueName('DM Translator Other')
      await createAndSwitchIdentity(page, otherName)

      // As the other identity, open a DM with the owner from the owner's message avatar.
      await page.locator(`[data-testid="message-avatar-${ownMsgId}"]`).click()
      await page.locator(`[data-testid="message-avatar-message-${ownMsgId}"]`).click()
      await expect(page).toHaveURL(/#\/dm\//, { timeout: 15_000 })
      await expect(page.locator('[data-testid="dm-header"]')).toBeVisible()
      await page.locator('[data-testid="dm-input"]').fill(dmText)
      await page.locator('[data-testid="dm-send-button"]').click()
      const sentRow = page.locator('[data-testid^="dm-message-"]').filter({ hasText: dmText }).last()
      await expect(sentRow).toBeVisible({ timeout: 15_000 })
      await expect(page.locator('[data-testid^="dm-message-outbox-"]')).toHaveCount(0, {
        timeout: 20_000,
      })
      const dmId = (await sentRow.getAttribute('data-testid'))!.replace(/^dm-message-/, '')

      // Back in the room, leave a message from the other identity and switch to the owner.
      await page.locator('[data-testid="rail-tab-rooms"]').click()
      await page.locator(`[data-testid="room-item-${roomId}"]`).click()
      await expect(page.locator('h1').filter({ hasText: roomName }).first()).toBeVisible()
      const otherMsgId = await sendCommitted(page, otherRoomText)
      await switchBackToIdentity(page, ownerName)

      await enableTranslation(page, 'vi')
      await returnToRoom(page, roomId, roomName)
      await page.locator(`[data-testid="message-avatar-${otherMsgId}"]`).click()
      await page.locator(`[data-testid="message-avatar-message-${otherMsgId}"]`).click()
      await expect(page).toHaveURL(/#\/dm\//, { timeout: 15_000 })

      const dmRow = page.locator(`[data-testid="dm-message-${dmId}"]`)
      await expect(dmRow).toContainText(`${prefix}${dmText}`, { timeout: 20_000 })
      const status = page.locator(`[data-testid="dm-translation-status-${dmId}"]`)
      await expect(status).toBeVisible()
      await expect(status).toContainText('Translated from French')
      const toggle = page.locator(`[data-testid="dm-translation-toggle-${dmId}"]`)
      await expect(toggle).toHaveText('Show original')
      await toggle.click()
      await expect(dmRow).toContainText(dmText)
      await expect(dmRow).not.toContainText(`${prefix}${dmText}`)
      await toggle.click()
      await expect(dmRow).toContainText(`${prefix}${dmText}`)

      expect(settingsErrors(session.errors)).toEqual([])
    } finally {
      await session.close()
    }
  })

  test('activation-required state surfaces Download language pack and succeeds on retry', async ({
    openApp,
  }) => {
    const otherText = 'Le message qui demande activation'
    const prefix = '[act] '
    const session = await openApp({
      origin: 'main',
      initScripts: [
        translationScript({
          defaultDetected: 'fr',
          detectByText: { [otherText]: 'fr' },
          translatePrefix: prefix,
          availability: 'downloadable',
          activationFirstCreate: true,
        }),
      ],
    })
    const { page } = session
    try {
      const setup = await createRoomWithIncoming(page, 'Mon message sans activation', [otherText])
      const messageId = setup.incomingIds[0]
      await enableTranslation(page, 'en')
      await returnToRoom(page, setup.roomId, setup.roomName)

      const activation = page.locator(`[data-testid="message-translation-activation-${messageId}"]`)
      await expect(activation).toBeVisible({ timeout: 20_000 })
      const enable = page.locator(`[data-testid="message-translation-enable-${messageId}"]`)
      await expect(enable).toHaveText('Download language pack')
      await expect(messageRow(page, messageId)).toContainText(otherText)

      await enable.click()
      await expect(
        page.locator(`[data-testid="message-translation-status-${messageId}"]`),
      ).toBeVisible({ timeout: 20_000 })
      await expect(messageRow(page, messageId)).toContainText(`${prefix}${otherText}`)
      await expect(activation).toHaveCount(0)

      expect(settingsErrors(session.errors)).toEqual([])
    } finally {
      await session.close()
    }
  })
})
