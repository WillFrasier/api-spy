// status.js — the one status vocabulary, for requests and for the calls inside them.
// Every value needs a `data-status` rule in styles.css (tests/unit/styles.test.js enforces it).

export const PENDING = 'pending' // a request that has started and not finished
export const RUNNING = 'running' // a call in flight
export const STATUSES = [PENDING, RUNNING, 'ok', 'error', 'incomplete']

/** @typedef {'pending'|'running'|'ok'|'error'|'incomplete'} Status */
