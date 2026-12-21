// CopyButton.jsx — small button that copies a piece of text to the clipboard.
import React from 'react'
import { useCopy } from '../hooks/useCopy.js'

const LABELS = { idle: 'copy', copied: 'copied', failed: 'copy failed' }

/** @param {{ text: string, title?: string, className?: string }} props */
export function CopyButton ({ text, title = 'Copy to clipboard', className = '' }) {
  const { state, copy } = useCopy()
  return (
    <button
      type="button"
      className={`api-spy-button ${className}`.trim()}
      data-state={state}
      title={title}
      onClick={() => copy(text)}
    >
      {LABELS[state]}
    </button>
  )
}
