// streamConnection.js — the Server-Sent Events connection and its recovery rules. Framework-free:
// hooks/useApiSpyStream.js wires it to React state.
//
// - The browser reconnects by itself after a dropped connection. Meanwhile the work in flight is
//   reported lost (`onLost`).
// - A half-open connection raises no error, so silence for too long restarts the stream.
// - If the server refuses the stream (5xx during a deploy, 401, 403, 404, wrong content type) the
//   browser gives up: `onUnavailable(true)` lets the caller fall back to polling, and the stream is
//   tried again every RETRY_AFTER_MS until it opens (`onUnavailable(false)`).
import { isStale, STALE_CHECK_MS, RETRY_AFTER_MS } from './streamHealth.js'

// EventSource.readyState once the browser has given up (the spec's CLOSED).
const CLOSED = 2

/**
 * @param {{
 *   url: string,
 *   onMessage: (message: object) => void,
 *   onOpen: () => void,
 *   onLost: () => void,
 *   onUnavailable: (unavailable: boolean) => void,
 *   EventSourceImpl?: typeof EventSource
 * }} opts
 * @returns {() => void} close — stops the stream, the watchdog and any pending retry
 */
export function openStream ({ url, onMessage, onOpen, onLost, onUnavailable, EventSourceImpl = EventSource }) {
  let source = null
  let retry = null
  let lastHeardAt = Date.now()

  function connect () {
    clearTimeout(retry)
    const current = new EventSourceImpl(url)
    source = current
    lastHeardAt = Date.now()
    current.onopen = () => {
      lastHeardAt = Date.now()
      onUnavailable(false)
      onOpen()
    }
    current.onmessage = (event) => {
      lastHeardAt = Date.now()
      let message
      try { message = JSON.parse(event.data) } catch { return }
      onMessage(message)
    }
    current.onerror = () => {
      onLost()
      if (current.readyState === CLOSED) {
        onUnavailable(true)
        retry = setTimeout(connect, RETRY_AFTER_MS)
      }
    }
  }

  connect()
  const watchdog = setInterval(() => {
    if (source.readyState === CLOSED) return // refused: the retry timer owns it
    if (!isStale(Date.now(), lastHeardAt)) return
    source.close()
    onLost()
    connect()
  }, STALE_CHECK_MS)

  return () => {
    clearInterval(watchdog)
    clearTimeout(retry)
    source.close()
  }
}
