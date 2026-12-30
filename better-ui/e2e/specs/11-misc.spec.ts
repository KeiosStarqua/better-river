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

async function createInviteCode(page: Page): Promise<string> {
  await page.locator('[data-testid="room-more-button"]').click()
  await page.getByRole('menuitem', { name: 'Invite member' }).click()
  const modal = page.locator('[data-testid="invite-member-modal"]')
  await expect(modal).toBeVisible()
  const linkInput = page.locator('#invite-link-field')
  await expect(linkInput).toBeVisible({ timeout: 30_000 })
  await expect
    .poll(async () => linkInput.inputValue(), { timeout: 30_000 })
    .toContain('invitation=')
  const link = await linkInput.inputValue()
  const code = new URL(link).searchParams.get('invitation')
  if (!code) throw new Error(`invite link has no invitation code: ${link}`)
  await page.keyboard.press('Escape')
  await expect(modal).toBeHidden()
  return code
}

async function roomOrder(page: Page, timeout = 15_000): Promise<string[]> {
  await expect(
    page.locator('[data-testid="room-list"] [data-testid^="room-item-"]').first(),
  ).toBeVisible({ timeout })
  return page
    .locator('[data-testid^="room-item-"]')
    .evaluateAll((els) =>
      els.map((el) => (el.getAttribute('data-testid') ?? '').replace(/^room-item-/, '')),
    )
}

// Dev SSR renders non-hash hrefs while the client renders hash links, so a
// full reload logs a known React hydration pageerror in this dev harness.
function appErrorsIgnoringHydration(errors: string[]): string[] {
  return appErrors(errors).filter((line) => !/Hydration failed because/i.test(line))
}

/** Sends a message and waits until the pending outbox row commits under its real id. */
async function sendMessageSettled(page: Page, body: string): Promise<string> {
  await sendMessage(page, body)
  await page.waitForFunction(
    (text) => {
      const rows = Array.from(document.querySelectorAll('[data-testid^="message-item-"]'))
      return rows.some((el) => {
        const testId = el.getAttribute('data-testid') ?? ''
        return (
          !testId.startsWith('message-item-outbox-') &&
          (el.textContent ?? '').includes(text)
        )
      })
    },
    body,
    { timeout: 30_000 },
  )
  const row = page
    .locator('[data-testid^="message-item-"]')
    .filter({ hasText: body })
    .last()
  const testId = await row.getAttribute('data-testid')
  return testId!.replace(/^message-item-/, '')
}

