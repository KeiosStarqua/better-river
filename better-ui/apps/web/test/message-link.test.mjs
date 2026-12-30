import test from 'node:test'
import assert from 'node:assert/strict'
import { messageIdFromHash } from '../src/lib/message-link.ts'

test('copied message link hashes parse as message ids', () => {
  assert.equal(messageIdFromHash('#BfN6VCjSy5w'), 'BfN6VCjSy5w')
  assert.equal(messageIdFromHash('BfN6VCjSy5w'), 'BfN6VCjSy5w')
  assert.equal(messageIdFromHash(''), null)
  assert.equal(messageIdFromHash('#'), null)
  assert.equal(messageIdFromHash('/settings'), null)
  assert.equal(messageIdFromHash('#/settings'), null)
  assert.equal(messageIdFromHash('#/settings?tab=about'), null)
})
