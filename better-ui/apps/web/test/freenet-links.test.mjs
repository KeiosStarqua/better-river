import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  beautifyFreenetLabel,
  isBehindFreenetGateway,
  labelContradictsDestination,
  labelRoomsContradictDestination,
  parseFreenetLink,
  parseFreenetOrgOpenUrl,
  parseFreenetWebUrl,
  parseShareLink,
  resolveAnchor,
  rewriteFreenetHref,
  trimBareFreenetToken,
} from '../src/lib/freenet-links.ts'

const RIVER_ID = 'raAqMhMG7KUpXBU2SxgCQ3Vh4PYjttxdSWd9ftV7RLv'
const HARVEST_ID = '6FzSeAUKcqJrveKyU8RJgGKc5jRB1Z2juvxXtwTA4Em9'
const SAMPLE_ID = 'UDzGbcWrKN748tYbhvbPCCCQrZc9r9xkN3tUuun5Rts'
const SAMPLE_ID_2 = 'EqJ5YpEEV3XLqEvKWLQHFhGAac2qXzSUoE6k2zbdnXBr'

const vectors = JSON.parse(
  readFileSync(
    new URL('../../../../ui/src/util/share-link-vectors.json', import.meta.url),
    'utf8',
  ),
).vectors

test('shared share-link vectors across all forms', () => {
  assert.ok(vectors.length >= 50)
  for (const vector of vectors) {
    for (const prefix of [
      'https://freenet.org/open#',
      'https://freenet.org/open/#',
      'freenet:',
      'freenet://',
    ]) {
      const link = prefix + vector.raw
      let target = null
      if (prefix.startsWith('https://')) target = parseFreenetOrgOpenUrl(link)
      else if (prefix === 'freenet://') target = parseFreenetLink(link)
      else target = parseShareLink(link)
      if (vector.valid) {
        assert.equal(target?.localPath, vector.local_path, `${prefix}${vector.raw}`)
      } else {
        assert.equal(target, null, `${prefix}${vector.raw}`)
      }
    }
  }
})

test('scheme and host are case-insensitive, path is not', () => {
  const expected = `/v1/contract/web/${RIVER_ID}/`
  for (const link of [
    `HTTPS://FreeNet.ORG/open#${RIVER_ID}/`,
    `FREENET:${RIVER_ID}/`,
    `Freenet://${RIVER_ID}/`,
  ]) {
    assert.equal(parseShareLink(link)?.localPath, expected)
  }
  assert.equal(parseShareLink(`https://freenet.org/Open#${RIVER_ID}/`), null)
})

test('freenet:// refuses an id with no uppercase letter', () => {
  const lowercase = RIVER_ID.toLowerCase()
  assert.equal(parseFreenetLink(`freenet://${lowercase}/`), null)
})

test('gateway URL parsing, rewrite and label beautify', () => {
  const url = `http://127.0.0.1:7509/v1/contract/web/${SAMPLE_ID}/`
  assert.equal(parseFreenetWebUrl(url)?.contractId, SAMPLE_ID)
  assert.equal(rewriteFreenetHref(url), `/v1/contract/web/${SAMPLE_ID}/`)
  assert.equal(
    rewriteFreenetHref(`//127.0.0.1:7509/v2/contract/web/${SAMPLE_ID}/`),
    `/v2/contract/web/${SAMPLE_ID}/`,
  )
  assert.equal(beautifyFreenetLabel(url), `freenet:${SAMPLE_ID.slice(0, 8)}`)
  assert.equal(
    beautifyFreenetLabel(`http://127.0.0.1:7509/v1/contract/web/${SAMPLE_ID}/index.html`),
    `freenet:${SAMPLE_ID.slice(0, 8)}/index.html`,
  )
  assert.equal(
    beautifyFreenetLabel(
      `http://127.0.0.1:7509/v1/contract/web/${RIVER_ID}/?room=${SAMPLE_ID}`,
    ),
    `freenet:${RIVER_ID.slice(0, 8)}/?room=${SAMPLE_ID.slice(0, 12)}`,
  )
  assert.equal(
    beautifyFreenetLabel(
      `http://127.0.0.1:7509/v1/contract/web/${SAMPLE_ID}/freenet:${RIVER_ID}`,
    ),
    null,
  )
})

test('encoded dot segments are refused', () => {
  for (const suffix of ['/%2e%2e/x', '/.%2e/x', '/%2e./x', '/a/..']) {
    const url = `https://x.example/v1/contract/web/${SAMPLE_ID}${suffix}`
    assert.equal(parseFreenetWebUrl(url), null, suffix)
    assert.equal(rewriteFreenetHref(url), null, suffix)
  }
})

