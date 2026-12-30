import {
  appErrors,
  createRoom,
  expect,
  messageRow,
  roomIdFromUrl,
  sendMessage,
  uniqueName,
  test,
} from '../fixtures'

test.describe('rooms and messages', () => {
  test('room creation options render, edit room details/topic, header actions work', async ({
    app,
  }) => {
    const { page } = app
    const name = uniqueName('Options Room')
    const { id } = await createRoom(page, {
      name,
      description: 'Created with options',
      maxMembers: 5,
      listInDiscover: true,
    })
    expect(roomIdFromUrl(page)).toBe(id)
    await expect(page.locator('[data-testid="room-header-description"]')).toContainText(
      'Created with options',
    )
    await expect(page.locator('[data-testid="room-members-button"]')).toContainText('1')

    // Edit room: update name, description, topic and verify header updates.
    await page.locator('[data-testid="edit-room-button"]').click()
    const modal = page.locator('[data-testid="edit-room-modal"]')
    await expect(modal).toBeVisible()
    const renamed = `${name} edited`
    await page.locator('[data-testid="edit-room-name-input"]').fill(renamed)
    await page.locator('[data-testid="edit-room-description-input"]').fill('Edited description')
    await page.locator('[data-testid="edit-room-topic-input"]').fill('Pinned topic note')
    await page.locator('[data-testid="edit-room-save"]').click()
    await expect(modal).toBeHidden()
    await expect(page.locator('h1').filter({ hasText: renamed })).toBeVisible()
    // Topic takes precedence over description in the header line.
    await expect(page.locator('[data-testid="room-header-description"]')).toContainText(
      'Pinned topic note',
    )

    // Room actions menu: room list row exposes actions; open notifications modal.
    await page.locator(`[data-testid="room-actions-${id}"]`).click()
    await expect(page.getByRole('menuitem', { name: 'Pin' })).toBeVisible()
    await page.keyboard.press('Escape')

    await page.locator('[data-testid="room-notifications-button"]').click()
    await expect(page.locator('[data-testid="notification-modal"]')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-testid="notification-modal"]')).toBeHidden()

    // Header "more" menu contains link actions and leave.
    await page.locator('[data-testid="room-more-button"]').click()
    await expect(page.locator('[data-testid="copy-public-room-link"]')).toBeVisible()
    await expect(page.locator('[data-testid="copy-short-room-link"]')).toBeVisible()
    await page.keyboard.press('Escape')

    expect(appErrors(app.errors)).toEqual([])
  })

  test('message lifecycle: send, edit, reply, react, copy, search, delete', async ({ app }) => {
    const { page, context } = app
    const { name } = await createRoom(page, { name: uniqueName('Messages Room') })
    const token = `tok${Date.now().toString(36)}`
    const body = `Original message ${token}`
    const id = await sendMessage(page, body)
    const row = messageRow(page, id)
    await expect(row).toContainText(body)

    // Edit message
    await page.locator(`[data-testid="message-more-${id}"]`).click()
    await page.locator(`[data-testid="message-edit-${id}"]`).click()
    const editInput = page.locator('[data-testid="message-edit-input"]')
    await expect(editInput).toBeVisible()
    await editInput.fill(`Edited message ${token}`)
    await page.locator('[data-testid="message-edit-save"]').click()
    await expect(row).toContainText(`Edited message ${token}`)

    // Edit cancel keeps body unchanged
    await page.locator(`[data-testid="message-more-${id}"]`).click()
    await page.locator(`[data-testid="message-edit-${id}"]`).click()
    await page.locator('[data-testid="message-edit-input"]').fill('should not save')
    await page.locator('[data-testid="message-edit-cancel"]').click()
    await expect(row).toContainText(`Edited message ${token}`)

    // Reaction add + remove
    await page.locator(`[data-testid="message-react-${id}"]`).click()
    await page.getByRole('button', { name: 'React with 👍' }).click()
    const chip = page.locator(`[data-testid="reaction-chip-${id}-👍"]`)
    await expect(chip).toBeVisible()
    await expect(chip).toContainText('1')
    await chip.click()
    await expect(chip).toBeHidden()

    // Reply creates a quote block that jumps to the target.
    await page.locator(`[data-testid="message-reply-${id}"]`).click()
    await expect(page.locator('[data-testid="reply-preview"]')).toBeVisible()
    const replyText = `Reply to ${token}`
    const replyInput = page.locator('[data-testid="message-input"]')
    await replyInput.fill(replyText)
    await page.locator('[data-testid="send-message-button"]').click()
    const replyRow = page.locator('[data-testid^="message-item-"]').filter({ hasText: replyText }).last()
    await expect(replyRow).toBeVisible()
    const replyId = (await replyRow.getAttribute('data-testid'))!.replace(/^message-item-/, '')
    const quote = page.locator(`[data-testid="reply-quote-${replyId}"]`)
    await expect(quote).toBeVisible()
    await expect(quote).toContainText(token)
    await quote.click()
    await expect(messageRow(page, id)).toBeVisible()

    // Copy message text to clipboard
    await page.locator(`[data-testid="message-copy-${id}"]`).click()
    const clip = await page.evaluate(() => navigator.clipboard.readText())
    expect(clip).toContain(`Edited message ${token}`)

    // In-room search finds the edited message and navigates matches.
    await page.locator('[data-testid="room-search-button"]').click()
    const searchInput = page.locator('[data-testid="message-search-input"]')
    await expect(searchInput).toBeVisible()
    await searchInput.fill(token)
    await expect(page.locator('[data-testid="message-search-count"]')).toHaveText('1 of 2')
    await page.locator('[data-testid="message-search-next"]').click()
    await expect(page.locator('[data-testid="message-search-count"]')).toHaveText('2 of 2')
    await page.locator('[data-testid="message-search-prev"]').click()
    await expect(page.locator('[data-testid="message-search-count"]')).toHaveText('1 of 2')
    await searchInput.fill('no-such-message-anywhere')
    await expect(page.locator('[data-testid="message-search-count"]')).toHaveText('No matches')
    await searchInput.press('Escape')
    await expect(page.locator('[data-testid="message-search-bar"]')).toBeHidden()

    // Delete message (confirm dialog)
    page.once('dialog', (dialog) => void dialog.accept())
    await page.locator(`[data-testid="message-more-${id}"]`).click()
    await page.locator(`[data-testid="message-delete-${id}"]`).click()
    await expect(messageRow(page, id)).toBeHidden()

    // Room rail shows last message snippet and stays functional.
    await expect(page.locator('[data-testid="room-list"]')).toContainText(name)
    expect(appErrors(app.errors)).toEqual([])
  })

  test('composer drafts persist per room in memory and reply can be cancelled', async ({ app }) => {
    const { page } = app
    const first = await createRoom(page, { name: uniqueName('Draft Room A') })
    const input = page.locator('[data-testid="message-input"]')
    await input.fill('draft for first room')
    const second = await createRoom(page, { name: uniqueName('Draft Room B') })
    await expect(page.locator('[data-testid="message-input"]')).toHaveValue('')
    await page
      .locator('[data-testid^="room-item-"]')
      .filter({ hasText: first.name })
      .first()
      .click()
    await expect(page.locator('[data-testid="message-input"]')).toHaveValue('draft for first room')
    expect(second.id).not.toBe(first.id)

    const msg = await sendMessage(page, 'reply target')
    await page.locator(`[data-testid="message-reply-${msg}"]`).click()
    await expect(page.locator('[data-testid="reply-preview"]')).toBeVisible()
    await page.locator('[data-testid="cancel-reply-button"]').click()
    await expect(page.locator('[data-testid="reply-preview"]')).toBeHidden()
  })
})
