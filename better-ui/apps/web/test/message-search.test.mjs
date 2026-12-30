import test from 'node:test'
import assert from 'node:assert/strict'
import { findSearchMatches } from '../src/lib/message-search.ts'

const message = (id, body, overrides = {}) => ({
  id,
  roomId: 'room-1',
  authorId: 'alice',
  authorName: 'Alice',
  authorHue: 10,
  body,
  timestamp: 1000,
  kind: 'message',
  reactions: [],
  state: 'sent',
  ...overrides,
})

test('findSearchMatches matches message bodies case-insensitively in order', () => {
  const messages = [
    message('m1', 'Hello Freenet'),
    message('m2', 'unrelated'),
    message('m3', 'another FREENET mention'),
  ]
  assert.deepEqual(findSearchMatches(messages, 'freenet'), ['m1', 'm3'])
  assert.deepEqual(findSearchMatches(messages, '  Hello  '), ['m1'])
})

test('findSearchMatches ignores empty queries and non-message rows', () => {
  const messages = [
    message('m1', 'secret'),
    message('m2', 'secret', { kind: 'join' }),
    message('m3', 'secret', { kind: 'ban' }),
  ]
  assert.deepEqual(findSearchMatches(messages, ''), [])
  assert.deepEqual(findSearchMatches(messages, '   '), [])
  assert.deepEqual(findSearchMatches(messages, 'secret'), ['m1'])
})

test('findSearchMatches returns no matches when nothing contains the query', () => {
  assert.deepEqual(findSearchMatches([message('m1', 'hello')], 'missing'), [])
})
