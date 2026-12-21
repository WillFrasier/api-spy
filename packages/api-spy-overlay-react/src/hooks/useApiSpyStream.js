// useApiSpyStream.js — Server-Sent Events transport: one long-lived HTTP response that
// carries the same live messages as the WebSocket, with no upgrade needed. Works with
// hosts that cannot hold a WebSocket (Next.js route handlers).
//
// The server sends a `snapshot` of finished requests on every (re)connection, then live
// messages and a `heartbeat`. The browser reconnects by itself after a dropped connection;
// this hook marks in-flight work `lost` meanwhile (lib/connectionLoss.js) and restarts the
// stream when it has been silent too long (a half-open connection raises no error). If the
// server refuses the stream (a 5xx during a deploy, 401, 403, 404, wrong content type) the
// browser gives up: `unavailable` turns true so the overlay can fall back to polling, and the
// stream is tried again every RETRY_AFTER_MS until it opens.
import { useEffect, useReducer, useState } from 'react'
import { sortNewestFirst } from '../lib/requestTime.js'
import { reducer, initialState, MESSAGE_TYPES } from '../lib/requestsReducer.js'
import { isStale, STALE_CHECK_MS, RETRY_AFTER_MS } from '../lib/streamHealth.js'

/**
 * @param {{ url?: string, maxRequests?: number }} [opts]
 *   Without `url` the hook does nothing and returns an empty list.
 */
export function useApiSpyStream (opts = {}) {
  const { url } = opts
  const maxRequests = opts.maxRequests || 50
  const [state, dispatch] = useReducer(reducer, undefined, initialState)
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    if (!url) return undefined
    setUnavailable(false)
    let source = null
    let retry = null
    let lastHeardAt = Date.now()
    const lost = () => dispatch({ type: 'connection', payload: { connected: false, at: Date.now() } })

    function connect () {
      clearTimeout(retry)
      const current = new EventSource(url)
      source = current
      lastHeardAt = Date.now()
      current.onopen = () => {
        lastHeardAt = Date.now()
        setUnavailable(false)
        dispatch({ type: 'connection', payload: { connected: true } })
      }
      current.onmessage = (event) => {
        lastHeardAt = Date.now()
        let msg
        try { msg = JSON.parse(event.data) } catch { return }
        if (MESSAGE_TYPES.has(msg.type)) dispatch({ type: msg.type, payload: msg })
      }
      current.onerror = () => {
        lost()
        if (current.readyState === EventSource.CLOSED) {
          setUnavailable(true)
          retry = setTimeout(connect, RETRY_AFTER_MS)
        }
      }
    }

    connect()
    const watchdog = setInterval(() => {
      if (source.readyState === EventSource.CLOSED) return // refused; the retry timer owns it
      if (!isStale(Date.now(), lastHeardAt)) return
      source.close()
      lost()
      connect()
    }, STALE_CHECK_MS)

    return () => {
      clearInterval(watchdog)
      clearTimeout(retry)
      source.close()
    }
  }, [url])

  return {
    requests: sortNewestFirst(Array.from(state.requests.values())).slice(0, maxRequests),
    connected: state.connected,
    unavailable
  }
}
