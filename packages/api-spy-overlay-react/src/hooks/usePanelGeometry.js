// usePanelGeometry.js — position and size of the panel: drag it by the header, resize it from any
// edge or corner, remember it in localStorage. The maths lives in lib/panelGeometry.js.
import { useState, useRef, useEffect, useCallback } from 'react'
import { defaultGeometry, clampGeometry, parseGeometry, resizeGeometry } from '../lib/panelGeometry.js'

const STORAGE_KEY = 'api-spy:panel-geometry'

function initialGeometry () {
  const vw = window.innerWidth
  const vh = window.innerHeight
  let saved = null
  try { saved = parseGeometry(window.localStorage.getItem(STORAGE_KEY)) } catch { /* storage blocked */ }
  return saved ? clampGeometry(saved, vw, vh) : defaultGeometry(vw, vh)
}

/** Drag ('move', from the header) or resize (from an edge: 'n', 'se', …) the panel. */
export function usePanelGeometry () {
  const [geo, setGeo] = useState(initialGeometry)
  const drag = useRef(null)

  useEffect(() => {
    const onResize = () => setGeo(g => clampGeometry(g, window.innerWidth, window.innerHeight))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const begin = useCallback((mode) => (e) => {
    if (e.button !== undefined && e.button !== 0) return
    if (mode === 'move' && e.target.closest && e.target.closest('button')) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = { mode, px: e.clientX, py: e.clientY, start: geo }
  }, [geo])

  const move = useCallback((e) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.px
    const dy = e.clientY - d.py
    const vw = window.innerWidth
    const vh = window.innerHeight
    const next = d.mode === 'move'
      ? clampGeometry({ ...d.start, x: d.start.x + dx, y: d.start.y + dy }, vw, vh)
      : resizeGeometry(d.start, d.mode, dx, dy, vw, vh)
    d.latest = next
    setGeo(next)
  }, [])

  const end = useCallback(() => {
    const d = drag.current
    if (!d) return
    drag.current = null
    if (!d.latest) return // clicked without dragging
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(d.latest)) } catch { /* storage blocked */ }
  }, [])

  return { geo, begin, move, end }
}
