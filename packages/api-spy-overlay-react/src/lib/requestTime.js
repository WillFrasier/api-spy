// requestTime.js — start time of a request record, newest-first ordering, and a
// compact clock label. Framework-free.
//
// A request record has one start field: `startTime`, an ISO string (the SDK's record).

/** @returns {number|null} epoch ms, or null when the record has no usable start time */
export function startedAtMs (r) {
  const t = r && typeof r.startTime === 'string' ? Date.parse(r.startTime) : NaN
  return Number.isNaN(t) ? null : t
}

/** Newest first. Records with no start time keep their relative order, after the dated ones. Never mutates. */
export function sortNewestFirst (requests) {
  return requests
    .map((r, i) => ({ r, i, t: startedAtMs(r) }))
    .sort((a, b) => {
      if (a.t === null && b.t === null) return a.i - b.i
      if (a.t === null) return 1
      if (b.t === null) return -1
      return b.t - a.t || a.i - b.i
    })
    .map(x => x.r)
}

/** "14:03:27" in the viewer's local time; '' when unknown. */
export function formatClock (ms) {
  if (ms === null || ms === undefined) return ''
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
