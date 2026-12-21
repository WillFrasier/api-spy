import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isStale, STALE_AFTER_MS } from '../../src/lib/streamHealth.js'

test('isStale: not stale up to the limit, stale beyond it', () => {
  assert.equal(isStale(1000 + STALE_AFTER_MS, 1000), false)
  assert.equal(isStale(1001 + STALE_AFTER_MS, 1000), true)
})

test('isStale: just heard is fresh', () => {
  assert.equal(isStale(5000, 5000), false)
})
