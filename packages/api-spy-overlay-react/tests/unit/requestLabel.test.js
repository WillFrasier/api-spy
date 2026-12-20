import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseRequestLabel, shortRequestLabel } from '../../src/lib/requestLabel.js'

test('parses method and route', () => {
  assert.deepEqual(parseRequestLabel('POST /api/studio/[workId]/voice/chunk'), { method: 'POST', route: '/api/studio/[workId]/voice/chunk' })
  assert.equal(parseRequestLabel(undefined), null)
  assert.equal(parseRequestLabel('nonsense'), null)
})

test('shortens a long route to its last two segments', () => {
  assert.equal(shortRequestLabel('POST /api/studio/[workId]/voice/chunk'), 'POST …/voice/chunk')
})

test('leaves a short route whole, and passes unknown labels through', () => {
  assert.equal(shortRequestLabel('GET /api/studio'), 'GET /api/studio')
  assert.equal(shortRequestLabel('custom label'), 'custom label')
  assert.equal(shortRequestLabel(null), null)
})