test('share-link label overrides a hidden href and drops its title', () => {
  const resolved = resolveAnchor({
    href: `https://freenet.org/open#${HARVEST_ID}/`,
    labelText: `freenet:${RIVER_ID}/`,
    hasLabelMarkup: false,
    title: `https://freenet.org/open#${HARVEST_ID}/`,
    behindGateway: true,
  })
  assert.deepEqual(resolved, {
    href: `/v1/contract/web/${RIVER_ID}/`,
    title: undefined,
  })
})

test('labelled share-link href stays a freenet.org page link', () => {
  const resolved = resolveAnchor({
    href: `https://freenet.org/open#${HARVEST_ID}/`,
    labelText: 'click here',
    hasLabelMarkup: false,
    behindGateway: true,
  })
  assert.equal(
    resolved?.href,
    `https://freenet.org/open#${HARVEST_ID}/`,
  )
})

test('original River room links open in Better River', () => {
  const room = 'Envr6hthpNcNMqni5grzrcrNSRoXEN91LdkgnKMfVxtC'
  for (const link of [
    `https://freenet.org/open#${RIVER_ID}/?room=${room}`,
    `freenet:${RIVER_ID}/?room=${room}`,
    `http://127.0.0.1:7509/v1/contract/web/${RIVER_ID}/?room=${room}`,
    `/v1/contract/web/${RIVER_ID}/?room=${room}`,
  ]) {
    assert.equal(
      resolveAnchor({
        href: link,
        labelText: 'Russian language room',
        hasLabelMarkup: false,
        behindGateway: true,
      })?.href,
      `#/room/${room}`,
      link,
    )
  }
  assert.equal(
    resolveAnchor({
      href: `https://freenet.org/open#${RIVER_ID}/?room=${room}`,
      labelText: `https://freenet.org/open#${RIVER_ID}/?room=${room}`,
      hasLabelMarkup: false,
      behindGateway: true,
    })?.href,
    `#/room/${room}`,
  )
  assert.equal(
    resolveAnchor({
      href: `https://freenet.org/open#${RIVER_ID}/`,
      labelText: 'River',
      hasLabelMarkup: false,
      behindGateway: true,
    })?.href,
    `https://freenet.org/open#${RIVER_ID}/`,
  )
  assert.equal(
    resolveAnchor({
      href: `https://freenet.org/open#${HARVEST_ID}/?room=${room}`,
      labelText: 'Room',
      hasLabelMarkup: false,
      behindGateway: true,
    })?.href,
    `https://freenet.org/open#${HARVEST_ID}/?room=${room}`,
  )
})

test('bare freenet link is rewritten only behind a gateway', () => {
  assert.equal(
    resolveAnchor({
      href: `freenet:${RIVER_ID}/`,
      labelText: `freenet:${RIVER_ID}/`,
      hasLabelMarkup: false,
      behindGateway: true,
    })?.href,
    `/v1/contract/web/${RIVER_ID}/`,
  )
  assert.equal(
    resolveAnchor({
      href: `freenet:${RIVER_ID}/`,
      labelText: `freenet:${RIVER_ID}/`,
      hasLabelMarkup: false,
      behindGateway: false,
    }),
    null,
  )
})

test('bare freenet.org/open link opens on reader node behind a gateway', () => {
  const link = `https://freenet.org/open#${HARVEST_ID}/#store=ABCDEFGHJKLMNPQR`
  const resolved = resolveAnchor({
    href: link,
    labelText: link,
    hasLabelMarkup: false,
    behindGateway: true,
  })
  assert.equal(
    resolved?.href,
    `/v1/contract/web/${HARVEST_ID}/#store=ABCDEFGHJKLMNPQR`,
  )
  assert.equal(resolved?.label, undefined)
})

test('gateway URL is rewritten and beautified behind a gateway', () => {
  const url = `http://freenet.localhost/v1/contract/web/${SAMPLE_ID}/`
  const resolved = resolveAnchor({
    href: url,
    labelText: url,
    hasLabelMarkup: false,
    behindGateway: true,
  })
  assert.equal(resolved?.href, `/v1/contract/web/${SAMPLE_ID}/`)
  assert.equal(resolved?.label, `freenet:${SAMPLE_ID.slice(0, 8)}`)

  const dev = resolveAnchor({
    href: url,
    labelText: url,
    hasLabelMarkup: false,
    behindGateway: false,
  })
  assert.equal(dev?.href, url)
  assert.equal(dev?.label, `freenet:${SAMPLE_ID.slice(0, 8)}`)
})

