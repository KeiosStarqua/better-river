import type { Page } from '@playwright/test'
import {
  appErrors,
  createRoom,
  expect,
  messageRow,
  sendMessage,
  uniqueName,
  test,
  type AppSession,
  type CreateRoomOptions,
} from '../fixtures'

// App bug workaround: creating a room while another room is active leaves the
// header identity stale (store.selectRoom runs before roomsRef has the new
// room). Switch to another room and back so the room's real identity loads.
async function createTestRoom(page: Page, options: CreateRoomOptions = {}) {
  const menu = page.locator('[data-testid="identity-menu-button"]')
  // Let the initial snapshot settle so we know whether a prior room was open.
  await Promise.race([
    menu.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => {}),
    page
      .locator('[data-testid="home-empty"]')
      .filter({ hasText: 'No rooms yet' })
      .waitFor({ state: 'visible', timeout: 20_000 })
      .catch(() => {}),
  ])
  const readLabel = () => menu.getAttribute('aria-label')
  const staleLabel = (await menu.count()) > 0 ? await readLabel() : null
  const room = await createRoom(page, options)
  if (staleLabel) {
    // Force a bridge snapshot refresh so the header identity state catches up.
    await sendMessage(page, uniqueName('Setup ping'))
    await expect.poll(readLabel).not.toBe(staleLabel)
  }
  return room
}

async function ownerNameInRoom(page: Page): Promise<string> {
  await openMembersPanelIfClosed(page)
  const ownerRow = page
    .locator('[data-testid^="member-item-"]')
    .filter({ has: page.locator('[data-testid^="member-owner-"]') })
    .first()
  await expect(ownerRow).toBeVisible({ timeout: 20_000 })
  return (await ownerRow.locator('span.truncate').first().innerText()).trim()
}

async function openMembersPanelIfClosed(page: Page) {
  if (!(await page.locator('[data-testid="members-panel"]').isVisible().catch(() => false))) {
    await page.locator('[data-testid="room-members-button"]').click()
  }
  await expect(page.locator('[data-testid="members-panel"]')).toBeVisible()
}

async function createAltIdentity(page: Page, name: string) {
  await page.locator('[data-testid="identity-menu-button"]').click()
  await page.locator('[data-testid="identity-switch-button"]').click()
  const modal = page.locator('[data-testid="switch-identity-modal"]')
  await expect(modal).toBeVisible()
  await modal.locator('[data-testid="new-identity-name-input"]').fill(name)
  await modal.locator('[data-testid="create-identity-button"]').click()
  await expect(modal).toContainText(name, { timeout: 30_000 })
  await page.keyboard.press('Escape')
  await expect(modal).toBeHidden()
}

function accentedLookalike(name: string): string {
  const map: Record<string, string> = {
    a: 'á',
    e: 'é',
    i: 'í',
    o: 'ó',
    u: 'ú',
    c: 'ç',
    n: 'ñ',
    y: 'ý',
  }
  let out = ''
  let replaced = false
  for (const ch of name) {
    const lower = ch.toLowerCase()
    if (!replaced && map[lower]) {
      const accented = map[lower]
      out += ch === lower ? accented : accented.toUpperCase()
      replaced = true
    } else {
      out += ch
    }
  }
  if (!replaced) throw new Error(`cannot build a lookalike for ${name}`)
  return out
}

async function joinWithCode(visitor: AppSession, code: string) {
  await visitor.page.locator('[data-testid="rail-invites-link"]').click()
  await expect(visitor.page.locator('[data-testid="invite-code-input"]')).toBeVisible()
  await visitor.page.locator('[data-testid="invite-code-input"]').fill(code)
  await visitor.page.locator('[data-testid="open-invitation-button"]').click()
}

