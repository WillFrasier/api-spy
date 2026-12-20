// request.js — the one place a request record is finished.
//
// Express (`finalizeRequest` from the middleware) and the bracket API
// (`endRequest`) both end a request here, so the status rule, the settling of
// unfinished calls, the saved record and the `request-complete` message are
// the same for both.
import { _store } from './index.js'
import { finalizeQuery, toErrorRecord } from './queries.js'
import { emitRequestComplete } from './wsHandler.js'
import { log } from './log.js'

/**
 * Finish a request: settle calls that never ended, set the request's status,
 * save it and tell live subscribers.
 *
 * Status: 'error' when the request failed (`err`), a call failed, or the HTTP
 * status is >= 400; else 'incomplete' when a call never ended; else 'ok'.
 *
 * @param {import('./context.js').RequestContext} ctx
 * @param {{ err?: Error|null, statusCode?: number }} [outcome]
 */
export function finalizeRequest (ctx, { err = null, statusCode } = {}) {
  const endTimeMs = Date.now()
  ctx.endTime = new Date(endTimeMs).toISOString()
  ctx.durationInMilliseconds = endTimeMs - ctx.startTimeMs

  for (const q of ctx.queries) {
    if (q.status === 'running') finalizeQuery(ctx, q, 'incomplete', null, Date.parse(q.startTime))
  }
  ctx.openQueries.length = 0

  const failed = err || ctx.queries.some((q) => q.status === 'error') || statusCode >= 400
  const unfinished = ctx.queries.some((q) => q.status === 'incomplete')
  ctx.status = failed ? 'error' : unfinished ? 'incomplete' : 'ok'
  ctx.error = err ? toErrorRecord(err) : null

  try {
    _store().save({
      id: ctx.id,
      startTime: ctx.startTime,
      endTime: ctx.endTime,
      durationInMilliseconds: ctx.durationInMilliseconds,
      status: ctx.status,
      error: ctx.error,
      queries: ctx.queries
    })
  } catch (saveErr) {
    log('warn', `failed to save request record id=${ctx.id}: ${saveErr.message}`)
  }
  try { emitRequestComplete(ctx.id, ctx.status, ctx.durationInMilliseconds) } catch { /* WS errors must not crash the request */ }
}
