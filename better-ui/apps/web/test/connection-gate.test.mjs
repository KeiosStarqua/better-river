import test from 'node:test'
import assert from 'node:assert/strict'
import { createConnectionGate } from '../../../packages/client/src/connection-gate.ts'

test('node-backed calls wait until the bridge reports connected', async () => {
  const gate = createConnectionGate()
  let resolved = 0
  const first = gate.whenConnected().then(() => {
    resolved += 1
  })
  const second = gate.whenConnected().then(() => {
    resolved += 1
  })
  gate.setConnected(false)
  await Promise.resolve()
  assert.equal(resolved, 0)
  gate.setConnected(true)
  await Promise.all([first, second])
  assert.equal(resolved, 2)
})

test('after a dropped connection, new calls wait for the next connect', async () => {
  const gate = createConnectionGate()
  gate.setConnected(true)
  await gate.whenConnected()
  gate.setConnected(false)
  let resumed = false
  const next = gate.whenConnected().then(() => {
    resumed = true
  })
  await Promise.resolve()
  assert.equal(resumed, false)
  gate.setConnected(true)
  await next
  assert.equal(resumed, true)
})
