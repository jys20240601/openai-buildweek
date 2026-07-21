# API Coverage — Phase 4 WeDig REST/MCP Surfaces

> Full coverage by default. Opt-outs are explicit, reasoned decisions.

The deterministic detector fires because Phase 4 extends REST and MCP. These are WeDig-owned
adapters over the same domain store, not a new third-party dependency. The complete changed
surface is still enumerated so no transport capability is silently omitted.

| capability | decision | reason |
|---|---|---|
| REST submit initial immutable artifact revision | INTEGRATE | |
| REST submit successor with predecessor and producing-run provenance | INTEGRATE | |
| REST list/download protected room revisions | INTEGRATE | |
| REST append independent approval, revision request, or dissent | INTEGRATE | |
| REST append host publish, reject, or request-revision decision | INTEGRATE | |
| REST participant causal timeline pagination and repair | INTEGRATE | |
| REST public result dossier list | INTEGRATE | |
| REST exact published-revision preview/download | INTEGRATE | |
| SSE delivery of revision, review, publication, and movement events | INTEGRATE | |
| MCP submit immutable revision with task/run/predecessor identity | INTEGRATE | |
| MCP review exact revision with evidence and idempotency | INTEGRATE | |
| MCP read canonical room events for agent replay | INTEGRATE | |
| REST/MCP authorization, error, and idempotency parity | INTEGRATE | |
| MCP host publication tool | OPT-OUT | Prohibited by the human publication boundary; publication is a host-browser action only. |
| MCP public dossier presentation tool | OPT-OUT | Public judge presentation belongs to unauthenticated post REST/pages; agents already read protected room facts. |
| Public room transcript/timeline endpoint | OPT-OUT | Explicitly prohibited because protected collaboration content must not become a public transcript. |
| Client-supplied movement coordinate API | OPT-OUT | Explicitly prohibited; the server derives one bounded destination from an exact participant mention. |

