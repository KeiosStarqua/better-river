import test from 'node:test'
import assert from 'node:assert/strict'
import {
  foldName,
  foldsCollide,
  looksTagged,
  moderatorFold,
  nameRefused,
  nameTakenByAnother,
  tagged,
  tagTooltip,
  LOOKS_TAGGED_TOOLTIP,
  NAME_TAG_TOOLTIP,
} from '../src/lib/name-collision.ts'

const member = (id, displayName) => ({ id, displayName })

test('look-alike, case, accent and space variants collide', () => {
  for (const other of ['ravon', 'RAVON', 'Rav0n', 'Rаvon', 'Rávon', 'Ra von']) {
    assert.equal(foldsCollide(foldName('Ravon'), foldName(other)), true, other)
  }
  assert.equal(foldsCollide(foldName('Ilan'), foldName('Lian')), false)
  assert.equal(foldsCollide(foldName('Ravon2'), foldName('Ravon')), false)
})

test('moderator fold matches punctuation and case variants', () => {
  assert.equal(moderatorFold('Scott D.'), 'scottd')
  assert.equal(moderatorFold('scott_d'), 'scottd')
  assert.equal(moderatorFold('S C O T T D'), 'scottd')
})

test('a name already used by another member is refused, own name is kept', () => {
  const members = [member('a', 'Bob'), member('b', 'Alice')]
  assert.equal(nameRefused('bob', null, members), true)
  assert.equal(nameRefused('B0b', null, members), true)
  assert.equal(nameRefused('B.o.b', null, members), true)
  assert.equal(nameRefused('Bob 2', null, members), false)
  assert.equal(nameRefused('Bob', 'a', members), false)
  assert.equal(nameRefused('bob', 'a', members), false)
  assert.equal(nameRefused('alice', 'b', members), false)
  assert.equal(nameRefused('Alice', 'a', members), true)
  // Shared names may be kept, but a look-alike may not become the bot match.
  const shared = [member('a', 'Bob'), member('b', 'bob')]
  assert.equal(nameRefused('BOB', 'a', shared), false)
  assert.equal(nameRefused('ian', 'a', [member('a', 'lan'), member('b', 'Ian')]), true)
})

test('taken-by-another ignores placeholders and the member themself', () => {
  const members = [member('a', 'Ravon'), member('b', 'Unknown'), member('c', 'Alice')]
  assert.equal(nameTakenByAnother('ravon', 'c', members), true)
  assert.equal(nameTakenByAnother('Ravon', 'a', members), false)
  assert.equal(nameTakenByAnother('Unknown', 'c', members), false)
})

test('looksTagged recognizes tag-shaped endings and ignores innocent ones', () => {
  for (const name of ['Ravon · Q7AB', 'Ravon • Q7AB', 'Ravon_2024', 'Bob-2024', 'Ravon · 6TYPQ7ABCDEFG']) {
    assert.equal(looksTagged(name), true, name)
  }
  for (const name of ['Ravon Q7AB', 'Ravon · Q7A', 'Ravon · q7ab', 'Col·lectiu', 'Bob 2024', 'Q7AB']) {
    assert.equal(looksTagged(name), false, name)
  }
  assert.equal(tagTooltip('Ravon · Q7AB'), LOOKS_TAGGED_TOOLTIP)
  assert.equal(tagTooltip('Ravon'), NAME_TAG_TOOLTIP)
  assert.equal(tagged('Ravon', '6TYP'), 'Ravon · 6TYP')
  assert.equal(tagged('Ravon', null), 'Ravon')
})
