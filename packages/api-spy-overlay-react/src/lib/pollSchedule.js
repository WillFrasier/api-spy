// pollSchedule.js — how long to wait before the next poll.
// Framework-free.

const MAX_SLOWDOWN = 5

/**
 * Polling slows down while nothing changes: the base interval, then 2x, 3x ... up to 5x.
 * Any change brings it back to the base interval.
 * @param {number} intervalMs the base interval
 * @param {number} unchangedPolls consecutive polls that returned the same data
 */
export function nextPollDelay (intervalMs, unchangedPolls) {
  return intervalMs * Math.min(1 + unchangedPolls, MAX_SLOWDOWN)
}
