// Contract: a real LLM query record validates against both wire schemas.
// Spec: specs/004-llm-calls/spec.md FR-001
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import { run, _activeContext, trackLLM } from '../../src/index.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const specs = resolve(__dirname, '../../../../specs')
const load = (p) => JSON.parse(readFileSync(resolve(specs, p), 'utf8'))

const ajv = new Ajv2020({ allErrors: true, strict: false })
addFormats(ajv)
const validateDebugger = ajv.compile(load('001-phase1-sdk-foundation/contracts/api-debugger-response.schema.json'))
const validateWs = ajv.compile(load('003-overlay/contracts/ws-messages.schema.json'))

async function recordLLMQuery (fn) {
  let ctx
  await run(async () => {
    try { await fn() } catch { /* error case */ }
    ctx = _activeContext()
  })
  return { ctx, query: JSON.parse(JSON.stringify(ctx.queries[0])) }
}

const response = {
  model: 'claude-haiku-4-5',
  stop_reason: 'end_turn',
  usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 }
}

for (const [label, fn] of [
  ['ok', () => trackLLM('llm.anthropic.claude-haiku-4-5', async () => response, { provider: 'anthropic', request: { a: 1 } })],
  ['error', () => trackLLM('llm.x', async () => { throw Object.assign(new Error('429'), { status: 429 }) }, { provider: 'openai' })]
]) {
  test(`contract: ${label} LLM query validates against the debugger and WS schemas`, async () => {
    const { ctx, query } = await recordLLMQuery(fn)
    assert.ok(query.llm)
    const dbg = {
      requestId: ctx.id,
      timing: { startTime: ctx.startTime, endTime: query.endTime, durationInMilliseconds: 1 },
      queries: [query]
    }
    assert.ok(validateDebugger(dbg), JSON.stringify(validateDebugger.errors, null, 2))
    const ws = { type: 'query', requestId: ctx.id, query }
    assert.ok(validateWs(ws), JSON.stringify(validateWs.errors, null, 2))
  })
}

test('contract: an llm block with an unknown key is rejected', async () => {
  const { ctx, query } = await recordLLMQuery(() => trackLLM('llm.x', async () => response))
  query.llm.bogus = 1
  assert.equal(validateWs({ type: 'query', requestId: ctx.id, query }), false)
})
