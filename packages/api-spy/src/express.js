// T027 — Express middleware (full implementation).
// Covers: US3 (FR-006) — open a request context, tag the response, save on finish.
// Contract: data-model.md §Lifecycle, Spec §FR-006
//
// Design:
//   1. Generate a UUID; set X-ApiSpy-RequestId on the response immediately
//      so even error paths carry it.
//   2. Open an apiSpy.run() context wrapping the rest of the request,
//      threading the same id in via run(fn, { id }).
//   3. Hand `next` straight through to Express; wait for the response to
//      finish OR close (client abort also produces a record).
//   4. Capture handler errors via a one-shot error listener on res.
//      Express propagates them to the user's error-handling chain; we
//      just record the fact on the request context.
//   5. On settle, finalizeRequest() sets the Request record's status,
//      duration and error, saves it and notifies live subscribers.

import { randomUUID } from 'node:crypto'
import { run, _activeContext } from './context.js'
import { finalizeRequest } from './request.js'

const HEADER_NAME = 'X-ApiSpy-RequestId'

/**
 * Express middleware factory.
 * @returns {Function} an Express request handler
 */
export function express () {
  return function apiSpyExpressMiddleware (req, res, next) {
    const id = randomUUID()
    res.setHeader(HEADER_NAME, id)

    // Capture handler errors via the response error event.
    // Express's own error pipeline still runs; we only observe the error
    // so the recorded Request is marked status='error'.
    let handlerError = null
    res.once('error', (err) => { handlerError = err })

    run(async () => {
      // Wait for the response to end. Either 'finish' (normal completion)
      // or 'close' (client aborted before all data flushed).
      await new Promise((resolve) => {
        let settled = false
        const settle = () => { if (!settled) { settled = true; resolve(undefined) } }
        res.once('finish', settle)
        res.once('close', settle)
        // Hand off to the rest of the middleware chain. Express handles
        // errors internally; we just observe them via the 'error' listener.
        next()
      })

      const ctx = _activeContext()
      if (!ctx) return
      finalizeRequest(ctx, { err: handlerError, statusCode: res.statusCode })
    }, { id }).catch(() => { /* defensive — should not happen */ })
  }
}
