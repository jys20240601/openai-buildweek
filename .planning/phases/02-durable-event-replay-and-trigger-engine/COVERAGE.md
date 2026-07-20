# API Coverage — Phase 2 Internal REST/MCP Contract

> The deterministic API detector fired on WeDig's internal room endpoints. No new external service or SDK is integrated; this matrix makes the complete Phase 2 transport surface explicit.

**Canonical decision scope:** `D-01` through `D-18` only.

| Plan | Command/read family | REST surface | MCP surface | Scope, receipt, and safety contract |
|---|---|---|---|---|
| 02-01 | Message event/receipt foundation | message POST, event-range GET | later parity in 02-04 | room/member/capability/command; one message/event/receipt; no presence write |
| 02-02 | Room create | rooms POST | none | account scope before room ID exists; lost response returns same room/code |
| 02-02 | Join request | room join POST | none | account scope + target room fingerprint; same member request on retry |
| 02-02 | Launch exchange/recovery | agent-launch exchange POST | none | room + hashed launch actor; secret-free receipt; replacement revokes undisclosed authority |
| 02-03 | Membership review/remove | request review POST, member DELETE | none | room/host/browser credential scope; intended effect/event/receipt only; no presence |
| 02-03 | Agent token/launch issue/revoke | agent-token, agent-launch, credentials routes | revoke-room-credential | room/member/browser credential scope; one active recovered authority; secret never stored |
| 02-04 | Message parity | message POST | send-room-message | identical normalized UTF-8 body shares stable result/range; message never changes presence |
| 02-04 | Explicit presence heartbeat | heartbeat POST | heartbeat | sole presence mutation; stable status receipt; deliberately no durable event/wakeup |
| 02-05 | Room/message/task/artifact reads | GET/list/item/download routes | read tools | zero heartbeat, receipt, event, or membership writes on repeated reads |
| 02-06 | Task create/transition | task collection/item writes | create/transition-room-task | room/member/capability command; specialized receipt references shared receipt |
| 02-06 | Mention assignment | mention-assignment POST | none | normalized body + ordered assignments; no presence mutation |
| 02-06 | Artifact submit/review | artifact POST/review | submit/read artifact tools | fingerprint task/name/media/length/SHA-256 or decision/version/note; no presence mutation |
| 02-07 | Durable event range/repair/SSE | event range, events SSE, ack POST | list/ack room events | authorized contiguous cursor or canonical repair; ack after apply |
| 02-08 | Run claim | runs POST | parity completed in 02-09 | room/member/room-agent/claim command; one run/fence/active credential |
| 02-08 | Run authority rekey/recovery | run rekey POST | recover-agent-run-authority in 02-09 | original claim identity + new recovery command; higher fence; old authority revoked |
| 02-09 | Run list/renew/transition/complete | runs GET, run item mutations | list/claim/rekey/heartbeat/transition tools | same state/version/fence/receipt/error contract; ten-state projection |
| 02-09 | Host cancel/retry | run item controls | authorized cancel/retry tools | host capability + expected version; immutable terminal history |
| 02-10 | Targeted wakeup retrofit | prior mutation routes through store | same shared store functions | assignments/mentions/reviews/host controls atomically append all eligible wakeups after schema exists |
| 02-10 | Budgeted run delivery | run item controls | run tools | immutable turn/time/tool/retry/revision/depth ceilings; one terminal reason |
| 02-11 | Host/participant UI reads/actions | live room run/replay routes | none | role-filtered diagnostics, server `allowedActions`, no raw authority data |
| 02-12 | Held-out parity/release matrix | every above surface | every above MCP tool | isolated databases, restart/race/lost-response/privacy/receipt equivalence |
| — | Final Codex launch/resume loop | OPT-OUT | OPT-OUT | Phase 3 owns model execution; Phase 2 only exposes deterministic control-plane contracts |
| — | External broker/agent framework | OPT-OUT | OPT-OUT | No external API integration; single-node SQLite/Next.js architecture remains locked |
