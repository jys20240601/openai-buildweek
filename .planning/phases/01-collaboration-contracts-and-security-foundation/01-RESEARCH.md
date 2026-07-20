# Phase 1: Collaboration Contracts and Security Foundation - Research

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Equivalent REST and MCP operations must call one deny-by-default policy matrix and the same domain command boundary; transport routes cannot maintain separate permission rules.
- **D-02:** Posts, chat, artifacts, reviews, model output, and tool output are untrusted data. They may describe a request but cannot grant roles, widen scopes, or bypass typed server-side validation.
- **D-03:** Assignment requires an approved active member. Pending, rejected, removed, expired, or revoked principals must fail before any task or artifact mutation occurs.
- **D-04:** Browser, account-agent, room-agent, launch, and future run credentials remain distinct capability classes with explicit audience, subject, scope, expiry, and revocation metadata.
- **D-05:** A member may hold multiple independently expiring sessions so a second device or tab does not rotate or invalidate another active session.
- **D-06:** Revocation takes effect at the next server authorization check and affects only the selected credential/session unless the host explicitly chooses a wider revoke-all action.
- **D-07:** Only hashes and non-secret metadata are persisted. Raw credentials must not appear in audit records, logs, planning artifacts, or public responses.
- **D-08:** The server owns explicit legal task transitions. Clients can request transitions but cannot increment progress or mark a post complete directly.
- **D-09:** Each task has one approved owner, acceptance criteria, optional dependencies, a version for concurrency control, and a stored terminal reason.
- **D-10:** Collaboration completion is derived only when every required task is approved and all required artifact, independent-review, and host-publication gates are satisfied. Later phases may add those facts, but Phase 1 defines the gate contract now.
- **D-11:** Board, post, room, Results, and My Page consume one canonical server projection. Weighted required tasks and approved outcomes drive progress; browser-local outline counters are removed from authority.
- **D-12:** The append-only audit stream records consequential membership, assignment, credential, task-transition, review, publication, and run-control decisions—not raw chain-of-thought or every chat message.
- **D-13:** Each audit event identifies actor, credential class/capability, room, target, action, before/after state or version, outcome, request/correlation ID, and server timestamp without storing secrets.
- **D-14:** Hosts can inspect room-scoped audit events. Public viewers receive only a deliberately published, redacted collaboration dossier in a later phase; security diagnostics remain private.

### the agent's Discretion
- Exact table and module names, migration numbering, token TTL values, error-code naming, audit pagination, and UI placement may follow established project conventions as long as the locked behavior above remains testable.
- Choose transaction boundaries, uniqueness constraints, optimistic-version representation, and focused test fixtures that best enforce the decisions without replacing the current modular monolith.

### Deferred Ideas (OUT OF SCOPE)
- Durable ordered wakeups, leases, replay, and run-scoped credentials — Phase 2.
- Automatic Codex execution and mole-style agent lifecycle chat — Phase 3.
- Immutable artifact revision review and causal mole movement — Phase 4.
- R2, backup/restore, health checks, and classroom onboarding — Phase 5.
- Ten preserved scenario runs and Build Week evidence scoring — Phase 6.
</user_constraints>

**Researched:** 2026-07-20
**Domain:** Authorization, credential lifecycle, workflow state, audit, and canonical projections in a Next.js/SQLite modular monolith
**Confidence:** HIGH for project-specific direction; MEDIUM for exact schema and test-runner details

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| GOV-01 | A host can approve or reject a pending collaborator, and an unapproved collaborator cannot read or mutate protected room work. | Central membership predicates and negative transport tests. |
| GOV-02 | A host can assign work only to approved room members, and removed or rejected members immediately lose room authority. | Recheck active membership inside every protected command transaction. |
| GOV-03 | A user can revoke browser, account-agent, room-agent, and run credentials independently, with each credential limited by expiry, audience, room, member, and purpose. | Credential records replace the single rotating member token. |
| GOV-04 | A user receives the same deny-by-default authorization result for an equivalent operation through REST and MCP. | One policy matrix and one command layer serve both adapters. |
| GOV-05 | Posts, chat, artifacts, reviews, and tool output are treated as untrusted data and cannot grant permissions or bypass server-side policy. | Narrow typed command inputs ignore authority claims in content. |
| GOV-06 | A host can inspect an append-only audit record of membership, assignment, credential, review, publication, and run-control decisions. | Consequential commands append redacted audit rows transactionally. |
| WORK-02 | A host or authorized AI can create a task with one owner, acceptance criteria, dependencies, and only legal queued-to-terminal state transitions. | Explicit transition table, approved owner check, dependency validation, and expected version. |
| WORK-06 | Board, post, room, Results, and My Page show the same progress and completion derived from approved canonical tasks and artifacts. | One server projection replaces browser-local counters and divergent status queries. |
| WORK-07 | A collaboration can reach completion only after required task, artifact, independent-review, and host-approval gates are satisfied. | Gate contract reports unmet later-phase facts instead of bypassing them. |
</phase_requirements>

