# api-spy

_Goal_: Understand and visualize the calls your API makes so that you can diagnose performance issues and improve the overall health of your API.

- An Express middleware + `track()` helper that allows you to instrument any call your server makes to external services. Database calls, HTTP calls, LLM calls, etc.
- A React component (`<ApiSpyOverlay />`) that floats in the corner of the page and shows the call graph as it fills in.

![api-spy overlay: a request waterfall across browser, database and LLM calls](./api-spy.png)

## Install

```bash
npm install api-spy api-spy-overlay-react ws
```

`ws` is only needed for the live overlay. If you only want the JSON debugger endpoint, skip it.

## Usage

### Server — instrument a database call

```js
import express from "express";
import * as apiSpy from "api-spy";

const app = express();
app.use(apiSpy.expressMiddleware());

app.get("/users/:id", async (req, res) => {
  const user = await apiSpy.track(
    "db.users.findById",
    () => db.findUser(req.params.id),
    { metadata: { table: "users", id: req.params.id } },
  );
  res.json(user);
});

app.listen(3000);
```

### Server — instrumenting LLM calls

```js
const completion = await apiSpy.trackLLM(
  "llm.example",
  () =>
    openai.chat.completions.create({
      model: "gpt-4o",
      messages: [{ role: "user", content: `Summarize: ${text}` }],
    }),
  { provider: "openai", model: "gpt-4o" },
);
// Model, token usage and cost are read from the response and shown in the overlay.
```

### Server - When a closure won't cut it (`start` / `end`)

When a closure won't cut it — streaming responses, event emitters, multi-statement blocks — use `start()` and `end()` instead of `track()`:

```js
const qId = apiSpy.start("db.users.findById", {
  metadata: { table: "users", id: req.params.id },
});
try {
  const user = await db.findUser(req.params.id);
  apiSpy.end(qId, { metadata: { rowCount: 1 } });
  res.json(user);
} catch (err) {
  apiSpy.end(qId, { error: err });
  throw err;
}
```

`start(name, opts?)` opens a query and returns an id. `end(id, opts?)` closes it. The same opts shape as `track()` — `metadata` on both sides, `error` on `end`. Records look identical on the wire regardless of which API you use.

For full control over the request context itself, there's also `startRequest()` / `endRequest()` as an alternative to `expressMiddleware()` or `run()`.

### Client — mount the overlay

```jsx
import { ApiSpyOverlay } from "api-spy-overlay-react";
import "api-spy-overlay-react/styles.css";

export function App() {
  return (
    <>
      <YourStuff />
      {process.env.NODE_ENV !== "production" && (
        <ApiSpyOverlay position="bottom-right" />
      )}
    </>
  );
}
```

## Advanced

### Live overlay: wire up WebSocket

The overlay streams data over a WebSocket. You need the `ws` package installed and a small change to how you create the server:

```js
import express from "express";
import { createServer } from "node:http";
import * as apiSpy from "api-spy";

const app = express();
app.use(apiSpy.expressMiddleware());

// `wsHandler()` returns a function that takes the http.Server.
// WebSocket upgrades bypass Express middleware, so this sits on
// the raw http.Server instead.
const server = createServer(app);
apiSpy.wsHandler({ path: "/api/v1/apiSpyControl" })(server);
server.listen(3000);

app.get("/users/:id", async (req, res) => {
  const user = await apiSpy.track(
    "db.users.findById",
    () => db.findUser(req.params.id),
    { metadata: { table: "users", id: req.params.id } },
  );
  res.json(user);
});
```

Swap `app.listen(3000)` for `createServer(app)` + `wsHandler({ path })(server)` + `server.listen(3000)` — that's it.

### Custom WebSocket path

The default WS path is `/api/v1/apiSpyControl`. If you need something different, pass `path` to both the server and the overlay:

```js
// server
apiSpy.wsHandler({ path: "/ws/debug" })(server);
```

```jsx
// client
<ApiSpyOverlay path="/ws/debug" />
```

### `track()` options

`track(name, fn, opts?)` accepts these options:

| Option     | Type                 | Description                                                                                                                                                                            |
| ---------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `metadata` | `object`             | Arbitrary key-value data attached to the query record. Use for tags like `table` or `host`.                                                                                  |
| `onResult` | `(result) => object` | Called with the return value of `fn`. Return an object of fields to merge into the query's metadata — useful for tagging a call with a value from its result, such as a row count. LLM calls use `trackLLM()`, not this. |

### No WebSocket? Stream with Server-Sent Events (`streamUrl`)

Next.js route handlers and most serverless hosts can't take a WebSocket upgrade. Server-Sent Events need none: one long-lived HTTP response carries the same live events, in-flight calls included, and the Network tab shows a single `api-spy` row instead of a poll every second. No extra package needed.

