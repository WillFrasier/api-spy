// callKind.js — what sort of call a recorded query was (browser, database, api, llm, ...),
// for the coloured dot in the request list. Framework-free.
//
// One rule: a query with a typed `llm` block (recorded by trackLLM / wrapLLM) is an LLM call;
// anything else is classified by the first dotted segment of its name ("db.users.findById" -> database).

export const KIND_LABELS = {
  llm: 'LLM',
  database: 'database',
  api: 'API',
  browser: 'browser',
  cache: 'cache',
  search: 'search',
  other: 'other'
}

// The name prefix is the SDK's naming convention: `db.users.findById`, `http.profile.fetch`.
const BY_PREFIX = {
  db: 'database',
  http: 'api',
  browser: 'browser',
  cache: 'cache',
  search: 'search'
}

/** @param {any} query @returns {keyof typeof KIND_LABELS} */
export function callKind (query) {
  if (!query) return 'other'
  if (query.llm) return 'llm'
  const prefix = typeof query.name === 'string' ? query.name.split('.')[0] : ''
  return BY_PREFIX[prefix] ?? 'other'
}

/** Distinct kinds in a request's queries, in order of first appearance, with counts. */
export function kindSummary (queries) {
  const counts = new Map()
  for (const q of queries || []) {
    const k = callKind(q)
    counts.set(k, (counts.get(k) || 0) + 1)
  }
  return Array.from(counts, ([kind, count]) => ({ kind, count }))
}
