// listWidth.js — width rules for the request list beside the detail view. Pure.

export const DEFAULT_LIST_WIDTH = 200
export const MIN_LIST_WIDTH = 150
export const MIN_DETAIL_WIDTH = 220

/** Keep the list at least MIN_LIST_WIDTH and leave the detail MIN_DETAIL_WIDTH (the list wins if the panel is too narrow for both). */
export function clampListWidth (width, panelWidth) {
  return Math.max(MIN_LIST_WIDTH, Math.min(width, panelWidth - MIN_DETAIL_WIDTH))
}

/** A saved width, or null when it is missing or not a number. */
export function parseListWidth (raw) {
  const n = Number(raw)
  return raw !== null && Number.isFinite(n) && n > 0 ? n : null
}
