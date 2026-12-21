// streamHandler.js — Server-Sent Events transport: one long-lived HTTP response that
// carries the same live events as the WebSocket, plus a snapshot of finished requests.
//
// Needs no extra dependency and no server upgrade hook, so it works where a WebSocket
// cannot: Next.js route handlers, any framework that returns a standard Response.
//
// Messages (JSON in each SSE `data:` line):
//   snapshot   { requests }            sent first on every connection: the store's finished requests
//   request-start | query-start | query | request-complete    as on the WebSocket
//   heartbeat                          every `heartbeatMs`, so viewers can tell a silent
//                                      connection from a dead one
//
// Usage:
//   Fetch-style (Next.js, Hono, Deno, Bun):
//     export const GET = apiSpy.streamHandler()                 // (Request) => Response
//   Node http / Express:
//     app.get('/api/v1/apiSpyStream', apiSpy.nodeStreamHandler())   // (req, res) => void
//
// The handlers do no authentication. Wrap them in your own check, as you would any route.

import { installBroadcastHooks, subscribe } from './broadcast.js'

const DEFAULT_HEARTBEAT_MS = 10000
// A viewer that has this many unsent bytes queued is not keeping up and is dropped. Brief
// backpressure (a large snapshot filling the socket buffer) is normal and is not a reason to drop.
const MAX_BACKLOG_BYTES = 4 * 1024 * 1024

const HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  // no-transform: keep proxies from compressing (and so buffering) the stream.
  'Cache-Control': 'no-cache, no-transform',
  // nginx and similar proxies buffer responses unless told not to.
  'X-Accel-Buffering': 'no'
}

/**
 * Start one viewer: send the snapshot, then every live event and a heartbeat, through `write`.
 * `write` takes a finished SSE chunk and throws once the connection is gone or its backlog is over MAX_BACKLOG_BYTES.
 * `end` closes the connection; the viewer detaches itself (and ends) when `write` throws.
 * The browser reconnects by itself and gets a fresh snapshot, so dropping a slow viewer loses nothing.
 * @param {(chunk: string) => void} write
 * @param {() => void} end
 * @param {{ getStore: () => import('./store.js').Store, heartbeatMs: number }} opts
 * @returns {() => void} detach — stops the viewer; safe to call more than once
 */
function attach (write, end, { getStore, heartbeatMs }) {
  let closed = false
  let unsubscribe = () => {}
  let beat = null
  const detach = () => {
    if (closed) return
    closed = true
    unsubscribe()
    clearInterval(beat)
    try { end() } catch { /* already closed */ }
  }
  const send = (message) => {
    try { write(`data: ${message}\n\n`) } catch { detach() }
  }

  send(JSON.stringify({ type: 'snapshot', requests: getStore().list?.() ?? [] }))
  if (closed) return detach // the viewer was gone before the first byte
  unsubscribe = subscribe(send)
  beat = setInterval(() => send('{"type":"heartbeat"}'), heartbeatMs)
  beat.unref?.()
  return detach
}

function settings (opts) {
  installBroadcastHooks()
  return { getStore: opts.getStore, heartbeatMs: opts.heartbeatMs ?? DEFAULT_HEARTBEAT_MS }
}

/**
 * @param {{ getStore: () => import('./store.js').Store, heartbeatMs?: number }} opts
 * @returns {(request: Request) => Response}
 */
export function createStreamHandler (opts) {
  const config = settings(opts)
  const encoder = new TextEncoder()
  return function handleStream (request) {
    let detach = () => {}
    const body = new ReadableStream({
      start (controller) {
        const write = (chunk) => {
          controller.enqueue(encoder.encode(chunk))
          if (controller.desiredSize <= 0) throw new Error('viewer cannot keep up') // queued bytes over the cap
        }
        detach = attach(write, () => controller.close(), config)
        request.signal?.addEventListener('abort', detach, { once: true })
      },
      cancel () { detach() }
    }, new ByteLengthQueuingStrategy({ highWaterMark: MAX_BACKLOG_BYTES }))
    return new Response(body, { headers: HEADERS })
  }
}

/**
 * @param {{ getStore: () => import('./store.js').Store, heartbeatMs?: number }} opts
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void}
 */
export function createNodeStreamHandler (opts) {
  const config = settings(opts)
  return function handleNodeStream (req, res) {
    res.writeHead(200, { ...HEADERS, Connection: 'keep-alive' })
    res.flushHeaders?.()
    const detach = attach(
      (chunk) => {
        res.write(chunk) // false only means the buffer is above its soft limit; it still drains
        if (res.writableLength > MAX_BACKLOG_BYTES) throw new Error('viewer cannot keep up')
      },
      () => res.end(),
      config
    )
    req.on('close', detach)
    res.on('error', detach)
  }
}
