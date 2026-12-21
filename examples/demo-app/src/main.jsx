// main.jsx — bootstraps React + the api-spy overlay for the demo page.
// React owns the entire #root: the demo's <main>, buttons, and <pre> are
// React children so they don't get clobbered when ApiSpyOverlay mounts.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ApiSpyOverlay } from 'api-spy-overlay-react'

// Buttons are grouped by what they demonstrate, so the page is readable
// at a glance as more scenarios get added.
// Overlay settings, chosen on the page and kept in the URL (?theme=light&transport=poll) so a
// setup can be shared or reloaded. The stream is the default, with polling as its fallback.
const TRANSPORTS = {
  stream: { label: 'event stream', props: { streamUrl: '/api/v1/apiSpyStream', pollUrl: '/api/v1/apiSpyRequests' } },
  poll: { label: 'polling', props: { pollUrl: '/api/v1/apiSpyRequests' } },
  ws: { label: 'WebSocket', props: {} }
}
const THEMES = ['dark', 'light', 'auto']

const query = new URLSearchParams(window.location.search)
const pick = (name, allowed, fallback) => (allowed.includes(query.get(name)) ? query.get(name) : fallback)

const SECTIONS = [
  {
    heading: 'Basic shapes',
    scenarios: [
      { url: '/api/v1/users/42', label: '/users/:id — serial (db → http → llm)' },
      { url: '/api/v1/scenarios/parallel', label: '/scenarios/parallel — fan-out (3 in parallel)' },
      { url: '/api/v1/scenarios/mixed', label: '/scenarios/mixed — serial → parallel → serial' },
      { url: '/api/v1/scenarios/nested', label: '/scenarios/nested — 3 nested inside a wrapper' }
    ]
  },
  {
    heading: 'LLM calls (wrapLLM / trackLLM) — click a purple bar for details',
    scenarios: [
      { url: '/api/v1/llm/providers', label: '/llm/providers — Anthropic + OpenAI + OpenRouter in parallel' },
      { url: '/api/v1/llm/cache', label: '/llm/cache — prompt cache write, then read' },
      { url: '/api/v1/llm/stream', label: '/llm/stream — streamed Anthropic + OpenAI' },
      { url: '/api/v1/llm/agent', label: '/llm/agent — plan → tools → answer (nested)' },
      { url: '/api/v1/llm/rate-limit', label: '/llm/rate-limit — 429, then retry succeeds' },
      { url: '/api/v1/llm/error', label: '/llm/error — OpenAI 500, request fails' },
      { url: '/api/v1/llm/manual', label: '/llm/manual — custom setup via trackLLM' },
      { url: '/api/v1/scenarios/llm-fanout', label: '/scenarios/llm-fanout — 3 models in parallel (mini / gpt-4o / haiku)' },
      { url: '/api/v1/scenarios/llm-chain', label: '/scenarios/llm-chain — 3 LLM calls in series (agent pattern)' },
      { url: '/api/v1/scenarios/slow', label: '/scenarios/slow — ~1.4s total (heavy LLM)' }
    ]
  },
  {
    heading: 'Long-running',
    scenarios: [
      { url: '/api/v1/scenarios/long-parallel', label: '/scenarios/long-parallel — 4 slow calls at once (~4s)' },
      { url: '/api/v1/scenarios/long-pipeline', label: '/scenarios/long-pipeline — serial → 3 parallel → serial (~9s)' },
      { url: '/api/v1/scenarios/very-long', label: '/scenarios/very-long — one 10s call' },
      { url: '/api/v1/scenarios/full-stack', label: '/scenarios/full-stack — browser → 6 db → 3 llm → browser (~6s)' }
    ]
  },
  {
    heading: 'Volume',
    scenarios: [
      { url: '/api/v1/scenarios/burst', label: '/scenarios/burst — 5 calls in parallel' }
    ]
  },
  {
    heading: 'Errors',
    scenarios: [
      { url: '/api/v1/scenarios/error', label: '/scenarios/error — 503 (one child throws)' },
      { url: '/api/v1/scenarios/unauthorized', label: '/scenarios/unauthorized — 401 (no backend call)' },
      { url: '/api/v1/scenarios/notfound', label: '/scenarios/notfound — 404 (db miss)' },
      { url: '/api/v1/scenarios/server-error', label: '/scenarios/server-error — 500 (LLM 500)' }
    ]
  }
]

function DemoApp () {
  const [status, setStatus] = useState('idle')
  const [out, setOut] = useState('click a button to make a request')
  const [busyUrl, setBusyUrl] = useState(null)
  const [theme, setTheme] = useState(() => pick('theme', THEMES, 'dark'))
  const [transport, setTransport] = useState(() => pick('transport', Object.keys(TRANSPORTS), 'stream'))

  const choose = (name, setter) => (e) => {
    setter(e.target.value)
    const next = new URLSearchParams(window.location.search)
    next.set(name, e.target.value)
    window.history.replaceState(null, '', `?${next}`)
  }

  const onHit = async (url) => {
    if (busyUrl) return
    setBusyUrl(url)
    setStatus(`loading ${url}…`)
    setOut('…')
    try {
      const res = await fetch(url)
      const text = await res.text()
      let pretty = text
      try { pretty = JSON.stringify(JSON.parse(text), null, 2) } catch (_) { /* keep raw */ }
      setOut(`HTTP ${res.status}\n${pretty}`)
      const rid = res.headers.get('X-ApiSpy-RequestId')
      setStatus(`done (X-ApiSpy-RequestId: ${rid ? rid.slice(0, 8) + '…' : 'none'})`)
    } catch (err) {
      setOut('fetch failed: ' + err.message)
      setStatus('error')
    } finally {
      setBusyUrl(null)
    }
  }

  return (
    <>
      <main>
        <h1>api-spy demo</h1>
        <p>
          This page is a normal React app. The <code>&lt;ApiSpyOverlay /&gt;</code> mounts
          itself in the bottom-right corner, connects to the server's live feed, and shows a
          Gantt chart filling in as your server-side calls complete.
        </p>

        <div className="settings">
          <label>
            overlay theme
            <select value={theme} onChange={choose('theme', setTheme)}>
              {THEMES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label>
            live feed
            <select value={transport} onChange={choose('transport', setTransport)}>
              {Object.entries(TRANSPORTS).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        </div>

        {SECTIONS.map((section) => (
          <React.Fragment key={section.heading}>
            <h2 className="scenarios-heading">{section.heading}</h2>
            <div className="row row--wrap">
              {section.scenarios.map((s) => (
                <button
                  key={s.url}
                  data-hit={s.url}
                  disabled={busyUrl === s.url}
                  onClick={() => onHit(s.url)}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </React.Fragment>
        ))}

        <div className="row">
          <span className="status">{status}</span>
        </div>
        <pre>{out}</pre>
      </main>
      {/* key: a new feed starts a clean overlay */}
      <ApiSpyOverlay key={transport} position="bottom-right" theme={theme} {...TRANSPORTS[transport].props} />
    </>
  )
}

const container = document.getElementById('root')
const root = createRoot(container)
root.render(<DemoApp />)
