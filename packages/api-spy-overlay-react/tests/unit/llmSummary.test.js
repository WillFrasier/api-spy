// llmSummary.test.js — pure helpers behind the LLM bar summary, the
// request totals and the detail view. Spec: specs/004-llm-calls (US3).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatUsd, formatTokens, llmView, barSummary, llmTotals } from '../../src/lib/llmSummary.js'

const llmQuery = (over = {}) => ({
  id: 'q', name: 'llm.anthropic.claude-haiku', status: 'ok', metadata: null,
  llm: {
    provider: 'anthropic', model: 'claude-haiku', stream: false,
    tokens: { input: 1200, output: 340, cacheRead: 900, cacheWrite: null },
    costUsd: 0.0012, costSource: 'pricing', ...over
  }
})

test('formatTokens / formatUsd', () => {
  assert.equal(formatTokens(950), '950')
  assert.equal(formatTokens(1200), '1.2k')
  assert.equal(formatTokens(3_400_000), '3.4M')
  assert.equal(formatTokens(null), '–')
  assert.equal(formatUsd(0), '$0')
  assert.equal(formatUsd(0.0012), '$0.0012')
  assert.equal(formatUsd(null), '')
})

test('barSummary: typed LLM query shows model, tokens with cached, cost', () => {
  assert.equal(barSummary(llmQuery()), 'claude-haiku · 1.2k→340 tok (900 cached) · $0.0012')
})

test('barSummary: LLM query with no usage and no cost shows just the model', () => {
  assert.equal(barSummary(llmQuery({ tokens: { input: null, output: null, cacheRead: null, cacheWrite: null }, costUsd: null })), 'claude-haiku')
})

test('barSummary: legacy metadata convention still summarized', () => {
  const q = { metadata: { provider: 'openai', model: 'gpt-4o', tokensIn: 10, tokensOut: 5, costUsd: 0.001 } }
  assert.equal(barSummary(q), '10→5 tok · $0.0010')
})

test('barSummary: non-LLM metadata falls back to key=value', () => {
  assert.equal(barSummary({ metadata: { table: 'users', id: 42, x: 1 } }), 'table=users · id=42')
  assert.equal(barSummary({ metadata: null }), null)
})

test('llmView: null for non-LLM queries', () => {
  assert.equal(llmView({ metadata: { table: 'users' } }), null)
  assert.equal(llmView(null), null)
})

test('barSummary: cache writes are not shown as cached', () => {
  assert.equal(
    barSummary(llmQuery({ tokens: { input: 100, output: 10, cacheRead: null, cacheWrite: 5000 }, costUsd: null })),
    'claude-haiku · 100→10 tok'
  )
})

test('llmTotals: sums tokens, cache reads and cost across LLM calls only', () => {
  const t = llmTotals([
    llmQuery(),
    llmQuery({ tokens: { input: 100, output: 10, cacheRead: null, cacheWrite: 50 }, costUsd: 0.0008 }),
    { metadata: { table: 'users' } }
  ])
  assert.equal(t.calls, 2)
  assert.equal(t.input, 1300)
  assert.equal(t.output, 350)
  assert.equal(t.cached, 900, 'cache writes are not counted as cached')
  assert.ok(Math.abs(t.costUsd - 0.002) < 1e-12)
})

test('llmTotals: costUsd stays null when no call has a cost', () => {
  assert.equal(llmTotals([llmQuery({ costUsd: null })]).costUsd, null)
  assert.equal(llmTotals([]).calls, 0)
})
