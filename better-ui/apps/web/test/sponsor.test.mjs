import test from 'node:test'
import assert from 'node:assert/strict'
import {
  NEWCOMER_TOOLTIP,
  SPONSOR_TOOLTIP,
  WAITING_HELP,
  nearlyFullText,
  nearlyFullTooltip,
  newcomerMarkerAriaLabel,
  sponsorContext,
  sponsorModeFor,
} from '../src/lib/sponsor.ts'

test('sponsor offer gates the newcomer control like the Dioxus client', () => {
  const offer = sponsorContext({
    kind: 'sponsor',
    newcomers: ['alice', 'bob'],
  })
  assert.equal(sponsorModeFor(offer, 'alice'), 'sponsor')
  assert.equal(sponsorModeFor(offer, 'bob'), 'sponsor')
  assert.equal(sponsorModeFor(offer, 'carol'), 'inert')

  const notASponsor = sponsorContext({ kind: 'not_a_sponsor' })
  assert.equal(sponsorModeFor(notASponsor, 'alice'), 'inert')

  const full = sponsorContext({ kind: 'nearly_full', held: 9, max: 10 })
  assert.equal(sponsorModeFor(full, 'alice'), 'nearly_full')
  assert.equal(nearlyFullText(9, 10), "The room is nearly full (9 of 10 members), so new members can't be sponsored.")
  assert.equal(
    newcomerMarkerAriaLabel('nearly_full', 'Ann', false, nearlyFullTooltip(9, 10)),
    'New. The room is nearly full (9 of 10 members), so new members can\'t be sponsored.',
  )
})

test('newcomer marker copy matches the shared wording', () => {
  assert.equal(
    newcomerMarkerAriaLabel('sponsor', 'Ann', false, null),
    'Sponsor Ann as a full member',
  )
  assert.equal(newcomerMarkerAriaLabel('sponsor', 'Ann', true, null), 'Sponsoring Ann')
  assert.equal(newcomerMarkerAriaLabel('inert', 'Ann', false, null), NEWCOMER_TOOLTIP)
  assert.equal(
    SPONSOR_TOOLTIP,
    "New member: joined without an invitation, so they're limited until a member sponsors them. Click this tag to sponsor them.",
  )
  assert.equal(
    WAITING_HELP,
    'Click Sponsor to make a newcomer a full member. They keep their name and messages.',
  )
})
