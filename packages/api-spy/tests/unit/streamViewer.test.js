// A stream viewer that goes away or cannot keep up is dropped, not left subscribed.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createNodeStreamHandler } from '../../src/streamHandler.js'
import { emitRequestStart, _resetSubscribersForTests } from '../../src/broadcast.js'

beforeEach(() => _resetSubscribersForTests())

const store = { list: () => [] }

function fakeConnection (writeResult = () => true) {
  const req = new EventEmitter()
  const res = new EventEmitter()
  res.writes = []
  res.ended = false
  res.writeHead = () => {}
  res.write = (chunk) => { res.writes.push(chunk); return writeResult(res.writes.length) }
  res.end = () => { res.ended = true }
  return { req, res }
}

test('a viewer whose buffer is full is dropped and its response ended', () => {
  const { req, res } = fakeConnection((n) => n < 2) // snapshot fits, the next write does not
  createNodeStreamHandler({ getStore: () => store, heartbeatMs: 60000 })(req, res)
  emitRequestStart({ id: 'a', startTime: 't' }) // second write: buffer full → drop
  const writesAtDrop = res.writes.length
  emitRequestStart({ id: 'b', startTime: 't' })
  assert.equal(res.ended, true)
  assert.equal(res.writes.length, writesAtDrop, 'no writes after the viewer was dropped')
})

test('a viewer that is gone before the snapshot is never subscribed', () => {
  const { req, res } = fakeConnection(() => { throw new Error('socket closed') })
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