test.describe('members', () => {
  test('members panel toggle/search, profile modal, copy handle, DM route, invite modal', async ({
    app,
  }) => {
    const { page } = app
    const room = await createTestRoom(page, { name: uniqueName('Members Panel Room') })
    const ownerName = await ownerNameInRoom(page)
    const altName = uniqueName('Panel Alt')
    await createAltIdentity(page, altName)

    // Panel is open by default at desktop width; close and reopen via header.
    await openMembersPanelIfClosed(page)
    await page.locator('[data-testid="members-panel-close"]').click()
    await expect(page.locator('[data-testid="members-panel"]')).toBeHidden()
    await page.locator('[data-testid="room-members-button"]').click()
    await expect(page.locator('[data-testid="members-panel"]')).toBeVisible()

    const rows = page.locator('[data-testid^="member-item-"]')
    await expect(rows).toHaveCount(2, { timeout: 15_000 })
    await expect(page.locator('[data-testid="members-panel"]')).toContainText(altName)
    await expect(page.locator('[data-testid="members-panel"]')).toContainText(ownerName)

    // Search filters member rows; no-results offers clear.
    const search = page.locator('[data-testid="member-search-input"]')
    await search.fill(altName)
    await expect(rows).toHaveCount(1)
    await expect(rows.first()).toContainText(altName)
    await search.fill('no-such-member-xyz')
    await expect(page.locator('[data-testid="members-list"]')).toContainText('No members found')
    await page.locator('[data-testid="members-list"]').getByRole('button', { name: 'Clear search' }).click()
    await expect(search).toHaveValue('')
    await expect(rows).toHaveCount(2)

    // Invite modal from the members panel: link, QR, code tabs.
    await page.locator('[data-testid="invite-member-button"]').click()
    const inviteModal = page.locator('[data-testid="invite-member-modal"]')
    await expect(inviteModal).toBeVisible()
    await expect(page.locator('[data-testid="invite-link-copy"]')).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('[data-testid="invite-qr"]')).toBeVisible({ timeout: 15_000 })
    await page.locator('[data-testid="invite-link-copy"]').click()
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('invitation=')
    await inviteModal.locator('button[data-value="code"]').click()
    await expect(page.locator('[data-testid="invite-code-copy"]')).toBeVisible()
    const code = await page.locator('#invite-code-field').inputValue()
    expect(code.length).toBeGreaterThan(8)
    await page.locator('[data-testid="invite-code-copy"]').click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(code)
    await page.locator('[data-testid="invite-member-close"]').click()
    await expect(inviteModal).toBeHidden()

    // Profile modal for the other member (owner): copy handle, close.
    const ownerRow = rows.filter({ hasText: ownerName })
    await ownerRow.click()
    const profile = page.locator('[data-testid="member-info-modal"]')
    await expect(profile).toBeVisible()
    await expect(profile).toContainText(ownerName)
    await page.locator('[data-testid="member-copy-handle"]').click()
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toMatch(/^@\S+$/)
    await page.keyboard.press('Escape')
    await expect(profile).toBeHidden()

    // Message button opens the DM route.
    await ownerRow.click()
    await expect(profile).toBeVisible()
    await expect(page.locator('[data-testid="member-message-button"]')).toBeVisible()
    await page.locator('[data-testid="member-message-button"]').click()
    await expect(profile).toBeHidden()
    await expect(page).toHaveURL(/#\/dm\//)
    await expect(page.locator('[data-testid="dm-header"]')).toBeVisible({ timeout: 15_000 })
    expect(room.id).toBeTruthy()

    expect(appErrors(app.errors)).toEqual([])
  })

  test('visitor joins by invite code; owner sees member, deputizes, and bans with confirm', async ({
    app,
    openApp,
  }) => {
    const { page } = app
    const room = await createTestRoom(page, { name: uniqueName('Moderation Room') })
    const ownerName = await ownerNameInRoom(page)
    await openMembersPanelIfClosed(page)

    // Owner creates an invite code.
    await page.locator('[data-testid="invite-member-button"]').click()
    const inviteModal = page.locator('[data-testid="invite-member-modal"]')
    await expect(inviteModal).toBeVisible()
    await expect(page.locator('[data-testid="invite-link-copy"]')).toBeVisible({ timeout: 20_000 })
    await inviteModal.locator('button[data-value="code"]').click()
    const code = await page.locator('#invite-code-field').inputValue()
    await page.locator('[data-testid="invite-member-close"]').click()
    await expect(inviteModal).toBeHidden()

    const visitor = await openApp({ origin: 'visitor' })
    try {
      await joinWithCode(visitor, code)
      await expect(visitor.page).toHaveURL(new RegExp(`#/room/${room.id}`), { timeout: 60_000 })
      await expect(visitor.page.locator('h1').filter({ hasText: room.name }).first()).toBeVisible()

      // Owner sees the second member live.
      const rows = page.locator('[data-testid^="member-item-"]')
      await expect(rows).toHaveCount(2, { timeout: 30_000 })
      await expect(page.locator('[data-testid="room-members-button"]')).toContainText('2')
      const visitorRow = rows.filter({ hasNotText: ownerName }).first()
      await expect(visitorRow).toBeVisible()
      const visitorId = (await visitorRow.getAttribute('data-testid'))!.replace(/^member-item-/, '')
      const visitorName = (await visitorRow.locator('span.truncate').first().innerText()).trim()

      // Deputize.
      await visitorRow.click()
      const profile = page.locator('[data-testid="member-info-modal"]')
      await expect(profile).toBeVisible()
      await expect(page.locator('[data-testid="member-info-deputize-button"]')).toBeVisible()
      await page.locator('[data-testid="member-info-deputize-button"]').click()
      await expect(profile).toBeHidden({ timeout: 20_000 })
      await expect(page.locator(`[data-testid="member-deputy-${visitorId}"]`)).toBeVisible()
      await visitorRow.click()
      await expect(page.locator('[data-testid="member-info-deputy-badge"]')).toBeVisible()
      await expect(page.locator('[data-testid="member-info-revoke-deputy-button"]')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(profile).toBeHidden()

      // Ban: cancel keeps member, confirm bans.
      await visitorRow.click()
      await expect(profile).toBeVisible()
      await page.locator('[data-testid="member-info-ban-button"]').click()
      await expect(page.locator('[data-testid="confirm-ban-panel"]')).toBeVisible()
      await page.locator('[data-testid="confirm-ban-cancel"]').click()
      await expect(page.locator('[data-testid="confirm-ban-panel"]')).toBeHidden()
      await page.locator('[data-testid="member-info-ban-button"]').click()
      await page.locator('[data-testid="confirm-ban-confirm"]').click()
      await expect(profile).toBeHidden({ timeout: 20_000 })
      // The bridge omits banned members from the snapshot, so the row is removed
      // and the room count drops back to the owner.
      await expect(rows).toHaveCount(1, { timeout: 20_000 })
      await expect(page.locator('[data-testid="members-panel"]')).not.toContainText(visitorName)
      await expect(page.locator('[data-testid="room-members-button"]')).toContainText('1')
      // A banned member can no longer post from their session.
      await expect(visitor.page.locator('[data-testid="message-input"]')).toBeVisible()
      await visitor.page.locator('[data-testid="message-input"]').fill('blocked after ban')
      await visitor.page.locator('[data-testid="send-message-button"]').click()
      await expect(
        visitor.page.getByText(/banned from this room|Could not send message/i).first(),
      ).toBeVisible({ timeout: 30_000 })
      await expect(page.getByText('blocked after ban')).toHaveCount(0)
    } finally {
      await visitor.close()
    }

    expect(appErrors(app.errors)).toEqual([])
  })

  test('open-room newcomer waits for sponsor, is sponsored, renamed to a confusable name shows impersonation warnings', async ({
    app,
    openApp,
  }) => {
    test.setTimeout(180_000)
    const { page } = app
    const room = await createTestRoom(page, {
      name: uniqueName('Sponsor Room'),
      description: 'Open room for newcomer sponsor flow',
    })
    const ownerName = await ownerNameInRoom(page)

    const visitor = await openApp({ origin: 'visitor' })
    try {
      // Join the open public room by room id (proof-of-work public join).
      await joinWithCode(visitor, room.id)
      await expect(visitor.page).toHaveURL(new RegExp(`#/room/${room.id}`), { timeout: 120_000 })
      await expect(visitor.page.locator('h1').filter({ hasText: room.name }).first()).toBeVisible()

      await openMembersPanelIfClosed(page)
      const rows = page.locator('[data-testid^="member-item-"]')
      await expect(rows).toHaveCount(2, { timeout: 30_000 })
      // Newcomers are not counted in the room member count until sponsored.
      await expect(page.locator('[data-testid="room-members-button"]')).toContainText('1')
      const visitorRow = rows.filter({ hasNotText: ownerName }).first()
      await expect(visitorRow).toBeVisible()
      const visitorId = (await visitorRow.getAttribute('data-testid'))!.replace(/^member-item-/, '')

      // Newcomer prompt and marker while unsponsored.
      await expect(page.locator('[data-testid="newcomers-waiting"]')).toBeVisible({
        timeout: 20_000,
      })
      await expect(page.locator('[data-testid="newcomers-waiting-heading"]')).toContainText(
        'newcomer waiting for a sponsor',
      )
      await expect(page.locator(`[data-testid="member-new-${visitorId}"]`)).toBeVisible()
      await expect(page.locator('[data-testid="newcomers-group-heading"]')).toBeVisible()

      // Sponsor via profile modal (click the name so the inline sponsor chip is not hit).
      await visitorRow.locator('span.truncate').first().click()
      const profile = page.locator('[data-testid="member-info-modal"]')
      await expect(profile).toBeVisible()
      await expect(page.locator('[data-testid="member-newcomer-alert"]')).toBeVisible()
      await expect(page.locator('[data-testid="member-info-sponsor-button"]')).toBeVisible()
      await page.locator('[data-testid="member-info-sponsor-button"]').click()
      await expect(profile).toBeHidden({ timeout: 20_000 })
      await expect(page.locator('[data-testid="newcomers-waiting"]')).toBeHidden({
        timeout: 20_000,
      })
      await expect(page.locator(`[data-testid="member-new-${visitorId}"]`)).toBeHidden()
      await expect(page.locator('[data-testid="room-members-button"]')).toContainText('2', {
        timeout: 20_000,
      })

      // Deputize the sponsored member.
      await visitorRow.click()
      await expect(profile).toBeVisible()
      await page.locator('[data-testid="member-info-deputize-button"]').click()
      await expect(profile).toBeHidden({ timeout: 20_000 })
      await expect(page.locator(`[data-testid="member-deputy-${visitorId}"]`)).toBeVisible()

      // Rename the visitor to an accented lookalike of the owner's name.
      const lookalike = accentedLookalike(ownerName)
      await visitor.page.locator('[data-testid="rail-settings-link"]').click()
      const nameInput = visitor.page.locator('[data-testid="settings-display-name-input"]')
      await expect(nameInput).toBeVisible()
      await nameInput.fill(lookalike)
      await visitor.page.locator('[data-testid="settings-profile-save"]').click()
      await expect(visitor.page.getByText('Display name updated')).toBeVisible({
        timeout: 20_000,
      })

      // Visitor sends a message from the confusable name.
      await visitor.page.locator(`[data-testid="room-item-${room.id}"]`).click()
      await expect(visitor.page).toHaveURL(new RegExp(`#/room/${room.id}`))
      const msgId = await sendMessage(visitor.page, 'Message from the lookalike identity')
      const ownerRow = messageRow(page, msgId)
      await expect(ownerRow).toContainText('Message from the lookalike identity', {
        timeout: 30_000,
      })
      await expect(
        page.locator('[data-testid="message-author-impersonation-warning"]').first(),
      ).toBeVisible()

      // Members panel row and profile modal carry the impersonation warning.
      await expect(page.locator(`[data-testid="member-impersonation-${visitorId}"]`)).toBeVisible({
        timeout: 20_000,
      })
      await visitorRow.click()
      await expect(profile).toBeVisible()
      await expect(profile).toContainText(lookalike)
      await expect(page.locator('[data-testid="member-info-impersonation-tag"]')).toBeVisible()
      await expect(page.locator('[data-testid="member-info-impersonation-explanation"]')).toBeVisible()
      await expect(profile).toContainText('Resembles:')
      await page.keyboard.press('Escape')
      await expect(profile).toBeHidden()
    } finally {
      await visitor.close()
    }

    expect(appErrors(app.errors)).toEqual([])
  })
})
