// broadcast.js runs inside the host's request path: it must never throw into it.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { subscribe, emitRequestStart, _resetSubscribersForTests } from '../../src/broadcast.js'

beforeEach(() => _resetSubscribersForTests())

test('a subscriber that throws does not stop the others or the caller', () => {
  const heard = []
  subscribe(() => { throw new Error('broken viewer') })
  subscribe((m) => heard.push(m))
  assert.doesNotThrow(() => emitRequestStart({ id: 'r1', startTime: 't' }))
  assert.equal(heard.length, 1)
  assert.equal(JSON.parse(heard[0]).requestId, 'r1')
})

test('a payload that cannot be serialised is dropped without throwing', () => {
  const heard = []
  subscribe((m) => heard.push(m))
  assert.doesNotThrow(() => emitRequestStart({ id: 'r1', startTime: 10n })) // BigInt: JSON.stringify throws
  assert.deepEqual(heard, [])
})

test('unsubscribe stops delivery', () => {
  const heard = []
  const off = subscribe((m) => heard.push(m))
  off()
  emitRequestStart({ id: 'r1', startTime: 't' })
  assert.deepEqual(heard, [])
})
