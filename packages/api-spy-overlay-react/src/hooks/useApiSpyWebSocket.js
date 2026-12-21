// useApiSpyWebSocket.js — opens a WebSocket to the api-spy control
// endpoint and dispatches incoming messages into a reducer.
//
// Spec: specs/003-overlay/spec.md §FR-009..FR-010, US5.
//
// Incoming messages are applied by lib/requestsReducer.js.
//
// Liveness: the server answers `ping` with `pong`. The overlay pings every PING_INTERVAL_MS and
// treats STALE_AFTER_MS of silence as a dead connection (a half-open socket never fires `close`).
// When the connection goes down, in-flight work is marked `lost` (lib/connectionLoss.js).
import { useEffect, useReducer } from 'react'
import { sortNewestFirst } from '../lib/requestTime.js'
import { reducer, initialState, MESSAGE_TYPES } from '../lib/requestsReducer.js'

const DEFAULT_PATH = '/api/v1/apiSpyControl'
const PING_INTERVAL_MS = 10000
const STALE_AFTER_MS = 25000
const MAX_RECONNECT_DELAY_MS = 30000

/**
 * @param {{ path?: string, maxRequests?: number, disabled?: boolean }} [opts]
 *   `disabled` skips the WebSocket (used when the overlay polls instead).
 */
export function useApiSpyWebSocket (opts = {}) {
  const path = opts.path || DEFAULT_PATH
  const maxRequests = opts.maxRequests || 50
  const disabled = !!opts.disabled
  const [state, dispatch] = useReducer(reducer, undefined, initialState)

  useEffect(() => {
    if (disabled) return undefined
    let ws = null
    let beat = null
    let retry = null
    let attempts = 0

    function connect () {
      const url = `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}${path}`
      const socket = new WebSocket(url)
      ws = socket
      let lastHeardAt = Date.now()

      // Drop this socket and schedule a reconnect. Safe to call more than once.
      function down () {
        if (ws !== socket) return
        ws = null
        clearInterval(beat)
        socket.onopen = socket.onmessage = socket.onclose = null
        socket.close()
        dispatch({ type: 'connection', payload: { connected: false, at: Date.now() } })
        // Exponential backoff: 500ms, 1s, 2s, ... capped
        retry = setTimeout(connect, Math.min(MAX_RECONNECT_DELAY_MS, 500 * 2 ** attempts++))
      }

      socket.onopen = () => {
        attempts = 0
        lastHeardAt = Date.now()
        dispatch({ type: 'connection', payload: { connected: true } })
        beat = setInterval(() => {
          if (Date.now() - lastHeardAt > STALE_AFTER_MS) return down()
          try { socket.send(JSON.stringify({ type: 'ping', t: Date.now() })) } catch { /* down() follows */ }
        }, PING_INTERVAL_MS)
      }
      socket.onmessage = (event) => {
        lastHeardAt = Date.now()
        let msg
        try { msg = JSON.parse(event.data) } catch { return }
        if (MESSAGE_TYPES.has(msg.type)) dispatch({ type: msg.type, payload: msg })
      }
      socket.onerror = () => { /* close follows */ }
      socket.onclose = down
    }

    connect()
    return () => {
      clearTimeout(retry)
      clearInterval(beat)
      if (ws) { ws.onclose = null; ws.close() }
    }
  }, [path, disabled])

  return {
    requests: sortNewestFirst(Array.from(state.requests.values())).slice(0, maxRequests),
    connected: state.connected,
    dispatch
  }
}
