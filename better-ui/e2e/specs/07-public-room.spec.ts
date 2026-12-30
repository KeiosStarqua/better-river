import {
  APP_URL,
  appErrors,
  createRoom,
  expect,
  messageRow,
  openApp,
  sendMessage,
  test,
  uniqueName,
  waitConnected,
} from '../fixtures'

const RIVER_WEB_CONTRACT = 'raAqMhMG7KUpXBU2SxgCQ3Vh4PYjttxdSWd9ftV7RLv'
const OLD_ATLAS_CONTRACT = '771DvtPMwt2PumPyrFvsz7fpvU1gogcmb5qtS1yYEEH9'
const BETTER_ATLAS_CONTRACT = 'BEeYvUNfgk9344Pkraep2wFk745FUM9Zx2jibQ3UFgqy'

async function sendRaw(page: import('@playwright/test').Page, body: string) {
  const input = page.locator('[data-testid="message-input"]')
  await expect(input).toBeVisible({ timeout: 15_000 })
  await input.fill(body)
  await page.locator('[data-testid="send-message-button"]').click()
  await page.waitForFunction(
    (text) =>
      [...document.querySelectorAll('[data-testid^="message-item-"]')].some(
        (el) => el.getAttribute('data-copy-text') === text,
      ),
    body,
    { timeout: 30_000 },
  )
  const id = await page.evaluate((text) => {
    const el = [...document.querySelectorAll('[data-testid^="message-item-"]')].find(
      (node) => node.getAttribute('data-copy-text') === text,
    )
    return el?.getAttribute('data-testid')?.replace(/^message-item-/, '') ?? null
  }, body)
  if (!id) throw new Error(`sent message row not found for: ${body}`)
  return id
}

