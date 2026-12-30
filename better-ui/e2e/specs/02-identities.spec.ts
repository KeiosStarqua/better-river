import type { Page } from '@playwright/test'
import {
  appErrors,
  createRoom,
  expect,
  sendMessage,
  uniqueName,
  test,
  waitConnected,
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

async function openMembersPanelIfClosed(page: Page) {
  if (!(await page.locator('[data-testid="members-panel"]').isVisible().catch(() => false))) {
    await page.locator('[data-testid="room-members-button"]').click()
  }
  await expect(page.locator('[data-testid="members-panel"]')).toBeVisible()
}

async function ownerInRoom(page: Page): Promise<{ name: string; handle: string }> {
  await openMembersPanelIfClosed(page)
  const ownerRow = page
    .locator('[data-testid^="member-item-"]')
    .filter({ has: page.locator('[data-testid^="member-owner-"]') })
    .first()
  await expect(ownerRow).toBeVisible({ timeout: 20_000 })
  const name = (await ownerRow.locator('span.truncate').first().innerText()).trim()
  const handle = (await ownerRow.locator('span.truncate').last().innerText()).trim()
  return { name, handle }
}

async function openIdentityMenu(page: Page) {
  await page.locator('[data-testid="identity-menu-button"]').click()
  await expect(page.locator('[data-testid="identity-switch-button"]')).toBeVisible()
}

async function openSwitchIdentityModal(page: Page) {
  await openIdentityMenu(page)
  await page.locator('[data-testid="identity-switch-button"]').click()
  const modal = page.locator('[data-testid="switch-identity-modal"]')
  await expect(modal).toBeVisible()
  return modal
}

async function currentIdentityName(page: Page): Promise<string> {
  const label = await page.locator('[data-testid="identity-menu-button"]').getAttribute('aria-label')
  const match = label?.match(/: (.+) \(@[^)]*\)\. Open identity menu\.$/)
  if (!match) throw new Error(`unexpected identity menu label: ${label}`)
  return match[1]
}

async function createIdentity(modal: ReturnType<Page['locator']>, name: string) {
  await modal.locator('[data-testid="new-identity-name-input"]').fill(name)
  await modal.locator('[data-testid="create-identity-button"]').click()
  await expect(modal).toContainText(name, { timeout: 30_000 })
}

