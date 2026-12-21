// useListWidth.js — width of the request list, changed by dragging the splitter between it and
// the detail view (or with the arrow keys) and remembered in localStorage. The rules live in
// lib/listWidth.js.
import { useState, useRef } from 'react'
import {
  DEFAULT_LIST_WIDTH, MIN_LIST_WIDTH, clampListWidth, maxListWidth, parseListWidth, keyedListWidth
} from '../lib/listWidth.js'

const STORAGE_KEY = 'api-spy:list-width'

function savedWidth () {
  try { return parseListWidth(window.localStorage.getItem(STORAGE_KEY)) } catch { return null } // storage blocked
}

function saveWidth (width) {
  try { window.localStorage.setItem(STORAGE_KEY, String(width)) } catch { /* storage blocked */ }
}

/**
 * @param {number} panelWidth current panel width, so the list can never crowd out the detail
 * @returns {{ width: number, splitter: object }} `splitter`: props for the splitter element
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
  const onPointerMove = (e) => {
    const d = drag.current
    if (!d) return
    d.latest = clampListWidth(d.start + e.clientX - d.x, panelWidth)
    setWanted(d.latest)
  }
  const end = () => {
    const d = drag.current
    drag.current = null
    if (d && d.latest !== null) saveWidth(d.latest) // a click without a drag changes nothing
  }
  const onKeyDown = (e) => {
    const next = keyedListWidth(e.key, width, panelWidth)
    if (next === null) return
    e.preventDefault()
    setWanted(next)
    saveWidth(next)
  }

  return {
    width,
    splitter: {
      onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end, onKeyDown,
      tabIndex: 0,
      'aria-valuenow': width,
      'aria-valuemin': MIN_LIST_WIDTH,
      'aria-valuemax': maxListWidth(panelWidth)
    }
  }
}
