import test from 'node:test'
import assert from 'node:assert/strict'
import {
  collectIdentities,
  filterIdentities,
  identityStats,
  roomRoleLabel,
  shortIdentityId,
} from '../src/lib/identities.ts'

const room = (id, name, avatarHue = 10) => ({ id, name, avatarHue })

const member = (id, displayName, extra = {}) => ({
  id,
  displayName,
  shortHandle: id,
  avatarHue: 20,
  isOwner: false,
  isSelf: false,
  presence: 'online',
  joinedAt: 0,
  ...extra,
})

const identity = (id, displayName, extra = {}) => ({
  id,
  displayName,
  shortHandle: id,
  avatarHue: 20,
  isCurrent: false,
  isMember: true,
  isOwner: false,
  ...extra,
})

test('groups the same own identity key across rooms and ignores other members', () => {
  const rooms = [room('r1', 'Alpha'), room('r2', 'Beta')]
  const membersByRoom = {
    r1: [
      member('alice', 'Alice', { isOwner: true, isSelf: true }),
      member('bob', 'Bob'),
    ],
    r2: [member('alice', 'Alice', { isSelf: true }), member('bob', 'Bobby')],
  }
  const identitiesByRoom = {
    r1: [identity('alice', 'Alice', { isCurrent: true, isOwner: true })],
    r2: [identity('alice', 'Alice', { isCurrent: true })],
  }

  const identities = collectIdentities(rooms, membersByRoom, identitiesByRoom)
  assert.equal(identities.length, 1)

  const alice = identities[0]
  assert.equal(alice.id, 'alice')
  assert.equal(alice.name, 'Alice')
  assert.equal(alice.isOwner, true)
  assert.equal(alice.aliases.length, 0)
  assert.deepEqual(
    alice.rooms.map((link) => [link.roomId, link.relation, link.isCurrent]),
    [
      ['r1', 'owner', true],
      ['r2', 'member', true],
    ],
  )
  assert.equal(roomRoleLabel(alice.rooms[0]), 'Owner · current')
  assert.equal(roomRoleLabel(alice.rooms[1]), 'Member · current')
})

test('includes kept identities that are no longer room members', () => {
  const rooms = [room('r1', 'Alpha')]
  const identities = collectIdentities(
    rooms,
    { r1: [member('alice', 'Alice', { isSelf: true })] },
    {
      r1: [
        identity('alice', 'Alice', { isCurrent: true }),
        identity('old', 'Old Me', { isCurrent: false, isMember: false }),
      ],
    },
  )

  const old = identities.find((item) => item.id === 'old')
  assert.ok(old)
  assert.equal(old.rooms.length, 1)
  assert.equal(old.rooms[0].relation, 'none')
  assert.equal(old.rooms[0].isKept, true)
  assert.equal(old.rooms[0].isCurrent, false)
  assert.equal(roomRoleLabel(old.rooms[0]), 'Not a member · kept')
})

test('gives owner, deputy, newcomer and member relations the right precedence', () => {
  const rooms = [room('r1', 'Alpha')]
  const members = [
    member('owner', 'Owner', { isOwner: true }),
    member('deputy', 'Deputy', { isDeputy: true }),
    member('new', 'New', { isNewcomer: true }),
    member('member', 'Member'),
  ]
  const identities = collectIdentities(
    rooms,
    { r1: members },
    {
      r1: members.map((m) => identity(m.id, m.displayName, { isCurrent: m.id === 'member' })),
    },
  )
  const relation = (id) =>
    identities.find((item) => item.id === id)?.rooms[0].relation
  assert.equal(relation('owner'), 'owner')
  assert.equal(relation('deputy'), 'deputy')
  assert.equal(relation('new'), 'newcomer')
  assert.equal(relation('member'), 'member')
})

test('falls back to self-flagged members when the identity list is empty', () => {
  const rooms = [room('r1', 'Alpha')]
  const identities = collectIdentities(
    rooms,
    { r1: [member('me', 'Me', { isSelf: true }), member('other', 'Other')] },
    {},
  )
  assert.deepEqual(
    identities.map((item) => item.id),
    ['me'],
  )
  assert.equal(identities[0].rooms[0].isCurrent, true)
})

test('sorts identities by room count then name and computes stats', () => {
  const rooms = [room('r1', 'Alpha'), room('r2', 'Beta')]
  const identities = collectIdentities(
    rooms,
    {
      r1: [member('shared', 'Zed', { isSelf: true })],
      r2: [member('shared', 'Zed')],
    },
    {
      r1: [
        identity('shared', 'Zed', { isCurrent: true }),
        identity('kept-only', 'Amy', { isMember: false }),
      ],
      r2: [identity('shared', 'Zed', { isCurrent: true })],
    },
  )
  assert.deepEqual(
    identities.map((item) => item.id),
    ['shared', 'kept-only'],
  )
  assert.deepEqual(identityStats(identities, rooms.length), {
    total: 2,
    rooms: 2,
    shared: 1,
    keptOnly: 1,
  })
})

test('filters by name, alias, key and room name', () => {
  const rooms = [room('r1', 'Alpha'), room('r2', 'Beta')]
  const identities = collectIdentities(
    rooms,
    {
      r1: [member('key-one', 'Alice', { isSelf: true })],
      r2: [member('key-one', 'Alicia')],
    },
    {
      r1: [identity('key-one', 'Alice', { isCurrent: true })],
      r2: [identity('key-one', 'Alicia', { isCurrent: true })],
    },
  )

  assert.deepEqual(
    filterIdentities(identities, 'alicia').map((item) => item.id),
    ['key-one'],
  )
  assert.deepEqual(
    filterIdentities(identities, 'KEY').map((item) => item.id),
    ['key-one'],
  )
  assert.deepEqual(
    filterIdentities(identities, 'beta').map((item) => item.id),
    ['key-one'],
  )
  assert.deepEqual(filterIdentities(identities, 'nobody'), [])
})

test('shortens long identity keys for display', () => {
  assert.equal(shortIdentityId('short-key'), 'short-key')
  assert.equal(
    shortIdentityId('1234567890abcdefghijklmnopqrstuvwxyzABCDEFG'),
    '123456…BCDEFG',
  )
})
