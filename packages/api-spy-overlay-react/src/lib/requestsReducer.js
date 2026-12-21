// requestsReducer.js — turns the server's live messages into request state. Shared by the
// WebSocket and Server-Sent Events transports, which carry the same messages.
//
// State: { requests: Map<requestId, request record>, order, connected }.
// `connected` is false from the moment the connection is lost until it is re-established.
import { PENDING } from './status.js'
import { markLost } from './connectionLoss.js'

export const initialState = () => ({ requests: new Map(), order: [], connected: true })

// Server messages that map one-to-one onto reducer actions; `pong` and `heartbeat` only prove liveness.
export const MESSAGE_TYPES = new Set(['snapshot', 'request-start', 'query-start', 'query', 'request-complete'])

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
  if (action.type === 'snapshot') {
    // The store's finished requests, sent when a stream connects. They replace anything
    // held under the same id (such as a request marked lost) and leave the rest alone.
    const requests = new Map(state.requests)
    for (const record of action.payload.requests ?? []) requests.set(record.id, record)
    return { ...state, requests }
  }
  if (action.type === 'connection') {
    const { connected, at } = action.payload
    if (connected) return { ...state, connected: true }
    const requests = new Map()
    for (const [id, r] of state.requests) requests.set(id, markLost(r, at))
    return { ...state, requests, connected: false }
  }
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
    return { ...state, requests, order }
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
