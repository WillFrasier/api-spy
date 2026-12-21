// useApiSpyPolling.js — HTTP polling transport for hosts that cannot hold a
// WebSocket (serverless, Next.js route handlers).
//
// Polls `url` (same-origin, cookies sent) every `intervalMs`. The endpoint
// returns `{ requests: [{ id, startTime, status, queries, durationInMilliseconds }] }`
// — the SDK's request records, as `store.list()` returns them; each response
// replaces the list. A 401, 403 or 404 stops polling (not signed in, not
// allowed, or the feature is off), so a locked-out viewer costs nothing. Any other failed poll
// means the host is unreachable: `connected` goes false and in-flight work is marked `lost`
// (lib/connectionLoss.js) until a poll succeeds again.
//
// Kept cheap for the network tab: polling pauses while the tab is hidden, and slows down
// while the answer is unchanged (lib/pollSchedule.js).
import { useEffect, useState } from 'react'
import { markLost } from '../lib/connectionLoss.js'
import { nextPollDelay } from '../lib/pollSchedule.js'

/**
 * @param {{ url?: string, intervalMs?: number, maxRequests?: number }} [opts]
 *   Without `url` the hook does nothing and returns an empty list.
 */
export function useApiSpyPolling (opts = {}) {
  const { url, intervalMs = 1000 } = opts
  const maxRequests = opts.maxRequests || 50
  const [requests, setRequests] = useState([])
  const [connected, setConnected] = useState(true)

  useEffect(() => {
    if (!url) return undefined
    let cancelled = false
    let timer = null
    let lastText = null
    let unchangedPolls = 0
    let polling = false // a request is in flight
    let stopped = false // the host said no; never poll again

    async function tick () {
      timer = null
      if (document.hidden) return // resumes on visibilitychange
      polling = true
      try {
        const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store' })
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          stopped = true
        } else if (res.ok) {
          const text = await res.text()
          const body = JSON.parse(text)
          if (!cancelled && body && Array.isArray(body.requests)) {
            unchangedPolls = text === lastText ? unchangedPolls + 1 : 0
            lastText = text
            if (unchangedPolls === 0) setRequests(body.requests.slice(0, maxRequests))
            setConnected(true)
          }
        } else {
          throw new Error(`poll failed: HTTP ${res.status}`)
        }
      } catch {
        if (!cancelled) {
          lastText = null
          setConnected(false)
          setRequests(rs => rs.map(r => markLost(r, Date.now())))
        }
      }
      polling = false
      if (!cancelled && !stopped) timer = setTimeout(tick, nextPollDelay(intervalMs, unchangedPolls))
    }

    // Coming back to the tab polls straight away.
    function onVisibility () {
      if (!document.hidden && !cancelled && !stopped && !polling && timer === null) tick()
    }

    tick()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [url, intervalMs, maxRequests])

  return { requests, connected }
}
