import type { Page } from '@playwright/test'
import { appErrors, expect, roomIdFromUrl, test, uniqueName } from '../fixtures'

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

async function openInviteModal(page: Page) {
  const inviteButton = page.locator('[data-testid="invite-member-button"]')
  await expect(inviteButton).toBeVisible({ timeout: 15_000 })
  await inviteButton.click()
  const modal = page.locator('[data-testid="invite-member-modal"]')
  await expect(modal).toBeVisible()
  await expect(page.locator('[data-testid="invite-qr"]')).toBeVisible({ timeout: 30_000 })
  return modal
}

async function readInviteCode(page: Page) {
  const modal = await openInviteModal(page)
  await modal.locator('[data-value="code"]').click()
  const codeInput = page.locator('#invite-code-field')
  await expect(codeInput).toBeVisible()
  const code = await codeInput.inputValue()
  expect(code.length).toBeGreaterThan(20)
  return { modal, code }
}

async function createInviteForNewRoom(page: Page) {
  const roomName = uniqueName('Invite Room')
  const { id: roomId } = await createInviteOnlyRoom(page, roomName)
  const { modal, code } = await readInviteCode(page)
  await modal.locator('[data-testid="invite-member-close"]').click()
  await expect(modal).toBeHidden()
  return { roomId, roomName, code }
}

test.describe('invites', () => {
  test('invite member modal renders QR, copies link/code; /invites rejects bad codes and accepts a valid one', async ({
    app,
    openApp,
  }) => {
    const main = app.page
    const roomName = uniqueName('Invites Room')
    const { id: roomId } = await createInviteOnlyRoom(main, roomName)

    const modal = await openInviteModal(main)
    await expect(modal.locator('[data-testid="invite-qr"] svg').first()).toBeVisible()
    const linkField = main.locator('#invite-link-field')
    const link = await linkField.inputValue()
    expect(link).toContain('?invitation=')
    await main.locator('[data-testid="invite-link-copy"]').click()
    await expect
      .poll(() => main.evaluate(() => navigator.clipboard.readText()))
      .toBe(link)

    await modal.locator('[data-value="code"]').click()
    const codeField = main.locator('#invite-code-field')
    const code = await codeField.inputValue()
    expect(code.length).toBeGreaterThan(20)
    await expect(main.locator('[data-testid="invite-qr"] svg').first()).toBeVisible()
    await main.locator('[data-testid="invite-code-copy"]').click()
    await expect
      .poll(() => main.evaluate(() => navigator.clipboard.readText()))
      .toBe(code)

    await modal.locator('[data-testid="invite-member-close"]').click()
    await expect(modal).toBeHidden()

    const visitor = await openApp({ origin: 'visitor', goto: '/#/invites' })
    try {
      const vp = visitor.page
      await expect(vp.locator('[data-testid="invite-code-input"]')).toBeVisible()
      await vp.locator('[data-testid="invite-code-input"]').fill('definitely not an invite')
      await vp.locator('[data-testid="open-invitation-button"]').click()
      await expect(vp.getByRole('alert')).toContainText(
        "That doesn't look like a valid invite code, room link, or room ID.",
      )

      await vp.locator('[data-testid="invite-code-input"]').fill(code)
      await vp.locator('[data-testid="open-invitation-button"]').click()
      await vp.waitForURL(new RegExp(`#/room/${roomId}`), { timeout: 60_000 })
      await expect(vp.locator('h1').filter({ hasText: roomName }).first()).toBeVisible({
        timeout: 15_000,
      })

      expect(appErrors(app.errors)).toEqual([])
      expect(appErrors(visitor.errors)).toEqual([])
    } finally {
      await visitor.close()
    }
  })

  test('invitation deep link joins; join-with-code validates; QR scan dialogs open and close', async ({
    app,
    openApp,
  }) => {
    const main = app.page
    const { roomId, roomName, code } = await createInviteForNewRoom(main)

    const visitor = await openApp({
      origin: 'visitor',
      goto: `/?invitation=${encodeURIComponent(code)}`,
    })
    try {
      const vp = visitor.page
      await expect(vp.locator('[data-testid="invite-code-input"]')).toHaveValue(code, {
        timeout: 15_000,
      })
      await vp.locator('[data-testid="open-invitation-button"]').click()
      await vp.waitForURL(new RegExp(`#/room/${roomId}`), { timeout: 60_000 })
      await expect(vp.locator('h1').filter({ hasText: roomName }).first()).toBeVisible({
        timeout: 15_000,
      })

      // Join-with-code modal validation and scanner dialog on main.
      await main.locator('[data-testid="identity-menu-button"]').click()
      await main.getByRole('menuitem', { name: /Join with code/i }).click()
      const joinModal = main.locator('[data-testid="join-with-code-modal"]')
      await expect(joinModal).toBeVisible()
      await joinModal.locator('[data-testid="join-code-submit"]').click()
      await expect(joinModal.getByRole('alert')).toContainText(
        "That doesn't look like a valid invite code, room link, or room ID.",
      )
      await joinModal.locator('[data-testid="join-code-input"]').fill('!!!')
      await joinModal.locator('[data-testid="join-code-submit"]').click()
      await expect(joinModal.getByRole('alert')).toBeVisible()

      await joinModal.locator('[data-testid="join-code-scan-button"]').click()
      const scanDialog = main.locator('[data-testid="qr-scan-dialog"]')
      await expect(scanDialog).toBeVisible()
      await scanDialog.getByRole('button', { name: 'Close' }).first().click()
      await expect(scanDialog).toBeHidden()
      await expect(joinModal).toBeVisible()
      await joinModal.getByRole('button', { name: 'Cancel' }).click()
      await expect(joinModal).toBeHidden()

      // Invites page scanner dialog opens and closes without camera access.
      await main.locator('[data-testid="rail-invites-link"]').click()
      await expect(main.locator('[data-testid="invite-code-input"]')).toBeVisible()
      await main.locator('[data-testid="invite-code-scan-button"]').click()
      await expect(scanDialog).toBeVisible()
      await scanDialog.getByRole('button', { name: 'Close' }).first().click()
      await expect(scanDialog).toBeHidden()

      expect(appErrors(app.errors)).toEqual([])
    } finally {
      await visitor.close()
    }
  })

  test.fixme(
    'pending invitation accept/decline and history (blocked: store.invitations is never populated)',
    async () => {
      // App bug: no code path ever calls setInvitations/adds a pending Invitation or fills
      // invitationCodeRef, so /invites pending count/cards, accept/decline, and history are
      // unreachable. DM invite cards are the only working invitation acceptance path.
    },
  )
})
