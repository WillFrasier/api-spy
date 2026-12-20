// requestLabel.js — the method + route a request is listed under. Framework-free.
//
// The host sets `label` on each request record, e.g. "POST /api/studio/[workId]/voice/chunk" (the route
// pattern, never the real URL). The list shows a shortened form where space is tight.

/** @param {string|null|undefined} label  @returns {{ method: string, route: string } | null} */
export function parseRequestLabel (label) {
  if (typeof label !== 'string') return null
  const m = label.trim().match(/^([A-Z]+)\s+(\/\S*)$/)
  return m ? { method: m[1], route: m[2] } : null
}

/** "POST /api/studio/[workId]/voice/chunk" -> "POST …/voice/chunk". Short routes are left whole. */
export function shortRequestLabel (label, keepSegments = 2) {
  const p = parseRequestLabel(label)
  if (!p) return typeof label === 'string' && label ? label : null
  const segs = p.route.split('/').filter(Boolean)
  if (segs.length <= keepSegments) return `${p.method} ${p.route}`
  return `${p.method} …/${segs.slice(-keepSegments).join('/')}`
}
