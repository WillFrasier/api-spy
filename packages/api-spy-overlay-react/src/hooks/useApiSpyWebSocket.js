// useApiSpyWebSocket.js — opens a WebSocket to the api-spy control
// endpoint and dispatches incoming messages into a reducer.
//
// Spec: specs/003-overlay/spec.md §FR-009..FR-010, US5.
//
// State model:
//   - requests: Map<requestId, { id, status, queries[], startTime } (the SDK's request record shape)>
//   - selectedId: requestId | null
// Incoming WS messages dispatch updates; UI re-renders on state change.
import { useEffect, useReducer, useRef } from 'react'
import { sortNewestFirst } from '../lib/requestTime.js'
import { PENDING } from '../lib/status.js'

const DEFAULT_PATH = '/api/v1/apiSpyControl'

/**
 * @param {{ path?: string, maxRequests?: number, disabled?: boolean }} [opts]
 *   `disabled` skips the WebSocket (used when the overlay polls instead).
 */
export function useApiSpyWebSocket (opts = {}) {
  const path = opts.path || DEFAULT_PATH
  const maxRequests = opts.maxRequests || 50
  const disabled = !!opts.disabled
  const [state, dispatch] = useReducer(reducer, { requests: new Map(), order: [] })
  const wsRef = useRef(null)
  const reconnectAttemptsRef = useRef(0)

  useEffect(() => {
    if (disabled) return undefined
    let cancelled = false

    function connect () {
      if (cancelled) return
      const url = `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}${path}`
      const ws = new WebSocket(url)
      wsRef.current = ws

      ws.onopen = () => {
        reconnectAttemptsRef.current = 0
      }
      ws.onmessage = (event) => {
        let msg
        try { msg = JSON.parse(event.data) } catch { return }
        if (msg.type === 'request-start') dispatch({ type: 'request-start', payload: msg })
        else if (msg.type === 'query-start') dispatch({ type: 'query-start', payload: msg })
        else if (msg.type === 'query') dispatch({ type: 'query', payload: msg })
        else if (msg.type === 'request-complete') dispatch({ type: 'request-complete', payload: msg })
        else if (msg.type === 'pong') { /* keepalive */ }
      }
      ws.onerror = () => { /* close will follow */ }
      ws.onclose = () => {
        if (cancelled) return
        // Exponential backoff: 500ms, 1s, 2s, ... capped at 30s
        const delay = Math.min(30000, 500 * Math.pow(2, reconnectAttemptsRef.current))
        reconnectAttemptsRef.current++
        setTimeout(connect, delay)
      }
    }

    connect()
    return () => {
      cancelled = true
      if (wsRef.current) {
        wsRef.current.onclose = null
        wsRef.current.close()
      }
    }
  }, [path, disabled])

  return {
    requests: sortNewestFirst(Array.from(state.requests.values())).slice(0, maxRequests),
    dispatch
  }
}

function upsertRequest (requests, requestId, startTime) {
  return requests.get(requestId) || { id: requestId, status: PENDING, queries: [], startTime: startTime ?? new Date().toISOString() }
}

// A query-start and its later finished `query` carry the same query id: the finished
// one replaces the running one in place; an unseen id is appended.
function withQuery (queries, query) {
  const i = queries.findIndex(q => q.id === query.id)
  if (i === -1) return [...queries, query]
  const next = queries.slice()
  next[i] = query
  return next
}

export function reducer (state, action) {
  if (action.type === 'request-start') {
    const { requestId, startTime } = action.payload
    if (!requestId || state.requests.has(requestId)) return state
    const requests = new Map(state.requests)
    requests.set(requestId, upsertRequest(requests, requestId, startTime))
    return { ...state, requests }
  }
  if (action.type === 'query-start') {
    const { requestId, requestStartTime, query } = action.payload
    if (!requestId || !query) return state
    const requests = new Map(state.requests)
    const existing = upsertRequest(requests, requestId, requestStartTime)
    requests.set(requestId, { ...existing, queries: withQuery(existing.queries, query) })
    return { ...state, requests }
  }
  if (action.type === 'query') {
    const { requestId, query } = action.payload
    if (!requestId) return state
    const requests = new Map(state.requests)
    const existing = upsertRequest(requests, requestId)
    requests.set(requestId, { ...existing, queries: withQuery(existing.queries, query) })
    const order = state.order.includes(requestId) ? state.order : [...state.order, requestId]
    return { requests, order }
  }
  if (action.type === 'request-complete') {
    const { requestId, status, durationInMilliseconds } = action.payload
    const requests = new Map(state.requests)
    const existing = requests.get(requestId)
    if (!existing) return state
    requests.set(requestId, { ...existing, status, durationInMilliseconds })
    return { ...state, requests }
  }
  return state
}