## Summary

Phase 1 should harden the existing modular monolith, not add a second service layer or distributed coordinator. REST and MCP already converge on store operations; the planner should make that seam explicit through a shared policy evaluator and command boundary, with SQLite transactions enforcing current membership, credential, transition, version, audit, and projection invariants. [VERIFIED: 01-CONTEXT.md; AGENTS.md]

The first dependency is deterministic database ownership: three stores currently open and mutate one SQLite database during requests. Centralized connection configuration plus numbered startup migrations make every later schema and concurrency task testable. [VERIFIED: CONCERNS.md]

**Primary recommendation:** Implement persistence and command invariants from the center outward, then make every REST, MCP, and UI surface a thin consumer of those canonical results. [VERIFIED: SUMMARY.md; 01-CONTEXT.md]

## Architectural Responsibility Map

| Capability | Primary tier | Integration tier | Rationale |
|------------|--------------|------------------|-----------|
| Database lifecycle and migrations | Persistence | Stores | One owner must configure WAL, foreign keys, timeout, schema version, and test resets. |
| Authorization and credentials | Domain + persistence | REST/MCP adapters | Server-derived principals and current credential metadata feed deny-by-default policy. |
| Task lifecycle and audit | Collaboration domain | REST/MCP adapters | Transitions and their audit decisions commit together. |
| Progress/completion | Read-model projection | Board/post/room/Results/My Page | Clients render one server-derived value and never advance it locally. |

## Standard Stack

Use the locked stack already present: Node.js 22, TypeScript 5.9.3 strict mode, Next.js 16.2.10/React 19.2.7, `node:sqlite`, Zod 4.4.3 at MCP boundaries, the MCP server adapter, and Playwright 1.61.1. [VERIFIED: AGENTS.md]

Do not require a new runtime dependency for Phase 1. Add focused unit/API coverage with Node's built-in test runner if it fits current scripts, or introduce the already-researched Vitest harness only as an explicit Wave 0 task after verifying the package and lockfile; the architecture does not depend on that choice. [VERIFIED: SUMMARY.md; AGENTS.md]

## Architecture Patterns

**One policy-command path:** `REST route or MCP tool -> parse/authenticate -> policy(action, principal, resource) -> command(auth, typed input) -> transaction -> adapter result`. Policy inputs are server-derived credential class, scope, audience, room, membership state, role, action, and target; user/model content is data only. [VERIFIED: 01-CONTEXT.md]

**Transactional consequential command:** inside one short `BEGIN IMMEDIATE` transaction, reload credential and membership; enforce policy; validate version/dependencies; mutate; append audit; update projection; commit. Failure uses a stable sentinel and leaves no partial success. [VERIFIED: AGENTS.md; SUMMARY.md]

**Canonical completion projection:** return `progress`, `completionState`, and explicit unmet gates. Required task weight follows the approved-state rule; artifact, independent-review, and publication remain unmet until later phases add qualifying facts. [VERIFIED: 01-CONTEXT.md; ROADMAP.md]

## Concrete Integration Points

