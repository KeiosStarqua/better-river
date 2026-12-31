import type { Page } from '@playwright/test'
import {
  appErrors,
  expect,
  gotoHashRoute,
  roomIdFromUrl,
  sendMessage,
  test,
  uniqueName,
  type AppSession,
  type OpenAppOptions,
} from '../fixtures'

async function createInviteOnlyRoom(page: Page, name: string) {
  await page.locator('[data-testid="create-room-button"]').click()
  const modal = page.locator('[data-testid="create-room-modal"]')
  await expect(modal).toBeVisible()
  await page.locator('[data-testid="create-room-name-input"]').fill(name)
  await modal.locator('label').filter({ hasText: 'Invite only' }).click()
  await expect(page.locator('[data-testid="create-room-admission-invite_only"]')).toBeChecked()
  await page.locator('[data-testid="create-room-submit"]').click()
  await expect(modal).toBeHidden({ timeout: 30_000 })
  await page.waitForURL(/#\/room\//, { timeout: 30_000 })
  await expect(page.locator('h1').filter({ hasText: name }).first()).toBeVisible({ timeout: 15_000 })
  return { id: roomIdFromUrl(page), name }
}

async function openInviteModalAndGetCode(page: Page) {
  const inviteButton = page.locator('[data-testid="invite-member-button"]')
  await expect(inviteButton).toBeVisible({ timeout: 15_000 })
  await inviteButton.click()
  const modal = page.locator('[data-testid="invite-member-modal"]')
  await expect(modal).toBeVisible()
  await expect(page.locator('[data-testid="invite-qr"]')).toBeVisible({ timeout: 30_000 })
  await modal.locator('[data-value="code"]').click()
  const codeInput = page.locator('#invite-code-field')
  await expect(codeInput).toBeVisible()
  const code = await codeInput.inputValue()
  expect(code.length).toBeGreaterThan(20)
  return { modal, code }
}

async function setupRoomWithVisitor(
  openApp: (options?: OpenAppOptions) => Promise<AppSession>,
  app: AppSession,
) {
  const roomName = uniqueName('DM Room')
  const { id: roomId } = await createInviteOnlyRoom(app.page, roomName)
  const { modal, code } = await openInviteModalAndGetCode(app.page)
  await modal.locator('[data-testid="invite-member-close"]').click()
  await expect(modal).toBeHidden()

  const visitor = await openApp({
    origin: 'visitor',
    goto: `/?invitation=${encodeURIComponent(code)}`,
  })
  try {
    await expect(visitor.page.locator('[data-testid="invite-code-input"]')).toHaveValue(code, {
      timeout: 15_000,
    })
    await visitor.page.locator('[data-testid="open-invitation-button"]').click()
    await visitor.page.waitForURL(new RegExp(`#/room/${roomId}`), { timeout: 60_000 })
    await expect(
      visitor.page.locator('h1').filter({ hasText: roomName }).first(),
    ).toBeVisible({ timeout: 15_000 })

    const memberRows = app.page.locator('[data-testid^="member-item-"]')
    await expect(memberRows).toHaveCount(2, { timeout: 30_000 })
    const ownerTestId = await app.page
      .locator('[data-testid^="member-owner-"]')
      .first()
      .getAttribute('data-testid')
    const mainId = ownerTestId!.replace(/^member-owner-/, '')
    const ids = await memberRows.evaluateAll((els) =>
      els.map((el) => (el.getAttribute('data-testid') || '').replace(/^member-item-/, '')),
    )
    const visitorId = ids.find((id) => id !== mainId)
    expect(visitorId).toBeTruthy()
    return { roomId, roomName, code, visitor, mainId, visitorId: visitorId! }
  } catch (error) {
    await visitor.close()
    throw error
  }
}

async function openDmFromNewMessage(page: Page, memberId: string) {
  await page.locator('[data-testid="rail-tab-dms"]').click()
  await expect(page.locator('[data-testid="rail-panel-dms"]')).toBeVisible()
  await page.locator('[data-testid="new-dm-button"]').click()
  await page.locator(`[data-testid="new-dm-item-${memberId}"]`).click()
  await expect(page).toHaveURL(new RegExp(`#/dm/${memberId}`))
  await expect(page.locator('[data-testid="dm-header"]')).toBeVisible()
}

function dmMessageWithText(page: Page, text: string) {
  return page.locator('[data-testid^="dm-message-"]').filter({ hasText: text }).first()
}

async function sendDm(page: Page, body: string) {
  const input = page.locator('[data-testid="dm-input"]')
  await expect(input).toBeVisible({ timeout: 15_000 })
  await input.fill(body)
  await page.locator('[data-testid="dm-send-button"]').click()
  await expect(dmMessageWithText(page, body)).toBeVisible({ timeout: 30_000 })
}

test.describe('direct messages', () => {
  test('starts from New message, sends and receives live, replies, shows rail row', async ({
    app,
    openApp,
  }) => {
    const { visitor, mainId, visitorId } = await setupRoomWithVisitor(openApp, app)
    try {
      const main = app.page
      await openDmFromNewMessage(main, visitorId)
      await expect(main.locator('[data-testid="dm-encryption-note"]')).toContainText(
        'end-to-end encrypted',
      )

      const outbound = uniqueName('Main DM')
      await sendDm(main, outbound)
      await expect(main.locator(`[data-testid="dm-item-${visitorId}"]`)).toContainText(outbound)

      const vp = visitor.page
      await vp.locator('[data-testid="rail-tab-dms"]').click()
      const visitorRow = vp.locator(`[data-testid="dm-item-${mainId}"]`)
      await expect(visitorRow).toBeVisible({ timeout: 30_000 })
      await expect(visitorRow).toContainText(outbound)
      await visitorRow.click()
      await expect(vp).toHaveURL(new RegExp(`#/dm/${mainId}`))
      await expect(dmMessageWithText(vp, outbound)).toBeVisible({ timeout: 30_000 })

      const reply = uniqueName('Visitor DM')
      await sendDm(vp, reply)
      await expect(dmMessageWithText(main, reply)).toBeVisible({ timeout: 30_000 })

      expect(appErrors(app.errors)).toEqual([])
      expect(appErrors(visitor.errors)).toEqual([])
    } finally {
      await visitor.close()
    }
  })

  test('header info/profile, rail filter, archive/unarchive, back button, not-found route', async ({
    app,
    openApp,
  }) => {
    const { roomId, visitor, visitorId } = await setupRoomWithVisitor(openApp, app)
    try {
      const main = app.page
      await openDmFromNewMessage(main, visitorId)
      const displayName = (await main.locator('[data-testid="dm-header"] h1').innerText()).trim()
      expect(displayName.length).toBeGreaterThan(0)
      // A thread only appears in the rail once it has a message.
      await sendDm(main, uniqueName('Seed DM'))

      // Header info button opens the member profile.
      await main.locator('[data-testid="dm-info-button"]').click()
      const info = main.locator('[data-testid="member-info-modal"]')
      await expect(info).toBeVisible()
      await expect(info).toContainText(displayName)
      await main.keyboard.press('Escape')
      await expect(info).toBeHidden()

      // Members side panel exposes View profile in DM context.
      await expect(main.locator('[data-testid="members-panel"]')).toBeVisible()
      await main.locator('[data-testid="dm-view-profile"]').click()
      await expect(info).toBeVisible()
      await expect(info).toContainText('@')
      await main.keyboard.press('Escape')
      await expect(info).toBeHidden()

      // Rail DM search filters active threads.
      const dmRow = main.locator(`[data-testid="dm-item-${visitorId}"]`)
      await expect(dmRow).toBeVisible()
      const search = main.locator('[data-testid="room-search-input"]')
      await search.fill(displayName)
      await expect(dmRow).toBeVisible()
      await search.fill(`nomatch-${Date.now().toString(36)}`)
      await expect(dmRow).toBeHidden()
      await expect(main.locator('[data-testid="rail-panel-dms"]')).toContainText(
        'No direct messages match your search',
      )
      await main
        .locator('[data-testid="rail-panel-dms"]')
        .getByRole('button', { name: 'Clear search' })
        .click()
      await expect(dmRow).toBeVisible()

      // Archive via row action, inspect archived list, unarchive.
      await dmRow.hover()
      await main.locator(`[data-testid="dm-archive-${visitorId}"]`).click()
      await expect(dmRow).toBeHidden({ timeout: 15_000 })
      await expect(main.locator('[data-testid="dm-archived-toggle"]')).toBeVisible()
      await main.locator('[data-testid="dm-archived-toggle"]').click()
      await expect(main.locator('[data-testid="dm-archived-list"]')).toBeVisible()
      await expect(main.locator(`[data-testid="dm-archived-item-${visitorId}"]`)).toBeVisible()
      await main.locator(`[data-testid="dm-unarchive-${visitorId}"]`).click()
      await expect(main.locator(`[data-testid="dm-item-${visitorId}"]`)).toBeVisible({
        timeout: 15_000,
      })
      await expect(main.locator('[data-testid="dm-archived-toggle"]')).toBeHidden()

      // Back button returns to the room the DM was opened from.
      await main.locator(`[data-testid="dm-item-${visitorId}"]`).click()
      await expect(main.locator('[data-testid="dm-header"]')).toBeVisible()
      await main.locator('[data-testid="dm-back-button"]').click()
      await expect(main).toHaveURL(new RegExp(`#/room/${roomId}`))

      // Unknown member id renders the not-found state.
      await gotoHashRoute(main, `/dm/not-a-real-member-${Date.now().toString(36)}`)
      await expect(main.locator('[data-testid="dm-not-found"]')).toBeVisible()
      await expect(main.locator('[data-testid="dm-not-found"]')).toContainText(
        'Conversation not found',
      )

      expect(appErrors(app.errors)).toEqual([])
    } finally {
      await visitor.close()
    }
  })

  test('message avatar menu opens DM; invite via DM from header sends card and visitor accepts', async ({
    app,
    openApp,
  }) => {
    const { roomName, visitor, mainId, visitorId } = await setupRoomWithVisitor(openApp, app)
    try {
      const main = app.page
      const vp = visitor.page
      const visitorText = uniqueName('Visitor in room')
      await sendMessage(vp, visitorText)

      const visitorRow = main
        .locator('[data-testid^="message-item-"]')
        .filter({ hasText: visitorText })
        .last()
      await expect(visitorRow).toBeVisible({ timeout: 30_000 })
      const msgId = (await visitorRow.getAttribute('data-testid'))!.replace(/^message-item-/, '')
      await main.locator(`[data-testid="message-avatar-${msgId}"]`).click()
      await expect(main.locator(`[data-testid="message-avatar-profile-${msgId}"]`)).toBeVisible()
      await main.locator(`[data-testid="message-avatar-message-${msgId}"]`).click()
      await expect(main).toHaveURL(new RegExp(`#/dm/${visitorId}`))
      await expect(main.locator('[data-testid="dm-header"]')).toBeVisible()
      await sendDm(main, `Channel DM ${roomName}`)

      // Second room makes the "share invite" action available in the DM header.
      await main.locator('[data-testid="rail-tab-rooms"]').click()
      const targetName = uniqueName('Invite Target')
      const { id: targetId } = await createInviteOnlyRoom(main, targetName)
      await main.locator('[data-testid="rail-tab-dms"]').click()
      await main.locator(`[data-testid="dm-item-${visitorId}"]`).click()
      await expect(main.locator('[data-testid="dm-header"]')).toBeVisible()

      const shareButton = main.locator('[data-testid="dm-thread-share-invite-button"]')
      await expect(shareButton).toBeVisible()
      await shareButton.click()
      const modal = main.locator('[data-testid="invite-via-dm-modal"]')
      await expect(modal).toBeVisible()
      await modal.locator(`[data-testid="invite-room-option-${targetId}"]`).click()
      const note = uniqueName('Join us')
      await modal.locator('[data-testid="invite-via-dm-message"]').fill(note)
      await modal.locator('[data-testid="invite-via-dm-send"]').click()
      await expect(modal).toBeHidden()

      // Sent/inbound invite cards only carry the personal note here; the target
      // room name is not resolved for unjoined rooms.
      const sentCard = main
        .locator('[data-testid="dm-sent-invite-card"]')
        .filter({ hasText: note })
        .last()
      await expect(sentCard).toBeVisible({ timeout: 30_000 })

      // Visitor opens the DM, sees the invite card, accepts and joins the room.
      await vp.locator('[data-testid="rail-tab-dms"]').click()
      await vp.locator(`[data-testid="dm-item-${mainId}"]`).click()
      await expect(vp).toHaveURL(new RegExp(`#/dm/${mainId}`))
      const inviteCard = vp
        .locator('[data-testid="dm-invite-card"]')
        .filter({ hasText: note })
        .last()
      await expect(inviteCard).toBeVisible({ timeout: 30_000 })
      await inviteCard.locator('[data-testid="dm-invite-accept"]').click()
      await vp.waitForURL(new RegExp(`#/room/${targetId}`), { timeout: 60_000 })
      await expect(vp.locator('h1').filter({ hasText: targetName }).first()).toBeVisible({
        timeout: 15_000,
      })

      expect(appErrors(app.errors)).toEqual([])
      expect(appErrors(visitor.errors)).toEqual([])
    } finally {
      await visitor.close()
    }
  })

  test('switching to the DMs tab and back keeps the virtualized Rooms list rendered', async ({
    openApp,
  }) => {
    const session = await openApp({ viewport: { width: 1280, height: 400 } })
    try {
      const page = session.page
      for (let i = 0; i < 4; i++) {
        await createInviteOnlyRoom(page, uniqueName(`Rail Tab ${i}`))
      }
      await page.locator('[data-testid="rail-tab-rooms"]').click()
      await expect(page.locator('[data-testid^="room-item-"]').first()).toBeVisible()
      await page.locator('[data-testid="rail-tab-dms"]').click()
      await expect(page.locator('[data-testid="rail-panel-dms"]')).toBeVisible()
      await page.waitForTimeout(500)
      await page.locator('[data-testid="rail-tab-rooms"]').click()
      await expect(page.locator('[data-testid="rail-panel-rooms"]')).toBeVisible()
      await expect(page.locator('[data-testid^="room-item-"]').first()).toBeVisible()
      expect(appErrors(session.errors)).toEqual([])
    } finally {
      await session.close()
    }
  })
})
