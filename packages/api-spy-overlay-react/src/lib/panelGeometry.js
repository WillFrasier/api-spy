// panelGeometry.js — size/position rules for the draggable, resizable panel. Pure.

export const MIN_W = 380
export const MIN_H = 240

/** Default: bottom-right, just above the gliph. */
export function defaultGeometry (vw, vh) {
  const w = Math.min(580, vw - 32)
  const h = Math.min(400, vh - 96)
  return clampGeometry({ x: vw - 16 - w, y: vh - 64 - h, w, h }, vw, vh)
}

/** Keep the panel inside the viewport and no smaller than the minimum (unless the viewport is). */
export function clampGeometry (g, vw, vh) {
  const w = Math.max(Math.min(MIN_W, vw), Math.min(g.w, vw))
  const h = Math.max(Math.min(MIN_H, vh), Math.min(g.h, vh))
  const x = Math.max(0, Math.min(g.x, vw - w))
  const y = Math.max(0, Math.min(g.y, vh - h))
  return { x, y, w, h }
}

/** Edges a drag can start from: n, s, e, w and the four corners. */
export const EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']

/**
 * Resize by dragging `edge` (e.g. 'n', 'se') by (dx, dy). The opposite edge stays put,
 * the panel stays inside the viewport and no smaller than the minimum.
 */
export function resizeGeometry (g, edge, dx, dy, vw, vh) {
  const span = (pos, size, delta, min, max, grows, shrinks) => {
    if (grows) return { pos, size: Math.max(min, Math.min(size + delta, max - pos)) }
    if (shrinks) {
      const far = pos + size
      const near = Math.max(0, Math.min(pos + delta, far - min))
      return { pos: near, size: far - near }
    }
    return { pos, size }
  }
  const h = span(g.x, g.w, dx, MIN_W, vw, edge.includes('e'), edge.includes('w'))
  const v = span(g.y, g.h, dy, MIN_H, vh, edge.includes('s'), edge.includes('n'))
  return clampGeometry({ x: h.pos, y: v.pos, w: h.size, h: v.size }, vw, vh)
}

/** Accepts only a complete, numeric stored geometry; else null. */
export function parseGeometry (raw) {
  try {
    const g = JSON.parse(raw)
    return ['x', 'y', 'w', 'h'].every(k => Number.isFinite(g && g[k])) ? { x: g.x, y: g.y, w: g.w, h: g.h } : null
  } catch { return null }
}
