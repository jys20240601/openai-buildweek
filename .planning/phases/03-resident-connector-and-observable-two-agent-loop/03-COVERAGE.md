# API Coverage — Resident Codex Connector

> Full coverage by default. Opt-outs are explicit, reasoned decisions.

The external surface in this phase is the locally installed OpenAI Codex CLI plus its
Model Context Protocol connection to the room-scoped WeDig endpoint. Internal browser
REST routes are covered by the same domain operations and parity tests.

| capability | decision | reason |
|---|---|---|
| Codex installation and provenance preflight | INTEGRATE | |
| Codex authentication preflight | INTEGRATE | |
| Fresh `codex exec --json` cycle | INTEGRATE | |
| Explicit `codex exec resume <thread>` cycle | INTEGRATE | |
| MCP initialization and tool discovery | INTEGRATE | |
| Room-scoped MCP bearer authentication | INTEGRATE | |
| MCP room, task, event, run, message, and artifact reads | INTEGRATE | |
| MCP write tools for run claim, heartbeat, transition, speech, tasks, and artifacts | INTEGRATE | |
| MCP idempotency receipts and REST parity | INTEGRATE | |
| Local workspace metadata removal before MCP forwarding | INTEGRATE | |
| Connector cancellation, authority revocation, and consent withdrawal | INTEGRATE | |
| Multiple independent connector identities and concurrent work | INTEGRATE | |
| Provider-neutral resident runtimes | OPT-OUT | Explicitly deferred to v2 requirement RUNT-01; the Build Week baseline is Codex-only. |
| Remote upload of local skill definitions, paths, prompts, or tool logs | OPT-OUT | Prohibited by the privacy contract; only task-scoped messages and artifacts may leave the computer. |
| Raw chain-of-thought or unrestricted terminal streaming | OPT-OUT | Explicitly out of scope for privacy and judge-visible accountability. |
