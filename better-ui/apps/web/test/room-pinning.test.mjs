import test from 'node:test'
import assert from 'node:assert/strict'
import { applyPinnedRooms } from '../src/lib/room-pinning.ts'

const room = (id, pinned = false) => ({ id, name: id, pinned })

test('pinned rooms sort to the top and keep relative order', () => {
  const rooms = [room('a'), room('b', true), room('c'), room('d', true)]
  assert.deepEqual(
    applyPinnedRooms(rooms).map((r) => r.id),
    ['b', 'd', 'a', 'c'],
  )
})

test('snapshot pinned flags survive sorting', () => {
  const rooms = [room('a'), room('b'), room('c', true)]
  const next = applyPinnedRooms(rooms)
  assert.deepEqual(next.map((r) => [r.id, Boolean(r.pinned)]), [
    ['c', true],
    ['a', false],
    ['b', false],
  ])
})
