import test from 'node:test'
import assert from 'node:assert/strict'
import { clampMessageTime, clampMessageTimes } from '../src/lib/message-time.ts'

const NOW = Date.UTC(2026, 11, 30, 12, 0, 0)

test('keeps past and within-tolerance timestamps untouched', () => {
  const past = NOW - 5_000
  assert.deepEqual(clampMessageTime('normal-past', past, NOW), {
    timestamp: past,
    timeClamped: false,
  })
  const slightlyAhead = NOW + 30_000
  assert.deepEqual(clampMessageTime('normal-ahead', slightlyAhead, NOW), {
    timestamp: slightlyAhead,
    timeClamped: false,
  })
})

test('clamps a future-skewed timestamp to first-seen and stays stable', () => {
  const future = NOW + 5 * 60 * 60 * 1000
  assert.deepEqual(clampMessageTime('future', future, NOW), {
    timestamp: NOW,
    timeClamped: true,
  })
  assert.deepEqual(clampMessageTime('future', future, NOW + 10 * 60_000), {
    timestamp: NOW,
    timeClamped: true,
  })
})

test('clampMessageTimes flags only the skewed message and preserves order', () => {
  const messages = [
    { id: 'a', timestamp: NOW - 60_000, body: 'ok' },
    { id: 'b', timestamp: NOW + 5 * 60 * 60 * 1000, body: 'skewed' },
  ]
  const out = clampMessageTimes('room-1', messages, NOW)
  assert.deepEqual(
    out.map((m) => [m.id, m.timestamp, m.timeClamped]),
    [
      ['a', NOW - 60_000, false],
      ['b', NOW, true],
    ],
  )
  assert.equal(out[1].body, 'skewed')
})
