// listWidth.js — width rules for the request list beside the detail view. Pure.

export const DEFAULT_LIST_WIDTH = 200
export const MIN_LIST_WIDTH = 150
export const MIN_DETAIL_WIDTH = 220
/** Pixels moved by one arrow-key press on the splitter. */
export const KEY_STEP = 16

/** The widest the list may be: leaves the detail MIN_DETAIL_WIDTH (the minimum wins in a tiny panel). */
export function maxListWidth (panelWidth) {
  return Math.max(MIN_LIST_WIDTH, panelWidth - MIN_DETAIL_WIDTH)
}

/** Keep the list between its minimum and its maximum. */
export function clampListWidth (width, panelWidth) {
  return Math.max(MIN_LIST_WIDTH, Math.min(width, maxListWidth(panelWidth)))
}

/** A saved width, or null when it is missing or not a number. */
export function parseListWidth (raw) {
  const n = Number(raw)
  return raw !== null && Number.isFinite(n) && n > 0 ? n : null
}

/** Width after an arrow key, or null for any other key. */
export function keyedListWidth (key, width, panelWidth) {
  if (key === 'ArrowLeft') return clampListWidth(width - KEY_STEP, panelWidth)
  if (key === 'ArrowRight') return clampListWidth(width + KEY_STEP, panelWidth)
  if (key === 'Home') return MIN_LIST_WIDTH
  if (key === 'End') return maxListWidth(panelWidth)
  return null
}