test.describe('misc desktop features', () => {
  test('connection error notice shows detail + reload, status pill is role=status error', async ({
    openApp,
  }) => {
    const session = await openApp({
      origin: 'main',
      waitConnected: false,
      initScripts: [
        {
          fn: () => {
            ;(window as unknown as { __FREENET_WS_URL__?: string }).__FREENET_WS_URL__ =
              'ws://127.0.0.1:9/v1/contract/command?encodingProtocol=native'
          },
          arg: null,
        },
      ],
    })
    const { page } = session
    try {
      const notice = page.locator('[data-testid="connection-error-notice"]')
      await expect(notice).toBeVisible({ timeout: 20_000 })
      await expect(notice).toContainText('Connection error.')
      const detail = notice.locator('p').nth(1)
      await expect(detail).toBeVisible()
      expect((await detail.innerText()).trim().length).toBeGreaterThan(0)

      const reload = page.locator('[data-testid="connection-error-reload"]')
      await expect(reload).toBeVisible()
      await expect(reload).toContainText('Reload page')

      const status = page.locator('[data-testid="connection-status"]')
      await expect(status).toHaveAttribute('role', 'status')
      await expect(status).toHaveAttribute('title', 'Network: Error', { timeout: 15_000 })
      await expect(page.locator('button[data-testid="connection-status"]')).toHaveCount(0)

      await Promise.all([page.waitForEvent('load'), reload.click()])
      await expect(page.locator('[data-testid="connection-error-notice"]')).toBeVisible({
        timeout: 20_000,
      })
    } finally {
      await session.close()
    }
  })

  test('room pin/unpin persists across reload and sorts pinned rooms first', async ({ app }) => {
    const { page } = app
    const a = await createRoom(page, { name: uniqueName('Pin Room A') })
    const b = await createRoom(page, { name: uniqueName('Pin Room B') })
    const rowA = page.locator(`[data-testid="room-item-${a.id}"]`)
    const rowB = page.locator(`[data-testid="room-item-${b.id}"]`)

    await page.locator(`[data-testid="room-actions-${b.id}"]`).click()
    await page.getByRole('menuitem', { name: 'Pin' }).click()
    await expect(rowB.locator('[aria-label="Pinned"]')).toBeVisible()

    const expectPinnedBeforeA = async () => {
      await expect(rowA).toBeVisible()
      await expect(rowB).toBeVisible()
      const order = await roomOrder(page)
      expect(order.indexOf(b.id)).toBeLessThan(order.indexOf(a.id))
    }
    await expectPinnedBeforeA()

    await page.reload({ waitUntil: 'domcontentloaded' })
    await waitConnected(page)
    await expect(rowB.locator('[aria-label="Pinned"]')).toBeVisible()
    await expectPinnedBeforeA()

    await page.locator(`[data-testid="room-actions-${b.id}"]`).click()
    await page.getByRole('menuitem', { name: 'Unpin' }).click()
    await expect(rowB.locator('[aria-label="Pinned"]')).toBeHidden()

    await page.reload({ waitUntil: 'domcontentloaded' })
    await waitConnected(page)
    await expect(rowB).toBeVisible()
    await expect(rowB.locator('[aria-label="Pinned"]')).toBeHidden()

    expect(appErrorsIgnoringHydration(app.errors)).toEqual([])
  })

  test('room move up/down via room actions menu reorders the rail', async ({ app }) => {
    const { page } = app
    await createRoom(page, { name: uniqueName('Move Room A') })
    await createRoom(page, { name: uniqueName('Move Room B') })
    const initial = await roomOrder(page)
    expect(initial.length).toBeGreaterThanOrEqual(2)
    const lastId = initial[initial.length - 1]
    const prevId = initial[initial.length - 2]

    await page.locator(`[data-testid="room-actions-${lastId}"]`).click()
    await page.getByRole('menuitem', { name: 'Move up' }).click()
    await expect
      .poll(async () => {
        const order = await roomOrder(page)
        return order[order.length - 2]
      })
      .toBe(lastId)
    const afterUp = await roomOrder(page)
    expect(afterUp[afterUp.length - 1]).toBe(prevId)

    await page.locator(`[data-testid="room-actions-${lastId}"]`).click()
    await page.getByRole('menuitem', { name: 'Move down' }).click()
    await expect.poll(async () => roomOrder(page)).toEqual(initial)

    expect(appErrors(app.errors)).toEqual([])
  })

  // BUG: reorderRoom/moveRoom only mutate React state (no bridge API persists
  // room order), so a reload resets the rail to the snapshot key order.
  test.fixme('room move up/down order persists across reload', async ({ app }) => {
    const { page } = app
    await createRoom(page, { name: uniqueName('Persist Order A') })
    await createRoom(page, { name: uniqueName('Persist Order B') })
    const initial = await roomOrder(page)
    expect(initial.length).toBeGreaterThanOrEqual(2)
    const lastId = initial[initial.length - 1]

    await page.locator(`[data-testid="room-actions-${lastId}"]`).click()
    await page.getByRole('menuitem', { name: 'Move up' }).click()
    await expect
      .poll(async () => {
        const order = await roomOrder(page)
        return order[order.length - 2]
      })
      .toBe(lastId)
    const reordered = await roomOrder(page)
    expect(reordered).not.toEqual(initial)

    await page.reload({ waitUntil: 'domcontentloaded' })
    await waitConnected(page)
    expect(await roomOrder(page)).toEqual(reordered)
  })

  test('leave room modal warns owner, cancel keeps the room, confirm removes it', async ({
    app,
  }) => {
    const { page } = app
    const { id, name } = await createRoom(page, { name: uniqueName('Leave Room') })
    const row = page.locator(`[data-testid="room-item-${id}"]`)

    await page.locator('[data-testid="room-more-button"]').click()
    await page.locator('[data-testid="room-header-leave"]').click()
    const modal = page.locator('[data-testid="leave-room-modal"]')
    await expect(modal).toBeVisible()
    await expect(page.locator('[data-testid="leave-room-owner-warning"]')).toBeVisible()
    await page.locator('[data-testid="leave-room-cancel"]').click()
    await expect(modal).toBeHidden()
    await expect(row).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`#/room/${id}`))

    await page.locator(`[data-testid="room-actions-${id}"]`).click()
    await page.locator(`[data-testid="leave-room-action-${id}"]`).click()
    await expect(modal).toBeVisible()
    await page.locator('[data-testid="leave-room-confirm"]').click()
    await expect(modal).toBeHidden({ timeout: 30_000 })
    await expect(row).toBeHidden({ timeout: 30_000 })
    await expect(page.locator('[data-testid="room-list"]')).not.toContainText(name)

    expect(appErrors(app.errors)).toEqual([])
  })

  test(
    'leaving the active room returns away instead of opening its public-room viewer',
    async ({ app }) => {
      const { page } = app
      const { id } = await createRoom(page, { name: uniqueName('Leave Redirect') })
      await page.locator('[data-testid="room-more-button"]').click()
      await page.locator('[data-testid="room-header-leave"]').click()
      await expect(page.locator('[data-testid="leave-room-modal"]')).toBeVisible()
      await page.locator('[data-testid="leave-room-confirm"]').click()
      await expect(page.locator(`[data-testid="room-item-${id}"]`)).toBeHidden({
        timeout: 30_000,
      })
      await expect(page).not.toHaveURL(new RegExp(id))
    },
  )

  test('composer Enter sends, Shift+Enter newlines, Ctrl+F search, rail search opens room', async ({
    app,
  }) => {
    const { page } = app
    const a = await createRoom(page, { name: uniqueName('Composer Room A') })
    const input = page.locator('[data-testid="message-input"]')
    const token = `ent${Date.now().toString(36)}`
    await input.fill(`line one ${token}`)
    await input.press('Shift+Enter')
    await page.keyboard.type('line two')
    await expect(input).toHaveValue(`line one ${token}\nline two`)
    await input.press('Enter')
    const row = page
      .locator('[data-testid^="message-item-"]')
      .filter({ hasText: token })
      .last()
    await expect(row).toBeVisible({ timeout: 30_000 })
    await expect(row).toContainText('line two')
    await expect(input).toHaveValue('')

    // Ctrl+F toggles the in-room message search.
    await page.keyboard.press('Control+f')
    const searchBar = page.locator('[data-testid="message-search-bar"]')
    await expect(searchBar).toBeVisible()
    const searchInput = page.locator('[data-testid="message-search-input"]')
    await expect(searchInput).toBeFocused()
    await searchInput.fill(token)
    await expect(page.locator('[data-testid="message-search-count"]')).toHaveText('1 of 1')
    await searchInput.press('Escape')
    await expect(searchBar).toBeHidden()

    // Connection pill is a non-interactive role=status element.
    const status = page.locator('[data-testid="connection-status"]')
    await expect(status).toHaveAttribute('role', 'status')
    await expect(status).toHaveAttribute('title', 'Network: Connected')
    await expect(page.locator('button[data-testid="connection-status"]')).toHaveCount(0)

    // Rail room search filters and Enter opens a matched room by id.
    const b = await createRoom(page, { name: uniqueName('Composer Room B') })
    const railSearch = page.locator('[data-testid="room-search-input"]')
    await railSearch.fill(a.name)
    await expect(page.locator(`[data-testid="room-item-${a.id}"]`)).toBeVisible()
    await expect(page.locator(`[data-testid="room-item-${b.id}"]`)).toHaveCount(0)
    await railSearch.fill('no-such-room-zzz')
    await expect(page.locator('[data-testid="room-list"]')).toContainText(
      'No rooms match your search',
    )
    await railSearch.fill(a.id)
    await railSearch.press('Enter')
    await expect(page).toHaveURL(new RegExp(`#/room/${a.id}`))
    await expect(page.locator('h1').filter({ hasText: a.name })).toBeVisible()
    await expect(railSearch).toHaveValue('')

    expect(appErrors(app.errors)).toEqual([])
  })

  test('visitor mention popup, mentions inbox mark-all-read, avatar profile/message menu', async ({
    app,
    openApp,
  }) => {
    test.setTimeout(150_000)
    const { page } = app
    const { id: roomId, name } = await createRoom(page, {
      name: uniqueName('Mention Room'),
    })
    // Mention resolution only matches a single whitespace-free token, so use
    // an explicit one-word nickname instead of the auto-generated two-word one.
    const mainName = `Main${Date.now().toString(36)}`
    await page.locator('[data-testid="rail-settings-link"]').click()
    await expect(page.locator('[data-testid="settings-page"]')).toBeVisible()
    await page.locator('[data-testid="settings-display-name-input"]').fill(mainName)
    await page.locator('[data-testid="settings-profile-save"]').click()
    await page.locator(`[data-testid="room-item-${roomId}"]`).click()
    await expect(page).toHaveURL(new RegExp(`#/room/${roomId}`))
    await expect(
      page.locator('[data-testid="identity-menu-button"]'),
    ).toHaveAttribute('aria-label', new RegExp(mainName), { timeout: 15_000 })

    const code = await createInviteCode(page)
    const visitor = await openApp({ origin: 'visitor' })
    try {
      await visitor.page.locator('[data-testid="rail-invites-link"]').click()
      await expect(visitor.page).toHaveURL(/#\/invites/)
      await visitor.page.locator('[data-testid="invite-code-input"]').fill(code)
      await visitor.page.locator('[data-testid="open-invitation-button"]').click()
      await expect(visitor.page).toHaveURL(new RegExp(`#/room/${roomId}`), {
        timeout: 45_000,
      })
      await expect(
        visitor.page.locator('h1').filter({ hasText: name }),
      ).toBeVisible({ timeout: 30_000 })
      await expect(page.locator('[data-testid="room-members-button"]')).toContainText('2', {
        timeout: 30_000,
      })

      // Main composes a mention via the autocomplete popup.
      const input = page.locator('[data-testid="message-input"]')
      await input.fill('@')
      await expect(page.locator('[data-testid="mention-popup"]')).toBeVisible()
      const suggestions = page.locator('[data-testid="mention-suggestion"]')
      await expect(suggestions).toHaveCount(1)
      await suggestions.first().click()
      expect(await input.inputValue()).toMatch(/^@.+ $/)
      await page.keyboard.type('popup hello')
      await input.press('Enter')
      const sentRow = page
        .locator('[data-testid^="message-item-"]')
        .filter({ hasText: 'popup hello' })
        .last()
      await expect(sentRow).toBeVisible({ timeout: 30_000 })

      // Leave the mention room active view so the incoming mention stays unread.
      await createRoom(page, { name: uniqueName('Mention Away Room') })

      // Visitor mentions main so the mentions inbox gets an unread item.
      const token = `ping${Date.now().toString(36)}`
      const vInput = visitor.page.locator('[data-testid="message-input"]')
      await vInput.fill('@')
      await expect(visitor.page.locator('[data-testid="mention-popup"]')).toBeVisible()
      const vSuggestions = visitor.page.locator('[data-testid="mention-suggestion"]')
      await expect(vSuggestions.filter({ hasText: mainName })).toBeVisible()
      await vSuggestions.filter({ hasText: mainName }).click()
      await visitor.page.keyboard.type(`ping ${token}`)
      await vInput.press('Enter')
      await expect(
        visitor.page.locator('[data-testid^="message-item-"]').filter({ hasText: token }).last(),
      ).toBeVisible({ timeout: 30_000 })

      const inboxButton = page.locator('[data-testid="mentions-inbox-button"]')
      await expect(inboxButton).toHaveAttribute('aria-label', /unread/, {
        timeout: 30_000,
      })
      await inboxButton.click()
      const mentionItem = page
        .locator('[data-testid^="mention-item-"]')
        .filter({ hasText: token })
        .first()
      await expect(mentionItem).toBeVisible()
      const markAll = page.locator('[data-testid="mentions-mark-all-read"]')
      await markAll.click()
      await expect(markAll).toBeDisabled()
      await expect(inboxButton).toHaveAttribute('aria-label', 'Mentions')
      // Clicking the mention jumps back to the room and its message.
      await mentionItem.click()
      await expect(page).toHaveURL(new RegExp(`#/room/${roomId}`))
      const visitorRow = page
        .locator('[data-testid^="message-item-"]')
        .filter({ hasText: token })
        .last()
      await expect(visitorRow).toBeVisible({ timeout: 30_000 })
      const visitorMsgId = (await visitorRow.getAttribute('data-testid'))!.replace(
        /^message-item-/,
        '',
      )
      await page.locator(`[data-testid="message-avatar-${visitorMsgId}"]`).click()
      await expect(
        page.locator(`[data-testid="message-avatar-profile-${visitorMsgId}"]`),
      ).toBeVisible()
      await expect(
        page.locator(`[data-testid="message-avatar-message-${visitorMsgId}"]`),
      ).toBeVisible()
      await page.locator(`[data-testid="message-avatar-profile-${visitorMsgId}"]`).click()
      await expect(page.locator('[data-testid="member-info-modal"]')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.locator('[data-testid="member-info-modal"]')).toBeHidden()
      await page.locator(`[data-testid="message-avatar-${visitorMsgId}"]`).click()
      await page.locator(`[data-testid="message-avatar-message-${visitorMsgId}"]`).click()
      await expect(page).toHaveURL(/#\/dm\//)
      await expect(page.locator('[data-testid="dm-header"]')).toBeVisible()
      await page.locator('[data-testid="dm-back-button"]').click()
      await expect(page).toHaveURL(new RegExp(`#/room/${roomId}`))

      // Own message avatar menu only offers View profile (no self-DM).
      const ownId = await sendMessageSettled(page, `own menu ${token}`)
      await page.locator(`[data-testid="message-avatar-${ownId}"]`).click()
      await expect(
        page.locator(`[data-testid="message-avatar-profile-${ownId}"]`),
      ).toBeVisible()
      await expect(page.locator(`[data-testid="message-avatar-message-${ownId}"]`)).toHaveCount(
        0,
      )
      await page.keyboard.press('Escape')

      expect(appErrors(app.errors)).toEqual([])
      expect(appErrors(visitor.errors)).toEqual([])
    } finally {
      await visitor.close()
    }
  })

  test('copy message link writes deep link and opening it highlights the target message', async ({
    app,
    openApp,
  }) => {
    const { page } = app
    const { id: roomId } = await createRoom(page, { name: uniqueName('Deep Link Room') })
    const token = `deep${Date.now().toString(36)}`
    const targetId = await sendMessageSettled(page, `target message ${token}`)
    await sendMessage(page, `later message ${token}`)

    await page.locator(`[data-testid="message-more-${targetId}"]`).click()
    await page.getByRole('menuitem', { name: 'Copy message link' }).click()
    const expectedLink = await page.evaluate(
      ({ roomId, targetId }) =>
        `${window.location.origin}${window.location.pathname}#/room/${roomId}#${targetId}`,
      { roomId, targetId },
    )
    await expect
      .poll(async () => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(expectedLink)

    const fresh = await openApp({
      origin: 'main',
      goto: `/#/room/${roomId}#${targetId}`,
    })
    try {
      await expect(fresh.page).toHaveURL(
        new RegExp(`#/room/${roomId}#${targetId}`),
      )
      const row = messageRow(fresh.page, targetId)
      await expect(row).toBeVisible({ timeout: 30_000 })
      await expect(row).toContainText(token)
      await expect(row).toHaveClass(/ring-2/, { timeout: 5000 })
    } finally {
      await fresh.close()
    }

    expect(appErrors(app.errors)).toEqual([])
  })
})
