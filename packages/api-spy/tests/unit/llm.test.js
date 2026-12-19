// llm.test.js — trackLLM / wrapLLM / usage normalization.
// Spec: specs/004-llm-calls/spec.md
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import {
  run,
  _activeContext,
  trackLLM,
  wrapLLM,
  normalizeUsage,
  init,
  _resetLLMOptions
} from '../../src/index.js'

const quietInit = (opts) => {
  const log = console.log
  console.log = () => {}
  try { init(opts) } finally { console.log = log }
}

beforeEach(() => _resetLLMOptions())

// --- fake SDK clients ------------------------------------------------------

function streamOf (events) {
  return {
    controller: 'sdk-extra',
    async * [Symbol.asyncIterator] () { for (const e of events) yield e }
  }
}

function fakeAnthropic (response, { baseURL = 'https://api.anthropic.com' } = {}) {
  const calls = []
  return {
    baseURL,
    calls,
    messages: {
      async create (body) {
        calls.push(body)
        if (response instanceof Error) throw response
        return typeof response === 'function' ? response(body) : response
      }
    }
  }
}

function fakeOpenAI (response, { baseURL = 'https://api.openai.com/v1' } = {}) {
  const calls = []
  return {
    baseURL,
    calls,
    chat: {
      completions: {
        async create (body) {
          calls.push(body)
          if (response instanceof Error) throw response
          return typeof response === 'function' ? response(body) : response
        }
      }
    }
  }
}

const anthropicMessage = {
  id: 'msg_1',
  type: 'message',
  model: 'claude-haiku-4-5',
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: 'hi' }],
  usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 900, cache_creation_input_tokens: 50 }
}

