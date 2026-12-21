import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFlagStore } from '../../src/lib/storedFlag.js'

function fakeStorage () {
  const data = new Map()
  return { getItem: k => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)) }
}

test('reads false until written, then the written value', () => {
  const storage = fakeStorage()
  const s = createFlagStore(() => storage)
  assert.equal(s.read('k'), false)
  s.write('k', true)
  assert.equal(s.read('k'), true)
  assert.equal(storage.getItem('k'), '1')
})

test('a value already in storage is read back (survives a reload)', () => {
  const storage = fakeStorage()
  storage.setItem('k', '1')
  assert.equal(createFlagStore(() => storage).read('k'), true)
})

test('every subscriber hears a write, whichever key it reads', () => {
  const s = createFlagStore(() => fakeStorage())
  let heard = 0
  s.subscribe(() => heard++)
  s.subscribe(() => heard++)
  s.write('request', true)
  assert.equal(heard, 2)
})

test('one key shared by several readers stays in step', () => {
  const s = createFlagStore(() => fakeStorage())
  s.write('payloads-open', true)
  assert.equal(s.read('payloads-open'), true)
  s.write('payloads-open', false)
  assert.equal(s.read('payloads-open'), false)
})

test('unsubscribe stops notifications', () => {
  const s = createFlagStore(() => fakeStorage())
  let heard = 0
  const off = s.subscribe(() => heard++)
  off()
  s.write('k', true)
  assert.equal(heard, 0)
})

test('blocked storage: the value still holds for the page view', () => {
  const blocked = () => { throw new Error('SecurityError') }
  const s = createFlagStore(blocked)
  assert.equal(s.read('k'), false)
  s.write('k', true)
  assert.equal(s.read('k'), true)
})
