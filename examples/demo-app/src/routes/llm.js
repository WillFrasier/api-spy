// llm.js — demo routes for first-class LLM calls (specs/004-llm-calls).
//
// Uses fake Anthropic / OpenAI / OpenRouter clients wrapped with
// apiSpy.wrapLLM(), plus one manual apiSpy.trackLLM() call. Each route
// shows a different pattern in the overlay.

import { Router } from 'express'
import * as apiSpy from 'api-spy'
import { createFakeAnthropic, createFakeOpenAI } from '../fakes/llmClients.js'
import { findUser } from '../fakes/db.js'
import { fetchProfile } from '../fakes/http.js'

const router = Router()

// One wrapped client per provider, created once — like a real app would.
const anthropic = apiSpy.wrapLLM(createFakeAnthropic({ latencyMs: 450 }))
const openai = apiSpy.wrapLLM(createFakeOpenAI({ latencyMs: 350 }))
const openrouter = apiSpy.wrapLLM(createFakeOpenAI({
  baseURL: 'https://openrouter.ai/api/v1',
  latencyMs: 600,
  reportCost: true
}))

const FEEDBACK = 'Summarize this customer feedback in two sentences: "The product is great but ' +
  'onboarding is confusing. I had to read three different docs to figure out how to invite my team."'

const LONG_SYSTEM_PROMPT = 'You are a support assistant for Acme. ' +
  'Follow the style guide: be brief, be kind, cite the help-center article when one applies. '.repeat(40)

// 1) Providers — Anthropic, OpenAI and OpenRouter in parallel.
router.get('/providers', async (req, res, next) => {
  try {
    const [a, o, r] = await Promise.all([
      anthropic.messages.create({ model: 'claude-haiku-4-5', max_tokens: 200, messages: [{ role: 'user', content: FEEDBACK }] }),
      openai.chat.completions.create({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: FEEDBACK }] }),
      openrouter.chat.completions.create({ model: 'meta-llama/llama-3.3-70b-instruct', messages: [{ role: 'user', content: FEEDBACK }] })
    ])
    res.json({
      scenario: 'llm/providers',
      anthropic: a.content[0].text,
      openai: o.choices[0].message.content,
      openrouter: r.choices[0].message.content
    })
  } catch (err) { next(err) }
})

// 2) Prompt caching — same long system prompt twice: first call writes
//    the cache, second reads it. Fresh client per request so every click
//    shows write → read.
router.get('/cache', async (req, res, next) => {
  try {
    const client = apiSpy.wrapLLM(createFakeAnthropic({ latencyMs: 400 }))
    const system = [{ type: 'text', text: LONG_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }]
    const first = await client.messages.create({ model: 'claude-sonnet-4-5', max_tokens: 200, system, messages: [{ role: 'user', content: 'How do I invite my team?' }] })
    const second = await client.messages.create({ model: 'claude-sonnet-4-5', max_tokens: 200, system, messages: [{ role: 'user', content: 'How do I reset my password?' }] })
    res.json({ scenario: 'llm/cache', first: first.usage, second: second.usage })
  } catch (err) { next(err) }
})

// 3) Streaming — Anthropic and OpenAI streams read in parallel.
router.get('/stream', async (req, res, next) => {
  try {
    const drain = async (stream, pick) => {
      let text = ''
      for await (const ev of stream) text += pick(ev) || ''
      return text
    }
    const [a, o] = await Promise.all([
      anthropic.messages.create({ model: 'claude-haiku-4-5', max_tokens: 200, stream: true, messages: [{ role: 'user', content: 'Write a haiku about GraphQL' }] })
        .then((s) => drain(s, (ev) => ev.type === 'content_block_delta' && ev.delta.text)),
      openai.chat.completions.create({ model: 'gpt-4o', stream: true, messages: [{ role: 'user', content: 'Write a haiku about REST' }] })
        .then((s) => drain(s, (c) => c.choices[0] && c.choices[0].delta.content))
    ])
    res.json({ scenario: 'llm/stream', anthropic: a, openai: o })
  } catch (err) { next(err) }
})

// 4) Agent — plan with one model, run two tools in parallel, answer with
//    another. Everything nests under an orchestrator span.
router.get('/agent', async (req, res, next) => {
  try {
    const result = await apiSpy.track('agent.support.handle', async () => {
      const plan = await anthropic.messages.create({
        model: 'claude-sonnet-4-5',
        max_tokens: 300,
        messages: [{ role: 'user', content: 'Customer 42 says their last order is missing. Plan the steps.' }]
      })
      const [user, profile] = await Promise.all([
        apiSpy.track('tool.db.users.findById', () => findUser(42), { metadata: { tool: 'lookup_user' } }),
        apiSpy.track('tool.http.orders.recent', () => fetchProfile(42), { metadata: { tool: 'recent_orders' } })
      ])
      const answer = await openai.chat.completions.create({
        model: 'gpt-4o',
        messages: [
          { role: 'system', content: 'You write short replies to customers.' },
          { role: 'user', content: `Plan: ${plan.content[0].text}\nUser: ${user.name}\nProfile: ${profile.text}` }
        ]
      })
      return { plan: plan.content[0].text, answer: answer.choices[0].message.content }
    })
    res.json({ scenario: 'llm/agent', ...result })
  } catch (err) { next(err) }
})

// 5) Rate limit — first attempt gets a 429, the retry succeeds. Each
//    attempt is its own bar; the failed one shows HTTP 429.
router.get('/rate-limit', async (req, res, next) => {
  try {
    const client = apiSpy.wrapLLM(createFakeAnthropic({ latencyMs: 400, failTimes: 1, failStatus: 429 }))
    let lastErr
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const msg = await client.messages.create({ model: 'claude-haiku-4-5', max_tokens: 100, messages: [{ role: 'user', content: FEEDBACK }] })
        return res.json({ scenario: 'llm/rate-limit', attempts: attempt, text: msg.content[0].text })
      } catch (err) {
        lastErr = err
        if (err.status !== 429) throw err
        await new Promise((r) => setTimeout(r, 150 * attempt))
      }
    }
    throw lastErr
  } catch (err) { next(err) }
})

// 6) Provider error — an OpenAI 500 with no retry. The request fails.
router.get('/error', async (req, res, next) => {
  try {
    const client = apiSpy.wrapLLM(createFakeOpenAI({ latencyMs: 300, failTimes: 1, failStatus: 500 }))
    await client.chat.completions.create({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: FEEDBACK }] })
    res.json({ scenario: 'llm/error' })
  } catch (err) { next(err) }
})

// 7) Manual — a custom setup that isn't an SDK client (e.g. a raw fetch
//    to an OpenAI-compatible endpoint). trackLLM reads the usage from
//    the OpenAI-shaped JSON it returns.
async function rawChatCompletion (body) {
  await new Promise((r) => setTimeout(r, 300))
  return {
    model: body.model,
    choices: [{ index: 0, message: { role: 'assistant', content: 'Manual call, tracked with trackLLM.' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 64, completion_tokens: 9 }
  }
}

router.get('/manual', async (req, res, next) => {
  try {
    const body = { model: 'llama-3.3-70b', messages: [{ role: 'user', content: FEEDBACK }] }
    const out = await apiSpy.trackLLM('llm.together.llama-3.3-70b', () => rawChatCompletion(body), {
      provider: 'together',
      model: body.model,
      request: body
    })
    res.json({ scenario: 'llm/manual', text: out.choices[0].message.content })
  } catch (err) { next(err) }
})

export default router