const openaiCompletion = {
  id: 'chatcmpl_1',
  model: 'gpt-4o-mini',
  choices: [{ index: 0, message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 1000, completion_tokens: 30, prompt_tokens_details: { cached_tokens: 800 } }
}

/** Run fn inside a request context and return [result, queries]. */
async function inRequest (fn) {
  let queries
  const result = await run(async () => {
    const r = await fn()
    queries = _activeContext().queries
    return r
  })
  return [result, queries]
}

// --- normalizeUsage --------------------------------------------------------

test('normalizeUsage: Anthropic input excludes cache; cache fields map through', () => {
  assert.deepEqual(normalizeUsage(anthropicMessage.usage), {
    input: 100, output: 20, cacheRead: 900, cacheWrite: 50, providerCost: null
  })
})

test('normalizeUsage: OpenAI prompt_tokens includes cached tokens, so input subtracts them', () => {
  assert.deepEqual(normalizeUsage(openaiCompletion.usage), {
    input: 200, output: 30, cacheRead: 800, cacheWrite: null, providerCost: null
  })
})

test('normalizeUsage: OpenRouter usage.cost is surfaced as providerCost', () => {
  const u = normalizeUsage({ prompt_tokens: 10, completion_tokens: 5, cost: 0.0012 })
  assert.equal(u.providerCost, 0.0012)
  assert.equal(u.input, 10)
})

test('normalizeUsage: missing / garbage usage gives all nulls', () => {
  assert.deepEqual(normalizeUsage(null), { input: null, output: null, cacheRead: null, cacheWrite: null, providerCost: null })
  assert.equal(normalizeUsage({ input_tokens: 'x' }).input, null)
})

// --- trackLLM --------------------------------------------------------------

test('trackLLM: records an llm block with tokens, model, finish reason and payloads', async () => {
  const [res, queries] = await inRequest(() =>
    trackLLM('llm.custom', async () => anthropicMessage, { provider: 'anthropic', model: 'claude-haiku-4-5', request: { prompt: 'x' } })
  )
  assert.equal(res, anthropicMessage)
  assert.equal(queries.length, 1)
  const q = queries[0]
  assert.equal(q.status, 'ok')
  assert.equal(q.llm.provider, 'anthropic')
  assert.equal(q.llm.model, 'claude-haiku-4-5')
  assert.equal(q.llm.finishReason, 'end_turn')
  assert.deepEqual(q.llm.tokens, { input: 100, output: 20, cacheRead: 900, cacheWrite: 50 })
  assert.deepEqual(q.llm.request, { prompt: 'x' })
  assert.equal(q.llm.response.id, 'msg_1')
  assert.equal(q.llm.costUsd, null, 'no pricing configured and no provider cost')
})

test('trackLLM: cost from the pricing table, cache prices default to input price', async () => {
  quietInit({ llm: { pricing: { 'gpt-4o-mini': { input: 1, output: 2 } } } })
  const [, queries] = await inRequest(() => trackLLM('llm.x', async () => openaiCompletion, { provider: 'openai' }))
  // 200 input + 800 cached at $1/M, 30 output at $2/M
  const expected = (200 + 800) / 1e6 + 30 * 2 / 1e6
  assert.ok(Math.abs(queries[0].llm.costUsd - expected) < 1e-12)
  assert.equal(queries[0].llm.costSource, 'pricing')
})

test('trackLLM: explicit cache prices are used when set', async () => {
  quietInit({ llm: { pricing: { 'claude-haiku-4-5': { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 } } } })
  const [, queries] = await inRequest(() => trackLLM('llm.x', async () => anthropicMessage))
  const expected = (100 * 1 + 20 * 5 + 900 * 0.1 + 50 * 1.25) / 1e6
  assert.ok(Math.abs(queries[0].llm.costUsd - expected) < 1e-12)
})

test('trackLLM: pricing falls back to the requested model when the response model differs', async () => {
  quietInit({ llm: { pricing: { 'my-alias': { input: 1, output: 1 } } } })
  const [, queries] = await inRequest(() => trackLLM('llm.x', async () => openaiCompletion, { model: 'my-alias' }))
  assert.equal(queries[0].llm.costSource, 'pricing')
})

test('trackLLM: provider-reported cost wins over the pricing table', async () => {
  quietInit({ llm: { pricing: { 'gpt-4o-mini': { input: 100, output: 100 } } } })
  const res = { ...openaiCompletion, usage: { ...openaiCompletion.usage, cost: 0.5 } }
  const [, queries] = await inRequest(() => trackLLM('llm.x', async () => res))
  assert.equal(queries[0].llm.costUsd, 0.5)
  assert.equal(queries[0].llm.costSource, 'provider')
})

test('trackLLM: error records status=error and httpStatus, and rethrows the same error', async () => {
  const err = Object.assign(new Error('rate limited'), { status: 429, error: { type: 'rate_limit_error' } })
  let queries
  await assert.rejects(
    run(async () => {
      try {
        await trackLLM('llm.x', async () => { throw err }, { provider: 'anthropic' })
      } finally {
        queries = _activeContext().queries
      }
    }),
    (e) => e === err
  )
  assert.equal(queries[0].status, 'error')
  assert.equal(queries[0].error.message, 'rate limited')
  assert.equal(queries[0].llm.httpStatus, 429)
  assert.deepEqual(queries[0].llm.response, { type: 'rate_limit_error' })
})

test('trackLLM: capturePayloads=false drops request and response', async () => {
  quietInit({ llm: { capturePayloads: false } })
  const [, queries] = await inRequest(() => trackLLM('llm.x', async () => anthropicMessage, { request: { a: 1 } }))
  assert.equal(queries[0].llm.request, null)
  assert.equal(queries[0].llm.response, null)
  assert.equal(queries[0].llm.tokens.input, 100, 'tokens still recorded')
})

test('trackLLM: payloads over maxPayloadBytes are truncated', async () => {
  quietInit({ llm: { maxPayloadBytes: 50 } })
  const [, queries] = await inRequest(() => trackLLM('llm.x', async () => anthropicMessage, { request: { text: 'x'.repeat(500) } }))
  const r = queries[0].llm.request
  assert.equal(r.truncated, true)
  assert.ok(r.bytes > 500)
  assert.equal(r.preview.length, 50)
})

test('trackLLM: works outside a request context (standalone query)', async () => {
  const res = await trackLLM('llm.x', async () => anthropicMessage)
  assert.equal(res, anthropicMessage)
})

test('trackLLM: a later sibling call is not parented under it', async () => {
  const [, queries] = await inRequest(async () => {
    await trackLLM('llm.a', async () => anthropicMessage)
    await trackLLM('llm.b', async () => anthropicMessage)
  })
  assert.equal(queries[1].parentQueryId, null)
})

// --- wrapLLM ---------------------------------------------------------------

test('wrapLLM: Anthropic client — names the query llm.<provider>.<model> and passes the result through', async () => {
  const client = wrapLLM(fakeAnthropic(anthropicMessage))
  const body = { model: 'claude-haiku-4-5', max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] }
  const [res, queries] = await inRequest(() => client.messages.create(body))
  assert.equal(res, anthropicMessage)
  assert.equal(queries[0].name, 'llm.anthropic.claude-haiku-4-5')
  assert.equal(queries[0].llm.provider, 'anthropic')
  assert.deepEqual(queries[0].llm.request, body)
})

