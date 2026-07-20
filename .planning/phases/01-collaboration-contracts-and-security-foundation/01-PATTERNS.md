# Phase 01 Pattern Map

**Mapped:** 2026-07-20  
**Purpose:** Reuse the current modular-monolith seams while moving authority and completion inward.

## Reusable Seams

| Concern | Existing seam | Phase 1 use |
|---------|---------------|-------------|
| Browser identity | `src/lib/auth-store.ts`: `currentUser`, hashed `auth_sessions`, `currentAgentUser` | Preserve cookie/GitHub identity; migrate each credential into an independently revocable session record. |
| Room principal | `src/lib/collab-store.ts`: `RoomAuth`; `src/app/api/rooms/_shared.ts`: `authorize` | Replace implicit token/role checks with a server-derived principal passed into a deny-by-default policy function. |
| Shared commands | REST routes and `src/app/api/mcp/route.ts` already call `collab-store` exports | Keep adapters thin; both transports must call the same policy and domain command for equivalent actions. |
| Transactions | `createRoom`, `joinPostRoom`, `exchangeRoomAgentLaunch`, `submitArtifact`, and `reviewArtifact` use `BEGIN IMMEDIATE` | Reload credential, active membership, assignee, and expected version inside the same short mutation/audit transaction. |
| Aggregate read | `src/lib/collab-store.ts`: `snapshot`, `getPostCollaborationSummary` | Add one canonical progress/completion projection and return it to all product surfaces. |
| Stable transport errors | `src/app/api/rooms/_shared.ts`: `fail`, `caught` | Translate typed domain failures into the same outcome class/status for REST and structured MCP errors. |
| Client room recovery | `src/components/live-room.tsx` restores room state and handles rejected/expired sessions | Consume server affordances/projection; never derive permissions or completion locally. |
| Reviewed artifacts | `submitArtifact`, `reviewArtifact`, `listPostArtifacts` | Treat artifact/review facts as completion gates; content is data and never authority. |

## Target Pattern

```text
REST route / MCP tool
  -> validate transport input
  -> authenticate credential into server principal
  -> authorize(action, principal, resource) [deny by default]
  -> shared typed command
  -> BEGIN IMMEDIATE
       reload credential + active membership
       validate version / owner / dependencies / transition
       mutate domain state
       append redacted audit event
     COMMIT
  -> canonical projection / stable failure
```

Suggested inward modules, adjusted to existing naming during implementation:

- `src/lib/db.ts`: one database configuration and numbered, idempotent migrations; test database factory.
- `src/lib/collab-policy.ts`: action enum, principal/resource contracts, explicit allow matrix, default deny.
- `src/lib/collab-commands.ts` or strengthened `collab-store.ts`: the only consequential mutation boundary.
- `src/lib/collab-projection.ts`: progress, completion state, and unmet gates from stored canonical facts.

Do not add a service process, ORM, queue, or distributed coordinator in Phase 1.

## Concrete Migration Rules

1. Centralize SQLite connection/pragmas without changing `OPENCOLLAB_DB_PATH`; numbered migrations must upgrade an existing representative database and be safe to rerun.
2. Preserve current hashes and valid sessions where possible. Store credential class, audience, subject, scope, purpose, expiry, revoked time, and redacted identifier; never persist or return raw credentials.
3. Multiple browser/agent/device sessions coexist. `revoke one` changes only its row; `revoke all` is an explicit wider command.
4. Membership, assignment, transition, and revocation decisions recheck current rows inside the mutation transaction.
5. Tasks gain approved owner, acceptance criteria, dependencies, legal transition state, optimistic version, and terminal reason.
6. Every consequential command appends an immutable audit row in the same transaction with actor, credential class, room, target, action, before/after version/state, outcome, request ID, and server time.
7. Audit reads are host-only and paginated; public output is out of scope.

## UI Consumers

- Remove progress authority from `src/components/post-detail.tsx` (`localStorage` and `completeNext`).
- Extend the `snapshot` shape consumed by `src/components/live-room.tsx` and `src/components/office.tsx`; render returned transition affordances and projection.
- Make `src/components/board.tsx`, post detail, Results, `src/components/post-artifacts.tsx`, and `src/app/me/page.tsx` use the same projection endpoint/type.
- Follow `01-UI-SPEC.md` for pending, denied, expired, stale, loading, empty, long-text, overflow, mobile, and fullscreen behavior.

## Verification Patterns

- One table-driven policy corpus runs through both REST and MCP adapters and compares outcome classes.
- Temporary file-backed SQLite fixtures cover empty schema, representative legacy schema, rerun migrations, and multiple connections.
- Concurrent promises/connections cover stale task versions, remove-vs-assign, revoke-vs-mutate, and duplicate submissions.
- Adversarial Korean/Unicode content may claim host/admin/tool authority but cannot affect policy inputs; audit serialization remains valid UTF-8 and secret-free.
- Browser tests complete the same task flow and assert equal progress/completion on board, post, room, Results, and My Page.

## Anti-Patterns to Reject

- Transport-specific authorization branches or role checks maintained separately in REST and MCP.
- Permission claims parsed from chat, post, artifact, review, model output, or tool output.
- A single rotating token per member/device family, or revoke-one implemented as global logout.
- State transitions or progress increments initiated only in React/localStorage.
- Audit logging after commit, mutable audit rows, raw token/body logging, or chain-of-thought capture.
- Sample/fabricated members, progress, tasks, or completion gates in production UI.

## Planner Notes

- The drift warning lists repository documents and generated files, not a conflicting application architecture; use the refreshed 2026-07-20 codebase map.
- No assumption delta was detected. Preserve all Phase 1 decisions D-01 through D-14.
- Phase 2 event delivery, Phase 3 resident execution, Phase 4 artifact revision UX, Phase 5 durable deployment, and Phase 6 scenario loops remain out of scope.
