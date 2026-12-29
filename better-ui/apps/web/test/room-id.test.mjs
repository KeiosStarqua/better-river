import test from 'node:test'
import assert from 'node:assert/strict'
import {
  extractInviteCode,
  extractRoomKey,
  extractRoomReference,
} from '../src/components/invites/invite-code.ts'

const ROOM_ID = '7eFH9hQ8U7NkqPbFjUx8CyViqL8D7y9zhnm4C79tuj8v'
const SHORT_ROOM_ID = 'YcVfxkQb6JRzqk5kF2tNLv'

test('bare room ID and room links parse as the same room key', () => {
  assert.equal(extractRoomKey(ROOM_ID), ROOM_ID)
  assert.equal(extractRoomKey(`  ${ROOM_ID}\n`), ROOM_ID)
  assert.equal(
    extractRoomKey(`https://freenet.org/open#abc/?room=${ROOM_ID}`),
    ROOM_ID,
  )
  assert.equal(extractRoomKey(`freenet:abc/?room=${ROOM_ID}`), ROOM_ID)
})

test('a bare room ID is not mistaken for an invite code', () => {
  assert.equal(extractInviteCode(ROOM_ID), null)
  assert.equal(extractRoomKey('not-a-room-key'), null)
  assert.equal(extractRoomKey(''), null)
})

test('long base58 invite codes still parse as invite codes', () => {
  const code = `river-invite-${'2'.repeat(80)}`
  assert.equal(extractInviteCode(code), code)
  assert.equal(extractRoomKey(code), null)
})

test('short room handles parse as room references, not invite codes', () => {
  assert.equal(extractRoomKey(SHORT_ROOM_ID), null)
  assert.equal(extractRoomReference(SHORT_ROOM_ID), SHORT_ROOM_ID)
  assert.equal(
    extractRoomReference(`https://freenet.org/open#abc/?room=${SHORT_ROOM_ID}`),
    SHORT_ROOM_ID,
  )
  assert.equal(extractInviteCode(SHORT_ROOM_ID), null)
})
