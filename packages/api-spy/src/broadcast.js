// broadcast.js — fan-out of live request events to every connected viewer, whatever the
// transport (WebSocket or Server-Sent Events).
//
// A subscriber is a function that takes one JSON string. The transports add and remove
// themselves; the SDK's lifecycle hooks (onQuery, request start/complete) call broadcast.
//
// Wire messages: request-start, query-start, query, request-complete.

import { setOnQuery, setOnQueryStart } from './onQuery.js'

/** @type {Set<(message: string) => void>} */
const subscribers = new Set()

/**
 * Register a viewer. Returns the function that removes it.
 * @param {(message: string) => void} send
 * @returns {() => void}
 */
export function subscribe (send) {
  subscribers.add(send)
  return () => { subscribers.delete(send) }
}

// Runs inside the host application's request path, so it must never throw into it: a payload
// that cannot be serialised is dropped, and one failing subscriber does not starve the rest.
function broadcast (payload) {
  if (subscribers.size === 0) return
  let message
  try { message = JSON.stringify(payload) } catch { return }
  for (const send of subscribers) {
    try { send(message) } catch { /* that viewer is gone or broken; the others still get the message */ }
  }
}

/**
 * Route finished and started calls to the subscribers. Every transport factory calls this;
 * repeating it is harmless.
 */
export function installBroadcastHooks () {
  setOnQuery((ctx, query) => {
    broadcast({ type: 'query', requestId: ctx?.id ?? null, query })
  })
  // A call has started and not finished yet. Sent as a plain copy: the live query object
  // keeps changing after this point.
  setOnQueryStart((ctx, query) => {
    if (!ctx) return
    broadcast({
      type: 'query-start',
      requestId: ctx.id,
      requestStartTime: ctx.startTime,
      query: { ...query }
    })
  })
}

/**
 * Send a `request-start` message so a request shows as pending before its first call
 * finishes. Called when a request context is created.
 * @param {{ id: string, startTime: string }} ctx
 */
export function emitRequestStart (ctx) {
  broadcast({ type: 'request-start', requestId: ctx.id, startTime: ctx.startTime })
}

/**
 * Send a `request-complete` message to all subscribers. Called by
 * finalizeRequest after saving the request record.
 * @param {string} requestId
 * @param {('ok'|'error'|'incomplete')} status
 * @param {number} durationInMilliseconds
 */
export function emitRequestComplete (requestId, status, durationInMilliseconds) {
  broadcast({ type: 'request-complete', requestId, status, durationInMilliseconds })
}

/** Test-only: clear all subscribers. */
export function _resetSubscribersForTests () {
  subscribers.clear()
}
