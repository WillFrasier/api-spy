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

const HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  // no-transform: keep proxies from compressing (and so buffering) the stream.
  'Cache-Control': 'no-cache, no-transform',
  // nginx and similar proxies buffer responses unless told not to.
  'X-Accel-Buffering': 'no'
}

/**
 * Start one viewer: send the snapshot, then every live event and a heartbeat, through `write`.
 * `write` takes a finished SSE chunk and may throw once the connection is gone.
 * @param {(chunk: string) => void} write
 * @param {{ getStore: () => import('./store.js').Store, heartbeatMs: number }} opts
 * @returns {() => void} detach — stops the viewer; safe to call more than once
 */
function attach (write, { getStore, heartbeatMs }) {
  let unsubscribe = () => {}
  let beat = null
  const detach = () => {
    unsubscribe()
    clearInterval(beat)
  }
  const send = (message) => {
    try { write(`data: ${message}\n\n`) } catch { detach() }
  }

  send(JSON.stringify({ type: 'snapshot', requests: getStore().list?.() ?? [] }))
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
        detach = attach((chunk) => controller.enqueue(encoder.encode(chunk)), config)
        request.signal?.addEventListener('abort', detach, { once: true })
      },
      cancel () { detach() }
    })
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
    const detach = attach((chunk) => res.write(chunk), config)
    req.on('close', detach)
  }
}
