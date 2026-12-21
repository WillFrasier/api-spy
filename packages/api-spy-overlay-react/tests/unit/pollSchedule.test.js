import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextPollDelay } from '../../src/lib/pollSchedule.js'

test('nextPollDelay: base interval while data changes', () => {
  assert.equal(nextPollDelay(1000, 0), 1000)
})

test('nextPollDelay: slows down while nothing changes', () => {
  assert.equal(nextPollDelay(1000, 1), 2000)
  assert.equal(nextPollDelay(1000, 3), 4000)
})

test('nextPollDelay: slowdown is capped at 5x', () => {
  assert.equal(nextPollDelay(1000, 4), 5000)
  assert.equal(nextPollDelay(1000, 400), 5000)
})
