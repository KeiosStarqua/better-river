import test from 'node:test'
import assert from 'node:assert/strict'
import { formatMessagesForCopy } from '../src/lib/message-copy.ts'

test('three messages with a reply', () => {
  const items = [
    { group: '1', author: 'Elena Petrova', time: '09:40', quote: null, text: 'Can they accept it later?' },
    {
      group: '2',
      author: 'Maya Chen',
      time: '09:46',
      quote: { author: 'Elena Petrova', text: 'Can they accept it later?' },
      text: 'Yes, whenever they like.',
    },
    { group: '3', author: 'Elena Petrova', time: '09:47', quote: null, text: 'Perfect, thank you!' },
  ]
  assert.equal(
    formatMessagesForCopy(items),
    'Elena Petrova (09:40):\nCan they accept it later?\n\n' +
      'Maya Chen (09:46):\n> Elena Petrova: Can they accept it later?\nYes, whenever they like.\n\n' +
      'Elena Petrova (09:47):\nPerfect, thank you!',
  )
})

test('consecutive messages of one group share a header', () => {
  const items = [
    { group: '1', author: 'Maya Chen', time: '09:14', quote: null, text: 'Morning all!' },
    { group: '1', author: 'Maya Chen', time: '09:15', quote: null, text: 'Release notes are out.' },
    { group: '2', author: 'Jonas', time: '09:20', quote: null, text: 'Thanks' },
  ]
  assert.equal(
    formatMessagesForCopy(items),
    'Maya Chen (09:14):\nMorning all!\n\nRelease notes are out.\n\nJonas (09:20):\nThanks',
  )
})

test('empty quote lines have no trailing space and text keeps hard breaks', () => {
  const items = [
    { group: '1', author: 'Maya Chen', time: '09:46', quote: { author: 'Jonas', text: '' }, text: 'a' },
    { group: '2', author: 'Jonas', time: '09:47', quote: { author: null, text: 'first\n\nthird' }, text: 'x' },
    { group: '3', author: 'Maya Chen', time: '09:48', quote: null, text: 'one  \ntwo\n' },
  ]
  assert.equal(
    formatMessagesForCopy(items),
    'Maya Chen (09:46):\n> Jonas:\na\n\nJonas (09:47):\n> first\n>\n> third\nx\n\nMaya Chen (09:48):\none  \ntwo',
  )
})
