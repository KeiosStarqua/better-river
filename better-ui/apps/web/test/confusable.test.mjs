import test from 'node:test'
import assert from 'node:assert/strict'
import { impersonationWarnings, warningForMember } from '../src/lib/confusable.ts'

const member = (id, displayName, extra = {}) => ({
  id,
  displayName,
  shortHandle: id,
  avatarHue: 0,
  isOwner: false,
  isSelf: false,
  presence: 'online',
  joinedAt: 0,
  ...extra,
})

test('warns on homoglyph lookalikes of owner and deputy names', () => {
  const owner = member('owner', 'Alice', { isOwner: true })
  const deputy = member('deputy', 'Bob', { isDeputy: true })
  const fakeOwner = member('fake-owner', 'Аlice') // Cyrillic А
  const fakeDeputy = member('fake-deputy', 'B0b')
  const members = [owner, deputy, fakeOwner, fakeDeputy]
  const warnings = impersonationWarnings(members)

  assert.equal(warnings.has('owner'), false)
  assert.equal(warnings.get('fake-owner')?.role, 'owner')
  assert.equal(warnings.get('fake-owner')?.impersonatedName, 'Alice')
  assert.equal(warnings.get('fake-deputy')?.role, 'deputy')
  assert.equal(warnings.get('fake-deputy')?.impersonatedName, 'Bob')
  // Single lookup API returns the same warning as the batch map.
  assert.deepEqual(warningForMember(fakeOwner, members), warnings.get('fake-owner'))
})

test('skips self, placeholders, and privileged duplicates for the privileged member', () => {
  const owner = member('owner', 'Alice', { isOwner: true })
  const otherOwner = member('owner2', 'Alice', { isOwner: true })
  const self = member('self', 'Alice', { isSelf: true })
  const placeholder = member('anon', 'Unknown')
  const warnings = impersonationWarnings([owner, otherOwner, self, placeholder])

  assert.deepEqual([...warnings.keys()].sort(), ['owner', 'owner2'])
  assert.equal(warnings.get('owner')?.impersonatedName, 'Alice')
  assert.equal(warnings.get('owner2')?.impersonatedName, 'Alice')
})
