import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clampGeometry, defaultGeometry, parseGeometry, resizeGeometry, MIN_W, MIN_H } from '../../src/lib/panelGeometry.js'

test('clamp keeps panel inside viewport', () => {
  assert.deepEqual(clampGeometry({ x: -50, y: 900, w: 500, h: 300 }, 1000, 800), { x: 0, y: 500, w: 500, h: 300 })
  assert.deepEqual(clampGeometry({ x: 900, y: 0, w: 500, h: 300 }, 1000, 800), { x: 500, y: 0, w: 500, h: 300 })
})

test('clamp enforces minimum and maximum size', () => {
  const g = clampGeometry({ x: 0, y: 0, w: 10, h: 10 }, 1000, 800)
  assert.equal(g.w, MIN_W); assert.equal(g.h, MIN_H)
  const big = clampGeometry({ x: 0, y: 0, w: 5000, h: 5000 }, 1000, 800)
  assert.equal(big.w, 1000); assert.equal(big.h, 800)
})

test('tiny viewport wins over minimum', () => {
  const g = clampGeometry({ x: 0, y: 0, w: 500, h: 500 }, 300, 200)
  assert.deepEqual(g, { x: 0, y: 0, w: 300, h: 200 })
})

test('default sits bottom-right above the gliph', () => {
  assert.deepEqual(defaultGeometry(1400, 900), { x: 804, y: 436, w: 580, h: 400 })
})

test('parseGeometry rejects junk', () => {
  assert.equal(parseGeometry('nope'), null)
  assert.equal(parseGeometry('{"x":1}'), null)
  assert.equal(parseGeometry(null), null)
  assert.deepEqual(parseGeometry('{"x":1,"y":2,"w":3,"h":4}'), { x: 1, y: 2, w: 3, h: 4 })
})

test('resizeGeometry: dragging the west edge keeps the east edge fixed', () => {
  const g = { x: 400, y: 100, w: 500, h: 300 }
  assert.deepEqual(resizeGeometry(g, 'w', -100, 0, 1000, 800), { x: 300, y: 100, w: 600, h: 300 })
  assert.deepEqual(resizeGeometry(g, 'w', 400, 0, 1000, 800), { x: 900 - MIN_W, y: 100, w: MIN_W, h: 300 })
})

test('resizeGeometry: north edge and corners move only their own edges', () => {
  const g = { x: 400, y: 100, w: 500, h: 300 }
  assert.deepEqual(resizeGeometry(g, 'n', 0, 50, 1000, 800), { x: 400, y: 150, w: 500, h: 250 })
  assert.deepEqual(resizeGeometry(g, 'se', 50, 50, 1000, 800), { x: 400, y: 100, w: 550, h: 350 })
  assert.deepEqual(resizeGeometry(g, 'nw', -50, -50, 1000, 800), { x: 350, y: 50, w: 550, h: 350 })
})

test('resizeGeometry: never leaves the viewport', () => {
  const g = { x: 400, y: 100, w: 500, h: 300 }
  assert.deepEqual(resizeGeometry(g, 'e', 900, 0, 1000, 800), { x: 400, y: 100, w: 600, h: 300 })
  assert.deepEqual(resizeGeometry(g, 'w', -900, 0, 1000, 800), { x: 0, y: 100, w: 900, h: 300 })
})
