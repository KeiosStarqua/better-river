import test from 'node:test'
import assert from 'node:assert/strict'
import {
  extractInviteCode,
  extractRoomKey,
} from '../src/components/invites/invite-code.ts'

const ROOM_ID = '7eFH9hQ8U7NkqPbFjUx8CyViqL8D7y9zhnm4C79tuj8v'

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
