# API Coverage — Phase 2 Internal REST/MCP Contract

> The deterministic API detector fired on WeDig's internal room endpoints. No new external service or SDK is integrated; this matrix makes the complete Phase 2 transport surface explicit.

| capability | decision | reason |
|---|---|---|
| REST event range | INTEGRATE | Authorized bounded deterministic replay |
| REST durable SSE | INTEGRATE | Committed fast-path delivery and reconnect IDs |
| REST event acknowledgement | INTEGRATE | Durable room-agent consumer cursor |
| REST repair snapshot | INTEGRATE | Invalid/ahead/gapped cursor recovery |
| REST host run list | INTEGRATE | Bounded host visibility |
| REST run claim | INTEGRATE | Fenced lease acquisition |
| REST run heartbeat/renew | INTEGRATE | Lease liveness and expiry |
| REST run transition/complete | INTEGRATE | Expected-version/fence state changes |
| REST host cancel/retry | INTEGRATE | Explicit run control |
| MCP list room events | INTEGRATE | Connector replay parity |
| MCP acknowledge room events | INTEGRATE | Connector cursor parity |
| MCP list agent runs | INTEGRATE | Connector/host run visibility parity |
| MCP claim agent run | INTEGRATE | Connector claim parity |
| MCP heartbeat agent run | INTEGRATE | Connector renewal parity |
| MCP transition agent run | INTEGRATE | Connector state/completion parity |
| MCP cancel/retry agent run | INTEGRATE | Host control parity when authorized |
| Final Codex launch/resume loop | OPT-OUT | Explicitly Phase 3; Phase 2 exposes and tests only the deterministic contract |
| External broker or agent framework API | OPT-OUT | No external API integration; current single-node SQLite/Next.js architecture is locked for this phase |
