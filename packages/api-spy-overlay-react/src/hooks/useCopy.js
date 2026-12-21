// useCopy.js — copy text to the clipboard and report the outcome for a moment.
import { useCallback, useEffect, useRef, useState } from 'react'

const FEEDBACK_MS = 1500

/** @returns {{ state: 'idle'|'copied'|'failed', copy: (text: string) => Promise<void> }} */
export function useCopy () {
  const [state, setState] = useState('idle')
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])

  const copy = useCallback(async (text) => {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      setState('failed') // no clipboard permission, or an insecure (non-https, non-localhost) page
    }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setState('idle'), FEEDBACK_MS)
  }, [])

  return { state, copy }
}
