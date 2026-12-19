// llmClients.js — fake Anthropic and OpenAI SDK clients for the demo.
//
// They have the same call shape and response shape as the real SDKs
// (client.messages.create / client.chat.completions.create, usage
// fields, stream events, errors with .status), so apiSpy.wrapLLM()
// treats them exactly like the real thing. No network calls.
//
// Prices below are example numbers for the demo, not real price lists.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const jitter = (ms) => Math.round(ms * (0.8 + Math.random() * 0.4))

// 1 token ≈ 4 chars of English. Good enough for a fake.
const tokensOf = (text) => Math.max(1, Math.round(String(text || '').length / 4))

const textOf = (content) => {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map((b) => (b && b.text) || '').join(' ')
  return ''
}

const REPLIES = [
  'The onboarding flow is the main source of friction; consolidating the three setup docs into one guided checklist should fix most of it.',
  'Plan: look up the account, fetch recent orders, then summarize anything unusual for the support agent.',
  'Here is a short answer with the key points, kept brief so the token counts stay readable in the demo.',
  'GraphQL haiku — one endpoint hums, / fields bloom only when asked, / the client decides.'
]
const pickReply = (seed) => REPLIES[Math.abs(hash(seed)) % REPLIES.length]
function hash (s) {
  let h = 0
  for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) | 0
  return h
}

/** Error shaped like the SDKs' APIError: .status plus the provider error body. */
export class FakeAPIError extends Error {
  constructor (status, type, message) {
    super(`${status} ${message}`)
    this.name = 'APIError'
    this.status = status
    this.error = { type: 'error', error: { type, message } }
  }
}

function streamFrom (events, delayMs) {
  return {
    async * [Symbol.asyncIterator] () {
      for (const ev of events) {
        await sleep(delayMs)
        yield ev
      }
    }
  }
}

// Words of the reply, for streaming deltas.
const chunksOf = (text) => text.match(/\S+\s*/g) || [text]

// ---------------------------------------------------------------------------
// Anthropic
// ---------------------------------------------------------------------------

/**
 * @param {{ latencyMs?: number, failTimes?: number, failStatus?: number }} [opts]
 *   failTimes: the first N calls throw a FakeAPIError (e.g. 429) before succeeding.
 */
