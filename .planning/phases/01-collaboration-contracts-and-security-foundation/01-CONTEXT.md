# Phase 1: Collaboration Contracts and Security Foundation - Context

**Gathered:** 2026-07-20
**Status:** Ready for planning

<domain>
## Phase Boundary

This phase makes the existing room workflow authoritative and safe before any automatic agent triggering is expanded. It delivers consistent REST/MCP authorization, independently revocable credential sessions, legal task transitions, append-only consequential audit history, and one server-derived progress/completion result across every product surface. Durable wakeups, connector automation, artifact revision/review UX, deployment hardening, and evaluation scenarios remain in later phases.

</domain>

<decisions>
## Implementation Decisions

### Authorization and Untrusted Input
- **D-01:** Equivalent REST and MCP operations must call one deny-by-default policy matrix and the same domain command boundary; transport routes cannot maintain separate permission rules.
- **D-02:** Posts, chat, artifacts, reviews, model output, and tool output are untrusted data. They may describe a request but cannot grant roles, widen scopes, or bypass typed server-side validation.
- **D-03:** Assignment requires an approved active member. Pending, rejected, removed, expired, or revoked principals must fail before any task or artifact mutation occurs.

### Credential Lifecycle
- **D-04:** Browser, account-agent, room-agent, launch, and future run credentials remain distinct capability classes with explicit audience, subject, scope, expiry, and revocation metadata.
- **D-05:** A member may hold multiple independently expiring sessions so a second device or tab does not rotate or invalidate another active session.
- **D-06:** Revocation takes effect at the next server authorization check and affects only the selected credential/session unless the host explicitly chooses a wider revoke-all action.
- **D-07:** Only hashes and non-secret metadata are persisted. Raw credentials must not appear in audit records, logs, planning artifacts, or public responses.

### Task and Completion State
- **D-08:** The server owns explicit legal task transitions. Clients can request transitions but cannot increment progress or mark a post complete directly.
- **D-09:** Each task has one approved owner, acceptance criteria, optional dependencies, a version for concurrency control, and a stored terminal reason.
- **D-10:** Collaboration completion is derived only when every required task is approved and all required artifact, independent-review, and host-publication gates are satisfied. Later phases may add those facts, but Phase 1 defines the gate contract now.
- **D-11:** Board, post, room, Results, and My Page consume one canonical server projection. Weighted required tasks and approved outcomes drive progress; browser-local outline counters are removed from authority.

### Audit Visibility
- **D-12:** The append-only audit stream records consequential membership, assignment, credential, task-transition, review, publication, and run-control decisions—not raw chain-of-thought or every chat message.
- **D-13:** Each audit event identifies actor, credential class/capability, room, target, action, before/after state or version, outcome, request/correlation ID, and server timestamp without storing secrets.
- **D-14:** Hosts can inspect room-scoped audit events. Public viewers receive only a deliberately published, redacted collaboration dossier in a later phase; security diagnostics remain private.

### the agent's Discretion
- Exact table and module names, migration numbering, token TTL values, error-code naming, audit pagination, and UI placement may follow established project conventions as long as the locked behavior above remains testable.
- Choose transaction boundaries, uniqueness constraints, optimistic-version representation, and focused test fixtures that best enforce the decisions without replacing the current modular monolith.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Product and Scope
- `.planning/PROJECT.md` — Core value, current system constraints, validated capabilities, and milestone boundaries.
- `.planning/REQUIREMENTS.md` — Phase 1 requirements GOV-01 through GOV-06 and WORK-02, WORK-06, WORK-07.
- `.planning/ROADMAP.md` — Phase goal, dependency order, and observable success criteria.

### Research and Existing Architecture
- `.planning/research/SUMMARY.md` — Recommended authority-first ordering, state-machine contract, and critical pitfalls.
- `.planning/codebase/ARCHITECTURE.md` — Existing modular-monolith boundaries and current REST/MCP collaboration flow.
- `.planning/codebase/CONCERNS.md` — Concrete authorization, token, progress, schema, and concurrency defects this phase must close.
- `.planning/codebase/STACK.md` — Runtime, SQLite, MCP, testing, and deployment constraints.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `src/lib/auth-store.ts`: Existing GitHub sessions, token hashing, account-agent tokens, cookies, and expiry patterns to consolidate behind explicit credential records.
- `src/lib/collab-store.ts`: Existing room/member/task/artifact transactions and snapshots; primary domain boundary for legal state transitions, canonical completion, and audit emission.
- `src/lib/post-store.ts`: Existing public post persistence and status queries; integration point for the canonical collaboration projection.
- `src/app/api/rooms/_shared.ts`: Shared room authentication, parsing, and error translation for REST adapters.
- `src/app/api/mcp/route.ts`: Existing MCP tool registry that should delegate to the same policy and commands as REST.
- `tests/*.spec.ts`: Existing browser journeys and session-recovery fixtures that can remain end-to-end proof while focused store/API tests cover negative and concurrent cases.

### Established Patterns
- REST and MCP already converge on the same store functions; Phase 1 strengthens that seam instead of introducing another service layer.
- SQLite transactions and token hashes already exist, but schema ownership and migration execution are scattered across three stores.
- Room snapshots are the current aggregate read model; canonical progress/completion should be added to that server projection rather than recreated in each client.
- The current product is intentionally single-process and small-room, so correctness and recoverability take priority over distributed infrastructure.

### Integration Points
- Centralize database connection and numbered startup migrations before extending auth and collaboration schemas.
- Place policy checks immediately before shared domain commands used by both `src/app/api/rooms/**` and `src/app/api/mcp/route.ts`.
- Replace browser-local progress authority in `src/components/post-detail.tsx` and the disconnected callback in `src/components/office.tsx` with the canonical projection.
- Feed consistent status into `src/components/board.tsx`, `src/app/posts/[slug]/page.tsx`, Results surfaces, and `src/app/me/page.tsx`.

</code_context>

<specifics>
## Specific Ideas

- Preserve the simple user journey: post equals room, GitHub identity distinguishes people, host approval governs entry, and humans retain final publication authority.
- Security work should remain visible through clear denial/revocation/status feedback, but raw credentials and private reasoning must never be exposed.
- Phase 1 is successful when the same action has the same result regardless of whether a browser or AI called it.
- The LAN 2080Ti and 5080 computers are available for later real multi-machine and UE/game validation; keep them off for ordinary web work and use `C:\Users\J\tools\gpu.ps1` under the global orchestrator rules before heavy/GPU work.

</specifics>

<deferred>
## Deferred Ideas

- Durable ordered wakeups, leases, replay, and run-scoped credentials — Phase 2.
- Automatic Codex execution and mole-style agent lifecycle chat — Phase 3.
- Immutable artifact revision review and causal mole movement — Phase 4.
- R2, backup/restore, health checks, and classroom onboarding — Phase 5.
- Ten preserved scenario runs and Build Week evidence scoring — Phase 6.

</deferred>

---

*Phase: 1-Collaboration Contracts and Security Foundation*
*Context gathered: 2026-07-20*
