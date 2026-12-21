// streamHealth.js — timing rules for the Server-Sent Events connection. Framework-free.

/** Silence longer than this (the server sends a heartbeat every 10 s) means a dead connection. */
export const STALE_AFTER_MS = 25000
/** How often to check for silence. */
export const STALE_CHECK_MS = 5000
/** After the server refuses the stream, try it again this often (polling covers the gap). */
export const RETRY_AFTER_MS = 30000

/** @param {number} now @param {number} lastHeardAt */
export function isStale (now, lastHeardAt) {
  return now - lastHeardAt > STALE_AFTER_MS
}
