// useApiSpyStream.js — Server-Sent Events transport: one long-lived HTTP response that
// carries the same live messages as the WebSocket, with no upgrade needed. Works with
// hosts that cannot hold a WebSocket (Next.js route handlers).
//
// The server sends a `snapshot` of finished requests on every (re)connection, then live
// messages and a `heartbeat`. Connection recovery (reconnect, silence watchdog, retry after a
// refusal) lives in lib/streamConnection.js; `unavailable` tells the overlay to poll meanwhile.
import { useEffect, useReducer, useState } from 'react'
import { sortNewestFirst } from '../lib/requestTime.js'
import { reducer, initialState, MESSAGE_TYPES } from '../lib/requestsReducer.js'
import { openStream } from '../lib/streamConnection.js'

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
    return openStream({
      url,
      onMessage: (msg) => { if (MESSAGE_TYPES.has(msg.type)) dispatch({ type: msg.type, payload: msg }) },
      onOpen: () => dispatch({ type: 'connection', payload: { connected: true } }),
      onLost: () => dispatch({ type: 'connection', payload: { connected: false, at: Date.now() } }),
      onUnavailable: setUnavailable
    })
  }, [url])

  return {
    requests: sortNewestFirst(Array.from(state.requests.values())).slice(0, maxRequests),
    connected: state.connected,
    unavailable
  }
}