test.describe('identities', () => {
  test('identity menu, join with code, switch modal: export token, create and rename identity', async ({
    app,
  }) => {
    const { page } = app
    const room = await createTestRoom(page, { name: uniqueName('Identity Room') })

    await page.locator('[data-testid="identity-menu-button"]').click()
    await expect(page.getByText(`Identity in ${room.name}`)).toBeVisible()
    await expect(page.locator('[data-testid="identity-join-code-button"]')).toBeVisible()
    await page.locator('[data-testid="identity-join-code-button"]').click()
    const joinModal = page.locator('[data-testid="join-with-code-modal"]')
    await expect(joinModal).toBeVisible()
    await expect(page.locator('[data-testid="join-code-input"]')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(joinModal).toBeHidden()

    const modal = await openSwitchIdentityModal(page)
    await expect(modal).toContainText('Switch identity')

    // Export token: generated when the dialog opens, explained, copyable.
    const tokenField = page.locator('[data-testid="export-identity-token"]')
    await expect(tokenField).toBeVisible({ timeout: 15_000 })
    const token = await tokenField.inputValue()
    expect(token).toContain('-----BEGIN RIVER IDENTITY-----')
    expect(token).toContain('-----END RIVER IDENTITY-----')
    await expect(page.locator('[data-testid="export-identity-explainer"]')).toContainText(
      'This token contains your private key',
    )
    await page.locator('[data-testid="export-identity-copy"]').click()
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('-----BEGIN RIVER IDENTITY-----')
    // Create a new identity (becomes current).
    const altName = uniqueName('Alt Identity')
    await createIdentity(modal, altName)
    await expect(modal.locator('[data-testid^="identity-item-"]').filter({ hasText: altName })).toContainText(
      'Current',
    )

    // Rename the current identity.
    const renamed = `${altName} Renamed`
    await page.locator('[data-testid="rename-identity-input"]').fill(renamed)
    await page.locator('[data-testid="rename-identity-save"]').click()
    await expect(modal).toContainText(renamed, { timeout: 15_000 })
    await page.keyboard.press('Escape')
    await expect(modal).toBeHidden()
    expect(await currentIdentityName(page)).toBe(renamed)

    expect(appErrors(app.errors)).toEqual([])
  })

  test('import identity rejects a bad token and replaces the current identity after confirmation', async ({
    app,
  }) => {
    const { page } = app
    const room = await createTestRoom(page, { name: uniqueName('Import Room') })
    const { handle: ownerHandle } = await ownerInRoom(page)

    const modal = await openSwitchIdentityModal(page)
    const tokenField = page.locator('[data-testid="export-identity-token"]')
    await expect(tokenField).toBeVisible({ timeout: 15_000 })
    const originalToken = await tokenField.inputValue()

    const altName = uniqueName('Import Alt')
    await createIdentity(modal, altName)
    await page.keyboard.press('Escape')
    expect(await currentIdentityName(page)).toBe(altName)

    const modal2 = await openSwitchIdentityModal(page)
    const importInput = modal2.locator('[data-testid="import-identity-input"]')
    await importInput.fill('definitely-not-a-valid-identity-token')
    await modal2.locator('[data-testid="import-identity-button"]').click()
    await expect(modal2.locator('[data-testid="import-identity-error"]')).toBeVisible()
    await expect(modal2.locator('[data-testid="import-identity-error"]')).not.toBeEmpty()

    await importInput.fill(originalToken)
    await modal2.locator('[data-testid="import-identity-button"]').click()
    const confirm = modal2.locator('[data-testid="import-identity-confirm"]')
    await expect(confirm).toBeVisible({ timeout: 15_000 })
    await expect(confirm).toContainText(room.name)
    await expect(confirm).toContainText('saved first so you can switch back')
    await modal2.locator('[data-testid="import-identity-replace"]').click()
    await expect(modal2).toBeHidden({ timeout: 15_000 })
    await expect(page.locator('[data-testid="identity-menu-button"]')).toHaveAttribute(
      'aria-label',
      new RegExp(`\\(@${ownerHandle.replace(/^@/, '')}\\)`),
    )

    expect(appErrors(app.errors)).toEqual([])
  })

  test('switch identity, send as it, persists after reload, switch back to owner', async ({
    app,
  }) => {
    const { page } = app
    const room = await createTestRoom(page, { name: uniqueName('Switch Room') })
    const { name: ownerName, handle: ownerHandle } = await ownerInRoom(page)

    const modal = await openSwitchIdentityModal(page)
    const altName = uniqueName('Switch Alt')
    await createIdentity(modal, altName)
    await page.keyboard.press('Escape')
    await expect(modal).toBeHidden()
    expect(await currentIdentityName(page)).toBe(altName)

    await sendMessage(page, 'Sent as the alternate identity')
    const altRow = page.locator('[data-testid^="message-item-"]').filter({
      hasText: 'Sent as the alternate identity',
    })
    await expect(altRow).toContainText(altName)

    await page.reload({ waitUntil: 'domcontentloaded' })
    await waitConnected(page)
    await expect(page.locator('h1').filter({ hasText: room.name }).first()).toBeVisible({
      timeout: 20_000,
    })
    expect(await currentIdentityName(page)).toBe(altName)
    await expect(altRow).toContainText(altName)

    const modal2 = await openSwitchIdentityModal(page)
    const ownerItem = modal2
      .locator('[data-testid^="identity-item-"]')
      .filter({ hasText: ownerHandle })
    await ownerItem.locator('[data-testid^="switch-identity-"]').click()
    await expect(modal2).toBeHidden({ timeout: 15_000 })
    await expect(page.locator('[data-testid="identity-menu-button"]')).toHaveAttribute(
      'aria-label',
      new RegExp(`\\(@${ownerHandle.replace(/^@/, '')}\\)`),
    )

    await sendMessage(page, 'Back to the owner identity')
    const ownerRow = page.locator('[data-testid^="message-item-"]').filter({
      hasText: 'Back to the owner identity',
    })
    await expect(ownerRow).toContainText(ownerName)

    // Reloading a hash route triggers a dev-only SSR hydration mismatch
    // (server renders "/" while the client router sees the hash route); ignore
    // that known noise and still require no other page errors.
    expect(appErrors(app.errors).filter((line) => !/Hydration failed/.test(line))).toEqual([])
  })

  test('kept identity that is not a member of the room can be invited back', async ({ app }) => {
    const { page } = app
    const room = await createTestRoom(page, { name: uniqueName('Invite Kept Room'), maxMembers: 4 })
    const { name: ownerName, handle: ownerHandle } = await ownerInRoom(page)

    const modal = await openSwitchIdentityModal(page)
    await createIdentity(modal, uniqueName('Kept One'))
    await createIdentity(modal, uniqueName('Kept Two'))
    await createIdentity(modal, uniqueName('Kept Three'))
    await page.keyboard.press('Escape')
    await expect(modal).toBeHidden()

    // Switch back to the owner so the room can be edited.
    const modalOwner = await openSwitchIdentityModal(page)
    await modalOwner
      .locator('[data-testid^="identity-item-"]')
      .filter({ hasText: ownerHandle })
      .locator('[data-testid^="switch-identity-"]')
      .click()
    await expect(modalOwner).toBeHidden()
    await expect(page.locator('[data-testid="identity-menu-button"]')).toHaveAttribute(
      'aria-label',
      new RegExp(`\\(@${ownerHandle.replace(/^@/, '')}\\)`),
    )

    // Lowering the cap below the member count evicts members; raise it again
    // so the evicted identity can be invited back.
    await page.locator('[data-testid="edit-room-button"]').click()
    const editModal = page.locator('[data-testid="edit-room-modal"]')
    await expect(editModal).toBeVisible()
    await page.locator('[data-testid="edit-room-max-members-input"]').fill('2')
    await page.locator('[data-testid="edit-room-save"]').click()
    await expect(editModal).toBeHidden({ timeout: 30_000 })
    await page.locator('[data-testid="edit-room-button"]').click()
    await expect(editModal).toBeVisible()
    await page.locator('[data-testid="edit-room-max-members-input"]').fill('4')
    await page.locator('[data-testid="edit-room-save"]').click()
    await expect(editModal).toBeHidden({ timeout: 30_000 })

    const modal2 = await openSwitchIdentityModal(page)
    const notMemberBadge = modal2.locator('[data-testid^="identity-not-member-"]').first()
    await expect(notMemberBadge).toBeVisible({ timeout: 15_000 })
    const inviteButton = modal2.locator('[data-testid^="invite-identity-"]').first()
    await expect(inviteButton).toBeVisible()
    await inviteButton.click()
    await expect(notMemberBadge).toBeHidden({ timeout: 15_000 })
    await expect(modal2.locator('[data-testid^="invite-identity-"]')).toHaveCount(0)
    await page.keyboard.press('Escape')

    expect(appErrors(app.errors)).toEqual([])
  })

  test('identities page: summary stats, search/clear/no-results, copy key, room link navigates', async ({
    app,
  }) => {
    const { page } = app
    const room = await createTestRoom(page, { name: uniqueName('Identities Page Room') })
    const modal = await openSwitchIdentityModal(page)
    const altName = uniqueName('Page Alt')
    await createIdentity(modal, altName)
    await page.keyboard.press('Escape')
    await expect(modal).toBeHidden()

    await page.locator('[data-testid="rail-identities-link"]').click()
    await expect(page.locator('[data-testid="identities-page"]')).toBeVisible()
    await expect(page.locator('[data-testid="identities-summary"]')).toBeVisible()
    const totalText = await page.locator('[data-testid="identities-stat-total"]').textContent()
    const total = Number(totalText)
    // Tests share the main test origin, so assert relative counts for our room.
    expect(total).toBeGreaterThanOrEqual(2)
    expect(Number(await page.locator('[data-testid="identities-stat-rooms"]').textContent())).toBeGreaterThanOrEqual(1)
    expect(Number(await page.locator('[data-testid="identities-stat-kept"]').textContent())).toBeGreaterThanOrEqual(1)

    const list = page.locator('[data-testid="identities-list"]')
    await expect(list).toBeVisible()
    const rows = list.locator('[data-testid^="identity-row-"]')
    await expect(rows).toHaveCount(total)
    const altRow = rows.filter({ hasText: altName })
    await expect(altRow).toHaveCount(1)
    await expect(altRow).toContainText(room.name)

    // Copy identity key
    const keyId = (await altRow.locator('[data-testid^="identity-key-"]').getAttribute('title'))!
    const copyId = (await altRow.locator('[data-testid^="identity-copy-"]').getAttribute('data-testid'))!
    await page.locator(`[data-testid="${copyId}"]`).click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(keyId)

    // Search filters; clear button resets.
    const search = page.locator('[data-testid="identities-search-input"]')
    await search.fill(altName)
    await expect(page.locator('[data-testid="identities-result-count"]')).toContainText(
      `Showing 1 of ${total} identities`,
    )
    await expect(altRow).toBeVisible()
    await page.locator('[data-testid="identities-search-clear"]').click()
    await expect(search).toHaveValue('')
    await expect(page.locator('[data-testid="identities-result-count"]')).toBeHidden()
    await expect(rows).toHaveCount(total)

    // No results state + clear.
    await search.fill('no-such-identity-anywhere-xyz')
    await expect(page.locator('[data-testid="identities-no-results"]')).toBeVisible()
    await page.locator('[data-testid="identities-clear-search"]').click()
    await expect(list).toBeVisible()
    await expect(rows).toHaveCount(total)

    // Room link navigates into the room.
    const roomLink = altRow.locator(`[data-testid^="identity-room-link-"]`, { hasText: room.name })
    await expect(roomLink).toBeVisible()
    await roomLink.click()
    await expect(page).toHaveURL(new RegExp(`#/room/${room.id}`))
    await expect(page.locator('h1').filter({ hasText: room.name }).first()).toBeVisible()

    expect(appErrors(app.errors)).toEqual([])
  })

  test('Settings → Privacy opens Manage identities dialog and copies export token', async ({
    app,
  }) => {
    const { page } = app
    await createTestRoom(page, { name: uniqueName('Privacy Settings Room') })
    await page.locator('[data-testid="rail-settings-link"]').click()
    await expect(page.locator('[data-testid="settings-page"]')).toBeVisible()

    await page.locator('[data-testid="settings-manage-identities"]').click()
    const modal = page.locator('[data-testid="switch-identity-modal"]')
    await expect(modal).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(modal).toBeHidden()

    await page.locator('[data-testid="settings-export-identity"]').click()
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('-----BEGIN RIVER IDENTITY-----')

    expect(appErrors(app.errors)).toEqual([])
  })
})
