import {
  appErrors,
  createRoom,
  expect,
  test,
  uniqueName,
} from '../fixtures'

const READY = '[data-testid="discover-results-count"], [data-testid="discover-empty-state"], [data-testid="discover-error"]'

async function openDiscover(page: import('@playwright/test').Page) {
  await page.locator('[data-testid="discover-rooms-button"]').first().click()
  await expect(page).toHaveURL(/#\/discover/)
  await expect(page.getByRole('heading', { name: 'Discover rooms' })).toBeVisible()
  await expect(page.locator(READY).first()).toBeVisible({ timeout: 60_000 })
}

test.describe('discover', () => {
  test.slow()

  test('renders real Atlas rooms, filters, sorts, clears filters, and opens create modal', async ({
    app,
  }) => {
    const { page } = app
    await openDiscover(page)

    // Real Atlas index should yield rooms on the local node.
    await expect(page.locator('[data-testid="discover-error"]')).toHaveCount(0)
    const results = page.locator('[data-testid="discover-results-count"]')
    await expect(results).toBeVisible()
    const cards = page.locator('[data-testid^="discover-room-card-"]')
    const initialCount = await cards.count()
    expect(initialCount).toBeGreaterThan(0)
    const initialCountText = (await results.innerText()).trim()
    expect(initialCountText).toMatch(new RegExp(`^${initialCount} rooms?$`))

    // Discover rail button and Create a room both work from the page.
    await page.locator('[data-testid="discover-create-room-button"]').click()
    await expect(page.locator('[data-testid="create-room-modal"]')).toBeVisible()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.locator('[data-testid="create-room-modal"]')).toBeHidden()

    // Search filters cards, clear button restores them.
    const firstCard = cards.first()
    const firstName = (await firstCard.locator('[data-testid^="discover-card-open-"]').innerText()).trim()
    const search = page.locator('[data-testid="discover-search-input"]')
    await search.fill(firstName)
    await expect(results).toBeVisible()
    const filteredCount = await cards.count()
    expect(filteredCount).toBeGreaterThan(0)
    expect(filteredCount).toBeLessThanOrEqual(initialCount)
    await expect(cards.first()).toContainText(firstName.slice(0, 12))
    await page.locator('[data-testid="discover-search-clear"]').click()
    await expect(search).toHaveValue('')
    await expect(cards).toHaveCount(initialCount)

    // No-match search shows empty state and Clear filters restores the list.
    await search.fill('zz-no-such-room-in-atlas-zz')
    await expect(page.locator('[data-testid="discover-empty-state"]')).toBeVisible()
    await expect(page.locator('[data-testid="discover-empty-state"]')).toContainText('No rooms found')
    const clearFilters = page.locator('[data-testid="discover-clear-filters"]')
    await expect(clearFilters).toBeVisible()
    await clearFilters.click()
    await expect(search).toHaveValue('')
    await expect(cards).toHaveCount(initialCount)

    // Category chips derive from Atlas tags; selecting one tags the results count.
    const categoryChips = page.locator('[data-testid^="discover-category-"]')
    const chipCount = await categoryChips.count()
    expect(chipCount).toBeGreaterThan(1)
    const allChip = page.locator('[data-testid="discover-category-All"]')
    await expect(allChip).toHaveAttribute('aria-pressed', 'true')
    const someChip = categoryChips.nth(1)
    const tag = (await someChip.getAttribute('data-testid'))!.replace(/^discover-category-/, '')
    await someChip.click()
    await expect(someChip).toHaveAttribute('aria-pressed', 'true')
    await expect(allChip).toHaveAttribute('aria-pressed', 'false')
    await expect(results).toContainText(`tagged ${tag}`)
    expect(await cards.count()).toBeGreaterThan(0)
    await allChip.click()
    await expect(allChip).toHaveAttribute('aria-pressed', 'true')
    await expect(results).not.toContainText('tagged ')
    await expect(cards).toHaveCount(initialCount)

    // Sort select re-sorts cards by name.
    await page.locator('[data-testid="discover-sort-select"]').click()
    await page.getByRole('option', { name: 'Name A–Z' }).click()
    await expect(page.locator('[data-testid="discover-sort-select"]')).toContainText('Name A–Z')
    const names = await page.locator('[data-testid^="discover-card-open-"]').allInnerTexts()
    const sorted = await page.evaluate(
      (items) => [...items].sort((a, b) => a.localeCompare(b)),
      names,
    )
    expect(names).toEqual(sorted)

    expect(appErrors(app.errors)).toEqual([])
  })

  test('opens a joined room by ID and ignores invalid IDs', async ({ app }) => {
    const { page } = app
    const { id, name } = await createRoom(page, { name: uniqueName('Discover Open Room') })
    await expect(page.locator('[data-testid="rail-panel-rooms"]')).toContainText(name)

    await openDiscover(page)
    const search = page.locator('[data-testid="discover-search-input"]')
    const openById = page.locator('[data-testid="discover-open-room-id"]')

    await search.fill('not a room key or link')
    await expect(openById).toHaveCount(0)

    await search.fill(id)
    await expect(openById).toBeVisible()
    await expect(openById).toContainText(id)
    await openById.click()
    await expect(page).toHaveURL(new RegExp(`#/room/${id}`), { timeout: 30_000 })
    await expect(page.locator('h1').filter({ hasText: name }).first()).toBeVisible()

    // Full share-link form also resolves to the same room.
    await page.locator('[data-testid="discover-rooms-button"]').first().click()
    await expect(page).toHaveURL(/#\/discover/)
    await expect(page.locator(READY).first()).toBeVisible({ timeout: 60_000 })
    await search.fill(`https://freenet.org/open#HY5wV8vCmrUbdsDSyyfoUA3P3eiGLi1Wwo2hVVETzQUF/?room=${id}`)
    await expect(openById).toBeVisible()
    await expect(openById).toContainText(id)
    await openById.click()
    await expect(page).toHaveURL(new RegExp(`#/room/${id}`), { timeout: 30_000 })
    await expect(page.locator('h1').filter({ hasText: name }).first()).toBeVisible()

    expect(appErrors(app.errors)).toEqual([])
  })

  test('clicking an unjoined card opens the read-only public-room preview', async ({ app }) => {
    const { page } = app
    await openDiscover(page)
    await expect(page.locator('[data-testid="discover-results-count"]')).toBeVisible()

    const card = page
      .locator('[data-testid^="discover-room-card-"]')
      .filter({ has: page.locator('[data-testid^="discover-join-button-"]') })
      .filter({ hasNotText: 'may be unavailable' })
      .first()
    await expect(card).toBeVisible({ timeout: 30_000 })
    const id = (await card.getAttribute('data-testid'))!.replace(/^discover-room-card-/, '')
    const name = (await card.locator(`[data-testid="discover-card-open-${id}"]`).innerText()).trim()

    await card.locator(`[data-testid="discover-card-open-${id}"]`).click()
    await expect(page).toHaveURL(new RegExp(`#/public-room\\?room=${id}`))
    const viewed = page.locator('[data-testid="viewed-room"]')
    await expect(viewed).toBeVisible()
    // Preview did not join: still unjoined, read-only, Join button in the composer slot.
    await expect(viewed.locator('h1').filter({ hasText: name }).first()).toBeVisible({
      timeout: 60_000,
    })
    await expect(page.locator('[data-testid="viewed-room-join"]')).toBeVisible({ timeout: 60_000 })
    await expect(page.locator('[data-testid="message-input"]')).toHaveCount(0)
    await expect(page.locator('[data-testid="viewed-room-composer"]')).toBeVisible()
    await expect(page.locator('[data-testid="rail-panel-rooms"]')).not.toContainText(name)

    expect(appErrors(app.errors)).toEqual([])
  })

  test('join button on a discover card joins via PoW and opens the room', async ({ app }) => {
    test.slow()
    const { page } = app
    await openDiscover(page)
    await expect(page.locator('[data-testid="discover-results-count"]')).toBeVisible()

    const card = page
      .locator('[data-testid^="discover-room-card-"]')
      .filter({ has: page.locator('[data-testid^="discover-join-button-"]') })
      .filter({ hasNotText: 'may be unavailable' })
      .first()
    await expect(card).toBeVisible({ timeout: 30_000 })
    const id = (await card.getAttribute('data-testid'))!.replace(/^discover-room-card-/, '')
    const name = (await card.locator(`[data-testid="discover-card-open-${id}"]`).innerText()).trim()

    await card.locator(`[data-testid="discover-join-button-${id}"]`).click()
    await expect(page).toHaveURL(new RegExp(`#/room/${id}`), { timeout: 180_000 })
    await expect(page.locator('h1').filter({ hasText: name }).first()).toBeVisible()
    await expect(page.locator('[data-testid="message-input"]')).toBeVisible()
    await expect(page.locator(`[data-testid="room-item-${id}"]`)).toBeVisible()

    // Re-open Discover: the joined room is now openable from the card.
    await page.locator('[data-testid="discover-rooms-button"]').first().click()
    await expect(page).toHaveURL(/#\/discover/)
    await expect(page.locator(READY).first()).toBeVisible({ timeout: 60_000 })
    const openButton = page.locator(`[data-testid="discover-open-button-${id}"]`)
    await expect(openButton).toBeVisible()
    await expect(page.locator(`[data-testid="discover-join-button-${id}"]`)).toHaveCount(0)
    await openButton.click()
    await expect(page).toHaveURL(new RegExp(`#/room/${id}`), { timeout: 30_000 })

    expect(appErrors(app.errors)).toEqual([])
  })
})
