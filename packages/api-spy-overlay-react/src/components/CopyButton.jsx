// CopyButton.jsx — small button that copies a request as JSON.
import React from 'react'
import { useCopy } from '../hooks/useCopy.js'
import { serializeRequest } from '../lib/copyRequest.js'

const LABELS = { idle: 'copy', copied: 'copied', failed: 'copy failed' }

/** @param {{ request: object }} props */
export function CopyButton ({ request }) {
  const { state, copy } = useCopy()
  return (
    <button
      type="button"
      className="api-spy-button"
      data-state={state}
      title="Copy this request as JSON"
      onClick={() => copy(serializeRequest(request))}
    >
      {LABELS[state]}
    </button>
  )
}
