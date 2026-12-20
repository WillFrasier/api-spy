import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newContext } from '../../src/context.js'
import { newQuery, finalizeQuery } from '../../src/queries.js'
import { finalizeRequest } from '../../src/request.js'
import { _store } from '../../src/index.js'

test('finalizeRequest: a call that never ended is settled as incomplete, and so is the request', () => {
  const ctx = newContext('req-incomplete')
  const { query: open } = newQuery(ctx, 'bg.job')
  const { query: done, startTimeMs } = newQuery(ctx, 'db.q')
  finalizeQuery(ctx, done, 'ok', null, startTimeMs)

  finalizeRequest(ctx)

  assert.equal(open.status, 'incomplete')
  assert.notEqual(open.endTime, null)
  assert.equal(done.status, 'ok')
  assert.deepEqual(ctx.openQueries, [])
  assert.equal(ctx.status, 'incomplete')
  assert.equal(_store().get('req-incomplete').status, 'incomplete')
})

test('finalizeRequest: error beats incomplete; HTTP >= 400 is an error; clean is ok', () => {
  const failed = newContext('req-err')
  finalizeRequest(failed, { err: new Error('boom') })
  assert.equal(failed.status, 'error')
  assert.equal(failed.error.message, 'boom')

  const http = newContext('req-500')
  finalizeRequest(http, { statusCode: 500 })
  assert.equal(http.status, 'error')

  const ok = newContext('req-ok')
  finalizeRequest(ok, { statusCode: 200 })
  assert.equal(ok.status, 'ok')
  assert.equal(ok.error, null)
})

test('a call that finishes after its request ended stays incomplete (no second result)', () => {
  const ctx = newContext('req-late')
  const { query, startTimeMs } = newQuery(ctx, 'bg.job')
  finalizeRequest(ctx)
  const endTime = query.endTime

  finalizeQuery(ctx, query, 'ok', null, startTimeMs)

  assert.equal(query.status, 'incomplete')
  assert.equal(query.endTime, endTime)
  assert.equal(_store().get('req-late').status, 'incomplete')
})
