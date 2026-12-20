import { test } from 'node:test'
import assert from 'node:assert/strict'
import { markLost } from '../../src/lib/connectionLoss.js'

const at = Date.parse('2026-01-01T00:00:10.000Z')
const base = { id: 'r', startTime: '2026-01-01T00:00:00.000Z', queries: [] }

test('markLost: finished work is untouched (same object)', () => {
  const done = { ...base, status: 'ok', queries: [{ id: 'q', status: 'ok', startTime: base.startTime }] }
  assert.equal(markLost(done, at), done)
})

test('markLost: a pending request becomes lost, frozen at the moment of loss', () => {
  const r = markLost({ ...base, status: 'pending' }, at)
  assert.equal(r.status, 'lost')
  assert.equal(r.durationInMilliseconds, 10000)
})

test('markLost: only running calls change; a finished call keeps its result', () => {
  const r = markLost({
    ...base,
    status: 'pending',
    queries: [
      { id: 'a', status: 'ok', startTime: base.startTime, durationInMilliseconds: 50 },
      { id: 'b', status: 'running', startTime: '2026-01-01T00:00:04.000Z' }
    ]
  }, at)
  assert.equal(r.queries[0].status, 'ok')
  assert.deepEqual(
    { status: r.queries[1].status, ms: r.queries[1].durationInMilliseconds, end: r.queries[1].endTime },
    { status: 'lost', ms: 6000, end: '2026-01-01T00:00:10.000Z' }
  )
})

test('markLost: running call inside an already finished request is settled too', () => {
  const r = markLost({ ...base, status: 'ok', queries: [{ id: 'b', status: 'running', startTime: base.startTime }] }, at)
  assert.equal(r.status, 'ok')
  assert.equal(r.queries[0].status, 'lost')
})

test('markLost: is idempotent', () => {
  const once = markLost({ ...base, status: 'pending' }, at)
  assert.equal(markLost(once, at + 5000), once)
})
