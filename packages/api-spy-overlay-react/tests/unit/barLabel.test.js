import { test } from 'node:test'
import assert from 'node:assert/strict'
import { barLabelPlacement } from '../../src/lib/barLabel.js'

test('a wide bar keeps its label inside', () => {
  assert.equal(barLabelPlacement({ startPercent: 0, widthPercent: 60 }), 'inside')
  assert.equal(barLabelPlacement({ startPercent: 10, widthPercent: 35 }), 'inside')
})

test('a narrow bar puts its label to the right, outside', () => {
  assert.equal(barLabelPlacement({ startPercent: 0, widthPercent: 0.5 }), 'right')
  assert.equal(barLabelPlacement({ startPercent: 40, widthPercent: 10 }), 'right')
})

test('a narrow bar near the right edge puts its label to the left so it is not clipped', () => {
  assert.equal(barLabelPlacement({ startPercent: 95, widthPercent: 2 }), 'left')
})
