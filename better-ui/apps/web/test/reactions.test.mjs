import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyOptimisticReaction,
  reconcileMessagesByRoom,
  toggleReactionSummary,
} from '../src/lib/reactions.ts'

const message = (id, overrides = {}) => ({
  id,
  roomId: 'room-1',
  authorId: 'alice',
  authorName: 'Alice',
  authorHue: 10,
  body: `body ${id}`,
  timestamp: 1000,
  kind: 'message',
  reactions: [],
  state: 'sent',
  ...overrides,
})

test('toggleReactionSummary adds, sorts, and removes the current reaction', () => {
  let reactions = toggleReactionSummary([], '😂')
  reactions = toggleReactionSummary(reactions, '✨')
  assert.deepEqual(
    reactions.map((r) => r.emoji),
    ['✨', '😂'],
  )
  assert.deepEqual(reactions[0], { emoji: '✨', count: 1, reactedByMe: true })
  assert.deepEqual(toggleReactionSummary(reactions, '✨'), [
    { emoji: '😂', count: 1, reactedByMe: true },
  ])
})

test('toggleReactionSummary joins and leaves reactions from other members', () => {
  const others = [{ emoji: '👍', count: 2, reactedByMe: false }]
  assert.deepEqual(toggleReactionSummary(others, '👍'), [
    { emoji: '👍', count: 3, reactedByMe: true },
  ])
  assert.deepEqual(
    toggleReactionSummary([{ emoji: '👍', count: 2, reactedByMe: true }], '👍'),
    [{ emoji: '👍', count: 1, reactedByMe: false }],
  )
})

test('applyOptimisticReaction only replaces the target message', () => {
  const untouched = message('m2')
  const before = {
    'room-1': [message('m1'), untouched],
    'room-2': [message('m3', { roomId: 'room-2' })],
  }
  const next = applyOptimisticReaction(before, 'room-1', 'm1', '🎉')
  assert.equal(next['room-2'], before['room-2'])
  assert.equal(next['room-1'][1], untouched)
  assert.notEqual(next['room-1'][0], before['room-1'][0])
  assert.deepEqual(next['room-1'][0].reactions, [
    { emoji: '🎉', count: 1, reactedByMe: true },
  ])
  assert.equal(applyOptimisticReaction(before, 'missing', 'm1', '🎉'), before)
  assert.equal(applyOptimisticReaction(before, 'room-1', 'missing', '🎉'), before)
})

test('reconcileMessagesByRoom reuses unchanged message objects and arrays', () => {
  const first = message('m1')
  const second = message('m2')
  const before = { 'room-1': [first, second] }
  const identical = { 'room-1': [message('m1'), message('m2')] }
  assert.equal(reconcileMessagesByRoom(before, identical), before)
  assert.equal(reconcileMessagesByRoom(before, identical)['room-1'], before['room-1'])

  const reacted = message('m1', {
    reactions: [{ emoji: '👍', count: 1, reactedByMe: true }],
  })
  const after = { 'room-1': [reacted, message('m2')] }
  const next = reconcileMessagesByRoom(before, after)
  assert.notEqual(next['room-1'], before['room-1'])
  assert.equal(next['room-1'][0], reacted)
  assert.equal(next['room-1'][1], second)
})

test('reconcileMessagesByRoom handles reordering and removed rooms', () => {
  const first = message('m1')
  const second = message('m2')
  const before = { 'room-1': [first, second] }
  const reordered = reconcileMessagesByRoom(before, {
    'room-1': [message('m2'), message('m1')],
  })
  assert.equal(reordered['room-1'][0], second)
  assert.equal(reordered['room-1'][1], first)

  const removed = reconcileMessagesByRoom(before, {})
  assert.deepEqual(removed, {})
})
