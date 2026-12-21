# Changelog

Versions follow semver. `api-spy` and `api-spy-overlay-react` are released together.

## api-spy 2.1.0 / api-spy-overlay-react 1.1.0

Additive: no breaking changes.

### Added

- SDK: `streamHandler()` and `nodeStreamHandler()`, a Server-Sent Events feed with live calls, for hosts that cannot take a WebSocket. Overlay `streamUrl` prop; it falls back to `pollUrl` when the server refuses the stream.
- Overlay: `theme` prop (`dark`, `light`, `auto`), and a layered, softer panel shadow.
- Overlay: the request, response and metadata sections share one open/closed setting, remembered across calls, requests and reloads. Each has a copy button in its top-right corner, and the panel shadow is softer.
- Demo app: theme and live-feed (stream, polling, WebSocket) pickers on the page; the choice is kept in the URL.
- Overlay: drag the splitter between the request list and the detail to resize the list; the width is remembered (arrow keys, Home and End work when it is focused).
- Overlay: if the server refuses the stream, the overlay polls and retries the stream every 30 s until it opens. The sections' open state also syncs across browser tabs.
- SDK: a stream viewer that cannot keep up is dropped (the browser reconnects and resyncs), and a payload that cannot be serialised no longer throws into the host's request.
- Overlay: a **copy** button next to the request title copies the request as JSON (the SDK's request record, the same shape `pollUrl` returns).

## api-spy 2.0.0 / api-spy-overlay-react 1.0.0

`api-spy` 1.x was an earlier, unrelated implementation (2022). 2.0.0 is a rewrite; there is no upgrade path from 1.x. `api-spy-overlay-react` is published for the first time.

### Breaking (against the unreleased 0.1.0 line)

- **One way to record LLM calls.** Use `trackLLM(name, fn, { provider, model })` or `wrapLLM(client)`. The `track()` `metadata` + `onResult` convention for tokens and cost is gone; `onResult` remains for tagging a call with a value from its result.
- **Request lifecycle.** Requests and calls now have a live state. Calls report `running` until they finish; a request that ends while a call is unsettled is `incomplete`, not `ok`.
- **WebSocket protocol.** The server now sends `request-start` and `query-start` before `query` and `request-complete`. Clients that only handle the old two messages still work but won't show in-flight work.

### Added

- `createInMemoryStore().list(limit?)`, newest first, to serve the overlay's polling transport.
- Overlay: `pollUrl` and `pollIntervalMs` props (HTTP polling for hosts without WebSocket). Polling pauses while the tab is hidden and slows down while nothing changes.
- Overlay: draggable, edge-resizable, themed panel; position and size persist. Clear button, latest-request marker and timestamps, per-kind call dots, request method and route labels.
- Overlay: live in-flight calls, and a `lost` state with a "connection lost" banner when the connection drops. A ping every 10 s detects half-open connections. A call running over 60 s is drawn as stalled, never failed.
- LLM calls: provider, model, tokens, cost and optional payloads, shown in the overlay (spec `specs/004-llm-calls`).

### Notes

- Polling shows requests after they finish; in-flight calls need the WebSocket.
- The server answers the overlay's `ping` with `pong`. No configuration.
