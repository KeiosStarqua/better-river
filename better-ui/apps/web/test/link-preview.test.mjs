import test from 'node:test'
import assert from 'node:assert/strict'
import {
  findFreenetPreviewTarget,
  parsePreviewMetadata,
} from '../src/lib/link-preview.ts'

const ID = '2aeTheyNvQuPFPBcqgnVC7GdsaQKYWW2Gfba1pKDDt25'

test('finds a pasted gateway URL and builds a raw fetch path', () => {
  const target = findFreenetPreviewTarget(
    `check this out http://freenet.localhost/v1/contract/web/${ID}/ thanks`,
  )
  assert.deepEqual(target, {
    contractId: ID,
    href: `/v1/contract/web/${ID}/`,
    fetchPath: `/v1/contract/web/${ID}/?__sandbox=1`,
  })
})

test('accepts freenet share links and freenet.org/open URLs', () => {
  for (const text of [
    `freenet:${ID}/`,
    `freenet://${ID}/?x=1`,
    `https://freenet.org/open#${ID}/`,
  ]) {
    const target = findFreenetPreviewTarget(text)
    assert.ok(target, text)
    assert.equal(target.contractId, ID)
    assert.match(target.fetchPath, /^\/v1\/contract\/web\//)
    assert.match(target.fetchPath, /__sandbox=1$/)
  }
})

test('original River room links open in Better River', () => {
  const river = 'raAqMhMG7KUpXBU2SxgCQ3Vh4PYjttxdSWd9ftV7RLv'
  const room = 'Envr6hthpNcNMqni5grzrcrNSRoXEN91LdkgnKMfVxtC'
  const target = findFreenetPreviewTarget(
    `join https://freenet.org/open#${river}/?room=${room} now`,
  )
  assert.equal(target?.href, `#/room/${room}`)
  assert.equal(
    target?.fetchPath,
    `/v1/contract/web/${river}/?room=${room}&__sandbox=1`,
  )
})

test('keeps query, drops fragment, and trims trailing punctuation', () => {
  const target = findFreenetPreviewTarget(
    `(https://node.example/v1/contract/web/${ID}/page?x=1#route).`,
  )
  assert.equal(target?.href, `/v1/contract/web/${ID}/page?x=1#route`)
  assert.equal(target?.fetchPath, `/v1/contract/web/${ID}/page?x=1&__sandbox=1`)
})

test('ignores code spans and non-Freenet links', () => {
  assert.equal(
    findFreenetPreviewTarget(`\`http://freenet.localhost/v1/contract/web/${ID}/\``),
    null,
  )
  assert.equal(
    findFreenetPreviewTarget(
      `\`\`\`\nhttp://freenet.localhost/v1/contract/web/${ID}/\n\`\`\``,
    ),
    null,
  )
  assert.equal(findFreenetPreviewTarget('https://example.com/page'), null)
  assert.equal(findFreenetPreviewTarget('plain text'), null)
})

test('picks the first Freenet link outside code', () => {
  const other = 'raAqMhMG7KUpXBU2SxgCQ3Vh4PYjttxdSWd9ftV7RLv'
  const target = findFreenetPreviewTarget(
    `first https://example.com then freenet:${ID}/ and freenet:${other}/`,
  )
  assert.equal(target?.contractId, ID)
})

test('parses title, entities, and meta description in any attribute order', () => {
  const meta = parsePreviewMetadata(
    `<!DOCTYPE html><html><head><title>\n FreePass &amp; co \n</title>` +
      `<meta content="Generate &quot;strong&quot; passwords." name="description"></head>`,
  )
  assert.deepEqual(meta, {
    title: 'FreePass & co',
    description: 'Generate "strong" passwords.',
  })
})

test('falls back to og tags and rejects shell/empty pages', () => {
  assert.deepEqual(
    parsePreviewMetadata(
      `<head><meta property='og:title' content='OG Title'>` +
        `<meta property='og:description' content='OG Desc'></head>`,
    ),
    { title: 'OG Title', description: 'OG Desc' },
  )
  assert.equal(parsePreviewMetadata('<html><head></head><body></body></html>'), null)
  assert.equal(
    parsePreviewMetadata(
      `<html><head><title>Freenet</title></head><body><iframe id="app" src="/v1/contract/web/${ID}/?__sandbox=1"></iframe></body></html>`,
    ),
    null,
  )
})

test('ignores title and meta text inside injected scripts and comments', () => {
  const meta = parsePreviewMetadata(
    `<script>/* <title>Freenet shell</title> <meta name="description" content="nope"> */ window.x = 1</script>` +
      `<!-- <title>comment title</title> -->` +
      `<head><title>Real &amp; Title</title><meta name="description" content="Real desc"></head>`,
  )
  assert.deepEqual(meta, { title: 'Real & Title', description: 'Real desc' })
  assert.equal(
    parsePreviewMetadata(`<script>/* <title>Only script</title> */</script>`),
    null,
  )
})
