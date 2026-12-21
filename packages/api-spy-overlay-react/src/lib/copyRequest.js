// copyRequest.js — what "copy request" puts on the clipboard.
// Framework-free.
//
// The request record exactly as the SDK stores it (the same shape the debugger endpoint and
// `pollUrl` return), as indented JSON. HAR was considered and rejected: it models browser HTTP
// traffic, and has no place for database or LLM calls.

/** @param {object} request @returns {string} */
export function serializeRequest (request) {
  return JSON.stringify(request, null, 2)
}
