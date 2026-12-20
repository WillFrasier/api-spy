// barLabel.js — where a Gantt bar's call name goes. Framework-free so it can be tested without a DOM.
//
// A bar wide enough keeps its name (and summary, duration) inside. A narrow bar would clip or hide
// its name, so the name goes outside the bar instead: to the right, or to the left when the bar
// sits so far right that there is no room beside it.

export const MIN_INSIDE_PERCENT = 35
export const MIN_ROOM_RIGHT_PERCENT = 35

/**
 * @param {{ startPercent: number, widthPercent: number }} row
 * @returns {'inside'|'right'|'left'}
 */
export function barLabelPlacement (row) {
  const width = Number(row.widthPercent) || 0
  if (width >= MIN_INSIDE_PERCENT) return 'inside'
  const start = Number(row.startPercent) || 0
  const roomRight = 100 - (start + width)
  return roomRight >= MIN_ROOM_RIGHT_PERCENT || roomRight >= start ? 'right' : 'left'
}
