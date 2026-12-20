// scenarios.js — additional demo routes that exercise different
// async patterns so the Gantt chart has something interesting to show.
//
// Each route returns a small JSON payload; the instrumentation is the
// point.  Run them in any order from the demo page buttons.

import { Router } from 'express'
import * as apiSpy from 'api-spy'
import { findUser } from '../fakes/db.js'
import { fetchProfile } from '../fakes/http.js'
import { summarize, chatCompletion } from '../fakes/llm.js'
import { getCached } from '../fakes/cache.js'
import { search, heavySummarize } from '../fakes/search.js'

const router = Router()

const GPT_MINI = { provider: 'openai', model: 'gpt-4o-mini' }

// 1) Parallel fan-out — three track()s in the same tick, all racing.
//    Best case for the Gantt: all three bars overlap.
router.get('/parallel', async (req, res, next) => {
  try {
    const [user, profile, cached] = await Promise.all([
      apiSpy.track('db.users.findById', () => findUser(42), { metadata: { table: 'users' } }),
      apiSpy.track('http.profile.fetch', () => fetchProfile(42), { metadata: { host: 'profile.example.com' } }),
      apiSpy.track('cache.user.hit', () => getCached('user:42'), { metadata: { key: 'user:42' } })
    ])
    res.json({ scenario: 'parallel', user, profile, cached })
  } catch (err) { next(err) }
})

// 2) Mixed serial + parallel — a chain with a fan-out in the middle.
//    Demonstrates that the Gantt preserves parent/child relationships.
router.get('/mixed', async (req, res, next) => {
  try {
    const user = await apiSpy.track('db.users.findById', () => findUser(42))
    const [profile, searchResults] = await Promise.all([
      apiSpy.track('http.profile.fetch', () => fetchProfile(user.id)),
      apiSpy.track('search.index.query', () => search(user.name, 90), { metadata: { latencyMs: 90 } })
    ])
    const summary = await apiSpy.trackLLM('llm.openai.gpt-4o-mini', () => summarize({ ...user, theme: profile.theme }), { ...GPT_MINI, metadata: { task: 'summarize' } })
    res.json({ scenario: 'mixed', user, profile, searchResults, summary })
  } catch (err) { next(err) }
})

// 3) Error path — a track() that throws.  The bar should render red.
router.get('/error', async (req, res, next) => {
  try {
    await apiSpy.track('db.users.findById', () => findUser(42))
    await apiSpy.track('http.flaky.upstream', async () => {
      await new Promise(r => setTimeout(r, 50))
      const e = new Error('upstream 503 — service unavailable')
      e.status = 503
      throw e
    }, GPT_MINI)
  } catch (err) { next(err) }
})

// 4) Nested — a track() inside a track().  The inner bar is a child
//    of the outer bar; the Gantt still flattens to a list with
//    parentQueryId links (see contracts/api-debugger-response.schema.json).
router.get('/nested', async (req, res, next) => {
  try {
    const result = await apiSpy.track('orchestrator.handle', async () => {
      const user = await apiSpy.track('db.users.findById', () => findUser(42), { metadata: { nested: true } })
      const profile = await apiSpy.track('http.profile.fetch', () => fetchProfile(user.id), { metadata: { nested: true } })
      const summary = await apiSpy.trackLLM('llm.openai.gpt-4o-mini', () => summarize({ ...user, theme: profile.theme }), { ...GPT_MINI, metadata: { task: 'summarize', nested: true } })
      return { user, profile, summary }
    })
    res.json({ scenario: 'nested', ...result })
  } catch (err) { next(err) }
})

// 5) Slow — a 1.2s+ request. Useful to see the Gantt chart scale to long
//    durations and the panel stay focused on a single request while it
//    runs.
router.get('/slow', async (req, res, next) => {
  try {
    const user = await apiSpy.track('db.users.findById', () => findUser(42))
    const profile = await apiSpy.track('http.profile.fetch', () => fetchProfile(user.id))
    const summary = await apiSpy.trackLLM('llm.openai.gpt-4o-mini', () => heavySummarize(profile.text), { ...GPT_MINI, metadata: { task: 'heavy-summarize', latencyMs: 1200 } })
    res.json({ scenario: 'slow', user, profile, summary })
  } catch (err) { next(err) }
})

