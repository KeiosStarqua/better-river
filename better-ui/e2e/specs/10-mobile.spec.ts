import type { Page } from '@playwright/test'
import {
  appErrors,
  createRoom,
  expect,
  messageRow,
  roomIdFromUrl,
  sendMessage,
  test,
  uniqueName,
  type AppSession,
  type OpenAppOptions,
} from '../fixtures'

type OpenAppFn = (options?: OpenAppOptions) => Promise<AppSession>

async function waitMobileConnected(page: Page) {
  // The rail is display:none while mobileView is 'chat'; check the title attr.
  await page.waitForFunction(
    () => {
      const el = document.querySelector('[data-testid="connection-status"]')
      return el?.getAttribute('title') === 'Network: Connected'
    },
    null,
    { timeout: 30_000 },
  )
}

async function openMobileApp(openApp: OpenAppFn, origin: 'main' | 'visitor' = 'main') {
  const session = await openApp({
    origin,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    waitConnected: false,
  })
  await waitMobileConnected(session.page)
  return session
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement
    const body = document.body
    return {
      doc: doc.scrollWidth - doc.clientWidth,
      body: body.scrollWidth - body.clientWidth,
    }
  })
  expect(overflow.doc, 'document scrollWidth exceeds clientWidth').toBeLessThanOrEqual(0)
  expect(overflow.body, 'body scrollWidth exceeds clientWidth').toBeLessThanOrEqual(0)
}

async function createRoomOnMobile(page: Page, prefix: string) {
  await page.locator('[data-testid="mobile-nav-rooms"]').click()
  await expect(page.locator('[data-testid="rooms-rail"]')).toBeVisible()
  const name = uniqueName(prefix)
  const { id } = await createRoom(page, { name })
  return { id, name }
}

/** Real touch press-and-hold so useLongPress receives a primary touch pointer. */
async function touchLongPress(page: Page, target: ReturnType<Page['locator']>) {
  await target.scrollIntoViewIfNeeded()
  const box = await target.boundingBox()
  if (!box) throw new Error('long-press target has no bounding box')
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y, id: 1, radiusX: 2, radiusY: 2, force: 1 }],
    })
    await page.waitForTimeout(650)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } finally {
    await cdp.detach()
  }
}

