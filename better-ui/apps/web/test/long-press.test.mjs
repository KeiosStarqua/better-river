import test from 'node:test'
import assert from 'node:assert/strict'
import {
  canStartLongPress,
  exceedsLongPressSlop,
} from '../src/lib/long-press.ts'

test('long press starts from a primary touch or left mouse press', () => {
  assert.equal(canStartLongPress('touch', 0, true), true)
  assert.equal(canStartLongPress('pen', 0, true), true)
  assert.equal(canStartLongPress('mouse', 0, true), true)
  assert.equal(canStartLongPress('mouse', 2, true), false)
  assert.equal(canStartLongPress('touch', 0, false), false)
})

test('long press cancels once the pointer moves past the slop', () => {
  const origin = { x: 100, y: 100 }
  assert.equal(exceedsLongPressSlop(origin, { x: 106, y: 108 }), false)
  assert.equal(exceedsLongPressSlop(origin, { x: 111, y: 100 }), true)
  assert.equal(exceedsLongPressSlop(origin, { x: 100, y: 89 }), true)
})
