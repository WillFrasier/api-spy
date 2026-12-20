// status.js — the one status vocabulary, for requests and for the calls inside them.
// Every value needs a `data-status` rule in styles.css (tests/unit/styles.test.js enforces it).

export const PENDING = 'pending' // a request that has started and not finished
export const RUNNING = 'running' // a call in flight
export const LOST = 'lost' // outcome unknown: the connection dropped before it finished
export const STATUSES = [PENDING, RUNNING, 'ok', 'error', 'incomplete', LOST]

/** A call still running after this long is drawn as stalled. It is never failed: slow LLM calls are legitimate. */
export const STALLED_AFTER_MS = 60000

/** @typedef {'pending'|'running'|'ok'|'error'|'incomplete'|'lost'} Status */