- `src/lib/auth-store.ts`: credential metadata, hashing, expiry, last-use, revoke-one/revoke-all, and GitHub-session compatibility. [VERIFIED: 01-CONTEXT.md]
- `src/lib/collab-store.ts`: membership commands, approved owners, task transitions/versions, projection, and transactional audit. [VERIFIED: 01-CONTEXT.md; CONCERNS.md]
- `src/lib/post-store.ts`: consume canonical collaboration status instead of independently deciding completion. [VERIFIED: CONCERNS.md]
- `src/app/api/rooms/_shared.ts`, `src/app/api/rooms/**`, and `src/app/api/mcp/route.ts`: create principals, invoke shared actions/commands, and translate stable failures. [VERIFIED: AGENTS.md]
- `src/components/live-room.tsx`, `post-detail.tsx`, `office.tsx`, `board.tsx`, post/Results pages, and `src/app/me/page.tsx`: delete local authority and render projection, version, revocation, denial, and audit data. [VERIFIED: 01-CONTEXT.md; CONCERNS.md]

## Recommended Implementation Order

1. Centralize SQLite ownership/test factory and numbered migrations; preserve the database path and single process. [VERIFIED: CONCERNS.md]
2. Define principal, credential, action/policy, audit, task-state, and completion-projection contracts. [VERIFIED: 01-CONTEXT.md]
3. Migrate to multiple hashed credential sessions with expiry/revocation/audience/scope checks. [VERIFIED: 01-CONTEXT.md]
4. Route REST and MCP through one policy matrix and shared membership/task commands. [VERIFIED: ROADMAP.md]
5. Add approved owners, criteria, dependencies, legal transitions, terminal reason, and optimistic versions. [VERIFIED: REQUIREMENTS.md]
6. Append redacted audit decisions transactionally, then expose host-only pagination. [VERIFIED: 01-CONTEXT.md]
7. Replace every local status/progress derivation with the canonical projection and run the phase gate. [VERIFIED: CONCERNS.md]

## Don't Hand-Roll / Scope Guards

Use `node:crypto` hashes, existing TypeScript/Zod validation, SQLite transactions/constraints/versions, a shared action policy, and one server projection. Do not build plaintext token stores, content-driven permissions, transport-specific role rules, or UI-owned completion. [VERIFIED: AGENTS.md; 01-CONTEXT.md]

Do not add event outboxes, wakeups, leases, replay cursors, connector auto-start, R2, or revision UX in this phase. [VERIFIED: 01-CONTEXT.md]

## Common Pitfalls and Risks

- Preserve or explicitly replace valid sessions during migration; test a representative existing database. [VERIFIED: CONCERNS.md]
- Reload credential, active membership, assignee status, and expected version inside the mutation transaction. [VERIFIED: 01-CONTEXT.md; CONCERNS.md]
- Drive REST/MCP parity from one policy corpus; never let raw content or credentials enter audit data. [VERIFIED: REQUIREMENTS.md]
- Treat missing artifact/review/publication facts as unmet gates and remove all client shadow counters. [VERIFIED: REQUIREMENTS.md; CONCERNS.md]
- Move rules inward in small vertical slices so the public demo and modular-monolith boundaries remain stable. [VERIFIED: AGENTS.md]

## Validation Architecture

### Test layers and commands

| Layer | Purpose | Quick command | Full command |
|-------|---------|---------------|--------------|
| Unit/store | Migrations, policy matrix, credentials, transitions, gates, audit redaction | `npm run test:unit -- --runInBand` | `npm run test:unit` |
| API contract | REST/MCP parity, sanitized errors, revoked/removed principals, optimistic conflicts | `npm run test:api -- --runInBand` | `npm run test:api` |
| Browser E2E | Host governance, multi-tab sessions, audit visibility, and cross-surface projection | `npx playwright test tests/session-recovery.spec.ts tests/live-room.spec.ts --workers=1` | `npm run test:e2e` |
| Static/build | Strict types and production integration | `npm run typecheck` | `npm run typecheck && npm run build` |

The `test:unit` and `test:api` scripts/files are Wave 0 gaps unless the planner confirms they were added by another active plan; current mapped coverage is browser E2E only. [VERIFIED: CONCERNS.md; AGENTS.md]

### Requirement-to-test map

