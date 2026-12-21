import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clampListWidth, parseListWidth, maxListWidth, keyedListWidth, MIN_LIST_WIDTH, KEY_STEP } from '../../src/lib/listWidth.js'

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

test('maxListWidth: leaves room for the detail, but never below the minimum', () => {
  assert.equal(maxListWidth(600), 380)
  assert.equal(maxListWidth(300), MIN_LIST_WIDTH)
})

test('keyedListWidth: arrows step, Home and End jump, other keys are ignored', () => {
  assert.equal(keyedListWidth('ArrowRight', 200, 600), 200 + KEY_STEP)
  assert.equal(keyedListWidth('ArrowLeft', 200, 600), 200 - KEY_STEP)
  assert.equal(keyedListWidth('ArrowLeft', MIN_LIST_WIDTH, 600), MIN_LIST_WIDTH)
  assert.equal(keyedListWidth('ArrowRight', 380, 600), 380)
  assert.equal(keyedListWidth('Home', 300, 600), MIN_LIST_WIDTH)
  assert.equal(keyedListWidth('End', 300, 600), 380)
  assert.equal(keyedListWidth('a', 300, 600), null)
})
