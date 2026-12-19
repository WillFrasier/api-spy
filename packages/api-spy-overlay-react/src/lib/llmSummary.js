// llmSummary.js — pure helpers for showing LLM calls in the overlay.
// Spec: specs/004-llm-calls/spec.md (US3)
//
// Reads the typed `query.llm` block, and falls back to the older
// metadata convention (metadata.tokensIn / tokensOut / costUsd) so
// existing instrumentation still shows up.

/** Format a USD number compactly: $0, $1.2e-5, $0.0123, $1.234, $1,234, $1.2k */
export function formatUsd (n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return ''
  if (n === 0) return '$0'
  if (n < 0.0001) return `$${n.toExponential(1)}`
  if (n < 1) return `$${n.toFixed(4)}`
  if (n < 100) return `$${n.toFixed(3)}`
  if (n < 100_000) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
  return `$${(n / 1000).toFixed(1)}k`
}

/** Format a token count: 950, 1.2k, 3.4M */
export function formatTokens (n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '–'
  if (n < 1000) return String(n)
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`
  return `${(n / 1_000_000).toFixed(1)}M`
}

/**
 * Normalized LLM view of a query, or null when it is not an LLM call.
 * @param {any} query
 * @returns {null | { provider: string|null, model: string|null, input: number|null, output: number|null,
 *   cacheRead: number|null, cacheWrite: number|null, costUsd: number|null }}
 */
export function llmView (query) {
  if (!query) return null
  if (query.llm && typeof query.llm === 'object') {
    const t = query.llm.tokens || {}
    return {
      provider: query.llm.provider ?? null,
      model: query.llm.model ?? null,
      input: t.input ?? null,
      output: t.output ?? null,
      cacheRead: t.cacheRead ?? null,
      cacheWrite: t.cacheWrite ?? null,
      costUsd: query.llm.costUsd ?? null
    }
  }
  const md = query.metadata
  if (md && (typeof md.costUsd === 'number' || typeof md.tokensIn === 'number')) {
    return {
      provider: typeof md.provider === 'string' ? md.provider : null,
      model: typeof md.model === 'string' ? md.model : null,
      input: typeof md.tokensIn === 'number' ? md.tokensIn : null,
      output: typeof md.tokensOut === 'number' ? md.tokensOut : null,
      cacheRead: null,
      cacheWrite: null,
      costUsd: typeof md.costUsd === 'number' ? md.costUsd : null
    }
  }
  return null
}

/**
 * One-line summary for a Gantt bar: "claude-haiku · 1.2k→340 tok (900 cached) · $0.0012".
 * Falls back to the first two metadata key=value pairs for non-LLM calls.
 * @param {any} query
 * @returns {string | null}
 */
export function barSummary (query) {
  const v = llmView(query)
  if (v) {
    const parts = []
    if (query.llm && v.model) parts.push(v.model)
    if (v.input !== null || v.output !== null) {
      // Cache reads only: cache writes cost more than normal input.
      const cached = v.cacheRead || 0
      parts.push(`${formatTokens(v.input)}→${formatTokens(v.output)} tok${cached ? ` (${formatTokens(cached)} cached)` : ''}`)
    }
    if (v.costUsd !== null) parts.push(formatUsd(v.costUsd))
    return parts.length ? parts.join(' · ') : null
  }
  const md = query && query.metadata
  if (!md) return null
  const entries = Object.entries(md).filter(([, val]) => val === 0 || val)
  if (entries.length === 0) return null
  return entries.slice(0, 2).map(([k, val]) => `${k}=${typeof val === 'number' ? val : String(val)}`).join(' · ')
}

/**
 * Token and cost totals across a request's LLM calls.
 * @param {any[]} queries
 * `cached` counts cache reads only.
 * @returns {{ calls: number, input: number, output: number, cached: number, costUsd: number | null }}
 */
export function llmTotals (queries) {
  const totals = { calls: 0, input: 0, output: 0, cached: 0, costUsd: null }
  for (const q of queries || []) {
    const v = llmView(q)
    if (!v) continue
    totals.calls++
    totals.input += v.input || 0
    totals.output += v.output || 0
    totals.cached += v.cacheRead || 0
    if (v.costUsd !== null) totals.costUsd = (totals.costUsd || 0) + v.costUsd
  }
  return totals
}
