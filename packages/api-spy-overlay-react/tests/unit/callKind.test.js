import { test } from 'node:test'
import assert from 'node:assert/strict'
import { callKind, kindSummary } from '../../src/lib/callKind.js'

test('typed llm block wins', () => {
  assert.equal(callKind({ name: 'db.x', llm: { model: 'm' } }), 'llm')
})

test('name prefix decides', () => {
  assert.equal(callKind({ name: 'db.story_deps.select' }), 'database')
  assert.equal(callKind({ name: 'http.profile.fetch' }), 'api')
  assert.equal(callKind({ name: 'cache.user.hit' }), 'cache')
  assert.equal(callKind({ name: 'search.index.query' }), 'search')
  assert.equal(callKind({ name: 'browser.paint' }), 'browser')
})

test('everything else is other: metadata and unlisted prefixes do not decide', () => {
  assert.equal(callKind({ name: 'story_knowledge', metadata: { kind: 'table', table: 'x', host: 'a.com' } }), 'other')
  assert.equal(callKind({ name: 'sql.users' }), 'other')
  assert.equal(callKind({ name: 'orchestrator.handle' }), 'other')
  assert.equal(callKind({ name: 'llm.looks.like.llm' }), 'other')
  assert.equal(callKind(null), 'other')
})

test('kindSummary counts distinct kinds in first-seen order', () => {
  const s = kindSummary([{ name: 'db.a' }, { name: 'http.b' }, { name: 'db.c' }])
  assert.deepEqual(s, [{ kind: 'database', count: 2 }, { kind: 'api', count: 1 }])
  assert.deepEqual(kindSummary(undefined), [])
})