```js
// Next.js route handler: app/api/spy/stream/route.js
import * as apiSpy from "api-spy";
export const dynamic = "force-dynamic";
export const GET = apiSpy.streamHandler(); // (Request) => Response
```

```js
// Express or plain http
app.get("/api/spy/stream", apiSpy.nodeStreamHandler()); // mount it before expressMiddleware()
```

```jsx
<ApiSpyOverlay streamUrl="/api/spy/stream" />
```

The stream sends the finished requests first, then live events and a heartbeat every 10 s. The browser reconnects by itself; the overlay marks in-flight work `lost` meanwhile, as with the WebSocket. If the server refuses the stream (401, 403, 404), the overlay falls back to `pollUrl` when you also pass one. The handlers don't check who is asking: wrap them in your own auth. Streams are for local and long-running servers; hosts that cut long responses (some serverless platforms) should use `pollUrl`.

### Or poll (`pollUrl`)

Give the overlay a JSON endpoint to poll instead:

```jsx
<ApiSpyOverlay pollUrl="/api/spy" pollIntervalMs={1000} />
```

The endpoint returns `{ requests: [...] }`, the SDK's request records. The built-in store has `list()` for this:

```js
app.get("/api/spy", (req, res) => {
  res.json({ requests: apiSpy._store().list(50) });
});
```

Polling pauses while the tab is hidden and slows down while nothing changes. It shows requests once they finish; calls still in flight appear only over the WebSocket or the stream. A 401, 403 or 404 from the endpoint stops polling (not signed in, or the feature is off). Any other failure counts as a lost connection, see below. A custom store needs its own `list(limit)` to be polled. Guard this endpoint like any debug route: records contain request and LLM payloads.

### Overlay props

| Prop | Default | Description |
| --- | --- | --- |
| `position` | `"bottom-right"` | Corner for the glyph: `bottom-right`, `bottom-left`, `top-right` or `top-left`. |
| `maxRequests` | `50` | Requests kept in the list. |
| `path` | `/api/v1/apiSpyControl` | WebSocket path. Must match `wsHandler({ path })`. |
| `streamUrl` | none | Server-Sent Events endpoint, used instead of the WebSocket. |
| `pollUrl` | none | Poll this JSON endpoint instead of opening a WebSocket. Also the fallback when `streamUrl` is refused. |
| `pollIntervalMs` | `1000` | Polling interval. |
| `theme` | `"dark"` | `"dark"`, `"light"`, or `"auto"` to follow the operating system. |

### Using the panel

Click the glyph to open the panel. Drag it by the header and resize it from any edge or corner; its position and size are remembered. **Clear** hides everything received so far. Each request shows dots for the kinds of calls it made (database, HTTP, LLM, browser, cache, search, other). The timeline on the right colours bars the same way. Click a bar for details. **Copy**, next to the request title, puts the whole request on the clipboard as JSON, ready to paste into a bug report or an AI chat.

### Statuses

| Status | Meaning |
| --- | --- |
| `pending` | The request has started and not finished. |
| `running` | A call is in flight. A call running over 60 s is drawn dimmed and slow, never failed. |
| `ok` | Finished without error. |
| `error` | A call threw, or the response status was 400 or higher. |
| `incomplete` | The request finished while a call was still unsettled, for example a fire-and-forget promise. |
| `lost` | Overlay only. The connection dropped before the outcome was known. If the server later reports it, the real status replaces `lost`. |

### Connection loss

Over the WebSocket the overlay pings every 10 s and treats 25 s of silence as a dead connection, then reconnects with backoff. Over polling, a failed poll counts as lost. While disconnected the panel shows a banner, the glyph dims, and anything in flight is marked `lost`. The server already answers `ping` with `pong`; nothing to configure.

## Troubleshooting

**I don't see the glyph.**
Check that the CSS import is present and that `NODE_ENV` isn't set to `production`. Open the browser devtools and look for a `<div class="api-spy-root">` in the DOM.

**No requests show up when I click the glyph.**
Open the Network tab and filter for `WS`. You should see an open WebSocket connection to `/api/v1/apiSpyControl`. If the connection is failing or missing, verify that `wsHandler()` is being called _with_ the `http.Server` instance — the most common mistake is `wsHandler({ path })` without the `(server)` invocation.

**The WebSocket connection is failing.**
Make sure `ws` is installed (`npm ls ws`). If you're behind a proxy, the upgrade may be blocked — try connecting directly to the server's origin.

## Demo

```bash
cd examples/demo-app
npm install
npm run dev
```

Then open the printed Vite URL. The page has buttons for serial, parallel, nested, slow, errored, and LLM fan-out scenarios.

## Contributing

PRs that touch the public API need a test under `tests/contract/`.

## License

ISC — see [LICENSE](./LICENSE).