async function openMessageSheet(page: Page, messageId: string) {
  const sheet = page.locator('[data-testid="mobile-message-sheet"]')
  if (await sheet.isVisible().catch(() => false)) return
  await messageRow(page, messageId).locator('[data-copy-body]').click()
  await expect(sheet).toBeVisible()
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

test.describe('mobile', () => {
  test('mobile nav switches Rooms/Chat/Members, room list opens a room, composer sends, no horizontal overflow', async ({
    openApp,
  }) => {
    const session = await openMobileApp(openApp)
    const { page } = session
    try {
      const navRooms = page.locator('[data-testid="mobile-nav-rooms"]')
      const navChat = page.locator('[data-testid="mobile-nav-chat"]')
      const navMembers = page.locator('[data-testid="mobile-nav-members"]')
      await expect(navRooms).toBeVisible()
      await expect(navChat).toBeVisible()
      await expect(navMembers).toBeVisible()
      await expectNoHorizontalOverflow(page)

      const { id, name } = await createRoomOnMobile(page, 'Mobile Room')
      await expect(navChat).toHaveAttribute('aria-current', 'page')
      await expect(page.locator('h1').filter({ hasText: name })).toBeVisible()
      expect(roomIdFromUrl(page)).toBe(id)
      await expectNoHorizontalOverflow(page)

      const body = `Mobile hello ${Date.now().toString(36)}`
      const msgId = await sendMessageSettled(page, body)
      await expect(messageRow(page, msgId)).toContainText(body)
      await expect(page.locator('[data-testid="mobile-message-actions-entry"]')).toBeVisible()

      // Back to the room list; the created room opens into Chat again.
      await navRooms.click()
      await expect(page.locator('[data-testid="rooms-rail"]')).toBeVisible()
      await expect(navRooms).toHaveAttribute('aria-current', 'page')
      await expect(navChat).not.toHaveAttribute('aria-current', 'page')
      const row = page.locator(`[data-testid="room-item-${id}"]`)
      await expect(row).toBeVisible()
      await expect(row).toContainText(name)
      await expectNoHorizontalOverflow(page)
      await row.click()
      await expect(page).toHaveURL(new RegExp(`#/room/${id}`))
      await expect(page.locator('h1').filter({ hasText: name })).toBeVisible()
      await expect(navChat).toHaveAttribute('aria-current', 'page')

      // Members tab opens the panel on mobile; its close button returns to chat.
      await navMembers.click()
      await expect(page.locator('[data-testid="members-panel"]')).toBeVisible()
      await expect(navMembers).toHaveAttribute('aria-current', 'page')
      await page.locator('[data-testid="members-panel-close"]').click()
      await expect(page.locator('[data-testid="members-panel"]')).toBeHidden()
      await expect(navChat).toHaveAttribute('aria-current', 'page')
      await expect(messageRow(page, msgId)).toBeVisible()

      expect(appErrors(session.errors)).toEqual([])
    } finally {
      await session.close()
    }
  })

  test('mobile message action sheet: backdrop, copy text/link, reply, edit, reactions, delete', async ({
    openApp,
  }) => {
    const session = await openMobileApp(openApp)
    const { page } = session
    try {
      const { id: roomId } = await createRoomOnMobile(page, 'Mobile Actions')
      const token = `tok${Date.now().toString(36)}`
      const original = `Original mobile ${token}`
      const id = await sendMessageSettled(page, original)
      const row = messageRow(page, id)
      await expect(row).toContainText(original)
      await expect(page.locator('[data-testid="mobile-message-actions-entry"]').first()).toBeAttached()

      await openMessageSheet(page, id)
      await expectNoHorizontalOverflow(page)
      // Backdrop closes the sheet.
      await page.touchscreen.tap(20, 20)
      await expect(page.locator('[data-testid="mobile-message-sheet"]')).toBeHidden()

      // Copy text. Reopen via press-and-hold (CDP touch) to exercise useLongPress.
      await touchLongPress(page, row)
      await expect(page.locator('[data-testid="mobile-message-sheet"]')).toBeVisible()
      await page.locator('[data-testid="mobile-message-action-copy-text"]').click()
      await expect(page.locator('[data-testid="mobile-message-sheet"]')).toBeHidden()
      await expect
        .poll(async () => page.evaluate(() => navigator.clipboard.readText()))
        .toContain(original)

      // Copy message link.
      await openMessageSheet(page, id)
      await page.locator('[data-testid="mobile-message-action-copy-link"]').click()
      const expectedLink = await page.evaluate(
        ({ roomId, id }) =>
          `${window.location.origin}${window.location.pathname}#/room/${roomId}#${id}`,
        { roomId, id },
      )
      await expect
        .poll(async () => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(expectedLink)

      // Reply fills the reply preview and focuses the composer.
      await openMessageSheet(page, id)
      await page.locator('[data-testid="mobile-message-action-reply"]').click()
      await expect(page.locator('[data-testid="reply-preview"]')).toBeVisible()
      await expect(page.locator('[data-testid="message-input"]')).toBeFocused()
      await page.locator('[data-testid="message-input"]').fill(`Mobile reply ${token}`)
      await page.locator('[data-testid="send-message-button"]').click()
      const replyRow = page
        .locator('[data-testid^="message-item-"]')
        .filter({ hasText: `Mobile reply ${token}` })
        .last()
      await expect(replyRow).toBeVisible({ timeout: 30_000 })
      await expect(page.locator('[data-testid="reply-preview"]')).toBeHidden()

      // Edit.
      await openMessageSheet(page, id)
      await page.locator('[data-testid="mobile-message-action-edit"]').click()
      await expect(page.locator('[data-testid="mobile-message-sheet"]')).toBeHidden()
      await page.locator('[data-testid="message-edit-input"]').fill(`Edited mobile ${token}`)
      await page.locator('[data-testid="message-edit-save"]').click()
      await expect(row).toContainText(`Edited mobile ${token}`)

      // Reaction palette toggles an optimistic reaction chip.
      await openMessageSheet(page, id)
      await expect(page.locator('[data-testid="mobile-reaction-palette"]')).toBeVisible()
      const reactButton = page.locator('[data-testid="mobile-reaction-👍"]')
      await expect(reactButton).toHaveAttribute('aria-pressed', 'false')
      await reactButton.click()
      await expect(page.locator('[data-testid="mobile-message-sheet"]')).toBeHidden()
      const chip = page.locator(`[data-testid="reaction-chip-${id}-👍"]`)
      await expect(chip).toBeVisible()
      await expect(chip).toContainText('1')
      await openMessageSheet(page, id)
      await expect(page.locator('[data-testid="mobile-reaction-👍"]')).toHaveAttribute(
        'aria-pressed',
        'true',
      )
      await page.locator('[data-testid="mobile-reaction-👍"]').click()
      await expect(chip).toBeHidden()

      // Delete (confirm dialog).
      page.once('dialog', (dialog) => void dialog.accept())
      await openMessageSheet(page, id)
      await page.locator('[data-testid="mobile-message-action-delete"]').click()
      await expect(row).toBeHidden({ timeout: 30_000 })

      expect(appErrors(session.errors)).toEqual([])
    } finally {
      await session.close()
    }
  })

  test('mobile room actions via long-press: no navigation, pin/unpin, leave dialog cancel', async ({
    openApp,
  }) => {
    const session = await openMobileApp(openApp)
    const { page } = session
    try {
      const a = await createRoomOnMobile(page, 'Mobile Room A')
      const b = await createRoomOnMobile(page, 'Mobile Room B')
      await page.locator('[data-testid="mobile-nav-rooms"]').click()
      const rowA = page.locator(`[data-testid="room-item-${a.id}"]`)
      await expect(rowA).toBeVisible()

      await touchLongPress(page, rowA)
      await expect(page.getByRole('menuitem', { name: 'Pin' })).toBeVisible()
      await expect(page).toHaveURL(new RegExp(`#/room/${b.id}`))

      await page.getByRole('menuitem', { name: 'Pin' }).click()
      await expect(rowA.locator('[aria-label="Pinned"]')).toBeVisible()
      // Pinned rooms sort above unpinned ones.
      const pinnedOrder = await page
        .locator('[data-testid^="room-item-"]')
        .evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')))
      expect(pinnedOrder.indexOf(`room-item-${a.id}`)).toBeLessThan(
        pinnedOrder.indexOf(`room-item-${b.id}`),
      )

      await touchLongPress(page, rowA)
      await page.getByRole('menuitem', { name: 'Unpin' }).click()
      await expect(rowA.locator('[aria-label="Pinned"]')).toBeHidden()

      await touchLongPress(page, rowA)
      await page.locator(`[data-testid="leave-room-action-${a.id}"]`).click()
      const modal = page.locator('[data-testid="leave-room-modal"]')
      await expect(modal).toBeVisible()
      await expect(page.locator('[data-testid="leave-room-owner-warning"]')).toBeVisible()
      await page.locator('[data-testid="leave-room-cancel"]').click()
      await expect(modal).toBeHidden()
      await expect(rowA).toBeVisible()

      expect(appErrors(session.errors)).toEqual([])
    } finally {
      await session.close()
    }
  })

  test('mobile full pages keep Rooms active and Chat returns to the active room', async ({
    openApp,
  }) => {
    const session = await openMobileApp(openApp)
    const { page } = session
    try {
      const { id } = await createRoomOnMobile(page, 'Mobile Full Pages')
      const navRooms = page.locator('[data-testid="mobile-nav-rooms"]')
      const navChat = page.locator('[data-testid="mobile-nav-chat"]')

      const expectRoomsActive = async () => {
        await expect(navRooms).toHaveAttribute('aria-current', 'page')
        await expect(navChat).not.toHaveAttribute('aria-current', 'page')
      }
      const expectChatReturnsToRoom = async () => {
        await navChat.click()
        await expect(page).toHaveURL(new RegExp(`#/room/${id}`))
        await expect(page.locator('h1').filter({ hasText: 'Mobile Full Pages' })).toBeVisible()
        await expect(navChat).toHaveAttribute('aria-current', 'page')
      }

      // Discover
      await navRooms.click()
      await page.locator('[data-testid="discover-rooms-button"]').click()
      await expect(page).toHaveURL(/#\/discover/)
      await expectRoomsActive()
      await expectChatReturnsToRoom()

      // Invites
      await navRooms.click()
      await page.locator('[data-testid="rail-invites-link"]').click()
      await expect(page).toHaveURL(/#\/invites/)
      await expect(page.locator('[data-testid="invite-code-input"]')).toBeVisible()
      await expectRoomsActive()
      await expectChatReturnsToRoom()

      // Settings
      await navRooms.click()
      await page.locator('[data-testid="rail-settings-link"]').click()
      await expect(page).toHaveURL(/#\/settings/)
      await expect(page.locator('[data-testid="settings-page"]')).toBeVisible()
      await expectRoomsActive()
      await expectChatReturnsToRoom()

      // Public room (client-side route change, no reload)
      await page.evaluate(() => {
        window.location.hash = '#/public-room'
      })
      await expect(page).toHaveURL(/#\/public-room/)
      await expect(page.locator('[data-testid="viewed-room-invalid"]')).toBeVisible()
      await expectRoomsActive()
      await expectChatReturnsToRoom()

      expect(appErrors(session.errors)).toEqual([])
    } finally {
      await session.close()
    }
  })

  test('mobile DM flow: visitor joins, members back button, DM copy text sheet, dm back button', async ({
    openApp,
  }) => {
    const main = await openMobileApp(openApp, 'main')
    const visitor = await openMobileApp(openApp, 'visitor')
    try {
      const { id: roomId, name } = await createRoomOnMobile(main.page, 'Mobile DM Room')
      const code = await createInviteCode(main.page)

      await visitor.page.locator('[data-testid="mobile-nav-rooms"]').click()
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

      await expect(main.page.locator('[data-testid="room-members-button"]')).toContainText('2', {
        timeout: 30_000,
      })

      // Open the members panel and start a DM from the visitor's row.
      await main.page.locator('[data-testid="mobile-nav-members"]').click()
      await expect(main.page.locator('[data-testid="members-panel"]')).toBeVisible()
      const messageLink = main.page.locator('[data-testid^="member-message-"]').first()
      await expect(messageLink).toBeVisible({ timeout: 15_000 })
      const memberLinkTestId = await messageLink.getAttribute('data-testid')
      const visitorMemberId = memberLinkTestId!.replace(/^member-message-/, '')
      await messageLink.click()
      await expect(main.page).toHaveURL(new RegExp(`#/dm/${visitorMemberId}`))
      await expect(main.page.locator('[data-testid="dm-header"]')).toBeVisible()
      await expect(main.page.locator('[data-testid="dm-encryption-note"]')).toBeVisible()

      // Members tab in a DM shows members-panel-back which returns to the DM.
      await main.page.locator('[data-testid="mobile-nav-members"]').click()
      const backFromMembers = main.page.locator('[data-testid="members-panel-back"]')
      await expect(backFromMembers).toBeVisible()
      await backFromMembers.click()
      await expect(main.page.locator('[data-testid="members-panel"]')).toBeHidden()
      await expect(main.page.locator('[data-testid="dm-header"]')).toBeVisible()

      const dmText = `Mobile DM ${Date.now().toString(36)}`
      await main.page.locator('[data-testid="dm-input"]').fill(dmText)
      await main.page.locator('[data-testid="dm-send-button"]').click()
      const dmRow = main.page
        .locator('[data-testid^="dm-message-"]')
        .filter({ hasText: dmText })
        .last()
      await expect(dmRow).toBeVisible({ timeout: 30_000 })
      const dmId = (await dmRow.getAttribute('data-testid'))!.replace(/^dm-message-/, '')

      // Long-press opens the DM message menu with Copy text.
      await touchLongPress(main.page, dmRow)
      const copyItem = main.page.locator(`[data-testid="dm-message-copy-${dmId}"]`)
      await expect(copyItem).toBeVisible()
      await expect(main.page).toHaveURL(new RegExp(`#/dm/${visitorMemberId}`))
      await copyItem.click()
      await expect
        .poll(async () => main.page.evaluate(() => navigator.clipboard.readText()))
        .toBe(dmText)

      // dm-back-button returns to the room chat.
      await main.page.locator('[data-testid="dm-back-button"]').click()
      await expect(main.page).toHaveURL(new RegExp(`#/room/${roomId}`))
      await expect(main.page.locator('h1').filter({ hasText: name })).toBeVisible()

      expect(appErrors(main.errors)).toEqual([])
      expect(appErrors(visitor.errors)).toEqual([])
    } finally {
      await visitor.close()
      await main.close()
    }
  })
})
