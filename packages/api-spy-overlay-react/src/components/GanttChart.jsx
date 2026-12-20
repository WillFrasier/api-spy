// GanttChart.jsx — renders a Gantt chart from a list of queries.
// Spec: specs/003-overlay/spec.md §US2, FR-014..FR-015.
//
// Each bar's label is the query name + duration, plus a summary from
// lib/llmSummary.js (model / tokens / cost for LLM calls, key=value
// otherwise). Clicking a bar selects it; Panel shows the detail.
import React from 'react'
import { computeGanttLayout } from '../lib/computeGanttLayout.js'
import { barSummary } from '../lib/llmSummary.js'
import { barLabelPlacement } from '../lib/barLabel.js'

/**
 * @param {{ queries: import('../lib/computeGanttLayout.js').Query[],
 *   selectedId?: string | null, onSelect?: (queryId: string) => void }} props
 */
export function GanttChart ({ queries, selectedId = null, onSelect }) {
  if (!queries || queries.length === 0) {
    return <div className="api-spy-gantt api-spy-gantt--empty">no queries yet</div>
  }
  const layout = computeGanttLayout({ queries })
  // Build a lookup so we can attach each bar to its original query (for metadata).
  const byId = new Map((queries || []).map((q) => [q.id, q]))

  return (
    <div className="api-spy-gantt">
      <div className="api-spy-gantt__timeline" style={{ position: 'relative', height: `${layout.rows.length * 26}px` }}>
        {layout.rows.map((row, i) => {
          const q = byId.get(row.queryId) || {}
          const summary = barSummary(q)
          const placement = barLabelPlacement(row)
          const titleParts = [`${row.name} — ${row.durationMs}ms`]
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
                `api-spy-gantt__bar--${row.status}`,
                q.llm && row.status === 'ok' ? 'api-spy-gantt__bar--llm' : '',
                placement !== 'inside' ? 'api-spy-gantt__bar--narrow' : '',
                row.queryId === selectedId ? 'api-spy-gantt__bar--selected' : ''
              ].filter(Boolean).join(' ')}
              style={{
                position: 'absolute',
                left: `${row.startPercent}%`,
                width: `${row.widthPercent}%`,
                top: `${i * 26}px`,
                height: '20px'
              }}
              title={titleParts.join(' · ')}
            >
              {placement === 'inside'
                ? (
                  <>
                    <span className="api-spy-gantt__label">{row.name}</span>
                    <span className="api-spy-gantt__bar-right">
                      {summary && <span className="api-spy-gantt__bar-summary">{summary}</span>}
                      <span className="api-spy-gantt__duration">{row.durationMs}ms</span>
                    </span>
                  </>
                  )
                : (
                  <span className={`api-spy-gantt__outside api-spy-gantt__outside--${placement}`}>
                    <span className="api-spy-gantt__label">{row.name}</span>
                    <span className="api-spy-gantt__duration">{row.durationMs}ms</span>
                  </span>
                  )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
