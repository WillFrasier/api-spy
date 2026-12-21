// Panel.jsx — the open panel showing the request list and the selected
// request's Gantt chart.
// Spec: specs/003-overlay/spec.md §US2, FR-014; specs/004-llm-calls (US3).
import React, { useState } from 'react'
import { GanttChart } from './GanttChart.jsx'
import { QueryDetail } from './QueryDetail.jsx'
import { CopyButton } from './CopyButton.jsx'
import { serializeRequest } from '../lib/copyRequest.js'
import { shortRequestLabel } from '../lib/requestLabel.js'
import { startedAtMs, formatClock } from '../lib/requestTime.js'
import { kindSummary, KIND_LABELS } from '../lib/callKind.js'
import { EDGES } from '../lib/panelGeometry.js'
import { usePanelGeometry } from '../hooks/usePanelGeometry.js'
import { useListWidth } from '../hooks/useListWidth.js'
import { llmTotals, formatTokens, formatUsd } from '../lib/llmSummary.js'

/**
 * @param {{ requests: Array<any>, connected?: boolean, onClose: () => void, onClear?: () => void }} props
 */
export function Panel ({ requests, connected = true, onClose, onClear }) {
  const { geo, begin, move, end } = usePanelGeometry()
  const list = useListWidth(geo.w)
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
    <div
      className="api-spy-panel"
      role="dialog"
      aria-label="api-spy debug panel"
      style={{ left: geo.x, top: geo.y, width: geo.w, height: geo.h }}
    >
      <div
        className="api-spy-panel__header"
        onPointerDown={begin('move')}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        title="drag to move"
      >
        <span className="api-spy-panel__title">api-spy — live requests</span>
        <span className="api-spy-panel__actions">
          {onClear && <button className="api-spy-button" onClick={onClear} disabled={requests.length === 0}>clear</button>}
          <button className="api-spy-panel__close" onClick={onClose} aria-label="close">×</button>
        </span>
      </div>
      {!connected && <div className="api-spy-panel__offline" role="status">connection lost — showing the last known state, retrying…</div>}
      <div className="api-spy-panel__body" style={{ '--spy-list-width': `${list.width}px` }}>
        <div className="api-spy-panel__list">
          {requests.length === 0 && <div className="api-spy-panel__empty">no requests captured yet</div>}
          {requests.map((r, index) => {
            const t = llmTotals(r.queries)
            const clock = formatClock(startedAtMs(r))
            const kinds = kindSummary(r.queries)
            const stats = [
              `${r.queries.length} ${r.queries.length === 1 ? 'call' : 'calls'}`,
              r.durationInMilliseconds != null ? `${r.durationInMilliseconds}ms` : null,
              t.costUsd !== null ? formatUsd(t.costUsd) : null
            ].filter(Boolean)
            return (
              <button
                key={r.id}
                title={`${r.label || 'request'} · ${r.id}`}
                data-status={r.status}
                className={`api-spy-request ${index === 0 ? 'api-spy-request--latest' : ''} ${r.id === selected?.id ? 'api-spy-request--selected' : ''}`}
                onClick={() => selectRequest(r.id)}
              >
                <span className="api-spy-request__top">
                  <span className="api-spy-request__label">{r.label ? shortRequestLabel(r.label) : r.id.slice(0, 8)}</span>
                  {r.status !== 'ok' && <span className="api-spy-status" data-status={r.status}>{r.status}</span>}
                  {clock && <span className="api-spy-request__time" title={index === 0 ? 'latest request' : undefined}>{clock}</span>}
                </span>
                <span className="api-spy-request__meta">
                  <span className="api-spy-request__kinds">
                    {kinds.map(({ kind, count }) => (
                      <span key={kind} className="api-spy-kind" data-kind={kind} title={`${KIND_LABELS[kind]} ×${count}`} />
                    ))}
                  </span>
                  <span className="api-spy-request__stats">{stats.join(' · ')}</span>
                </span>
              </button>
            )
          })}
        </div>
        <div className="api-spy-panel__splitter" role="separator" aria-orientation="vertical" aria-label="request list width" title="drag to resize the list" {...list.splitter} />
        <div className="api-spy-panel__detail">
          {selected ? (
            <>
              <div className="api-spy-panel__detail-header">
                <div className="api-spy-panel__detail-title">
                  <span className="api-spy-panel__detail-label">{selected.label || selected.id}</span>
                  <CopyButton getText={() => serializeRequest(selected)} title="Copy this request as JSON" />
                </div>
                {selected.label && <span className="api-spy-panel__detail-id">{selected.id}</span>}
                <span className="api-spy-status" data-status={selected.status}>{selected.status}</span>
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
      {EDGES.map(edge => (
        <div
          key={edge}
          className={`api-spy-panel__edge api-spy-panel__edge--${edge}`}
          onPointerDown={begin(edge)}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
        />
      ))}
    </div>
  )
}
