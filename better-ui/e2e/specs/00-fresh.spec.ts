import {
  appErrors,
  createRoom,
  expect,
  sendMessage,
  uniqueName,
  test,
} from '../fixtures'

test.describe('fresh profile', () => {
  test('empty states render on a clean origin: home, rail tabs, invites, identities, settings', async ({
    freshApp,
  }) => {
    const { page } = freshApp

    await expect(page.locator('[data-testid="home-empty"]')).toBeVisible()
    await expect(page.locator('[data-testid="home-empty"]')).toContainText('No rooms yet')
    await expect(page.locator('[data-testid="home-create-room"]')).toBeVisible()
    await expect(page.locator('[data-testid="home-join-better-river-room"]')).toBeVisible()
    await expect(page.locator('[data-testid="rail-join-better-river-room"]')).toBeVisible()
    await expect(page.locator('[data-testid="connection-status"]')).toHaveAttribute('title', 'Network: Connected')
    await expect(page.locator('[data-testid="rooms-rail"]')).toBeVisible()

    await expect(page.locator('[data-testid="rail-tab-rooms"]')).toBeVisible()
    await expect(page.locator('[data-testid="rail-tab-dms"]')).toBeVisible()
    await page.locator('[data-testid="rail-tab-dms"]').click()
    await expect(page.locator('[data-testid="rail-panel-dms"]')).toBeVisible()
    await expect(page.locator('[data-testid="new-dm-button"]')).toBeVisible()
    await page.locator('[data-testid="rail-tab-rooms"]').click()
    await expect(page.locator('[data-testid="rail-panel-rooms"]')).toBeVisible()
    await expect(page.locator('[data-testid="room-list"]')).toBeVisible()

    await page.locator('[data-testid="rail-invites-link"]').click()
    await expect(page.locator('[data-testid="invites-empty"]')).toBeVisible()
    await expect(page.locator('[data-testid="invite-code-input"]')).toBeVisible()
    await page.locator('[data-testid="invites-tab-history"]').click()
    await expect(page.locator('[data-testid="invites-history-empty"]')).toBeVisible()

    await page.locator('[data-testid="rail-identities-link"]').click()
    await expect(page.locator('[data-testid="identities-page"]')).toBeVisible()
    await expect(page.locator('[data-testid="identities-summary"]')).toBeVisible()
    await expect(page.locator('[data-testid="identities-empty"]')).toBeVisible()
    await expect(page.locator('[data-testid="identities-empty-discover"]')).toBeVisible()

    await page.locator('[data-testid="rail-settings-link"]').click()
    await expect(page.locator('[data-testid="settings-page"]')).toBeVisible()
    for (const heading of [
      'Profile',
      'Appearance',
      'Notifications',
      'Translation',
      'Privacy',
      'Network',
      'About',
    ]) {
      await expect(
        page.locator('[data-testid="settings-page"]').getByRole('heading', { name: heading }),
      ).toBeVisible()
    }

    expect(appErrors(freshApp.errors)).toEqual([])
  })

  test('home empty state: create-room validates name, first room opens, sends a message', async ({
    freshApp,
  }) => {
    const { page } = freshApp

    await page.locator('[data-testid="home-create-room"]').click()
    await expect(page.locator('[data-testid="create-room-modal"]')).toBeVisible()
    await page.locator('[data-testid="create-room-submit"]').click()
    await expect(page.getByText('Room name is required.')).toBeVisible()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.locator('[data-testid="create-room-modal"]')).toBeHidden()

    const name = uniqueName('First Room')
    const { id } = await createRoom(page, {
      name,
      openFromHome: true,
      description: 'First room description',
    })
    await expect(page.locator('[data-testid="home-empty"]')).toBeHidden()
    await expect(page.locator('h1').filter({ hasText: name })).toBeVisible()
    await expect(page.locator('[data-testid="room-header-description"]')).toContainText(
      'First room description',
    )
    await expect(page.locator('[data-testid="room-members-button"]')).toContainText('1')
    await expect(page).toHaveURL(new RegExp(`#/room/${id}`))

    const messageId = await sendMessage(page, 'Hello from a fresh profile')
    await expect(page.locator(`[data-testid="message-item-${messageId}"]`)).toContainText(
      'Hello from a fresh profile',
    )
  })
})
