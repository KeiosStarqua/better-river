import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyPinnedRooms,
  loadPinnedRoomIds,
  savePinnedRoomIds,
} from '../src/lib/room-pinning.ts'

const room = (id, pinned = false) => ({ id, name: id, pinned })

test('pinned rooms sort to the top and keep relative order', () => {
  const rooms = [room('a'), room('b', true), room('c'), room('d', true)]
  assert.deepEqual(
    applyPinnedRooms(rooms, new Set(['b', 'd'])).map((r) => r.id),
    ['b', 'd', 'a', 'c'],
  )
})

test('pinned state comes from the persisted set and survives snapshot refresh', () => {
  const rooms = [room('a'), room('b', true), room('c')]
  const next = applyPinnedRooms(rooms, new Set(['c']))
  assert.deepEqual(next.map((r) => [r.id, r.pinned]), [
    ['c', true],
    ['a', false],
    ['b', false],
  ])
})

test('pinned room ids persist through localStorage', () => {
  const store = new Map()
  globalThis.window = {
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
    },
  }
  savePinnedRoomIds(new Set(['room-1', 'room-2']))
  assert.deepEqual([...loadPinnedRoomIds()].sort(), ['room-1', 'room-2'])
})
