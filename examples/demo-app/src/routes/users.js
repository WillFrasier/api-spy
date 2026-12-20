// T037+T038 — /api/v1/users/:id route.
// Instruments three fake calls (DB, HTTP, LLM) with realistic timing.
//
// The DB and HTTP stages use the imperative bracket API (`apiSpy.start()` /
// `apiSpy.end()`) instead of `apiSpy.track()`, so the call shape mirrors the code —
// no closure wrapping. The two produce identical records on the wire. The LLM stage
// uses `trackLLM()`, the one way to record an LLM call.

import { Router } from 'express'
import * as apiSpy from 'api-spy'
import { findUser } from '../fakes/db.js'
import { fetchProfile } from '../fakes/http.js'
import { chatCompletion } from '../fakes/llm.js'

const router = Router()

router.get('/:id', async (req, res, next) => {
  try {
    const { id } = req.params

    // Stage 1: DB read
    const userId = apiSpy.start('db.users.findById', { metadata: { table: 'users', id } })
    const user = await findUser(id)
    apiSpy.end(userId)

    // Stage 2: HTTP fetch (profile service)
    const profileId = apiSpy.start('http.upstream.profile', {
      metadata: { url: `https://profile.example.com/${user.id}` }
    })
    const profile = await fetchProfile(user.id)
    apiSpy.end(profileId)

    // Stage 3: LLM summary. trackLLM() records model, tokens and cost from the response's usage.
    const completion = await apiSpy.trackLLM(
      'llm.openai.gpt-4o-mini',
      () => chatCompletion({ prompt: `${user.name}: ${profile.text}`, model: 'gpt-4o-mini' }),
      { provider: 'openai', model: 'gpt-4o-mini' }
    )
    const summary = completion.choices[0].message.content

    res.json({ id, name: user.name, theme: profile.theme, summary })
  } catch (err) {
    next(err)
  }
})

export default router