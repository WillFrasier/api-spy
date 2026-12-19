// llm.js — first-class LLM calls.
// Spec: specs/004-llm-calls/spec.md
//
// Public surface:
//   trackLLM(name, fn, { provider, model, request, stream, metadata })
//   wrapLLM(client, { provider })
//
// An LLM call is a normal Query (same lifecycle as track()) plus an
// `llm` object holding provider / model / tokens / cost / payloads.
// No provider SDK is imported: responses and stream events are read by
// shape (FR-009).
import { _activeContext } from './context.js'
import { newQuery, finalizeQuery, popOpen, markScoped, runInQuery } from './queries.js'

const DEFAULT_MAX_PAYLOAD_BYTES = 32 * 1024

const DEFAULT_OPTIONS = Object.freeze({
  capturePayloads: true,
  maxPayloadBytes: DEFAULT_MAX_PAYLOAD_BYTES,
  pricing: null
})

let _options = { ...DEFAULT_OPTIONS }

/**
 * Configure LLM recording. Called by init({ llm }).
 * @param {{ capturePayloads?: boolean, maxPayloadBytes?: number,
 *   pricing?: Record<string, { input: number, output: number, cacheRead?: number, cacheWrite?: number }> }} [opts]
 */
export function setLLMOptions (opts = {}) {
  _options = { ...DEFAULT_OPTIONS, ..._options, ...opts }
}

/** Test-only: restore defaults. */
export function _resetLLMOptions () {
  _options = { ...DEFAULT_OPTIONS }
}

// ---------------------------------------------------------------------------
// Usage normalization (FR-002)
// ---------------------------------------------------------------------------

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/**
 * Normalize a usage object from either an Anthropic- or OpenAI-shaped
 * response into { input, output, cacheRead, cacheWrite, providerCost }.
 * `input` is always uncached input tokens.
 *
 * @param {any} usage
 */
export function normalizeUsage (usage) {
  const empty = { input: null, output: null, cacheRead: null, cacheWrite: null, providerCost: null }
  if (!usage || typeof usage !== 'object') return empty

  // OpenAI-shaped: prompt_tokens includes cached tokens.
  if ('prompt_tokens' in usage || 'completion_tokens' in usage) {
    const prompt = num(usage.prompt_tokens)
    const details = usage.prompt_tokens_details || {}
    const cached = num(details.cached_tokens)
    return {
      input: prompt === null ? null : Math.max(0, prompt - (cached || 0)),
      output: num(usage.completion_tokens),
      cacheRead: cached,
      cacheWrite: null,
      providerCost: num(usage.cost)
    }
  }

  // Anthropic-shaped: input_tokens excludes cache reads and writes.
  return {
    input: num(usage.input_tokens),
    output: num(usage.output_tokens),
    cacheRead: num(usage.cache_read_input_tokens),
    cacheWrite: num(usage.cache_creation_input_tokens),
    providerCost: num(usage.cost)
  }
}

/**
 * Cost from the configured pricing table (USD per 1M tokens).
 * Cache prices default to the input price.
 */
function priceFromTable (models, tokens) {
  const table = _options.pricing
  if (!table) return null
  const key = models.find((m) => m && table[m])
  if (!key) return null
  const p = table[key]
  const perTok = (rate) => (typeof rate === 'number' ? rate : 0) / 1_000_000
  const inRate = perTok(p.input)
  return (tokens.input || 0) * inRate +
    (tokens.output || 0) * perTok(p.output) +
    (tokens.cacheRead || 0) * (typeof p.cacheRead === 'number' ? perTok(p.cacheRead) : inRate) +
    (tokens.cacheWrite || 0) * (typeof p.cacheWrite === 'number' ? perTok(p.cacheWrite) : inRate)
}

function applyUsage (llm, usage, requestedModel) {
  const u = normalizeUsage(usage)
  llm.tokens = { input: u.input, output: u.output, cacheRead: u.cacheRead, cacheWrite: u.cacheWrite }
  if (u.providerCost !== null) {
    llm.costUsd = u.providerCost
    llm.costSource = 'provider'
  } else {
    const c = priceFromTable([llm.model, requestedModel], llm.tokens)
    llm.costUsd = c
    llm.costSource = c === null ? null : 'pricing'
  }
}