| Requirements | Automated proof |
|--------------|-----------------|
| GOV-01, GOV-02 | Table-driven pending/rejected/removed/approved read and mutation cases; assignment/removal race. |
| GOV-03 | Multi-session independence, expiry, audience/scope mismatch, revoke-one, and explicit revoke-all cases. |
| GOV-04 | The same policy scenario corpus invoked through REST and MCP with equivalent outcome classes. |
| GOV-05 | Adversarial content that claims host/admin/tool authority cannot change policy inputs or effects. |
| GOV-06 | Consequential success/denial audit shape, append-only behavior, host-only reads, secret-redaction assertions. |
| WORK-02 | Every legal/illegal transition, owner approval, dependency rule, terminal reason, stale version conflict. |
| WORK-06, WORK-07 | Seeded gate combinations plus E2E agreement across board, post, room, Results, and My Page. |

### Fixtures and deterministic sampling

- Use temporary file-backed SQLite/artifact paths and migrate both empty and representative pre-Phase-1 schemas. [VERIFIED: SUMMARY.md]
- Matrix host/member, membership states, credential states/classes, transitions, forbidden actions, and both transports. [VERIFIED: 01-CONTEXT.md; REQUIREMENTS.md]
- Coordinate two connections/promises for stale-version, removal/assignment, and revoke/mutate races. [VERIFIED: CONCERNS.md]

### Sampling cadence

- **Per task:** relevant unit/store or API file plus `npm run typecheck`; target under 30 seconds.
- **Per wave:** full unit/API suites, then focused Playwright governance/session/projection specs with one worker.
- **After schema/auth changes:** legacy migration, multi-tab recovery, revoke-one isolation, and secret-redaction assertions.
- **Phase gate:** `npm run typecheck && npm run build && npm run test:unit && npm run test:api && npm run test:e2e` on Node.js 22.
- **Manual acceptance:** one host plus two GitHub identities approve/reject/remove/assign/revoke/audit/transition and compare all five surfaces without recording secrets.

### Wave 0 gaps

- Add focused unit/API scripts, isolated DB/artifact plus legacy-schema fixtures, and one REST/MCP policy corpus. [VERIFIED: CONCERNS.md; REQUIREMENTS.md]
- Extend E2E for independent multi-tab sessions and task-to-cross-surface completion. [VERIFIED: CONCERNS.md]

## Security Domain

Enforce distinct hashed credential classes with expiry/audience/subject/scope/purpose/revocation; deny-by-default access from server-derived principals; active-membership checks; narrow typed inputs; existing `node:crypto`; and consequential redacted audit metadata only. [VERIFIED: 01-CONTEXT.md; AGENTS.md]

## Project Constraints (from AGENTS.md)

Preserve Next.js/React/Phaser/MCP, shared store boundaries, Node.js 22, Windows compatibility, and single-process small-room deployment. Never commit secrets/tokens/databases/private artifacts; retain distinct identities/capabilities, human publication approval, `wedig.dev` availability, strict TypeScript, stable errors, short transactions, and structured MCP failures. [VERIFIED: AGENTS.md]

## Assumptions and Open Questions

- **MEDIUM:** TTLs, audit page size, SQL names, and test runner are planner choices; tests should specify behavior, not arbitrary values. [VERIFIED: 01-CONTEXT.md]
- Confirm whether anonymous legacy room endpoints remain and how historical task states map; retained unknowns must be isolated or fail closed. [VERIFIED: CONCERNS.md]

## Sources

- `01-CONTEXT.md`, `.planning/REQUIREMENTS.md`, `.planning/ROADMAP.md` — locked scope and Phase 1 behavior. [HIGH]
- `.planning/research/SUMMARY.md`, `.planning/codebase/CONCERNS.md`, `AGENTS.md` — ordering, observed defects, stack, architecture, and verification constraints. [MEDIUM-HIGH]

## Metadata

**No external research or package installation was performed.** This phase is a brownfield contract-hardening effort whose plan should validate local behavior rather than broaden the stack. **Valid until:** implementation materially changes the listed seams or Phase 1 decisions are revised.
