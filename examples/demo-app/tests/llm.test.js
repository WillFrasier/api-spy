// llm.test.js — demo LLM routes produce typed llm records (specs/004-llm-calls).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { createApp } from '../src/server.js'

const app = createApp()

async function queriesFor (url) {
  const res = await request(app).get(url)
  const dbg = await request(app).get(`/api/v1/apiDebugger/${res.headers['x-apispy-requestid']}`)
  assert.equal(dbg.status, 200)
  return { res, queries: dbg.body.queries }
}

test('llm/providers: three typed LLM queries, one per provider', async () => {
  const { res, queries } = await queriesFor('/api/v1/llm/providers')
  assert.equal(res.status, 200)
  const llm = queries.filter(q => q.llm)
  assert.deepEqual(llm.map(q => q.llm.provider).sort(), ['anthropic', 'openai', 'openrouter'])
  for (const q of llm) {
    assert.equal(q.status, 'ok')
    assert.equal(typeof q.llm.tokens.input, 'number')
    assert.equal(typeof q.llm.tokens.output, 'number')
    assert.equal(typeof q.llm.costUsd, 'number', `${q.name} has a cost`)
    assert.ok(q.llm.request && q.llm.response, 'payloads captured')
  }
  for (const q of llm) assert.equal(q.parentQueryId, null, `${q.name}: parallel calls are siblings`)
  assert.equal(llm.find(q => q.llm.provider === 'openrouter').llm.costSource, 'provider')
  assert.equal(llm.find(q => q.llm.provider === 'anthropic').llm.costSource, 'pricing')
})

test('llm/cache: first call writes cache, second reads it', async () => {
  const { queries } = await queriesFor('/api/v1/llm/cache')
  const [a, b] = queries.filter(q => q.llm)
  assert.ok(a.llm.tokens.cacheWrite > 0)
  assert.equal(a.llm.tokens.cacheRead, 0)
  assert.ok(b.llm.tokens.cacheRead > 0)
  assert.equal(b.llm.tokens.cacheWrite, 0)
  assert.ok(b.llm.costUsd < a.llm.costUsd, 'cache read is cheaper')
})

test('llm/stream: both streams finalize with usage and text', async () => {
  const { res, queries } = await queriesFor('/api/v1/llm/stream')
  assert.ok(res.body.anthropic.length > 0 && res.body.openai.length > 0)
  const llm = queries.filter(q => q.llm)
  assert.equal(llm.length, 2)
  for (const q of llm) {
    assert.equal(q.status, 'ok')
    assert.equal(q.llm.stream, true)
    assert.ok(q.llm.tokens.output > 0)
    assert.ok(q.llm.response.text.length > 0)
  }
})

test('llm/agent: LLM calls and parallel tools nest under the orchestrator', async () => {
  const { queries } = await queriesFor('/api/v1/llm/agent')
  const root = queries.find(q => q.name === 'agent.support.handle')
  const children = queries.filter(q => q.parentQueryId === root.id)
  assert.equal(children.filter(q => q.llm).length, 2)
  assert.equal(children.filter(q => /^(db|http)\./.test(q.name)).length, 2)
})

test('llm/rate-limit: failed 429 attempt then a successful retry', async () => {
  const { res, queries } = await queriesFor('/api/v1/llm/rate-limit')
  assert.equal(res.status, 200)
  const [fail, ok] = queries.filter(q => q.llm)
  assert.equal(fail.status, 'error')
  assert.equal(fail.llm.httpStatus, 429)
  assert.equal(ok.status, 'ok')
})

test('llm/error: provider 500 fails the request', async () => {
  const { res, queries } = await queriesFor('/api/v1/llm/error')
  assert.equal(res.status, 500)
  const q = queries.find(q => q.llm)
  assert.equal(q.status, 'error')
  assert.equal(q.llm.httpStatus, 500)
})

test('llm/manual: trackLLM reads usage and prices from the table', async () => {
  const { queries } = await queriesFor('/api/v1/llm/manual')
  const q = queries.find(q => q.llm)
  assert.equal(q.llm.provider, 'together')
  assert.equal(q.llm.tokens.input, 64)
  assert.equal(q.llm.tokens.output, 9)
  assert.equal(q.llm.costSource, 'pricing')
})