// ---------------------------------------------------------------------------
// Payloads (FR-006)
// ---------------------------------------------------------------------------

function capture (value) {
  if (!_options.capturePayloads || value === undefined || value === null) return null
  let json
  try { json = JSON.stringify(value) } catch { return { unserializable: true } }
  if (json === undefined) return null
  const max = _options.maxPayloadBytes
  const bytes = Buffer.byteLength(json)
  if (bytes > max) {
    // Drop a multi-byte character cut in half by the byte limit.
    const preview = Buffer.from(json).subarray(0, max).toString().replace(/\uFFFD+$/, '')
    return { truncated: true, bytes, preview }
  }
  return JSON.parse(json)
}

// ---------------------------------------------------------------------------
// Response handling
// ---------------------------------------------------------------------------

function readResponse (llm, res, requestedModel) {
  if (!res || typeof res !== 'object') return
  if (typeof res.model === 'string') llm.model = res.model
  if (res.usage) applyUsage(llm, res.usage, requestedModel)
  // Anthropic: stop_reason. OpenAI: choices[0].finish_reason.
  if (typeof res.stop_reason === 'string') llm.finishReason = res.stop_reason
  else if (Array.isArray(res.choices) && res.choices[0] && res.choices[0].finish_reason) {
    llm.finishReason = res.choices[0].finish_reason
  }
  llm.response = capture(res)
}

const isAsyncIterable = (v) => v != null && typeof v[Symbol.asyncIterator] === 'function'

/**
 * Observe one stream event (Anthropic or OpenAI shape). Returns true when
 * the event is an OpenAI usage-only chunk the caller did not ask for.
 */
function observeStreamEvent (state, ev) {
  if (!ev || typeof ev !== 'object') return false
  const llm = state.llm

  // Anthropic events
  if (ev.type === 'message_start' && ev.message) {
    if (typeof ev.message.model === 'string') llm.model = ev.message.model
    state.usage = { ...(ev.message.usage || {}) }
    return false
  }
  if (ev.type === 'content_block_delta' && ev.delta && typeof ev.delta.text === 'string') {
    state.text += ev.delta.text
    return false
  }
  if (ev.type === 'message_delta') {
    if (ev.usage) state.usage = { ...(state.usage || {}), ...ev.usage }
    if (ev.delta && ev.delta.stop_reason) llm.finishReason = ev.delta.stop_reason
    return false
  }

  // OpenAI chunks
  if (Array.isArray(ev.choices)) {
    if (typeof ev.model === 'string') llm.model = ev.model
    const c = ev.choices[0]
    if (c) {
      if (c.delta && typeof c.delta.content === 'string') state.text += c.delta.content
      if (c.finish_reason) llm.finishReason = c.finish_reason
    }
    if (ev.usage) state.usage = ev.usage
    return ev.choices.length === 0 && !!ev.usage && state.hideUsageChunk
  }
  return false
}

/**
 * Replace the stream's iterator so the query is finalized when the
 * stream is drained, broken out of, or throws (FR-005). The stream
 * object itself is changed in place so SDK helpers stay reachable.
 *
 * Both SDKs' Stream classes keep the source in an own `iterator`
 * function that `[Symbol.asyncIterator]()` and `tee()` call, so that is
 * the one to wrap when present: wrapping only `Symbol.asyncIterator`
 * would miss `tee()`. Other async iterables get `Symbol.asyncIterator`.
 */
function instrumentStream (stream, state, finish) {
  const key = typeof stream.iterator === 'function' ? 'iterator' : Symbol.asyncIterator
  const original = stream[key].bind(stream)
  stream[key] = async function * () {
    let failed = null
    try {
      for await (const ev of { [Symbol.asyncIterator]: original }) {
        let hide = false
        try { hide = observeStreamEvent(state, ev) } catch { /* never break the stream */ }
        if (!hide) yield ev
      }
    } catch (err) {
      failed = err
      throw err
    } finally {
      finish(failed)
    }
  }
  return stream
}

