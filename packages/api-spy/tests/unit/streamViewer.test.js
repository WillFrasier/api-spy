// A stream viewer that goes away or cannot keep up is dropped, not left subscribed.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createNodeStreamHandler, createStreamHandler } from '../../src/streamHandler.js'
import { emitRequestStart, _resetSubscribersForTests } from '../../src/broadcast.js'

beforeEach(() => _resetSubscribersForTests())

const store = { list: () => [] }

// `backlog(n)` is the unsent byte count reported after the n-th write; `writeResult(n)` is what write() returns.
function fakeConnection ({ writeResult = () => true, backlog = () => 0 } = {}) {
  const req = new EventEmitter()
  const res = new EventEmitter()
  res.writes = []
  res.ended = false
  res.writableLength = 0
  res.writeHead = () => {}
  res.write = (chunk) => {
    res.writes.push(chunk)
    res.writableLength = backlog(res.writes.length)
    return writeResult(res.writes.length)
  }
  res.end = () => { res.ended = true }
  return { req, res }
}

const OVER_CAP = 5 * 1024 * 1024

test('a viewer whose backlog is over the cap is dropped and its response ended', () => {
  const { req, res } = fakeConnection({ backlog: (n) => (n < 2 ? 0 : OVER_CAP) }) // snapshot fits, the next write does not
  createNodeStreamHandler({ getStore: () => store, heartbeatMs: 60000 })(req, res)
  emitRequestStart({ id: 'a', startTime: 't' }) // second write: buffer full → drop
  const writesAtDrop = res.writes.length
  emitRequestStart({ id: 'b', startTime: 't' })
  assert.equal(res.ended, true)
  assert.equal(res.writes.length, writesAtDrop, 'no writes after the viewer was dropped')
})

test('a viewer that is gone before the snapshot is never subscribed', () => {
  const { req, res } = fakeConnection({ writeResult: () => { throw new Error('socket closed') } })
  createNodeStreamHandler({ getStore: () => store, heartbeatMs: 60000 })(req, res)
  emitRequestStart({ id: 'a', startTime: 't' })
  assert.equal(res.writes.length, 1, 'only the failed snapshot write')
  assert.equal(res.ended, true)
})

test('closing the request detaches the viewer', () => {
  const { req, res } = fakeConnection()
  createNodeStreamHandler({ getStore: () => store, heartbeatMs: 60000 })(req, res)
  req.emit('close')
  emitRequestStart({ id: 'a', startTime: 't' })
  assert.equal(res.writes.length, 1, 'only the snapshot')
})

test('write() returning false (a large snapshot above the soft limit) does not drop the viewer', () => {
  const { req, res } = fakeConnection({ writeResult: () => false, backlog: () => 200 * 1024 })
  createNodeStreamHandler({ getStore: () => store, heartbeatMs: 60000 })(req, res)
  emitRequestStart({ id: 'a', startTime: 't' })
  assert.equal(res.ended, false)
  assert.equal(res.writes.length, 2, 'snapshot and the live event')
})

test('a heartbeat that fails detaches the viewer, stops the timer and ends the response', async () => {
  const { req, res } = fakeConnection({ writeResult: (n) => { if (n >= 2) throw new Error('socket closed'); return true } })
  createNodeStreamHandler({ getStore: () => store, heartbeatMs: 5 })(req, res)
  await new Promise(resolve => setTimeout(resolve, 40)) // several heartbeat periods
  assert.equal(res.writes.length, 2, 'snapshot and the one failed heartbeat; the timer is gone')
  assert.equal(res.ended, true)
  emitRequestStart({ id: 'a', startTime: 't' })
  assert.equal(res.writes.length, 2, 'and it is unsubscribed')
})

test('a response error detaches the viewer and ends it', () => {
  const { req, res } = fakeConnection()
  createNodeStreamHandler({ getStore: () => store, heartbeatMs: 60000 })(req, res)
  res.emit('error', new Error('ECONNRESET'))
  emitRequestStart({ id: 'a', startTime: 't' })
  assert.equal(res.ended, true)
  assert.equal(res.writes.length, 1, 'only the snapshot')
})

// fetch adapter. Reading is deterministic: a closed stream finishes, an open one delivers the next event.
const decode = (chunk) => new TextDecoder().decode(chunk)

async function readToEnd (response) {
  const reader = response.body.getReader()
  let chunks = 0
  for (;;) {
    const { done } = await reader.read()
    if (done) return chunks
    chunks++
  }
}

test('fetch adapter: a viewer whose snapshot alone is over the cap is dropped (the stream ends)', async () => {
  const huge = { list: () => Array.from({ length: 5 }, (_, i) => ({ id: `r${i}`, blob: 'x'.repeat(1024 * 1024) })) }
  const response = createStreamHandler({ getStore: () => huge, heartbeatMs: 60000 })(new Request('http://x/'))
  assert.equal(await readToEnd(response), 1, 'the snapshot, then the end')
})

test('fetch adapter: a viewer under the cap gets the snapshot and then live events', async () => {
  const response = createStreamHandler({ getStore: () => store, heartbeatMs: 60000 })(new Request('http://x/'))
  const reader = response.body.getReader()
  assert.match(decode((await reader.read()).value), /"type":"snapshot"/)
  emitRequestStart({ id: 'a', startTime: 't' })
  assert.match(decode((await reader.read()).value), /"type":"request-start"/)
  await reader.cancel()
})
