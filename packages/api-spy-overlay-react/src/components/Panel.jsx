// Panel.jsx — the open panel showing the request list and the selected
// request's Gantt chart.
// Spec: specs/003-overlay/spec.md §US2, FR-014; specs/004-llm-calls (US3).
import React, { useState } from 'react'
import { GanttChart } from './GanttChart.jsx'
import { QueryDetail } from './QueryDetail.jsx'
import { shortRequestLabel } from '../lib/requestLabel.js'
import { llmTotals, formatTokens, formatUsd } from '../lib/llmSummary.js'

/**
 * @param {{ requests: Array<any>, onClose: () => void }} props
 */
export function Panel ({ requests, onClose }) {
  const [selectedId, setSelectedId] = useState(requests[0]?.id ?? null)
  const [selectedQueryId, setSelectedQueryId] = useState(null)
  const selected = requests.find(r => r.id === selectedId) || requests[0]
  const selectedQuery = selected && selectedQueryId
    ? selected.queries.find(q => q.id === selectedQueryId) || null
    : null
  const totals = selected ? llmTotals(selected.queries) : null

  const selectRequest = (id) => {
    setSelectedId(id)
    setSelectedQueryId(null)
  }

  return (
    <div className="api-spy-panel" role="dialog" aria-label="api-spy debug panel">
      <div className="api-spy-panel__header">
        <span className="api-spy-panel__title">api-spy — live requests</span>
        <button className="api-spy-panel__close" onClick={onClose} aria-label="close">×</button>
      </div>
      <div className="api-spy-panel__body">
        <div className="api-spy-panel__list">
          {requests.length === 0 && <div className="api-spy-panel__empty">no requests captured yet</div>}
          {requests.map((r) => {
            const t = llmTotals(r.queries)
            return (
              <button
                key={r.id}
                className={`api-spy-request api-spy-request--${r.status} ${r.id === selected?.id ? 'api-spy-request--selected' : ''}`}
                onClick={() => selectRequest(r.id)}
              >
                {r.label && <span className="api-spy-request__label">{shortRequestLabel(r.label)}</span>}
                <span className="api-spy-request__id">{r.id.slice(0, 8)}</span>
                <span className="api-spy-request__count">{r.queries.length} {r.queries.length === 1 ? 'call' : 'calls'}</span>
                <span className={`api-spy-request__status api-spy-request__status--${r.status}`}>{r.status}</span>
                {r.durationInMilliseconds != null && <span className="api-spy-request__duration">{r.durationInMilliseconds}ms</span>}
                {t.costUsd !== null && <span className="api-spy-request__cost">{formatUsd(t.costUsd)}</span>}
              </button>
            )
          })}
        </div>
        <div className="api-spy-panel__detail">
          {selected ? (
            <>
              <div className="api-spy-panel__detail-header">
                {selected.label && <span className="api-spy-panel__detail-label">{selected.label}</span>}
                <span className="api-spy-panel__detail-id">{selected.id}</span>
                <span className={`api-spy-panel__detail-status api-spy-panel__detail-status--${selected.status}`}>{selected.status}</span>
                {selected.durationInMilliseconds != null && <span className="api-spy-panel__detail-duration">{selected.durationInMilliseconds}ms total</span>}
                {totals && totals.calls > 0 && (
                  <span className="api-spy-panel__detail-llm">
                    {totals.calls} LLM · {formatTokens(totals.input)} in · {formatTokens(totals.output)} out
                    {totals.cached > 0 && ` · ${formatTokens(totals.cached)} cached`}
                    {totals.costUsd !== null && ` · ${formatUsd(totals.costUsd)}`}
                  </span>
                )}
              </div>
              <GanttChart
                queries={selected.queries}
                selectedId={selectedQuery ? selectedQuery.id : null}
                onSelect={(id) => setSelectedQueryId(id === selectedQueryId ? null : id)}
              />
              {selectedQuery
                ? <QueryDetail query={selectedQuery} onClose={() => setSelectedQueryId(null)} />
                : <div className="api-spy-panel__hint">click a bar for details</div>}
            </>
          ) : (
            <div className="api-spy-panel__empty">click a request to see its Gantt</div>
          )}
        </div>
      </div>
    </div>
  )
}
