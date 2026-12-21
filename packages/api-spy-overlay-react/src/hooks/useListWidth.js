// useListWidth.js — width of the request list, dragged from the splitter between it and the
// detail view, remembered in localStorage. The maths lives in lib/listWidth.js.
import { useState, useRef, useCallback } from 'react'
import { DEFAULT_LIST_WIDTH, clampListWidth, parseListWidth } from '../lib/listWidth.js'

const STORAGE_KEY = 'api-spy:list-width'

function savedWidth () {
  try { return parseListWidth(window.localStorage.getItem(STORAGE_KEY)) } catch { return null } // storage blocked
}

/**
 * @param {number} panelWidth current panel width, so the list can never crowd out the detail
 * @returns {{ width: number, splitter: object }} `splitter`: props for the draggable handle
 */
export function useListWidth (panelWidth) {
  const [wanted, setWanted] = useState(() => savedWidth() ?? DEFAULT_LIST_WIDTH)
  const width = clampListWidth(wanted, panelWidth)
  const drag = useRef(null)

  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = { x: e.clientX, start: width, latest: null }
  }
  const onPointerMove = useCallback((e) => {
    const d = drag.current
    if (!d) return
    d.latest = clampListWidth(d.start + e.clientX - d.x, panelWidth)
    setWanted(d.latest)
  }, [panelWidth])
  const end = useCallback(() => {
    const d = drag.current
    drag.current = null
    if (!d || d.latest === null) return // clicked without dragging
    try { window.localStorage.setItem(STORAGE_KEY, String(d.latest)) } catch { /* storage blocked */ }
  }, [])

  return { width, splitter: { onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end } }
}
