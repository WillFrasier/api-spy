// T019+T020 — track() implementation.
// Covers: US1 (instrument a slow op), FR-003 (record name, start/end, duration, status, error, parentQueryId)
// Contract: data-model.md §Core Types (Query), §Lifecycle, §Serialization Rules
//
// Design notes:
// - We always create a query entry BEFORE running fn() (so an error in fn
//   still leaves a record).
// - fn runs inside this query's async scope (runInQuery), so queries it
//   starts get this one as parent, and parallel track() calls stay
//   siblings. See the parent rule in queries.js.
// - When track() is called outside a run() context, we still record a
//   standalone query (no parent, no request id) — the call does not throw.
//   This matches the FR-001 public surface: track() is usable standalone.
// - Shared with the bracket API (`start()` / `end()`) through queries.js.
import { _activeContext } from './context.js'
import { newQuery, finalizeQuery, popOpen, runInQuery } from './queries.js'

/**
 * @template T
 * @param {string} name
 * @param {() => T | Promise<T>} fn
 * @param {{ metadata?: Record<string, unknown> }} [opts]
 * @returns {Promise<T>}
 */
export async function track (name, fn, opts = {}) {
  const ctx = _activeContext()
  const { query, startTimeMs } = newQuery(ctx, name, opts)

  try {
    const result = await runInQuery(ctx, query.id, fn)
    finalizeQuery(ctx, query, 'ok', null, startTimeMs)
    return result
  } catch (err) {
    finalizeQuery(ctx, query, 'error', err, startTimeMs)
    throw err
  } finally {
    popOpen(ctx, query.id)
  }
}
