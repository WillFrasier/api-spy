// QueryDetail.jsx — detail view for the query selected in the Gantt.
// Spec: specs/004-llm-calls/spec.md (US3)
//
// Shows timing and error for every query; for LLM calls also provider,
// model, token breakdown, cost and the request / response payloads.
import React from 'react'
import { llmView, formatTokens, formatUsd } from '../lib/llmSummary.js'
import { useStoredFlag } from '../hooks/useStoredFlag.js'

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

// Open or closed is remembered per section ("request", "response", "metadata").
function Payload ({ label, value }) {
  const [open, setOpen] = useStoredFlag(`api-spy:open:${label}`)
  if (value === null || value === undefined) return null
  let text
  try { text = JSON.stringify(value, null, 2) } catch { text = String(value) }
  return (
    <details className="api-spy-detail__payload" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{label}{value && value.truncated ? ` (truncated, ${value.bytes} bytes)` : ''}</summary>
      <pre>{text}</pre>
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
