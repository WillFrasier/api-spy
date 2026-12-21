// CopyButton.jsx — small button that copies a piece of text to the clipboard. The text is
// built by `getText` only when the button is clicked, so large payloads cost nothing per render.
import React from 'react'
import { useCopy } from '../hooks/useCopy.js'

const LABELS = { idle: 'copy', copied: 'copied', failed: 'copy failed' }

/** @param {{ getText: () => string, title?: string, className?: string }} props */
export function CopyButton ({ getText, title = 'Copy to clipboard', className = '' }) {
  const { state, copy } = useCopy()
  return (
    <button
      type="button"
      className={`api-spy-button ${className}`.trim()}
      data-state={state}
      title={title}
      onClick={() => copy(getText())}
    >
      {LABELS[state]}
    </button>
  )
}
