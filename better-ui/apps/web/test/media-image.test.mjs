import test from 'node:test'
import assert from 'node:assert/strict'
import { FreeMedia, MemoryStore } from '@better-river/media'
import { isGifBytes } from '../src/lib/media-image.ts'

test('GIF signature detection accepts GIF87a/GIF89a and rejects other input', () => {
  assert.equal(isGifBytes(new TextEncoder().encode('GIF89a...')), true)
  assert.equal(isGifBytes(new TextEncoder().encode('GIF87a...')), true)
  assert.equal(isGifBytes(new TextEncoder().encode('GIF88a...')), false)
  assert.equal(isGifBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])), false)
  assert.equal(isGifBytes(new TextEncoder().encode('GIF')), false)
})

test('FreeMedia prepares a GIF with a WebP thumbnail', async () => {
  const fm = new FreeMedia({ transport: {}, store: new MemoryStore() })
  const job = await fm.prepare(
    {
      bytes: new TextEncoder().encode('GIF89a'),
      mime: 'image/gif',
      name: 'anim.gif',
      width: 8,
      height: 8,
      thumbnail: {
        bytes: new Uint8Array(4),
        mime: 'image/webp',
        width: 4,
        height: 4,
      },
    },
    {
      mode: 'private',
      conversationId: 'room',
      authorId: 'author',
      epoch: 0,
    },
  )
  assert.ok(job.jobId)
  assert.ok(job.reference)
  assert.equal(job.descriptor.mode, 'private')
})
