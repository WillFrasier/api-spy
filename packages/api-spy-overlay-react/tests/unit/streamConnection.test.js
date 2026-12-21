// The stream's recovery rules, driven with a fake EventSource and fake timers.
import { test, mock, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { openStream } from '../../src/lib/streamConnection.js'
import { RETRY_AFTER_MS, STALE_AFTER_MS, STALE_CHECK_MS } from '../../src/lib/streamHealth.js'

const CLOSED = 2
const CONNECTING = 0
const OPEN = 1

class FakeEventSource {
  static instances = []
  constructor (url) {
    this.url = url
    this.readyState = CONNECTING
    this.closed = false
    FakeEventSource.instances.push(this)
  }

  close () { this.closed = true; this.readyState = CLOSED }
  // helpers the tests use to play the server / browser
  open () { this.readyState = OPEN; this.onopen() }
  send (data) { this.onmessage({ data: typeof data === 'string' ? data : JSON.stringify(data) }) }
  refuse () { this.readyState = CLOSED; this.onerror() } // the browser gave up
  drop () { this.readyState = CONNECTING; this.onerror() } // the browser will reconnect itself
}

let events
let close
const start = () => {
  close = openStream({
    url: '/stream',
    EventSourceImpl: FakeEventSource,
    onMessage: (m) => events.push(['message', m.type]),
    onOpen: () => events.push(['open']),
    onLost: () => events.push(['lost']),
    onUnavailable: (u) => events.push(['unavailable', u])
  })
  return FakeEventSource.instances.at(-1)
}

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] })
  FakeEventSource.instances = []
  events = []
})
afterEach(() => { close?.(); close = null; mock.timers.reset() })

test('opening clears unavailable and reports connected; messages are parsed', () => {
  const es = start()
  es.open()
  es.send({ type: 'snapshot' })
  es.send('not json') // ignored
  assert.deepEqual(events, [['unavailable', false], ['open'], ['message', 'snapshot']])
})

test('a refused stream is unavailable, then retried after RETRY_AFTER_MS', () => {
  start().refuse()
  assert.deepEqual(events, [['lost'], ['unavailable', true]])
  mock.timers.tick(RETRY_AFTER_MS - 1)
  assert.equal(FakeEventSource.instances.length, 1, 'not yet')
  mock.timers.tick(1)
  assert.equal(FakeEventSource.instances.length, 2)
})

test('a successful retry clears unavailable', () => {
  start().refuse()
  mock.timers.tick(RETRY_AFTER_MS)
  FakeEventSource.instances[1].open()
  assert.deepEqual(events.slice(-2), [['unavailable', false], ['open']])
})

test('a refused retry is retried again', () => {
  start().refuse()
  mock.timers.tick(RETRY_AFTER_MS)
  FakeEventSource.instances[1].refuse()
  mock.timers.tick(RETRY_AFTER_MS)
  assert.equal(FakeEventSource.instances.length, 3)
})

test('a dropped connection the browser will retry is lost, but not unavailable', () => {
  start().drop()
  assert.deepEqual(events, [['lost']])
  mock.timers.tick(STALE_AFTER_MS - STALE_CHECK_MS) // the browser is still reconnecting
  assert.equal(FakeEventSource.instances.length, 1, 'no second connection of our own')
})

test('closing cancels a pending retry', () => {
  start().refuse()
  close()
  mock.timers.tick(RETRY_AFTER_MS * 2)
  assert.equal(FakeEventSource.instances.length, 1)
})

test('closing stops the stream and the watchdog', () => {
  const es = start()
  es.open()
  close()
  assert.equal(es.closed, true)
  mock.timers.tick(STALE_AFTER_MS * 2)
  assert.equal(FakeEventSource.instances.length, 1)
})

test('silence past STALE_AFTER_MS restarts the stream and reports lost', () => {
  const es = start()
  es.open()
  mock.timers.tick(STALE_AFTER_MS + STALE_CHECK_MS)
  assert.equal(es.closed, true)
  assert.equal(FakeEventSource.instances.length, 2)
  assert.ok(events.some(([e]) => e === 'lost'))
})

test('heartbeats keep the stream alive', () => {
  const es = start()
  es.open()
  for (let i = 0; i < 6; i++) { mock.timers.tick(STALE_AFTER_MS / 2); es.send({ type: 'heartbeat' }) }
  assert.equal(FakeEventSource.instances.length, 1)
})

test('the watchdog does not open a second connection while the stream is refused', () => {
  start().refuse()
  mock.timers.tick(RETRY_AFTER_MS - 1) // long past STALE_AFTER_MS, still waiting for the retry
  assert.equal(FakeEventSource.instances.length, 1)
})
