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

test('styles: colours are tokens — no colour literals outside the theme blocks', () => {
  const afterTokens = css.slice(css.indexOf('.api-spy-root {\n  position: fixed;'))
  assert.deepEqual(afterTokens.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [], [])
  assert.deepEqual(afterTokens.match(/rgba?\(/g) ?? [], ['rgba('], 'only the Gantt bar bevel may stay literal')
})

const tokensIn = (block) => new Set(block.match(/--spy-[a-z-]+(?=:)/g))
const darkBlock = css.slice(css.indexOf('.api-spy-root {'), css.indexOf('.api-spy-root[data-theme="light"]'))
const lightBlock = css.slice(css.indexOf('.api-spy-root[data-theme="light"]'), css.indexOf('.api-spy-root {\n  position: fixed;'))

test('styles: the light theme re-declares every token the dark theme declares', () => {
  const missing = [...tokensIn(darkBlock)].filter(t => !tokensIn(lightBlock).has(t))
  assert.deepEqual(missing, [])
})
