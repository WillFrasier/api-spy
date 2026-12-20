// GanttChart.jsx — renders a Gantt chart from a list of queries.
// Spec: specs/003-overlay/spec.md §US2, FR-014..FR-015.
//
// Each bar's label is the query name + duration, plus a summary from
// lib/llmSummary.js (model / tokens / cost for LLM calls, key=value
// otherwise). Clicking a bar selects it; Panel shows the detail.
import React, { useState, useEffect } from 'react'
import { computeGanttLayout } from '../lib/computeGanttLayout.js'
import { barSummary } from '../lib/llmSummary.js'
import { barLabelPlacement } from '../lib/barLabel.js'
import { RUNNING, LOST, STALLED_AFTER_MS } from '../lib/status.js'
import { callKind } from '../lib/callKind.js'

const ROW_HEIGHT = 26 // px per row: bar plus gap
const BAR_HEIGHT = 20

/** Current time, refreshed while `active` so running bars keep growing. */
function useNow (active) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return undefined
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(t)
  }, [active])
  return now
}

/** Running calls have no end yet: measure them up to `now`. */
function withElapsed (queries, now) {
  return queries.map(q => q.status === RUNNING
    ? { ...q, endTime: null, durationInMilliseconds: Math.max(0, now - Date.parse(q.startTime)) }
    : q)
}

/**
 * @param {{ queries: import('../lib/computeGanttLayout.js').Query[],
 *   selectedId?: string | null, onSelect?: (queryId: string) => void }} props
 */
export function GanttChart ({ queries, selectedId = null, onSelect }) {
  const anyRunning = !!queries && queries.some(q => q.status === RUNNING)
  const now = useNow(anyRunning)
  if (!queries || queries.length === 0) {
    return <div className="api-spy-gantt api-spy-gantt--empty">no queries yet</div>
  }
  const layout = computeGanttLayout({ queries: anyRunning ? withElapsed(queries, now) : queries })
  // Build a lookup so we can attach each bar to its original query (for metadata).
  const byId = new Map((queries || []).map((q) => [q.id, q]))

  return (
    <div className="api-spy-gantt">
      <div className="api-spy-gantt__timeline" style={{ height: `${layout.rows.length * ROW_HEIGHT}px` }}>
        {layout.rows.map((row, i) => {
          const q = byId.get(row.queryId) || {}
          const summary = barSummary(q)
          const placement = barLabelPlacement(row)
          const titleParts = [`${row.name} — ${row.durationMs}ms`]
          if (row.status === LOST) titleParts.push('outcome unknown: connection lost')
          if (summary) titleParts.push(summary)
          return (
            <div
              key={row.queryId}
              role="button"
              tabIndex={0}
              onClick={() => onSelect && onSelect(row.queryId)}
              onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && onSelect) { e.preventDefault(); onSelect(row.queryId) } }}
              className={[
                'api-spy-gantt__bar',
                placement !== 'inside' ? 'api-spy-gantt__bar--narrow' : '',
                row.queryId === selectedId ? 'api-spy-gantt__bar--selected' : ''
              ].filter(Boolean).join(' ')}
              style={{
                position: 'absolute',
                left: `${row.startPercent}%`,
                width: `${row.widthPercent}%`,
                top: `${i * ROW_HEIGHT}px`,
                height: `${BAR_HEIGHT}px`
              }}
              data-kind={callKind(q)}
              data-status={row.status}
              data-stalled={row.status === RUNNING && row.durationMs > STALLED_AFTER_MS ? '' : undefined}
              title={titleParts.join(' · ')}
            >
              {placement === 'inside'
                ? (
                  <>
                    <span className="api-spy-gantt__label">{row.name}</span>
                    <span className="api-spy-gantt__bar-right">
                      {summary && <span className="api-spy-gantt__bar-summary">{summary}</span>}
                      <span className="api-spy-gantt__duration">{row.status === RUNNING ? `${row.durationMs}ms…` : `${row.durationMs}ms`}</span>
                    </span>
                  </>
                  )
                : (
                  <span className={`api-spy-gantt__outside api-spy-gantt__outside--${placement}`}>
                    <span className="api-spy-gantt__label">{row.name}</span>
                    <span className="api-spy-gantt__duration">{row.status === RUNNING ? `${row.durationMs}ms…` : `${row.durationMs}ms`}</span>
                  </span>
                  )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
