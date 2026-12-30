import {
  appErrors,
  createRoom,
  expect,
  test,
  uniqueName,
  waitConnected,
} from '../fixtures'

async function openSettings(page: import('@playwright/test').Page) {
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

async function reloadAndWait(page: import('@playwright/test').Page) {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitConnected(page)
}

test.describe('settings', () => {
  test('route, about links, translation controls and network reconnect', async ({ app }) => {
    const { page } = app
    await openSettings(page)

    const source = page.locator('[data-testid="about-source-link"]')
    await expect(source).toHaveAttribute(
      'href',
      'https://tangled.org/taquangkhoi.tngl.sh/better-river',
    )
    await expect(source).toHaveAttribute('target', '_blank')
    await expect(source).toHaveAttribute('rel', /(^|\s)noreferrer(\s|$)/)
    await expect(source).toContainText('Source code on Tangled')
    await expect(page.getByRole('link', { name: 'freenet.org', exact: true })).toHaveAttribute(
      'href',
      'https://freenet.org',
    )
    await expect(page.getByRole('link', { name: 'GitHub', exact: true })).toHaveAttribute(
      'href',
      'https://github.com/freenet/river',
    )

    // Translation section: defaults, target select, engine label, conditional notes.
    const translationSwitch = page.locator('[data-testid="settings-translation-enabled"]')
    await expect(translationSwitch).toHaveAttribute('aria-checked', 'false')
    const target = page.locator('[data-testid="settings-translation-target"]')
    await expect(target).toHaveValue('en')
    const engine = page.locator('[data-testid="settings-translation-engine"]')
    await expect(engine).toContainText(/Engine:/)
    await expect(engine).toContainText(
      /(Browser Translator API|Transformers\.js WASM fallback|Unavailable)/,
    )
    // Top-level localhost is a secure context and not framed.
    await expect(page.locator('[data-testid="settings-translation-iframe-note"]')).toHaveCount(0)
    await expect(page.locator('[data-testid="settings-translation-insecure-note"]')).toHaveCount(0)

    await translationSwitch.click()
    await expect(translationSwitch).toHaveAttribute('aria-checked', 'true')
    await target.selectOption('vi')
    const stored = await page.evaluate(() =>
      window.localStorage.getItem('better-river-translation-settings'),
    )
    expect(JSON.parse(stored ?? '{}')).toEqual({ enabled: true, targetLanguage: 'vi' })

    await reloadAndWait(page)
    await expect(page.locator('[data-testid="settings-page"]')).toBeVisible()
    await expect(page.locator('[data-testid="settings-translation-enabled"]')).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await expect(page.locator('[data-testid="settings-translation-target"]')).toHaveValue('vi')
    await expect(page.locator('[data-testid="settings-translation-engine"]')).toContainText('Engine:')

    // Network: reconnect cycles through the real bridge and returns to Connected.
    const reconnect = page.locator('[data-testid="settings-reconnect-button"]')
    await expect(reconnect).toBeEnabled()
    await reconnect.click()
    await expect(page.getByText('Reconnected to local node')).toBeVisible({ timeout: 30_000 })
    await expect(reconnect).toBeEnabled({ timeout: 30_000 })
    await expect(reconnect).toHaveText('Reconnect')
    const status = page.locator('[data-testid="connection-status"]')
    await expect(status).toHaveAttribute('title', 'Network: Connected')
    expect((await status.innerText()).trim()).toBe('Connected')

    expect(settingsErrors(app.errors)).toEqual([])
  })

  test('profile display name saves, rejects empty, and persists across reload', async ({ app }) => {
    const { page } = app
    await createRoom(page, { name: uniqueName('Settings Profile Room') })
    await openSettings(page)

    const input = page.locator('[data-testid="settings-display-name-input"]')
    const save = page.locator('[data-testid="settings-profile-save"]')
    await expect(input).toBeVisible()

    await input.fill('')
    await save.click()
    await expect(page.getByRole('alert').filter({ hasText: 'Display name cannot be empty.' })).toBeVisible()
    await expect(input).toHaveAttribute('aria-invalid', 'true')

    const newName = uniqueName('E2E Profile')
    await input.fill(newName)
    await save.click()
    await expect(page.getByText('Display name updated')).toBeVisible({ timeout: 15_000 })
    await expect(input).toHaveValue(newName)
    await expect(page.locator('[data-testid="settings-page"]')).toContainText(newName)

    await reloadAndWait(page)
    await expect(page.locator('[data-testid="settings-page"]')).toBeVisible()
    await expect(page.locator('[data-testid="settings-display-name-input"]')).toHaveValue(newName)

    expect(settingsErrors(app.errors)).toEqual([])
  })

  test('appearance theme and accent persist across reload and rail toggle cycles theme', async ({
    app,
  }) => {
    const { page } = app
    await openSettings(page)
    const html = page.locator('html')

    await page.locator('[data-testid="theme-option-dark"]').click()
    await expect(html).toHaveClass(/dark/)
    await expect(page.locator('[data-testid="theme-option-dark"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('dark')

    await reloadAndWait(page)
    await expect(page.locator('[data-testid="settings-page"]')).toBeVisible()
    await expect(html).toHaveClass(/dark/)
    await expect(page.locator('[data-testid="theme-option-dark"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    await page.locator('[data-testid="theme-option-light"]').click()
    await expect(html).toHaveClass(/light/)
    await expect(html).not.toHaveClass(/dark/)
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('light')

    await reloadAndWait(page)
    await expect(html).toHaveClass(/light/)
    await expect(html).not.toHaveClass(/dark/)
    await expect(page.locator('[data-testid="theme-option-light"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    await page.locator('[data-testid="theme-option-auto"]').click()
    await expect(page.locator('[data-testid="theme-option-auto"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('auto')

    // Accent options set data-accent and survive a reload.
    await page.locator('[data-testid="accent-option-violet"]').click()
    await expect(html).toHaveAttribute('data-accent', 'violet')
    await expect(page.locator('[data-testid="accent-option-violet"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(await page.evaluate(() => localStorage.getItem('river-accent'))).toBe('violet')

    await reloadAndWait(page)
    await expect(page.locator('[data-testid="settings-page"]')).toBeVisible()
    await expect(html).toHaveAttribute('data-accent', 'violet')
    await expect(page.locator('[data-testid="accent-option-violet"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    // Rail theme toggle cycles auto -> light -> dark -> auto and persists each choice.
    const toggle = page.locator('[data-testid="theme-toggle"]')
    await expect(toggle).toBeVisible()
    await toggle.click()
    await expect(toggle).toHaveAttribute('title', 'Theme: Light')
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('light')
    await toggle.click()
    await expect(toggle).toHaveAttribute('title', 'Theme: Dark')
    await expect(html).toHaveClass(/dark/)
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('dark')
    await toggle.click()
    await expect(toggle).toHaveAttribute('title', 'Theme: Auto')
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('auto')

    expect(settingsErrors(app.errors)).toEqual([])
  })

  test('notifications preferences persist and room notification modal saves from header and rail', async ({
    openApp,
  }) => {
    const session = await openApp({
      origin: 'main',
      initScripts: [
        {
          fn: () => {
            const state = {
              permission: 'default',
              shown: [] as Array<{ title: string; body?: string; tag?: string }>,
            }
            ;(window as unknown as { __e2eNotifications: typeof state }).__e2eNotifications =
              state
            class MockNotification {
              onclick: (() => void) | null = null
              static get permission() {
                return state.permission
              }
              static async requestPermission() {
                state.permission = 'granted'
                return 'granted'
              }
              constructor(title: string, options?: { body?: string; tag?: string }) {
                state.shown.push({ title, body: options?.body, tag: options?.tag })
              }
              close() {}
            }
            Object.defineProperty(window, 'Notification', {
              configurable: true,
              value: MockNotification,
            })
          },
        },
      ],
    })
    const { page } = session
    try {
      const { id } = await createRoom(page, { name: uniqueName('Settings Notify Room') })
      await openSettings(page)

      const mentions = page.locator('[data-testid="settings-notification-mentions"]')
      const direct = page.locator('[data-testid="settings-notification-directMessages"]')
      const invites = page.locator('[data-testid="settings-notification-roomInvites"]')
      const desktop = page.locator('[data-testid="settings-notification-desktop"]')
      await expect(mentions).toHaveAttribute('aria-checked', 'true')
      await expect(direct).toHaveAttribute('aria-checked', 'true')
      await expect(invites).toHaveAttribute('aria-checked', 'true')
      await expect(desktop).toHaveAttribute('aria-checked', 'false')

      const permissionText = page.locator('[data-testid="settings-notification-permission"]')
      await expect(permissionText).toContainText('not set up yet')
      const enable = page.locator('[data-testid="settings-notification-enable"]')
      await expect(enable).toBeVisible()

      // The enable button requests permission; the mock grants it.
      await enable.click()
      await expect(permissionText).toContainText('Desktop notifications are enabled.')
      await expect(enable).toHaveCount(0)

      // Turning desktop on keeps it enabled now that permission is granted.
      await desktop.click()
      await expect(desktop).toHaveAttribute('aria-checked', 'true')
      await expect(permissionText).toContainText('Desktop notifications are enabled.')

      await mentions.click()
      await expect(mentions).toHaveAttribute('aria-checked', 'false')
      await invites.click()
      await expect(invites).toHaveAttribute('aria-checked', 'false')

      await page.locator('[data-testid="settings-notification-test"]').click()
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              (window as unknown as { __e2eNotifications: { shown: unknown[] } })
                .__e2eNotifications.shown.length,
          ),
        )
        .toBe(1)
      const shown = await page.evaluate(
        () =>
          (window as unknown as {
            __e2eNotifications: { shown: Array<{ title: string; body?: string; tag?: string }> }
          }).__e2eNotifications.shown,
      )
      expect(shown[0].title).toBe('Better River')
      expect(shown[0].tag).toBe('test')

      await page.locator('[data-testid="settings-notifications-save"]').click()
      await expect(page.getByText('Notification preferences saved')).toBeVisible()
      const savedPrefs = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('better-river-notification-settings') ?? '{}'),
      )
      expect(savedPrefs).toEqual({
        mentions: false,
        directMessages: true,
        roomInvites: false,
        desktop: true,
      })

      await reloadAndWait(page)
      await expect(page.locator('[data-testid="settings-page"]')).toBeVisible()
      await expect(page.locator('[data-testid="settings-notification-mentions"]')).toHaveAttribute(
        'aria-checked',
        'false',
      )
      await expect(
        page.locator('[data-testid="settings-notification-directMessages"]'),
      ).toHaveAttribute('aria-checked', 'true')
      await expect(
        page.locator('[data-testid="settings-notification-roomInvites"]'),
      ).toHaveAttribute('aria-checked', 'false')
      await expect(page.locator('[data-testid="settings-notification-desktop"]')).toHaveAttribute(
        'aria-checked',
        'true',
      )

      // Room notification modal via room header bell.
      await page.locator(`[data-testid="room-item-${id}"]`).click()
      await expect(page.locator('[data-testid="room-notifications-button"]')).toBeVisible()
      await page.locator('[data-testid="room-notifications-button"]').click()
      const modal = page.locator('[data-testid="notification-modal"]')
      await expect(modal).toBeVisible()
      await expect(page.locator('[data-testid="notification-level-all"]')).toBeChecked()
      await modal.getByText('Muted', { exact: true }).click()
      await expect(page.locator('[data-testid="notification-level-none"]')).toBeChecked()
      await page.locator('[data-testid="notification-save"]').click()
      await expect(modal).toBeHidden()
      await expect(page.getByText('Notification settings saved')).toBeVisible()
      const roomPrefs = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('better-river-room-notifications') ?? '{}'),
      )
      expect(roomPrefs[id]?.level).toBe('none')

      await reloadAndWait(page)
      await expect(page.locator('[data-testid="room-notifications-button"]')).toBeVisible()
      await page.locator('[data-testid="room-notifications-button"]').click()
      await expect(modal).toBeVisible()
      await expect(page.locator('[data-testid="notification-level-none"]')).toBeChecked()
      await page.keyboard.press('Escape')
      await expect(modal).toBeHidden()

      // Room notification modal via rail room actions menu.
      await page.locator(`[data-testid="room-actions-${id}"]`).click()
      await page.getByRole('menuitem', { name: 'Notifications' }).click()
      await expect(modal).toBeVisible()
      await modal.getByText('Only @mentions', { exact: true }).click()
      await expect(page.locator('[data-testid="notification-level-mentions"]')).toBeChecked()
      await page.locator('[data-testid="notification-save"]').click()
      await expect(modal).toBeHidden()
      const updatedPrefs = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('better-river-room-notifications') ?? '{}'),
      )
      expect(updatedPrefs[id]?.level).toBe('mentions')

      expect(settingsErrors(session.errors)).toEqual([])
    } finally {
      await session.close()
    }
  })

  test('privacy manage identities opens the switch identity modal and export copies a token', async ({
    app,
  }) => {
    const { page } = app
    await createRoom(page, { name: uniqueName('Settings Privacy Room') })
    await openSettings(page)

    // Export identity copies the armored token to the clipboard and confirms with a toast.
    await page.locator('[data-testid="settings-export-identity"]').click()
    await expect(page.getByText('Identity copied to clipboard')).toBeVisible({ timeout: 15_000 })
    const clip = await page.evaluate(() => navigator.clipboard.readText())
    expect(clip).toContain('-----BEGIN RIVER IDENTITY-----')

    // Manage identities opens the switch identity modal, which also shows the export token.
    await page.locator('[data-testid="settings-manage-identities"]').click()
    const modal = page.locator('[data-testid="switch-identity-modal"]')
    await expect(modal).toBeVisible()
    await expect(page.locator('[data-testid="export-identity-explainer"]')).toBeVisible()
    const token = page.locator('[data-testid="export-identity-token"]')
    await expect(token).toBeVisible({ timeout: 15_000 })
    await expect(token).toHaveValue(/^-----BEGIN RIVER IDENTITY-----/)
    await expect(page.locator('[data-testid="export-identity-copy"]')).toBeEnabled()
    await page.keyboard.press('Escape')
    await expect(modal).toBeHidden()

    expect(settingsErrors(app.errors)).toEqual([])
  })
})