// ---------------------------------------------------------------------------
// trackLLM
// ---------------------------------------------------------------------------

/**
 * Open an LLM query and return the two callbacks that close it. Each
 * callback runs at most once; recording errors never reach the caller.
 *
 * @param {string} name
 * @param {{ provider?: string, model?: string, request?: unknown, stream?: boolean,
 *   metadata?: Record<string, unknown>, _hideUsageChunk?: boolean }} opts
 * @returns {{ onResult: (result: any) => any, onError: (err: any) => void,
 *   runIn: <T>(fn: () => T) => T }}
 */
function openLLMQuery (name, opts) {
  const ctx = _activeContext()
  const { query, startTimeMs } = newQuery(ctx, name, { metadata: opts.metadata })
  const llm = {
    provider: opts.provider || 'unknown',
    model: opts.model || null,
    stream: !!opts.stream,
    finishReason: null,
    tokens: { input: null, output: null, cacheRead: null, cacheWrite: null },
    costUsd: null,
    costSource: null,
    httpStatus: null,
    request: null,
    response: null
  }
  query.llm = llm
  // Children find this query through its async scope (runIn), never the
  // stack, so an unfinished call cannot become a parallel call's parent.
  markScoped(ctx, query.id)
  try { llm.request = capture(opts.request) } catch { /* never break the call */ }

  let settled = false

  const onError = (err) => {
    if (settled) return
    settled = true
    try {
      const status = err && (err.status ?? err.statusCode)
      if (typeof status === 'number') llm.httpStatus = status
      if (err && err.error) llm.response = capture(err.error)
    } catch { /* ignore */ }
    finalizeQuery(ctx, query, 'error', err, startTimeMs)
    popOpen(ctx, query.id)
  }

  const onResult = (result) => {
    if (settled) return result
    settled = true
    // A stream: leave the query open (but off the parent stack) until read.
    if (isAsyncIterable(result) && !(result && result.usage)) {
      llm.stream = true
      popOpen(ctx, query.id)
      const state = { llm, usage: null, text: '', hideUsageChunk: !!opts._hideUsageChunk }
      let done = false
      const finish = (err) => {
        if (done) return
        done = true
        try {
          if (state.usage) applyUsage(llm, state.usage, opts.model)
          llm.response = capture({ stream: true, text: state.text })
        } catch { /* ignore */ }
        finalizeQuery(ctx, query, err ? 'error' : 'ok', err || null, startTimeMs)
      }
      try {
        return instrumentStream(result, state, finish)
      } catch {
        finish(null)
        return result
      }
    }
    try { readResponse(llm, result, opts.model) } catch { /* never break the call */ }
    finalizeQuery(ctx, query, 'ok', null, startTimeMs)
    popOpen(ctx, query.id)
    return result
  }

  const runIn = (fn) => runInQuery(ctx, query.id, fn)

  return { onResult, onError, runIn }
}

/**
 * Record an LLM call. Works like track(); usage, model and finish reason
 * are read from the result when it is Anthropic- or OpenAI-shaped. A
 * streamed result (async iterable) keeps the query open until read.
 *
 * @template T
 * @param {string} name
 * @param {() => T | Promise<T>} fn
 * @param {{ provider?: string, model?: string, request?: unknown, stream?: boolean,
 *   metadata?: Record<string, unknown> }} [opts]
 * @returns {Promise<T>}
 */
export async function trackLLM (name, fn, opts = {}) {
  const rec = openLLMQuery(name, opts)
  let result
  try {
    result = await rec.runIn(fn)
  } catch (err) {
    rec.onError(err)
    throw err
  }
  return rec.onResult(result)
}

// ---------------------------------------------------------------------------
// wrapLLM
// ---------------------------------------------------------------------------

const WRAPPED = Symbol.for('api-spy.wrapLLM')

/**
 * Provider name from a client's baseURL.
 * @param {string | undefined} baseURL
 * @param {string} fallback
 */
