// useApiSpyPolling.js — HTTP polling transport for hosts that cannot hold a
// WebSocket (serverless, Next.js route handlers).
//
// Polls `url` (same-origin, cookies sent) every `intervalMs`. The endpoint
// returns `{ requests: [{ id, startTime, status, queries, durationInMilliseconds }] }`
// — the SDK's request records, as `store.list()` returns them; each response
// replaces the list. A 401, 403 or 404 stops polling (not signed in, not
// allowed, or the feature is off), so a locked-out viewer costs nothing.
import { useEffect, useState } from 'react'

/**
 * @param {{ url?: string, intervalMs?: number, maxRequests?: number }} [opts]
 *   Without `url` the hook does nothing and returns an empty list.
 */
export function useApiSpyPolling (opts = {}) {
  const { url, intervalMs = 1000 } = opts
  const maxRequests = opts.maxRequests || 50
  const [requests, setRequests] = useState([])

  useEffect(() => {
    if (!url) return undefined
    let cancelled = false
    let timer = null

    async function tick () {
      let stop = false
      try {
        const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store' })
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          stop = true
        } else if (res.ok) {
          const body = await res.json()
          if (!cancelled && body && Array.isArray(body.requests)) {
            setRequests(body.requests.slice(0, maxRequests))
          }
        }
      } catch { /* network blip: try again next tick */ }
      if (!cancelled && !stop) timer = setTimeout(tick, intervalMs)
    }

    tick()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [url, intervalMs, maxRequests])

  return { requests }
}