// 6) Explicit HTTP error codes — each route returns a specific status code
//    so the user can see how 401/404/500 surface in the request list
//    badge (status=error, red bar).
router.get('/unauthorized', (req, res, next) => {
  // Simulate a guard that fails before any backend work happens.
  const err = new Error('missing or invalid auth token')
  err.status = 401
  next(err)
})

router.get('/notfound', async (req, res, next) => {
  try {
    await apiSpy.track('db.users.findById', async () => {
      const e = new Error('user not found')
      e.status = 404
      throw e
    })
  } catch (err) { next(err) }
})

router.get('/server-error', async (req, res, next) => {
  try {
    await apiSpy.track('db.users.findById', () => findUser(42))
    await apiSpy.trackLLM('llm.openai.gpt-4o-mini', async () => {
      const e = new Error('openai 500 — internal server error')
      e.status = 500
      throw e
    }, GPT_MINI)
  } catch (err) { next(err) }
})

// 7) Burst — fire 5 small requests in parallel. Useful to fill the
//    request list and see how the panel scrolls with many entries.
router.get('/burst', async (req, res, next) => {
  try {
    const N = 5
    await Promise.all(Array.from({ length: N }, (_, i) =>
      apiSpy.track(`db.users.findById.${i}`, () => findUser(i), { metadata: { batch: 'burst' } })
    ))
    res.json({ scenario: 'burst', count: N })
  } catch (err) { next(err) }
})

// 8) LLM fan-out — three different models in parallel. trackLLM() records tokens, cost and
//    the model on each call from the response's `usage`, so the overlay shows cost per call.
router.get('/llm-fanout', async (req, res, next) => {
  try {
    const prompt = 'Summarize the following customer feedback in two sentences: ' +
      '"The product is great but the onboarding is confusing. ' +
      'I had to read three different docs to figure out how to invite my team."'
    const chat = (model, provider) => apiSpy.trackLLM(
      `llm.${model}.chat`,
      () => chatCompletion({ prompt, model }),
      { provider, model }
    )
    const [mini, full, haiku] = await Promise.all([
      chat('gpt-4o-mini', 'openai'),
      chat('gpt-4o', 'openai'),
      chat('claude-haiku', 'anthropic')
    ])
    const calls = { 'gpt-4o-mini': mini.usage, 'gpt-4o': full.usage, 'claude-haiku': haiku.usage }
    const totalCost = Object.values(calls).reduce((sum, u) => sum + u.cost, 0)
    res.json({ scenario: 'llm-fanout', totalCostUsd: Number(totalCost.toFixed(6)), calls })
  } catch (err) { next(err) }
})

// 9) LLM chain — three models called in series (each prompt depends on the previous output).
//    Shows serial LLM bars and how a multi-step agent pattern looks in the timeline.
router.get('/llm-chain', async (req, res, next) => {
  try {
    const step = (name, model, provider, prompt) => apiSpy.trackLLM(
      `llm.${model}.${name}`,
      () => chatCompletion({ prompt, model }),
      { provider, model, metadata: { step: name } }
    )
    const text = (completion) => completion.choices[0].message.content
    const draft = await step('draft', 'gpt-4o-mini', 'openai', 'Write a haiku about GraphQL APIs')
    const critique = await step('critique', 'gpt-4o', 'openai', text(draft))
    const final = await step('finalize', 'claude-haiku', 'anthropic', text(critique))
    res.json({
      scenario: 'llm-chain',
      steps: [draft, critique, final].map((c) => text(c).slice(0, 40)),
      totalCostUsd: Number([draft, critique, final].reduce((sum, c) => sum + c.usage.cost, 0).toFixed(6))
    })
  } catch (err) { next(err) }
})

// 10) Long-running calls. Durations are in seconds-range so bars are wide.
//     `?scale=0.1` shrinks every
//     wait (the tests use it); default 1.
const scaleOf = (req) => {
  const n = Number(req.query.scale)
  return Number.isFinite(n) && n > 0 && n <= 5 ? n : 1
}
const work = (ms, value) => new Promise((resolve) => setTimeout(() => resolve(value), ms))