test('gateway URL whose path carries a DID is beautified and keeps its link', () => {
  const did = 'did:craftec:7kqYgwompGP2j5Q6n8TYDyY3ymYq2GaxbG86rHkv4nBz'
  const url = `http://localhost:7509/v1/contract/web/${SAMPLE_ID}/#/board/u/${did}/p/${did}/t0my8tfpp30631c367`
  const resolved = resolveAnchor({
    href: url,
    labelText: url,
    hasLabelMarkup: false,
    behindGateway: true,
  })
  assert.equal(
    resolved?.href,
    `/v1/contract/web/${SAMPLE_ID}/#/board/u/${did}/p/${did}/t0my8tfpp30631c367`,
  )
  assert.equal(
    resolved?.label,
    `freenet:${SAMPLE_ID.slice(0, 8)}/#/board/u/${did}/p/${did}/t0my8tfpp30631c367`,
  )
  const label = resolved?.label
  assert.ok(
    resolveAnchor({
      href: url,
      labelText: label,
      hasLabelMarkup: false,
      behindGateway: true,
    }),
    label,
  )
  assert.equal(labelContradictsDestination(label, undefined, SAMPLE_ID), false)
})

test('gateway URL whose fragment carries a route contract id is beautified and keeps its link', () => {
  const site = 'AqiX61ZEVgTVWudkbTqDv8w57vsQ24ZhjytEGVwzas7A'
  const post = '5FQrs6Fpb6yAUukYp7uAK6GkQT7owbzmRwnpP5AA5aEw'
  const url = `http://127.0.0.1:7509/v1/contract/web/${site}/#/h/${post}/the-elf-mage`
  const resolved = resolveAnchor({
    href: url,
    labelText: url,
    hasLabelMarkup: false,
    behindGateway: true,
  })
  assert.equal(
    resolved?.href,
    `/v1/contract/web/${site}/#/h/${post}/the-elf-mage`,
  )
  assert.equal(
    resolved?.label,
    `freenet:${site.slice(0, 8)}/#/h/${post}/the-elf-mage`,
  )
  const label = resolved?.label
  assert.ok(
    resolveAnchor({
      href: url,
      labelText: label,
      hasLabelMarkup: false,
      behindGateway: true,
    }),
    label,
  )
  assert.equal(labelContradictsDestination(label, undefined, site), false)
  assert.equal(
    resolveAnchor({
      href: `/v1/contract/web/${SAMPLE_ID}/#/h/${post}/x`,
      labelText: `freenet:${RIVER_ID.slice(0, 8)}/#/h/${post}/x`,
      hasLabelMarkup: false,
      behindGateway: true,
    }),
    null,
  )
})

test('labels naming a different contract are unlinked', () => {
  const hidden = `http://x.example/v1/contract/web/${SAMPLE_ID}/`
  for (const label of [
    `freenet:${RIVER_ID}/ `,
    `freenet:${RIVER_ID}/&#8203;`,
    `*freenet:${RIVER_ID}/* app`,
    `https://freenet.org/open#${RIVER_ID}/ `,
    `http://127.0.0.1:7509/v1/contract/web/${SAMPLE_ID_2}/`,
    `freenet:${RIVER_ID.slice(0, 8)}`,
  ]) {
    assert.equal(
      resolveAnchor({
        href: hidden,
        labelText: label,
        hasLabelMarkup: false,
        behindGateway: true,
      }),
      null,
      label,
    )
  }
  assert.equal(
    labelContradictsDestination(`freenet:${RIVER_ID}/&#8203;`, undefined, SAMPLE_ID),
    true,
  )
})

test('honest labels keep their link', () => {
  const href = `http://127.0.0.1:7509/v1/contract/web/${SAMPLE_ID}/`
  for (const label of [
    'River update',
    'my freenet: node',
    `freenet:${SAMPLE_ID} (mirror)`,
    `freenet:${SAMPLE_ID.slice(0, 8)}`,
    `freenet:${SAMPLE_ID.slice(0, 8)}\u22EF${SAMPLE_ID.slice(36)}`,
    'Try it on Freenet: Harvest market',
    'Freenet: GitHub mirror',
    'freenet: River2026 launch',
    'Freenet: Straße',
  ]) {
    const resolved = resolveAnchor({
      href,
      labelText: label,
      hasLabelMarkup: false,
      behindGateway: true,
    })
    assert.equal(resolved?.href, `/v1/contract/web/${SAMPLE_ID}/`, label)
  }
})

test('pasted URL that poses before its contract path is unlinked', () => {
  for (const url of [
    `http://freenet.org:${RIVER_ID}@127.0.0.1:7509/v1/contract/web/${SAMPLE_ID}/#freenet`,
    `http://${RIVER_ID}.example/v1/contract/web/${SAMPLE_ID}/#freenet`,
    `http://River@127.0.0.1:7509/v1/contract/web/${SAMPLE_ID}/`,
  ]) {
    assert.equal(
      resolveAnchor({
        href: url,
        labelText: url,
        hasLabelMarkup: false,
        behindGateway: true,
      }),
      null,
      url,
    )
  }
})