export function providerFromBaseURL (baseURL, fallback) {
  if (typeof baseURL !== 'string' || baseURL.length === 0) return fallback
  let host
  try { host = new URL(baseURL).hostname } catch { return fallback }
  if (host.endsWith('openrouter.ai')) return 'openrouter'
  if (host === 'api.openai.com') return 'openai'
  if (host.endsWith('anthropic.com')) return 'anthropic'
  return host
}

/**
 * Watch the promise create() returned without changing what the caller
 * can do with it.
 *
 * Both SDKs return an APIPromise: lazy (the body is read on the first
 * `.then`), with `.withResponse()` / `.asResponse()` / `._thenUnwrap()`
 * that SDK helpers rely on (messages.stream(), chat.completions.parse()).
 * Calling `.then` on it ourselves would read the body and break those.
 * So for an APIPromise we:
 *   - record the result with `_thenUnwrap`, which returns a new
 *     APIPromise that runs our handler inside its own parse step, before
 *     the caller sees the result (a stream is instrumented in time);
 *   - watch `responsePromise` (the raw fetch result) for errors, which
 *     does not read the body. A result nobody parses (e.g.
 *     `.asResponse()`) leaves the query unfinished; it is marked
 *     `incomplete` when the request ends.
 * Any other promise gets a handler attached synchronously, so it runs
 * before the caller's own handlers; the caller gets the same promise.
 */
function observe (p, rec) {
  if (p && typeof p._thenUnwrap === 'function' && p.responsePromise &&
      typeof p.responsePromise.then === 'function') {
    try {
      p.responsePromise.then(null, (err) => rec.onError(err))
      return p._thenUnwrap((result) => rec.onResult(result))
    } catch {
      return p
    }
  }
  if (p && typeof p.then === 'function') {
    p.then((result) => { rec.onResult(result) }, (err) => rec.onError(err))
    return p
  }
  rec.onResult(p)
  return p
}

function wrapMethod (resource, kind, provider) {
  if (!resource || typeof resource.create !== 'function' || resource.create[WRAPPED]) return
  const original = resource.create.bind(resource)
  const wrapped = function create (body, reqOpts) {
    let sendBody = body
    let hideUsageChunk = false
    if (kind === 'openai' && body && body.stream && !(body.stream_options && body.stream_options.include_usage)) {
      sendBody = { ...body, stream_options: { ...(body.stream_options || {}), include_usage: true } }
      hideUsageChunk = true
    }
    const model = body && typeof body.model === 'string' ? body.model : null
    const rec = openLLMQuery(`llm.${provider}.${model || 'unknown'}`, {
      provider, model, request: body, stream: !!(body && body.stream), _hideUsageChunk: hideUsageChunk
    })
    let p
    try {
      p = rec.runIn(() => original(sendBody, reqOpts))
    } catch (err) {
      rec.onError(err)
      throw err
    }
    return observe(p, rec)
  }
  wrapped[WRAPPED] = true
  resource.create = wrapped
}

/**
 * Instrument an Anthropic or OpenAI SDK client in place. Patches
 * `client.messages.create` and/or `client.chat.completions.create` on
 * this instance only. Safe to call more than once.
 *
 * @template C
 * @param {C} client
 * @param {{ provider?: string }} [opts]
 * @returns {C}
 */
export function wrapLLM (client, opts = {}) {
  if (!client || typeof client !== 'object') {
    throw new TypeError('apiSpy.wrapLLM(client): client must be an Anthropic or OpenAI SDK client')
  }
  const c = /** @type {any} */ (client)
  const messages = c.messages
  const completions = c.chat && c.chat.completions
  if (!(messages && typeof messages.create === 'function') &&
      !(completions && typeof completions.create === 'function')) {
    throw new TypeError('apiSpy.wrapLLM(client): no messages.create or chat.completions.create found')
  }
  if (messages && typeof messages.create === 'function') {
    wrapMethod(messages, 'anthropic', opts.provider || providerFromBaseURL(c.baseURL, 'anthropic'))
  }
  if (completions && typeof completions.create === 'function') {
    wrapMethod(completions, 'openai', opts.provider || providerFromBaseURL(c.baseURL, 'openai'))
  }
  return client
}