// 10a) Four slow calls racing: ~4s total, bars of 1.8s / 2.5s / 3.5s / 4s.
router.get('/long-parallel', async (req, res, next) => {
  try {
    const k = scaleOf(req)
    const [report, exportJob, index, llm] = await Promise.all([
      apiSpy.track('db.reports.aggregate', () => work(2500 * k, { rows: 120000 }), { metadata: { table: 'orders' } }),
      apiSpy.track('http.warehouse.export', () => work(3500 * k, { file: 'orders.csv' }), { metadata: { host: 'warehouse.example.com' } }),
      apiSpy.track('search.index.rebuild', () => work(1800 * k, { docs: 9000 })),
      apiSpy.trackLLM('llm.openai.gpt-4o', () => work(4000 * k, { text: 'Q3 summary' }), { provider: 'openai', model: 'gpt-4o', metadata: { task: 'analyze' } })
    ])
    res.json({ scenario: 'long-parallel', report, exportJob, index, llm })
  } catch (err) { next(err) }
})

// 10b) Slow pipeline: serial step, then a staggered fan-out, then a slow finisher (~9s).
router.get('/long-pipeline', async (req, res, next) => {
  try {
    const k = scaleOf(req)
    const plan = await apiSpy.track('db.jobs.claim', () => work(1500 * k, { jobId: 7 }), { metadata: { table: 'jobs' } })
    const [a, b, c] = await Promise.all([
      apiSpy.track('http.crawler.page.1', () => work(3000 * k, 'page 1'), { metadata: { host: 'a.example.com' } }),
      apiSpy.track('http.crawler.page.2', () => work(2000 * k, 'page 2'), { metadata: { host: 'b.example.com' } }),
      apiSpy.track('http.crawler.page.3', () => work(4000 * k, 'page 3'), { metadata: { host: 'c.example.com' } })
    ])
    const summary = await apiSpy.trackLLM('llm.anthropic.claude-haiku', () => work(2500 * k, `${a}, ${b}, ${c}`), { provider: 'anthropic', model: 'claude-haiku', metadata: { task: 'digest' } })
    res.json({ scenario: 'long-pipeline', plan, summary })
  } catch (err) { next(err) }
})

// 10c) One very slow call (~10s).
router.get('/very-long', async (req, res, next) => {
  try {
    const k = scaleOf(req)
    const out = await apiSpy.track('http.batch.import', () => work(10000 * k, { imported: 5000 }), { metadata: { host: 'import.example.com' } })
    res.json({ scenario: 'very-long', out })
  } catch (err) { next(err) }
})

// 11) Full stack: browser -> api -> database (several) -> llm (several) -> back to the browser.
//     The SDK runs on the server, so the two browser steps are reported by the server as spans
//     named browser.*: what the page sent (parsed form) and what it will render (payload
//     shaping). Real client-side timings would need a browser SDK; this shows the shape.
router.get('/full-stack', async (req, res, next) => {
  try {
    const k = scaleOf(req)
    const form = await apiSpy.track('browser.form.submit', () => work(150 * k, { q: 'refund order 42' }))
    const [user, orders, prefs] = await Promise.all([
      apiSpy.track('db.users.findById', () => work(300 * k, { id: 42 }), { metadata: { table: 'users' } }),
      apiSpy.track('db.orders.recent', () => work(700 * k, [1, 2, 3]), { metadata: { table: 'orders' } }),
      apiSpy.track('db.preferences.get', () => work(250 * k, { tone: 'kind' }), { metadata: { table: 'preferences' } })
    ])
    const intent = await apiSpy.trackLLM('llm.anthropic.claude-haiku', () => work(900 * k, form.q), { provider: 'anthropic', model: 'claude-haiku', metadata: { task: 'classify' } })
    const [policy, history] = await Promise.all([
      apiSpy.track('db.policies.search', () => work(500 * k, intent), { metadata: { table: 'policies' } }),
      apiSpy.track('db.tickets.history', () => work(600 * k, user), { metadata: { table: 'tickets' } })
    ])
    const [draft, tone] = await Promise.all([
      apiSpy.trackLLM('llm.anthropic.claude-sonnet', () => work(2200 * k, { orders, policy, history }), { provider: 'anthropic', model: 'claude-sonnet', metadata: { task: 'draft' } }),
      apiSpy.trackLLM('llm.openai.gpt-4o', () => work(1500 * k, prefs), { provider: 'openai', model: 'gpt-4o', metadata: { task: 'tone-check' } })
    ])
    const view = await apiSpy.track('browser.render.prepare', () => work(120 * k, { draft, tone }))
    res.json({ scenario: 'full-stack', view })
  } catch (err) { next(err) }
})

export default router
