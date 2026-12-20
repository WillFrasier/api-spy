// connectionLoss.js — what to show for work that was in flight when the connection dropped.
// Framework-free.
//
// The overlay cannot know how a pending request or running call ended, only that it stopped
// hearing about it. Both become `lost`, frozen at the moment of loss. If the server later
// reports the real outcome, that report replaces `lost`.
import { PENDING, RUNNING, LOST } from './status.js'
import { startedAtMs } from './requestTime.js'

/** @returns {object} the same request when nothing was in flight, else a copy with that work marked `lost` */
export function markLost (request, atMs) {
  const queries = request.queries || []
  const wasPending = request.status === PENDING
  if (!wasPending && !queries.some(q => q.status === RUNNING)) return request

  const startedAt = startedAtMs(request)
  return {
    ...request,
    ...(wasPending && { status: LOST, durationInMilliseconds: startedAt === null ? 0 : Math.max(0, atMs - startedAt) }),
    queries: queries.map(q => q.status !== RUNNING ? q : {
      ...q,
      status: LOST,
      endTime: new Date(atMs).toISOString(),
      durationInMilliseconds: Math.max(0, atMs - Date.parse(q.startTime))
    })
  }
}
