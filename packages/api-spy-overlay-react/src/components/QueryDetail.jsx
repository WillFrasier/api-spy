// QueryDetail.jsx — detail view for the query selected in the Gantt.
// Spec: specs/004-llm-calls/spec.md (US3)
//
// Shows timing and error for every query; for LLM calls also provider,
// model, token breakdown, cost and the request / response payloads.
import React, { useMemo } from 'react'
import { llmView, formatTokens, formatUsd } from '../lib/llmSummary.js'
import { useStoredFlag } from '../hooks/useStoredFlag.js'
import { CopyButton } from './CopyButton.jsx'

function formatTime (iso) {
  if (!iso) return '–'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toISOString().slice(11, 23)
}

function Row ({ label, children }) {
  return (
    <>
      <dt className="api-spy-detail__label">{label}</dt>
      <dd className="api-spy-detail__value">{children}</dd>
    </>
  )
}

// One open/closed setting for every payload section (request, response, metadata), remembered across requests and reloads.
const PAYLOADS_OPEN_KEY = 'api-spy:payloads-open'

function stringify (value) {
  try { return JSON.stringify(value, null, 2) } catch { return String(value) }
}

function Payload ({ label, value }) {
  const [open, setOpen] = useStoredFlag(PAYLOADS_OPEN_KEY)
  // Only an open section needs its text; a closed one costs nothing per render.
  const text = useMemo(() => (open ? stringify(value) : ''), [open, value])
  if (value === null || value === undefined) return null
  return (
    <details className="api-spy-detail__payload" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{label}{value && value.truncated ? ` (truncated, ${value.bytes} bytes)` : ''}</summary>
      <div className="api-spy-detail__code">
        <CopyButton getText={() => text} title={`Copy ${label}`} className="api-spy-detail__copy" />
        <pre>{text}</pre>
      </div>
    </details>
  )
}

/**
 * @param {{ query: any, onClose?: () => void }} props
 */
export function QueryDetail ({ query, onClose }) {
  if (!query) return null
  const v = llmView(query)
  const llm = query.llm || null
  return (
    <div className="api-spy-detail">
      <div className="api-spy-detail__header">
        <span className="api-spy-detail__name">{query.name}</span>
        {onClose && <button className="api-spy-detail__close" onClick={onClose} aria-label="close detail">×</button>}
      </div>
      <dl className="api-spy-detail__grid">
        {v && <Row label="provider">{v.provider || '–'}</Row>}
        {v && <Row label="model">{v.model || '–'}</Row>}
        <Row label="status"><span className="api-spy-detail__status" data-status={query.status}>{query.status}</span>{llm && llm.httpStatus ? ` (HTTP ${llm.httpStatus})` : ''}</Row>
        <Row label="start">{formatTime(query.startTime)}</Row>
        <Row label="end">{formatTime(query.endTime)}</Row>
        <Row label="duration">{query.durationInMilliseconds}ms{llm && llm.stream ? ' (streamed)' : ''}</Row>
        {v && (
          <Row label="tokens">
            in {formatTokens(v.input)} · out {formatTokens(v.output)}
            {v.cacheRead !== null && ` · cache read ${formatTokens(v.cacheRead)}`}
            {v.cacheWrite !== null && ` · cache write ${formatTokens(v.cacheWrite)}`}
          </Row>
        )}
        {v && <Row label="cost">{v.costUsd === null ? '–' : formatUsd(v.costUsd)}{llm && llm.costSource ? ` (${llm.costSource})` : ''}</Row>}
        {llm && llm.finishReason && <Row label="finish">{llm.finishReason}</Row>}
        {query.error && <Row label="error"><span className="api-spy-detail__error">{query.error.name}: {query.error.message}</span></Row>}
      </dl>
      {llm && <Payload label="request" value={llm.request} />}
      {llm && <Payload label="response" value={llm.response} />}
      {!llm && query.metadata && <Payload label="metadata" value={query.metadata} />}
    </div>
  )
}
