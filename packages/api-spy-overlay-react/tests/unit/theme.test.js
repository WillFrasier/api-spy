import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveTheme } from '../../src/lib/theme.js'

test('resolveTheme: explicit themes win over the OS setting', () => {
  assert.equal(resolveTheme('dark', false), 'dark')
  assert.equal(resolveTheme('light', true), 'light')
})

test('resolveTheme: auto follows the OS', () => {
  assert.equal(resolveTheme('auto', true), 'dark')
  assert.equal(resolveTheme('auto', false), 'light')
})

test('resolveTheme: default and unknown values are dark', () => {
  assert.equal(resolveTheme(undefined, false), 'dark')
  assert.equal(resolveTheme('sepia', false), 'dark')
})