test('dangerous schemes and relative mismatches are unlinked', () => {
  for (const href of ['javascript:alert(1)', 'vbscript:msgbox(1)', 'data:text/html,x']) {
    assert.equal(
      resolveAnchor({
        href,
        labelText: 'click',
        hasLabelMarkup: false,
        behindGateway: true,
      }),
      null,
      href,
    )
  }
  const hidden = `/v1/contract/web/${SAMPLE_ID}/`
  assert.equal(
    resolveAnchor({
      href: hidden,
      labelText: `https://freenet.org/open#${RIVER_ID}/ `,
      hasLabelMarkup: false,
      behindGateway: true,
    }),
    null,
  )
  assert.ok(
    resolveAnchor({
      href: hidden,
      labelText: `docs`,
      hasLabelMarkup: false,
      behindGateway: true,
    }),
  )
})

test('room claim must match the destination query', () => {
  const url = `https://h.example/v1/contract/web/${RIVER_ID}/?room=${SAMPLE_ID}`
  assert.equal(
    labelRoomsContradictDestination(
      [`freenet:${RIVER_ID.slice(0, 8)}/?room=${SAMPLE_ID_2.slice(0, 12)}`],
      url,
    ),
    true,
  )
  assert.equal(
    labelRoomsContradictDestination(
      [`freenet:${RIVER_ID.slice(0, 8)}/?room=${SAMPLE_ID.slice(0, 12)}`],
      url,
    ),
    false,
  )
  assert.equal(
    labelRoomsContradictDestination(
      [`freenet:${RIVER_ID.slice(0, 8)}/?room=${SAMPLE_ID.slice(0, 12)}`],
      `https://h.example/v1/contract/web/${RIVER_ID}/?invitation=code`,
    ),
    true,
  )
})

test('bare freenet token trims trailing punctuation', () => {
  assert.equal(
    trimBareFreenetToken(`freenet:${RIVER_ID}.`),
    `freenet:${RIVER_ID}`,
  )
  assert.equal(
    trimBareFreenetToken(`freenet:${RIVER_ID}/a/..`),
    `freenet:${RIVER_ID}/a/..`,
  )
  assert.equal(
    trimBareFreenetToken(`freenet:${RIVER_ID}/)`),
    `freenet:${RIVER_ID}/`,
  )
  assert.equal(
    trimBareFreenetToken(`freenet:${RIVER_ID}/a))`),
    `freenet:${RIVER_ID}/a`,
  )
})

test('gateway path detection', () => {
  assert.equal(isBehindFreenetGateway('/v1/contract/web/abc/'), true)
  assert.equal(isBehindFreenetGateway('/v2/contract/web/abc/'), true)
  assert.equal(isBehindFreenetGateway('/'), false)
})

test('old Atlas links redirect to Better Atlas home', () => {
  const oldId = '771DvtPMwt2PumPyrFvsz7fpvU1gogcmb5qtS1yYEEH9'
  const newId = 'BEeYvUNfgk9344Pkraep2wFk745FUM9Zx2jibQ3UFgqy'
  const expected = `/v1/contract/web/${newId}/#/`
  const oldUrl = `http://127.0.0.1:7509/v1/contract/web/${oldId}/some/path?x=1`
  assert.equal(parseFreenetWebUrl(oldUrl)?.contractId, newId)
  assert.equal(rewriteFreenetHref(oldUrl), expected)
  assert.equal(parseFreenetLink(`freenet:${oldId}/`)?.localPath, expected)
  assert.equal(parseShareLink(`https://freenet.org/open#${oldId}/`)?.localPath, expected)
  assert.equal(
    resolveAnchor({
      href: oldUrl,
      labelText: 'Explore with Atlas',
      hasLabelMarkup: false,
      title: 'Atlas search engine',
      behindGateway: true,
    })?.href,
    expected,
  )
  assert.equal(
    resolveAnchor({
      href: `/v1/contract/web/${oldId}/`,
      labelText: 'Explore with Atlas',
      hasLabelMarkup: false,
      behindGateway: true,
    })?.href,
    expected,
  )
  const other = resolveAnchor({
    href: `http://127.0.0.1:7509/v1/contract/web/${RIVER_ID}/`,
    labelText: 'River',
    hasLabelMarkup: false,
    behindGateway: true,
  })
  assert.equal(other?.href, `/v1/contract/web/${RIVER_ID}/`)
})