test.describe('public rooms, share links and link previews', () => {
  test.slow()

  test('copies the public room link, visitor previews read-only, then joins via PoW', async ({
    app,
    openApp,
  }) => {
    const { page } = app
    const { id, name } = await createRoom(page, {
      name: uniqueName('Public Room'),
      description: 'Open public room for E2E',
      inviteOnly: false,
    })
    const msgId = await sendMessage(page, `Hello public room ${Date.now().toString(36)}`)

    // Copy public room link from the header menu.
    await page.locator('[data-testid="room-more-button"]').click()
    await expect(page.locator('[data-testid="copy-public-room-link"]')).toBeVisible()
    await page.locator('[data-testid="copy-public-room-link"]').click()
    await expect
      .poll(async () => page.evaluate(() => navigator.clipboard.readText()), { timeout: 10_000 })
      .toMatch(new RegExp(`/?\\?room=${id}$`))
    const publicLink = await page.evaluate(() => navigator.clipboard.readText())
    expect(publicLink.startsWith('https://freenet.org/open#')).toBe(true)
    expect(publicLink).toContain(`?room=${id}`)

    // Short link may not be registered in the resolver; success or a surfaced
    // error toast are both valid, but never a silent wrong copy.
    await page.locator('[data-testid="room-more-button"]').click()
    await page.locator('[data-testid="copy-short-room-link"]').click()
    const shortToast = page
      .locator('[data-sonner-toast]')
      .filter({ hasText: /short link/i })
      .last()
    await expect(shortToast).toBeVisible({ timeout: 45_000 })
    const shortToastText = await shortToast.innerText()
    if (/copied/i.test(shortToastText)) {
      const shortLink = await page.evaluate(() => navigator.clipboard.readText())
      expect(shortLink).toContain('?room=')
      expect(shortLink).not.toBe(publicLink)
    } else {
      expect(shortToastText).toMatch(/short link/i)
      await expect
        .poll(async () => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(publicLink)
    }

    const visitor = await openApp({
      origin: 'visitor',
      goto: `/#/public-room?room=${id}`,
    })
    try {
      const vp = visitor.page
      const viewed = vp.locator('[data-testid="viewed-room"]')
      await expect(viewed).toBeVisible()
      await expect(viewed.locator('h1').filter({ hasText: name }).first()).toBeVisible({
        timeout: 60_000,
      })
      await expect(vp.getByText('Read-only view. Join this room to send messages and react.')).toBeVisible()
      await expect(vp.locator('[data-testid="message-input"]')).toHaveCount(0)
      await expect(vp.locator('[data-testid="viewed-room-composer"]')).toBeVisible()
      await expect(vp.locator('[data-testid="viewed-room-join"]')).toBeVisible()
      await expect(vp.locator('[data-testid^="viewed-member-owner-"]').first()).toBeVisible()
      await expect(vp.locator(`[data-testid="message-item-${msgId}"]`)).toContainText('Hello public room')

      await vp.locator('[data-testid="viewed-room-join"]').click()
      await expect(vp).toHaveURL(new RegExp(`#/room/${id}`), { timeout: 180_000 })
      await expect(vp.locator('h1').filter({ hasText: name }).first()).toBeVisible()
      await expect(vp.locator('[data-testid="message-input"]')).toBeVisible()
      await expect(vp.locator(`[data-testid="room-item-${id}"]`)).toBeVisible()

      // Owner sees the provisional newcomer in the member list (member count
      // excludes provisional newcomers, so it stays at 1 until sponsored).
      // At the default 1280px viewport the members panel starts visible.
      await expect(page.locator('[data-testid="members-panel"]')).toBeVisible()
      await expect(page.locator('[data-testid="newcomers-group-heading"]')).toBeVisible({
        timeout: 45_000,
      })
      await expect(
        page.locator('[data-testid="members-list"] [data-testid^="member-item-"]'),
      ).toHaveCount(2)

      expect(appErrors(visitor.errors)).toEqual([])
    } finally {
      await visitor.close()
    }
    expect(appErrors(app.errors)).toEqual([])
  })

  test('home ?room= auto-joins a public room, and ?invitation=/?code= redirect to invites', async ({
    app,
    openApp,
  }) => {
    const { page } = app
    const { id, name } = await createRoom(page, {
      name: uniqueName('Auto Join Room'),
      inviteOnly: false,
    })

    const visitor = await openApp({ origin: 'visitor', goto: `/?room=${id}` })
    try {
      await expect(visitor.page).toHaveURL(new RegExp(`#/room/${id}`), { timeout: 180_000 })
      await expect(visitor.page.locator('h1').filter({ hasText: name }).first()).toBeVisible()
      await expect(visitor.page.locator('[data-testid="message-input"]')).toBeVisible()
      await expect(visitor.page.locator(`[data-testid="room-item-${id}"]`)).toBeVisible()
      expect(appErrors(visitor.errors)).toEqual([])
    } finally {
      await visitor.close()
    }

    const redirect = await openApp({ origin: 'fresh', goto: '/?invitation=e2e-invite-code' })
    try {
      await expect(redirect.page).toHaveURL(/#\/invites/)
      await expect(redirect.page.locator('h1', { hasText: 'Invitations' })).toBeVisible()
      await expect(redirect.page.locator('[data-testid="invite-code-input"]')).toBeVisible()

      await redirect.page.goto(`${APP_URL}/?code=e2e-invite-code`, { waitUntil: 'domcontentloaded' })
      await expect(redirect.page).toHaveURL(/#\/invites/)
      await expect(redirect.page.locator('h1', { hasText: 'Invitations' })).toBeVisible()
      await expect(redirect.page.locator('[data-testid="invite-code-input"]')).toBeVisible()
      await waitConnected(redirect.page)
      expect(appErrors(redirect.errors)).toEqual([])
    } finally {
      await redirect.close()
    }
  })

  test('messages render rewritten Freenet links and unlink labels claiming another contract', async ({
    app,
    origins,
  }) => {
    const { page } = app
    const { id: roomId } = await createRoom(page, { name: uniqueName('Links Room') })
    const visitorContract = origins.visitor.contractId

    // View the room as if behind a Freenet gateway path; markdown decides
    // gateway rewriting/unlinking from window.location.pathname.
    await page.evaluate(() => {
      window.history.replaceState(
        null,
        '',
        `/v1/contract/web/__e2e_gateway__/${window.location.search}${window.location.hash}`,
      )
    })
    expect(new URL(page.url()).pathname).toBe('/v1/contract/web/__e2e_gateway__/')

    const riverShare = `https://freenet.org/open#${RIVER_WEB_CONTRACT}/?room=${roomId}`
    const riverMsg = await sendRaw(page, riverShare)
    const riverBody = messageRow(page, riverMsg).locator('[data-copy-body]')
    await expect(riverBody.locator('a')).toHaveAttribute('href', `#/room/${roomId}`)

    const riverLabelledMsg = await sendRaw(page, `[River room](${riverShare})`)
    const riverLabelledBody = messageRow(page, riverLabelledMsg).locator('[data-copy-body]')
    const riverLabelled = riverLabelledBody.locator('a', { hasText: 'River room' })
    await expect(riverLabelled).toHaveAttribute('href', `#/room/${roomId}`)

    const gatewayUrl = `http://127.0.0.1:7509/v1/contract/web/${visitorContract}/`
    const gatewayMsg = await sendRaw(page, gatewayUrl)
    const gatewayBody = messageRow(page, gatewayMsg).locator('[data-copy-body]')
    await expect(gatewayBody.locator('a')).toHaveAttribute(
      'href',
      `/v1/contract/web/${visitorContract}/`,
    )
    await expect(gatewayBody.locator('a')).toHaveText(
      `freenet:${visitorContract.slice(0, 8)}`,
    )

    const labelledGatewayMsg = await sendRaw(page, `[docs](${gatewayUrl})`)
    const labelledGateway = messageRow(page, labelledGatewayMsg)
      .locator('[data-copy-body]')
      .locator('a', { hasText: 'docs' })
    await expect(labelledGateway).toHaveAttribute('href', `/v1/contract/web/${visitorContract}/`)

    const visitorShareMsg = await sendRaw(
      page,
      `https://freenet.org/open#${visitorContract}/?room=${roomId}`,
    )
    await expect(
      messageRow(page, visitorShareMsg).locator('[data-copy-body] a'),
    ).toHaveAttribute('href', `/v1/contract/web/${visitorContract}/?room=${roomId}`)

    // A label claiming a different contract than the link destination is unlinked.
    const spoofLabel = RIVER_WEB_CONTRACT
    const spoofMsg = await sendRaw(page, `[${spoofLabel}](${gatewayUrl})`)
    const spoofRow = messageRow(page, spoofMsg)
    await expect(spoofRow.locator('[data-copy-body]')).toContainText(spoofLabel)
    await expect(spoofRow.locator('[data-copy-body] a')).toHaveCount(0)

    // Old Atlas links redirect to Better Atlas home.
    const atlasMsg = await sendRaw(
      page,
      `https://freenet.org/open#${OLD_ATLAS_CONTRACT}/`,
    )
    await expect(
      messageRow(page, atlasMsg).locator('[data-copy-body] a'),
    ).toHaveAttribute('href', `/v1/contract/web/${BETTER_ATLAS_CONTRACT}/#/`)

    expect(appErrors(app.errors)).toEqual([])
  })

  test('link preview card renders for a gateway contract link', async ({ app, origins }) => {
    const { page } = app
    await createRoom(page, { name: uniqueName('Preview Room') })
    const visitorContract = origins.visitor.contractId
    const gatewayUrl = `http://127.0.0.1:7509/v1/contract/web/${visitorContract}/?__sandbox=1`
    const msgId = await sendRaw(page, gatewayUrl)

    const preview = messageRow(page, msgId).locator('[data-testid="link-preview"]')
    await expect(preview).toBeVisible({ timeout: 30_000 })
    await expect(preview).toHaveAttribute('data-contract-id', visitorContract)
    await expect(preview).toHaveAttribute(
      'href',
      `/v1/contract/web/${visitorContract}/?__sandbox=1`,
    )
    await expect(preview).toContainText(`freenet:${visitorContract.slice(0, 8)}`)

    expect(appErrors(app.errors)).toEqual([])
  })

  test(
    'link preview card shows the fetched contract title',
    async ({ app, origins }) => {
      const { page } = app
      await createRoom(page, { name: uniqueName('Preview Title Room') })
      const visitorContract = origins.visitor.contractId
      const gatewayUrl = `http://127.0.0.1:7509/v1/contract/web/${visitorContract}/?__sandbox=1`
      const msgId = await sendRaw(page, gatewayUrl)

      const preview = messageRow(page, msgId).locator('[data-testid="link-preview"]')
      await expect(preview).toBeVisible({ timeout: 30_000 })
      await expect(preview).toContainText('Better River E2E visitor')
    },
  )
})
