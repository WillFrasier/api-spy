// ApiSpyOverlay.jsx — top-level React component. Mounts the gliph + panel.
// Spec: specs/003-overlay/spec.md §FR-008, §US1, §US2.
import React, { useState, useMemo, useCallback } from 'react'
import { useApiSpyWebSocket } from '../hooks/useApiSpyWebSocket.js'
import { useApiSpyPolling } from '../hooks/useApiSpyPolling.js'
import { useApiSpyStream } from '../hooks/useApiSpyStream.js'
import { Gliph } from './Gliph.jsx'
import { Panel } from './Panel.jsx'
import { sortNewestFirst } from '../lib/requestTime.js'
import { useResolvedTheme } from '../hooks/useResolvedTheme.js'
import '../styles.css'

/**
 * @param {{ position?: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left', maxRequests?: number, path?: string, streamUrl?: string, pollUrl?: string, pollIntervalMs?: number, theme?: 'dark' | 'light' | 'auto' }} props
 * `theme` defaults to 'dark'; 'auto' follows the operating system.
 * Transport: `streamUrl` (Server-Sent Events) if given, else `pollUrl` (polling), else a WebSocket.
 * With both URLs, polling takes over when the server refuses the stream.
 */
export function ApiSpyOverlay ({ position = 'bottom-right', maxRequests = 50, path, streamUrl, pollUrl, pollIntervalMs, theme } = {}) {
  const [isOpen, setIsOpen] = useState(false)
  const resolvedTheme = useResolvedTheme(theme)
  const stream = useApiSpyStream({ url: streamUrl, maxRequests })
  const polling = !!pollUrl && (!streamUrl || stream.unavailable)
  const ws = useApiSpyWebSocket({ path, maxRequests, disabled: !!streamUrl || !!pollUrl })
  const polled = useApiSpyPolling({ url: polling ? pollUrl : undefined, intervalMs: pollIntervalMs, maxRequests })
  const transport = polling ? polled : streamUrl ? stream : ws
  const allRequests = transport.requests
  const connected = transport.connected
  // "Clear" hides every request seen so far (client-side; works for both transports).
  const [clearedIds, setClearedIds] = useState(() => new Set())
  const requests = useMemo(
    () => sortNewestFirst(allRequests.filter((r) => r && !clearedIds.has(r.id))),
    [allRequests, clearedIds]
  )
  const clear = useCallback(() => {
    setClearedIds((prev) => {
      const next = new Set(prev)
      for (const r of allRequests) if (r) next.add(r.id)
      return next
    })
  }, [allRequests])
  const count = requests.length
  const errorCount = requests.reduce(
    (n, r) => n + (r && r.status === 'error' ? 1 : 0),
    0
  )

  return (
    <div className={`api-spy-root api-spy-root--${position}`} data-theme={resolvedTheme}>
      {isOpen && <Panel requests={requests} connected={connected} onClear={clear} onClose={() => setIsOpen(false)} />}
      <Gliph
        count={count}
        errorCount={errorCount}
        connected={connected}
        isOpen={isOpen}
        onClick={() => setIsOpen((o) => !o)}
      />
    </div>
  )
}
