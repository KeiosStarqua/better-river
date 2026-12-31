import test from 'node:test'
import assert from 'node:assert/strict'
import { FreeMedia, MemoryStore } from '@better-river/media'
import {
  encodeRoomImageMarker,
  decodeRoomImageToken,
  parseRoomImageSource,
  stripRoomImageMarkers,
} from '../src/lib/room-media-token.ts'

const context = {
  conversationId: '7eFH9hQ8U7NkqPbFjUx8CyViqL8D7y9zhnm4C79tuj8v',
  authorId: '5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ',
  epoch: 0,
}

async function makeReference(mode) {
  const fm = new FreeMedia({ transport: {}, store: new MemoryStore() })
  const job = await fm.prepare(
    { bytes: new Uint8Array(64), mime: 'image/webp', name: 'photo.webp', width: 8, height: 8 },
    { mode, ...context },
  )
  return job.reference
}

test('private room image marker round-trips and stays under River default message size', async () => {
  const reference = await makeReference('private')
  const marker = encodeRoomImageMarker(reference)
  assert.ok(marker.startsWith('![image](brm:'))
  assert.ok(marker.length < 1000, `marker is ${marker.length} chars`)
  const src = marker.slice(marker.indexOf('](') + 2, -1)
  const parsed = parseRoomImageSource(src)
  assert.ok(parsed)
  assert.deepEqual(
    decodeRoomImageToken(parsed.token),
    JSON.parse(JSON.stringify(reference)),
  )
  assert.equal(stripRoomImageMarkers(`look ${marker}`), 'look [Image]')
})

test('public FreeMedia references are rejected for room images', async () => {
  const reference = await makeReference('public')
  assert.throws(() => encodeRoomImageMarker(reference), /private/)
  const token = Buffer.from(JSON.stringify(reference)).toString('base64url')
  assert.throws(() => decodeRoomImageToken(token), /private/)
})

test('markers with malformed tokens are ignored as plain text', () => {
  assert.equal(parseRoomImageSource('brm:not-valid-base64!'), null)
  assert.equal(parseRoomImageSource('https://example.com/a.png'), null)
})
