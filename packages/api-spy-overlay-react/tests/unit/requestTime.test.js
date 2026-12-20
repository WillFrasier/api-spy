import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startedAtMs, sortNewestFirst, formatClock } from '../../src/lib/requestTime.js'

test('startedAtMs reads the ISO startTime; else null', () => {
  assert.equal(startedAtMs({ startTime: '2026-01-01T00:00:00.000Z' }), Date.parse('2026-01-01T00:00:00.000Z'))
  assert.equal(startedAtMs({ startTime: 'junk' }), null)
  assert.equal(startedAtMs({}), null)
  assert.equal(startedAtMs(null), null)
})

const at = (n) => `2026-01-01T00:00:0${n}.000Z`

test('sortNewestFirst orders newest first without mutating', () => {
  const input = [{ id: 'a', startTime: at(1) }, { id: 'c', startTime: at(3) }, { id: 'b', startTime: at(2) }]
  assert.deepEqual(sortNewestFirst(input).map(r => r.id), ['c', 'b', 'a'])
  assert.deepEqual(input.map(r => r.id), ['a', 'c', 'b'])
})

test('sortNewestFirst puts undated records last, in original order', () => {
  const input = [{ id: 'x' }, { id: 'a', startTime: at(1) }, { id: 'y' }, { id: 'b', startTime: at(2) }]
  assert.deepEqual(sortNewestFirst(input).map(r => r.id), ['b', 'a', 'x', 'y'])
})

test('formatClock gives HH:MM:SS local, empty when unknown', () => {
  const d = new Date(2026, 0, 2, 3, 4, 5)
  assert.equal(formatClock(d.getTime()), '03:04:05')
  assert.equal(formatClock(null), '')
  assert.equal(formatClock(NaN), '')
})
