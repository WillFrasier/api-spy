import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { KIND_LABELS } from '../../src/lib/callKind.js'
import { STATUSES } from '../../src/lib/status.js'

const css = readFileSync(new URL('../../src/styles.css', import.meta.url), 'utf8')

for (const kind of Object.keys(KIND_LABELS)) {
  test(`styles: kind "${kind}" has a colour token`, () => {
    assert.match(css, new RegExp(`--spy-kind-${kind}:\\s*#`))
    if (kind !== 'other') assert.match(css, new RegExp(`\\[data-kind="${kind}"\\]\\s*\\{ --kind: var\\(--spy-kind-${kind}\\)`))
  })
}

for (const status of STATUSES) {
  test(`styles: status "${status}" maps to --status`, () => {
    assert.match(css, new RegExp(`\\[data-status="${status}"\\]`))
  })
}

test('styles: colours are tokens — hex literals only in the token block', () => {
  const afterTokens = css.slice(css.indexOf('position: fixed;'))
  assert.deepEqual(afterTokens.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [], ['#fff'], 'only the white bar text may stay literal')
})