test('wrapLLM: provider comes from baseURL (OpenRouter, OpenAI, other host)', async () => {
  const cases = [
    ['https://openrouter.ai/api/v1', 'openrouter'],
    ['https://api.openai.com/v1', 'openai'],
    ['https://api.groq.com/openai/v1', 'api.groq.com']
  ]
  for (const [baseURL, provider] of cases) {
    const client = wrapLLM(fakeOpenAI(openaiCompletion, { baseURL }))
    const [, queries] = await inRequest(() => client.chat.completions.create({ model: 'm', messages: [] }))
    assert.equal(queries[0].llm.provider, provider, baseURL)
  }
})

test('wrapLLM: explicit provider option overrides baseURL', async () => {
  const client = wrapLLM(fakeOpenAI(openaiCompletion), { provider: 'azure' })
  const [, queries] = await inRequest(() => client.chat.completions.create({ model: 'm', messages: [] }))
  assert.equal(queries[0].llm.provider, 'azure')
})

test('wrapLLM: wrapping twice records one query per call', async () => {
  const client = wrapLLM(wrapLLM(fakeAnthropic(anthropicMessage)))
  const [, queries] = await inRequest(() => client.messages.create({ model: 'm' }))
  assert.equal(queries.length, 1)
})

test('wrapLLM: rejects things that are not LLM clients', () => {
  assert.throws(() => wrapLLM(null), TypeError)
  assert.throws(() => wrapLLM({}), TypeError)
})

