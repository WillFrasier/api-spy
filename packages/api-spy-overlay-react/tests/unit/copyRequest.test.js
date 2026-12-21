import { test } from 'node:test'
import assert from 'node:assert/strict'
import { serializeRequest } from '../../src/lib/copyRequest.js'

test('serializeRequest: round-trips the full record as indented JSON', () => {
  const request = {
    id: 'r1',
    status: 'ok',
    startTime: '2026-01-01T00:00:00.000Z',
    queries: [{ id: 'q1', name: 'db.users.select', status: 'ok', durationInMilliseconds: 4, metadata: { table: 'users' } }]
  }
  const text = serializeRequest(request)
  assert.deepEqual(JSON.parse(text), request)
  assert.ok(text.includes('\n  "id": "r1"'), 'indented so it reads well when pasted')
})
