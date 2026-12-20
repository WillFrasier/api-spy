# Feature Specification: First-class LLM calls

**Feature Branch**: `feat/llm-calls`
**Created**: 2026-12-19
**Status**: Draft

## Context

Before this feature an LLM call was a plain `track()` with free-form
metadata. Every caller had to extract usage and price it by hand, cached tokens are not
shown, and payloads are not captured.

This feature makes LLM calls a typed query. Timing, errors, nesting,
the store, the WS broadcast and the Gantt are reused unchanged.

Audience: a developer debugging their own site in local dev. Payload
capture is on by default; no redaction.

## Scope

- **In:** `trackLLM()`, `wrapLLM(client)` for the Anthropic SDK and the
  OpenAI SDK (covers any OpenAI-compatible provider via `baseURL`:
  OpenRouter, Groq, Together, …), streaming, cached tokens, cost,
  payload capture, overlay detail view, demo scenarios.
- **Out:** redaction, overlay settings UI, a live "query started" event,
  global `fetch` patching, the OpenAI Responses API, cross-request
  cost dashboards.

## User stories

1. **Auto-wire a client.** `const anthropic = apiSpy.wrapLLM(new Anthropic())`.
   Every `messages.create()` call shows up as an LLM bar with provider,
   model, tokens, cost and payloads. Same for `wrapLLM(new OpenAI({ baseURL }))`.
2. **Manual.** For a custom setup:
   `apiSpy.trackLLM('llm.openai.gpt-4o-mini', () => myCall(), { provider, model, request })`.
   Names follow `llm.<provider>.<model>`, as `wrapLLM` names its calls.
   The response's usage is read automatically if it is Anthropic- or
   OpenAI-shaped.
3. **Inspect.** In the overlay, clicking an LLM bar shows provider, model,
   start, end, duration, tokens (in / out / cache read / cache write),
   cost, error, and the request and response JSON. The request header
   shows total tokens and cost for the whole request.

## Functional requirements

- **FR-001** A query may carry an optional `llm` object:
  ```
  llm: {
    provider: string,            // 'anthropic' | 'openai' | 'openrouter' | <host>
    model: string | null,
    stream: boolean,
    finishReason: string | null,
    tokens: { input, output, cacheRead, cacheWrite },  // number | null each
    costUsd: number | null,
    costSource: 'provider' | 'pricing' | null,
    httpStatus: number | null,   // set on error when available
    request: unknown | null,
    response: unknown | null
  }
  ```
  Both wire contracts allow it. It is the only way a query is marked as an
  LLM call; metadata is never read for that.
- **FR-002** Token meaning is the same for every provider:
  `input` = uncached input tokens, `cacheRead` and `cacheWrite` are
  separate. For OpenAI-shaped usage,
  `input = prompt_tokens − prompt_tokens_details.cached_tokens`.
  For Anthropic, `input = input_tokens` and the cache fields map from
  `cache_read_input_tokens` and `cache_creation_input_tokens`.
- **FR-003** Cost: use `usage.cost` when the provider reports it
  (OpenRouter); otherwise use `init({ llm: { pricing } })`, which maps
  model to USD per 1M tokens `{ input, output, cacheRead?, cacheWrite? }`
  (cache prices default to the input price); otherwise `null`.
- **FR-004** `wrapLLM(client, { provider? })` patches `client.messages.create`
  (Anthropic) and/or `client.chat.completions.create` (OpenAI) on that
  client instance and returns the client. The provider comes from
  `client.baseURL`: `openrouter.ai` → `openrouter`, `api.openai.com` →
  `openai`, `anthropic.com` → `anthropic`, otherwise the hostname.
  Wrapping twice has no extra effect. The query name is
  `llm.<provider>.<model>`. The patched method returns an SDK
  `APIPromise` (built with the SDK's own `_thenUnwrap`, which records the
  result inside the SDK's parse step), so `.withResponse()` and SDK helpers built on `create` (Anthropic
  `messages.stream()`, OpenAI `chat.completions.parse()` /
  `chat.completions.stream()`) keep working and are recorded too.
- **FR-005** Streaming (`stream: true`): the query ends when the stream is
  fully read, the reader breaks out early, or the stream throws. Usage
  and model come from the stream events. For OpenAI-shaped streams the
  wrapper asks for usage (`stream_options.include_usage`) and hides the
  extra usage-only chunk unless the caller asked for it. The response is
  stored as `{ stream: true, text }`, where `text` is the joined text deltas.
- **FR-006** Payloads are captured by default. `init({ llm: { capturePayloads: false } })`
  turns capture off. Each payload larger than `maxPayloadBytes`
  (default 32 KB, measured as UTF-8 bytes of the JSON) is stored as
  `{ truncated: true, bytes, preview }`.
- **FR-007** Errors: the query is `status: 'error'` with the usual
  `error` object, and `llm.httpStatus` is taken from `err.status` when
  present.
- **FR-008** Recording never changes the caller's result or error, and
  never throws into the caller.
- **FR-009** Core stays dependency-free: no provider SDK imports.

## Known limits

- A stream that is never read stays open and is marked `incomplete`
  when the request ends.
- A non-streamed call whose body is never parsed (never awaited, or read
  with `.asResponse()`) has no usage and is marked `incomplete` when the
  request ends: the SDK only parses the body on first read. HTTP errors
  are still recorded, and the call never becomes the parent of later
  queries.

## Acceptance

- Demo page has an "LLM calls" section with fake Anthropic, OpenAI and
  OpenRouter clients: providers in parallel, cache write then read,
  streaming, an agent chain with tool calls, a 429 then retry, and a
  manual `trackLLM` call.
- Unit tests cover usage normalization for each provider, cost
  (provider-reported and pricing table), streaming, truncation, error
  status and double wrapping.
- `npm run blt` passes.