test('wrapLLM: Anthropic stream — query stays open until drained, then has usage, text and stop reason', async () => {
  const events = [
    { type: 'message_start', message: { model: 'claude-haiku-4-5', usage: { input_tokens: 12, output_tokens: 1, cache_read_input_tokens: 0 } } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hel' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'lo' } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 7 } },
    { type: 'message_stop' }
  ]
  const client = wrapLLM(fakeAnthropic(streamOf(events)))
  const [, queries] = await inRequest(async () => {
    const stream = await client.messages.create({ model: 'claude-haiku-4-5', stream: true })
    assert.equal(stream.controller, 'sdk-extra', 'stream object keeps SDK extras')
    assert.equal(_activeContext().queries[0].endTime, null, 'still open before reading')
    const seen = []
    for await (const ev of stream) seen.push(ev.type)
    assert.equal(seen.length, 5, 'every event reaches the caller')
  })
  const q = queries[0]
  assert.equal(q.status, 'ok')
  assert.notEqual(q.endTime, null)
  assert.equal(q.llm.stream, true)
  assert.equal(q.llm.finishReason, 'end_turn')
  assert.deepEqual(q.llm.tokens, { input: 12, output: 7, cacheRead: 0, cacheWrite: null })
  assert.deepEqual(q.llm.response, { stream: true, text: 'Hello' })
})

test('wrapLLM: OpenAI stream — asks for usage and hides the usage-only chunk', async () => {
  const chunks = [
    { model: 'gpt-4o-mini', choices: [{ index: 0, delta: { content: 'Hi' }, finish_reason: null }] },
    { model: 'gpt-4o-mini', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
    { model: 'gpt-4o-mini', choices: [], usage: { prompt_tokens: 9, completion_tokens: 2 } }
  ]
  const raw = fakeOpenAI(streamOf(chunks))
  const client = wrapLLM(raw)
  const [, queries] = await inRequest(async () => {
    const stream = await client.chat.completions.create({ model: 'gpt-4o-mini', stream: true, messages: [] })
    const seen = []
    for await (const c of stream) seen.push(c)
    assert.equal(seen.length, 2, 'usage-only chunk hidden from caller')
  })
  assert.equal(raw.calls[0].stream_options.include_usage, true)
  assert.equal(queries[0].llm.request.stream_options, undefined, 'recorded request is what the caller sent')
  assert.deepEqual(queries[0].llm.tokens, { input: 9, output: 2, cacheRead: null, cacheWrite: null })
  assert.equal(queries[0].llm.finishReason, 'stop')
})

test('wrapLLM: OpenAI stream — usage chunk is passed through when the caller asked for it', async () => {
  const chunks = [
    { model: 'm', choices: [{ index: 0, delta: { content: 'Hi' } }] },
    { model: 'm', choices: [], usage: { prompt_tokens: 1, completion_tokens: 1 } }
  ]
  const client = wrapLLM(fakeOpenAI(streamOf(chunks)))
  await inRequest(async () => {
    const stream = await client.chat.completions.create({ model: 'm', stream: true, stream_options: { include_usage: true } })
    let n = 0
    for await (const _c of stream) n++
    assert.equal(n, 2)
  })
})

test('wrapLLM: stream that throws mid-way records status=error', async () => {
  const boom = new Error('connection reset')
  const stream = {
    async * [Symbol.asyncIterator] () {
      yield { type: 'message_start', message: { model: 'm', usage: { input_tokens: 1 } } }
      throw boom
    }
  }
  const client = wrapLLM(fakeAnthropic(stream))
  let queries
  await run(async () => {
    const s = await client.messages.create({ model: 'm', stream: true })
    await assert.rejects(async () => { for await (const _e of s) { /* drain */ } }, (e) => e === boom)
    queries = _activeContext().queries
  })
  assert.equal(queries[0].status, 'error')
  assert.equal(queries[0].error.message, 'connection reset')
})

test('wrapLLM: breaking out of a stream early still ends the query', async () => {
  const events = [
    { type: 'message_start', message: { model: 'm', usage: { input_tokens: 1 } } },
    { type: 'content_block_delta', delta: { text: 'a' } },
    { type: 'content_block_delta', delta: { text: 'b' } }
  ]
  const client = wrapLLM(fakeAnthropic(streamOf(events)))
  const [, queries] = await inRequest(async () => {
    const s = await client.messages.create({ model: 'm', stream: true })
    for await (const _e of s) break
  })
  assert.equal(queries[0].status, 'ok')
  assert.notEqual(queries[0].endTime, null)
})

// --- SDK compatibility (review fixes) ---------------------------------------

// Stand-in for the SDKs' APIPromise: a Promise with extra methods that
// SDK helpers (messages.stream(), chat.completions.parse()) call on the
// result of create().
// Mirrors both SDKs' APIPromise: lazy (the body is parsed on the first
// .then), a body that can be read only once, `responsePromise` for the raw
// fetch result, and helpers built on it (withResponse, _thenUnwrap).
class FakeAPIPromise extends Promise {
  static get [Symbol.species] () { return Promise }
  constructor (responsePromise, parseResponse = (r) => r.readBody()) {
    super((resolve) => resolve(null))
    this.responsePromise = responsePromise
    this.parseResponse = parseResponse
  }

  _thenUnwrap (fn) {
    return new FakeAPIPromise(this.responsePromise, async (r) => fn(await this.parseResponse(r)))
  }

  parse () {
    if (!this.parsed) this.parsed = this.responsePromise.then((r) => this.parseResponse(r))
    return this.parsed
  }

  asResponse () { return this.responsePromise }

  async withResponse () {
    const [data, r] = await Promise.all([this.parse(), this.responsePromise])
    return { data, response: { status: r.status } }
  }

  then (a, b) { return this.parse().then(a, b) }
  catch (b) { return this.parse().catch(b) }
  finally (f) { return this.parse().finally(f) }
}

function fakeResponse (body, status = 200) {
  let read = false
  return {
    status,
    readBody () {
      if (read) throw new TypeError('Body is unusable: Body has already been read')
      read = true
      return body
    }
  }
}

function sdkLikeAnthropic (responseFor) {
  return {
    baseURL: 'https://api.anthropic.com',
    messages: {
      create (body) {
        if (body && body.throwSync) throw new TypeError('bad params')
        if (body && body.failStatus) {
          const err = Object.assign(new Error('rate limited'), { status: body.failStatus, error: { type: 'rate_limit_error' } })
          return new FakeAPIPromise(new Promise((resolve, reject) => setTimeout(() => reject(err), 5)))
        }
        return new FakeAPIPromise(new Promise((resolve) => setTimeout(() => resolve(fakeResponse(responseFor(body))), 5)))
      }
    }
  }
}

// Mirrors both SDKs' Stream: the source lives in an own `iterator`
// function; [Symbol.asyncIterator]() and tee() both call it.
class SdkLikeStream {
  constructor (events) {
    this.iterator = async function * () { for (const e of events) yield e }
  }

  [Symbol.asyncIterator] () { return this.iterator() }

  tee () {
    const src = this.iterator()
    const buffers = [[], []]
    const branch = (i) => ({
      async * [Symbol.asyncIterator] () {
        while (true) {
          if (buffers[i].length === 0) {
            const r = await src.next()
            if (r.done) return
            buffers[0].push(r.value)
            buffers[1].push(r.value)
          }
          yield buffers[i].shift()
        }
      }
    })
    return [branch(0), branch(1)]
  }
}

test('wrapLLM: returns the SDK promise, so .withResponse() / ._thenUnwrap() still work', async () => {
  const client = wrapLLM(sdkLikeAnthropic(() => anthropicMessage))
  const [, queries] = await inRequest(async () => {
    const p = client.messages.create({ model: 'claude-haiku-4-5', messages: [] })
    assert.ok(p instanceof FakeAPIPromise, 'caller gets the SDK promise back')
    const { data, response } = await p.withResponse()
    assert.equal(data, anthropicMessage)
    assert.equal(response.status, 200)
    const unwrapped = await client.messages.create({ model: 'claude-haiku-4-5', messages: [] })._thenUnwrap((m) => m.id)
    assert.equal(unwrapped, 'msg_1')
  })
  assert.equal(queries.length, 2)
  assert.equal(queries[0].status, 'ok')
  assert.equal(queries[0].llm.tokens.input, 100)
})

test('wrapLLM: a stream read through .withResponse() (like messages.stream()) is recorded', async () => {
  const events = [
    { type: 'message_start', message: { model: 'm', usage: { input_tokens: 7, output_tokens: 1 } } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hey' } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } }
  ]
  const client = wrapLLM(sdkLikeAnthropic(() => new SdkLikeStream(events)))
  const [, queries] = await inRequest(async () => {
    const { data: stream } = await client.messages.create({ model: 'm', stream: true }).withResponse()
    for await (const _e of stream) { /* drain */ }
  })
  assert.equal(queries[0].status, 'ok')
  assert.equal(queries[0].llm.tokens.output, 3)
  assert.deepEqual(queries[0].llm.response, { stream: true, text: 'Hey' })
})

test('wrapLLM: a synchronous throw from create() is rethrown synchronously and recorded', async () => {
  const client = wrapLLM(sdkLikeAnthropic(() => anthropicMessage))
  const [, queries] = await inRequest(async () => {
    assert.throws(() => client.messages.create({ model: 'm', throwSync: true }), TypeError)
  })
  assert.equal(queries[0].status, 'error')
  assert.equal(queries[0].error.message, 'bad params')
})

test('wrapLLM: OpenAI stream.tee() branches are recorded and never see the injected usage chunk', async () => {
  const chunks = [
    { model: 'gpt-4o-mini', choices: [{ index: 0, delta: { content: 'Hi' }, finish_reason: null }] },
    { model: 'gpt-4o-mini', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
    { model: 'gpt-4o-mini', choices: [], usage: { prompt_tokens: 9, completion_tokens: 2 } }
  ]
  const client = wrapLLM(fakeOpenAI(() => new SdkLikeStream(chunks)))
  const [, queries] = await inRequest(async () => {
    const stream = await client.chat.completions.create({ model: 'gpt-4o-mini', stream: true, messages: [] })
    const [a, b] = stream.tee()
    const seenA = []
    const seenB = []
    for await (const c of a) seenA.push(c)
    for await (const c of b) seenB.push(c)
    assert.equal(seenA.length, 2, 'usage-only chunk hidden from branch a')
    assert.equal(seenB.length, 2, 'usage-only chunk hidden from branch b')
    for (const c of [...seenA, ...seenB]) assert.ok(c.choices[0], 'every chunk has choices[0]')
  })
  assert.equal(queries[0].status, 'ok')
  assert.deepEqual(queries[0].llm.tokens, { input: 9, output: 2, cacheRead: null, cacheWrite: null })
})

test('trackLLM: maxPayloadBytes counts UTF-8 bytes, not characters', async () => {
  quietInit({ llm: { maxPayloadBytes: 50 } })
  // 30 two-byte characters: ~42 chars of JSON but ~72 bytes.
  const [, queries] = await inRequest(() => trackLLM('llm.x', async () => anthropicMessage, { request: { text: 'é'.repeat(30) } }))
  const r = queries[0].llm.request
  assert.equal(r.truncated, true)
  assert.equal(r.bytes, Buffer.byteLength(JSON.stringify({ text: 'é'.repeat(30) })))
  assert.ok(Buffer.byteLength(r.preview) <= 50)
})

test('wrapLLM: an HTTP error from an APIPromise reaches the caller and is recorded', async () => {
  const client = wrapLLM(sdkLikeAnthropic(() => anthropicMessage))
  let caught
  const [, queries] = await inRequest(async () => {
    try { await client.messages.create({ model: 'm', failStatus: 429 }) } catch (err) { caught = err }
  })
  assert.equal(caught && caught.status, 429)
  assert.equal(queries.length, 1)
  assert.equal(queries[0].status, 'error')
  assert.equal(queries[0].llm.httpStatus, 429)
  assert.deepEqual(queries[0].llm.response, { type: 'rate_limit_error' })
})

test('wrapLLM: a result read with .asResponse() does not become the parent of later queries', async () => {
  const client = wrapLLM(sdkLikeAnthropic(() => anthropicMessage))
  const [, queries] = await inRequest(async () => {
    const raw = await client.messages.create({ model: 'm' }).asResponse()
    assert.equal(raw.status, 200)
    await client.messages.create({ model: 'm' })
  })
  assert.equal(queries.length, 2)
  assert.notEqual(queries[1].parentQueryId, queries[0].id)
  assert.equal(queries[1].status, 'ok')
  // Left unfinished; endRequest() marks it 'incomplete' (bracket.js).
  assert.equal(queries[0].endTime, null)
})

test('wrapLLM: parallel calls are siblings, not nested', async () => {
  const client = wrapLLM(sdkLikeAnthropic(() => anthropicMessage))
  const [, queries] = await inRequest(async () => {
    await Promise.all([
      client.messages.create({ model: 'a' }),
      client.messages.create({ model: 'b' }),
      trackLLM('manual', async () => anthropicMessage, { provider: 'anthropic' })
    ])
  })
  assert.equal(queries.length, 3)
  for (const q of queries) assert.equal(q.parentQueryId, null, q.name)
})
