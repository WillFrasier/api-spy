import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reducer } from '../../src/lib/requestsReducer.js'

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

test('reducer: losing the connection marks in-flight work lost, and a later outcome replaces it', () => {
  const at = Date.parse('2026-01-01T00:00:05.000Z')
  let s = { requests: new Map(), order: [], connected: true }
  s = reducer(s, { type: 'request-start', payload: { requestId: 'r1', startTime: '2026-01-01T00:00:00.000Z' } })
  s = reducer(s, { type: 'query-start', payload: { requestId: 'r1', requestStartTime: '2026-01-01T00:00:00.000Z', query: { id: 'q1', name: 'llm.x', status: 'running', startTime: '2026-01-01T00:00:01.000Z' } } })
  s = reducer(s, { type: 'connection', payload: { connected: false, at } })
  const lost = s.requests.get('r1')
  assert.equal(s.connected, false)
  assert.equal(lost.status, 'lost')
  assert.equal(lost.durationInMilliseconds, 5000)
  assert.equal(lost.queries[0].status, 'lost')
  assert.equal(lost.queries[0].durationInMilliseconds, 4000)

  s = reducer(s, { type: 'connection', payload: { connected: true } })
  assert.equal(s.connected, true)
  s = reducer(s, { type: 'query', payload: { requestId: 'r1', query: { id: 'q1', name: 'llm.x', status: 'ok' } } })
  s = reducer(s, { type: 'request-complete', payload: { requestId: 'r1', status: 'ok', durationInMilliseconds: 9000 } })
  assert.equal(s.requests.get('r1').status, 'ok')
  assert.equal(s.requests.get('r1').queries[0].status, 'ok')
})

test('snapshot adds finished requests and replaces a lost one with the same id', () => {
  const finished = { id: 'r1', status: 'ok', startTime: T0, queries: [], durationInMilliseconds: 40 }
  let s = reducer(empty(), { type: 'request-start', payload: { requestId: 'r1', startTime: T0 } })
  s = reducer(s, { type: 'connection', payload: { connected: false, at: Date.parse(T0) + 10 } })
  assert.equal(s.requests.get('r1').status, 'lost')
  s = reducer(s, { type: 'snapshot', payload: { requests: [finished, { ...finished, id: 'r2' }] } })
  assert.equal(s.requests.get('r1').status, 'ok')
  assert.equal(s.requests.size, 2)
})

test('snapshot leaves requests it does not mention alone', () => {
  let s = reducer(empty(), { type: 'request-start', payload: { requestId: 'live', startTime: T0 } })
  s = reducer(s, { type: 'snapshot', payload: { requests: [] } })
  assert.equal(s.requests.get('live').status, 'pending')
})
