import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clampListWidth, parseListWidth, MIN_LIST_WIDTH } from '../../src/lib/listWidth.js'

test('clampListWidth: leaves a width inside the limits alone', () => {
  assert.equal(clampListWidth(250, 600), 250)
})

test('clampListWidth: never narrower than the minimum', () => {
  assert.equal(clampListWidth(40, 600), MIN_LIST_WIDTH)
})

test('clampListWidth: leaves room for the detail', () => {
  assert.equal(clampListWidth(900, 600), 380)
})

test('clampListWidth: the minimum wins in a very narrow panel', () => {
  assert.equal(clampListWidth(300, 300), MIN_LIST_WIDTH)
})

test('parseListWidth: accepts a stored number, rejects junk', () => {
  assert.equal(parseListWidth('240'), 240)
  assert.equal(parseListWidth(null), null)
  assert.equal(parseListWidth('wide'), null)
  assert.equal(parseListWidth('-5'), null)
})
