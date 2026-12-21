# api-spy-overlay-react

A floating debug panel for [api-spy](https://github.com/WillFrasier/api-spy): a live timeline of every call your server makes while handling a request (database, HTTP, LLM and more).

```bash
npm install api-spy api-spy-overlay-react
```

React 18 or newer. The component imports its own styles, so you need a bundler that handles CSS imports (Vite, Next.js and webpack all do). `ws` is needed on the server for the live WebSocket feed.

```jsx
import { ApiSpyOverlay } from "api-spy-overlay-react";

{process.env.NODE_ENV !== "production" && <ApiSpyOverlay />}
```

Props, the polling transport, statuses and connection-loss behaviour are documented in the [main README](https://github.com/WillFrasier/api-spy#readme).

| Prop | Default | |
| --- | --- | --- |
| `position` | `"bottom-right"` | Glyph corner. |
| `maxRequests` | `50` | Requests kept. |
| `path` | `/api/v1/apiSpyControl` | WebSocket path. |
| `streamUrl` | none | Server-Sent Events endpoint (one connection, live calls included). |
| `pollUrl` | none | Poll a JSON endpoint instead of using a WebSocket. Fallback when `streamUrl` is refused. |
| `pollIntervalMs` | `1000` | Polling interval. |
| `theme` | `"dark"` | `"dark"`, `"light"`, or `"auto"` (follows the OS). |

Also exported: `computeGanttLayout`.
