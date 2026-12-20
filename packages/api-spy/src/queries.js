// queries.js — single source of truth for query lifecycle.
//
// Both `track(name, fn)` and the bracket API `start(name) / end(id)`
// build their Query records through these helpers so the parent
// resolution, finalize, and onQuery-notify logic never diverges.
//
// Contract: data-model.md §Core Types (Query), §Lifecycle
//
// Design:
// - `newQuery(ctx, name, opts)` mints the Query, decides its parent
//   from the active open-queries stack, and registers it on the
//   request context.
// - `finalizeQuery(query, status, err, startTimeMs)` sets endTime /
//   duration / error and notifies the onQuery hook. Safe to call
//   outside a request context (ctx may be null).
// - Parent rule. `track()` / `trackLLM()` run their callback inside an
//   AsyncLocalStorage scope (`runInQuery`), so each async chain knows
//   its own enclosing query and parallel siblings do not nest under
//   each other. The bracket API (`start()` / `end()`) has no callback,
//   so it uses the open-queries stack. Parent = the newest open bracket
//   query inside the current scope, else the scope's query, else null.
// - `popOpen(ctx, queryId)` is the matching stack pop for newQuery.
//   It is a no-op if ctx is null or the id is not on the top of the
//   stack — bracket-API end(id) may legitimately pop an inner id when
//   the outer call has not yet finished.
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { getOnQuery, getOnQueryStart } from './onQuery.js'

/** @type {AsyncLocalStorage<{ ctx: object, id: string }>} */
const queryScope = new AsyncLocalStorage()

/** Per request: ids of queries whose children are found through queryScope. */
const scopedIds = new WeakMap()

function isScoped (ctx, id) {
  const set = scopedIds.get(ctx)
  return !!set && set.has(id)
}

/**
 * Mark a query as scoped: its children find it through queryScope, so
 * the stack lookup in newQuery skips it.
 *
 * @param {import('./context.js').RequestContext|null} ctx
 * @param {string} queryId
 */
export function markScoped (ctx, queryId) {
  if (!ctx) return
  let set = scopedIds.get(ctx)
  if (!set) { set = new Set(); scopedIds.set(ctx, set) }
  set.add(queryId)
}

/**
 * Run `fn` with `queryId` as the enclosing query of everything it
 * starts, across awaits, timers and parallel branches.
 *
 * @template T
 * @param {import('./context.js').RequestContext|null} ctx
 * @param {string} queryId
 * @param {() => T} fn
 * @returns {T}
 */
export function runInQuery (ctx, queryId, fn) {
  if (!ctx) return fn()
  markScoped(ctx, queryId)
  return queryScope.run({ ctx, id: queryId }, fn)
}

/** True when query `id` is `ancestorId` or sits below it. */
function isWithin (ctx, id, ancestorId) {
  const byId = new Map(ctx.queries.map((q) => [q.id, q]))
  for (let cur = id, n = 0; cur && n <= ctx.queries.length; n++) {
    if (cur === ancestorId) return true
    const q = byId.get(cur)
    cur = q ? q.parentQueryId : null
  }
  return false
}

/**
 * @param {import('./context.js').RequestContext} ctx
 * @returns {string|null}
 */
function resolveParent (ctx) {
  const scope = queryScope.getStore()
  const scopeId = scope && scope.ctx === ctx ? scope.id : null
  for (let i = ctx.openQueries.length - 1; i >= 0; i--) {
    const id = ctx.openQueries[i]
    if (isScoped(ctx, id)) continue
    if (scopeId === null || isWithin(ctx, id, scopeId)) return id
    break
  }
  return scopeId
}

/**
 * @typedef {Object} Query
 * @property {string} id
 * @property {string} name
 * @property {string|null} parentQueryId
 * @property {string} startTime
 * @property {string|null} endTime
 * @property {number} durationInMilliseconds
 * @property {('running'|'ok'|'error'|'incomplete')} status  running until finalized; incomplete = never ended
 * @property {{name:string,message:string,stack:string}|null} error
 * @property {Record<string, unknown>|null} metadata
 * @property {object} [llm]   present on LLM calls — see llm.js
 */

/**
 * @param {import('./context.js').RequestContext|null} ctx
 * @param {string} name
 * @param {{ metadata?: Record<string, unknown> }} [opts]
 * @returns {{ query: Query, startTimeMs: number }}
 */
export function newQuery (ctx, name, opts = {}) {
  const queryId = randomUUID()
  const startTimeMs = Date.now()

  // See the parent rule at the top of this file. When ctx is null we
  // record a standalone query with no parent (track()'s orphan behavior).
  const parentQueryId = ctx ? resolveParent(ctx) : null

  /** @type {Query} */
  const query = {
    id: queryId,
    name,
    parentQueryId,
    startTime: new Date(startTimeMs).toISOString(),
    endTime: null,
    durationInMilliseconds: 0,
    status: 'running',
    error: null,
    metadata: opts && opts.metadata ? { ...opts.metadata } : null
  }

  if (ctx) {
    ctx.queries.push(query)
    ctx.openQueries.push(queryId)
  }

  // Tell live subscribers the call is in flight (the overlay draws a running bar).
  const startHook = getOnQueryStart()
  if (startHook) {
    try { startHook(ctx, query) } catch { /* subscriber errors must never break the caller */ }
  }

  return { query, startTimeMs }
}

/**
 * Finalize a running query record and fire the onQuery hook. A query that is
 * already final (e.g. settled `incomplete` when its request ended) is left as is.
 *
 * @param {import('./context.js').RequestContext|null} ctx
 * @param {Query} query
 * @param {('ok'|'error'|'incomplete')} status  the final status
 * @param {Error|null} err
 * @param {number} startTimeMs
 */
export function finalizeQuery (ctx, query, status, err, startTimeMs) {
  if (query.status !== 'running') return
  const endTimeMs = Date.now()
  query.endTime = new Date(endTimeMs).toISOString()
  query.durationInMilliseconds = endTimeMs - startTimeMs
  query.status = status
  query.error = err ? toErrorRecord(err) : null
  notify(ctx, query)
}

/** @returns {{name:string,message:string,stack:string}} */
export function toErrorRecord (err) {
  return {
    name: err.name || 'Error',
    message: String(err.message ?? err),
    stack: typeof err.stack === 'string' ? err.stack : ''
  }
}

function notify (ctx, query) {
  const hook = getOnQuery()
  if (!hook) return
  try {
    hook(ctx, query)
  } catch {
    // Subscriber errors must never break the caller's flow.
  }
}

/**
 * Pop a query id off the open-queries stack. Used by track() (always
 * the top) and by the bracket API (may be an inner id if end(id) is
 * called out of order). Safe no-op if ctx is null or the id is not on
 * the stack — callers may have already popped it via a different path.
 *
 * @param {import('./context.js').RequestContext|null} ctx
 * @param {string} queryId
 */
export function popOpen (ctx, queryId) {
  if (!ctx) return
  const idx = ctx.openQueries.lastIndexOf(queryId)
  if (idx >= 0) ctx.openQueries.splice(idx, 1)
}