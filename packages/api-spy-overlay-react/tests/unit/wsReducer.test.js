import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reducer } from '../../src/hooks/useApiSpyWebSocket.js'

const empty = () => ({ requests: new Map(), order: [] })
const T0 = '2026-01-01T00:00:00.000Z'
const q = (over = {}) => ({ id: 'q1', name: 'db.a', startTime: '2026-01-01T00:00:00.000Z', endTime: null, durationInMilliseconds: 0, status: 'running', ...over })

test('request-start shows a pending request before any call', () => {
  const s = reducer(empty(), { type: 'request-start', payload: { requestId: 'r1', startTime: T0 } })
  const r = s.requests.get('r1')
  assert.equal(r.status, 'pending'); assert.equal(r.startTime, T0); assert.deepEqual(r.queries, [])
})

test('query-start adds the running query, using the server request start time', () => {
  const s = reducer(empty(), { type: 'query-start', payload: { requestId: 'r1', requestStartTime: T0, query: q() } })
  assert.equal(s.requests.get('r1').startTime, T0)
  assert.equal(s.requests.get('r1').queries[0].status, 'running')
})

test('finished query replaces the running one with the same id', () => {
  let s = reducer(empty(), { type: 'query-start', payload: { requestId: 'r1', requestStartTime: T0, query: q() } })
  s = reducer(s, { type: 'query', payload: { requestId: 'r1', query: q({ status: 'ok', endTime: '2026-01-01T00:00:02.000Z', durationInMilliseconds: 2000 }) } })
  const qs = s.requests.get('r1').queries
  assert.equal(qs.length, 1); assert.equal(qs[0].status, 'ok'); assert.equal(qs[0].durationInMilliseconds, 2000)
})

test('query without a prior start is still appended (older servers)', () => {
  const s = reducer(empty(), { type: 'query', payload: { requestId: 'r1', query: q() } })
  assert.equal(s.requests.get('r1').queries.length, 1)
})

test('request-complete records the final status and duration', () => {
  let s = reducer(empty(), { type: 'request-start', payload: { requestId: 'r1', startTime: T0 } })
  s = reducer(s, { type: 'request-complete', payload: { requestId: 'r1', status: 'incomplete', durationInMilliseconds: 5 } })
  const r = s.requests.get('r1')
  assert.equal(r.status, 'incomplete'); assert.equal(r.durationInMilliseconds, 5)
})
