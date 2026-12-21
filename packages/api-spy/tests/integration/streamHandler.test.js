// streamHandler.test.js — the SSE transport: snapshot first, then live events, a heartbeat,
// and clean-up when the viewer goes away. Both adapters (fetch-style and Node) are covered.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import * as apiSpy from 'api-spy'
import { track, _resetOnQueryForTests } from 'api-spy'
import { _resetSubscribersForTests } from '../../src/broadcast.js'

const STREAM_PATH = '/api/v1/apiSpyStream'

async function makeServer (mount) {
  _resetOnQueryForTests()
  _resetSubscribersForTests()
  apiSpy.init({ store: apiSpy.createInMemoryStore() })
  const app = express()
  // Mounted before the middleware: the stream itself must not be recorded as a request.
  mount(app)
  app.use(apiSpy.expressMiddleware())
  app.get('/work', async (req, res) => {
    await track('db.find', async () => { await new Promise(r => setTimeout(r, 10)) })
    res.json({ ok: true })
  })
  const server = createServer(app)
  await new Promise(resolve => server.listen(0, resolve))
  return { server, base: `http://127.0.0.1:${server.address().port}` }
}

// Read SSE messages from a fetch response until `until(messages)` is true.
async function readMessages (res, until) {
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  const messages = []
  let buffer = ''
  while (!until(messages)) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let end
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, end)
      buffer = buffer.slice(end + 2)
      assert.match(frame, /^data: /)
      messages.push(JSON.parse(frame.slice('data: '.length)))
    }
  }
  await reader.cancel()
  return messages
}

// The fetch-style handler, mounted on Express through a small adapter.
function mountFetchStyle (app) {
  const handle = apiSpy.streamHandler({ heartbeatMs: 50 })
  app.get(STREAM_PATH, async (req, res) => {
    const abort = new AbortController()
    res.on('close', () => abort.abort())
    const response = handle(new Request(`http://localhost${req.url}`, { signal: abort.signal }))
    res.writeHead(response.status, Object.fromEntries(response.headers))
    for await (const chunk of response.body) res.write(chunk)
    res.end()
  })
}

const mounts = {
  'node handler': (app) => app.get(STREAM_PATH, apiSpy.nodeStreamHandler({ heartbeatMs: 50 })),
  'fetch handler': mountFetchStyle
}

for (const [name, mount] of Object.entries(mounts)) {
  test(`stream (${name}): sends the finished requests first, then live events and a heartbeat`, async () => {
    const { server, base } = await makeServer(mount)
    try {
      await fetch(`${base}/work`).then(r => r.json())

      const res = await fetch(base + STREAM_PATH)
      assert.equal(res.status, 200)
      assert.match(res.headers.get('content-type'), /^text\/event-stream/)

      const live = fetch(`${base}/work`).then(r => r.json())
      const types = (ms) => ms.map(m => m.type)
      const messages = await readMessages(res, ms => types(ms).includes('request-complete') && types(ms).includes('heartbeat'))
      await live

      assert.equal(messages[0].type, 'snapshot')
      assert.equal(messages[0].requests.length, 1, 'the snapshot holds the one finished request')
      assert.equal(messages[0].requests[0].queries[0].name, 'db.find')
      for (const type of ['request-start', 'query-start', 'query', 'request-complete', 'heartbeat']) {
        assert.ok(types(messages).includes(type), `missing ${type}`)
      }
    } finally {
      server.closeAllConnections()
      server.close()
    }
  })
}

test('stream: a viewer that disconnects stops receiving, and later requests still work', async () => {
  const { server, base } = await makeServer(mounts['node handler'])
  try {
    const res = await fetch(base + STREAM_PATH)
    await readMessages(res, ms => ms.length >= 1)
    // The reader above cancelled the stream. Give the server a tick to notice.
    await new Promise(r => setTimeout(r, 50))
    const out = await fetch(`${base}/work`).then(r => r.json())
    assert.deepEqual(out, { ok: true })
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
