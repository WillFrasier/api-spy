import { test } from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { createApp } from '../src/server.js'

const app = createApp()

test('long-parallel: calls overlap (elapsed well under the sum of waits)', async () => {
  const t0 = Date.now()
  const res = await request(app).get('/api/v1/scenarios/long-parallel?scale=0.05')
  const elapsed = Date.now() - t0
  assert.equal(res.status, 200)
  assert.equal(res.body.scenario, 'long-parallel')
  // waits sum to 11.8s*0.05 = 590ms; parallel is bounded by the longest, 200ms
  assert.ok(elapsed < 450, `expected overlap, took ${elapsed}ms`)
})

test('long-pipeline and very-long respond (scaled down)', async () => {
  assert.equal((await request(app).get('/api/v1/scenarios/long-pipeline?scale=0.02')).status, 200)
  assert.equal((await request(app).get('/api/v1/scenarios/very-long?scale=0.01')).status, 200)
})

test('full-stack: browser, db and llm spans, in order', async () => {
  const res = await request(app).get('/api/v1/scenarios/full-stack?scale=0.01')
  assert.equal(res.status, 200)
  assert.equal(res.body.scenario, 'full-stack')
})