export function createFakeAnthropic (opts = {}) {
  const latencyMs = opts.latencyMs ?? 400
  let failuresLeft = opts.failTimes ?? 0
  const failStatus = opts.failStatus ?? 429
  // System prompts marked with cache_control: first use writes, later uses read.
  const cache = new Set()

  function usageFor (body) {
    const system = Array.isArray(body.system) ? body.system : (body.system ? [{ text: body.system }] : [])
    let cacheRead = 0
    let cacheWrite = 0
    let uncached = 0
    for (const block of system) {
      const t = tokensOf(block.text)
      if (block.cache_control) {
        if (cache.has(block.text)) cacheRead += t
        else { cache.add(block.text); cacheWrite += t }
      } else {
        uncached += t
      }
    }
    for (const m of body.messages || []) uncached += tokensOf(textOf(m.content))
    return { input_tokens: uncached, cache_read_input_tokens: cacheRead, cache_creation_input_tokens: cacheWrite }
  }

  return {
    baseURL: 'https://api.anthropic.com',
    messages: {
      async create (body) {
        await sleep(jitter(latencyMs * (failuresLeft > 0 ? 0.3 : 1)))
        if (failuresLeft > 0) {
          failuresLeft--
          throw failStatus === 429
            ? new FakeAPIError(429, 'rate_limit_error', 'Number of requests has exceeded your rate limit')
            : new FakeAPIError(failStatus, 'api_error', 'Internal server error')
        }
        const reply = pickReply(JSON.stringify(body.messages))
        const usage = usageFor(body)
        const output = tokensOf(reply)

        if (body.stream) {
          const deltas = chunksOf(reply).map((text) => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }))
          return streamFrom([
            { type: 'message_start', message: { id: 'msg_fake', type: 'message', role: 'assistant', model: body.model, content: [], usage: { ...usage, output_tokens: 1 } } },
            { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
            ...deltas,
            { type: 'content_block_stop', index: 0 },
            { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: output } },
            { type: 'message_stop' }
          ], Math.round(latencyMs / (deltas.length + 4)))
        }

        return {
          id: `msg_${Math.abs(hash(reply + Date.now())).toString(36)}`,
          type: 'message',
          role: 'assistant',
          model: body.model,
          content: [{ type: 'text', text: reply }],
          stop_reason: 'end_turn',
          usage: { ...usage, output_tokens: output }
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// OpenAI-compatible (OpenAI, OpenRouter, Groq, …)
// ---------------------------------------------------------------------------

/**
 * @param {{ baseURL?: string, latencyMs?: number, reportCost?: boolean,
 *   failTimes?: number, failStatus?: number }} [opts]
 *   reportCost: put usage.cost on responses, like OpenRouter does.
 */
export function createFakeOpenAI (opts = {}) {
  const latencyMs = opts.latencyMs ?? 350
  let failuresLeft = opts.failTimes ?? 0
  const failStatus = opts.failStatus ?? 500
  // Automatic prompt caching: a repeated system message is reported as cached.
  const seenSystem = new Set()

  function usageFor (body, output) {
    let prompt = 0
    let cached = 0
    for (const m of body.messages || []) {
      const t = tokensOf(textOf(m.content))
      prompt += t
      if (m.role === 'system') {
        if (seenSystem.has(m.content)) cached += t
        else seenSystem.add(m.content)
      }
    }
    const usage = {
      prompt_tokens: prompt,
      completion_tokens: output,
      total_tokens: prompt + output,
      prompt_tokens_details: { cached_tokens: cached }
    }
    // Example rate for the fake: $0.50 / 1M input, $1.50 / 1M output.
    if (opts.reportCost) usage.cost = Number(((prompt * 0.5 + output * 1.5) / 1e6).toFixed(8))
    return usage
  }

  return {
    baseURL: opts.baseURL || 'https://api.openai.com/v1',
    chat: {
      completions: {
        async create (body) {
          await sleep(jitter(latencyMs * (failuresLeft > 0 ? 0.3 : 1)))
          if (failuresLeft > 0) {
            failuresLeft--
            throw failStatus === 429
              ? new FakeAPIError(429, 'rate_limit_exceeded', 'Rate limit reached')
              : new FakeAPIError(failStatus, 'server_error', 'The server had an error while processing your request')
          }
          const reply = pickReply(JSON.stringify(body.messages))
          const usage = usageFor(body, tokensOf(reply))

          if (body.stream) {
            const base = { id: 'chatcmpl_fake', object: 'chat.completion.chunk', model: body.model }
            const events = chunksOf(reply).map((content) => ({ ...base, choices: [{ index: 0, delta: { content }, finish_reason: null }] }))
            events.push({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })
            if (body.stream_options && body.stream_options.include_usage) events.push({ ...base, choices: [], usage })
            return streamFrom(events, Math.round(latencyMs / (events.length + 2)))
          }

          return {
            id: `chatcmpl_${Math.abs(hash(reply + Date.now())).toString(36)}`,
            object: 'chat.completion',
            model: body.model,
            choices: [{ index: 0, message: { role: 'assistant', content: reply }, finish_reason: 'stop' }],
            usage
          }
        }
      }
    }
  }
}

/** Example prices (USD per 1M tokens) passed to apiSpy.init({ llm: { pricing } }). */
export const DEMO_PRICING = {
  'claude-haiku-4-5': { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
  'claude-sonnet-4-5': { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  'gpt-4o-mini': { input: 0.15, output: 0.6, cacheRead: 0.075 },
  'gpt-4o': { input: 2.5, output: 10, cacheRead: 1.25 },
  'llama-3.3-70b': { input: 0.6, output: 0.8 }
}
