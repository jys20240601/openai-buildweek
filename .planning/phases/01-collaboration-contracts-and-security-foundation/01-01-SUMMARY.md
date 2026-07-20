---
phase: 01-collaboration-contracts-and-security-foundation
plan: "01"
subsystem: governance
tags: [sqlite, authorization, mcp, playwright, idempotency]

requires: []
provides:
  - Legacy-safe numbered SQLite migrations shared by every store
  - One server-derived authorization policy for REST and MCP room commands
  - Transactional membership review, removal, and replay-safe assignment
affects: [01-02-credentials-and-audit, 01-03-task-state-machine, phase-2-events]

tech-stack:
  added: []
  patterns: [central database migrations, server-derived principals, transactional idempotency]

key-files:
  created: [src/lib/db.ts, src/lib/collab-policy.ts, scripts/phase1-db-fixtures.cjs, tests/phase1-governance.spec.ts]
  modified: [src/lib/collab-store.ts, src/app/api/rooms/_shared.ts, src/app/api/mcp/route.ts]

key-decisions:
  - "Represent removal with removed_at plus the legacy-compatible rejected membership status, so old CHECK constraints migrate without a destructive table rebuild."
  - "Authorize only server-derived approved principals and return machine-readable denial codes through both REST and MCP."
  - "Serialize review, removal, and assignment with BEGIN IMMEDIATE and bind task replay to room, actor, and idempotency key."

patterns-established:
  - "Policy before command: adapters derive a principal, authorize a typed action, then invoke the shared domain command."
  - "Mutation recheck: consequential writes reload current membership inside the same short SQLite transaction."
  - "Replay receipt: identical assignment retries return the original task; mismatched reuse returns a conflict."

requirements-completed: [GOV-01, GOV-02, GOV-04, GOV-05]

coverage:
  - id: D1
    description: "Representative pre-Phase-1 users, sessions, posts, rooms, members, and artifacts survive numbered idempotent migrations."
    verification:
      - kind: integration
        ref: "tests/phase1-governance.spec.ts#migration preserves representative legacy rows and is idempotent"
        status: pass
    human_judgment: false
  - id: D2
    description: "Pending users cannot read protected work, while one approved decision unlocks access and replays stably."
    requirement: GOV-01
    verification:
      - kind: e2e
        ref: "tests/phase1-governance.spec.ts#pending protected reads stay denied and approval replay is stable"
        status: pass
    human_judgment: false
  - id: D3
    description: "Only approved active members can receive assignments; removal, races, and retries cannot create duplicate or stale authority."
    requirement: GOV-02
    verification:
      - kind: e2e
        ref: "tests/phase1-governance.spec.ts#removal blocks assignment replay and concurrent incompatible decisions"
        status: pass
      - kind: e2e
        ref: "tests/phase1-governance.spec.ts#assignment idempotency replay is stable"
        status: pass
    human_judgment: false
  - id: D4
    description: "Equivalent unauthorized task creation receives a stable FORBIDDEN outcome through REST and MCP."
    requirement: GOV-04
    verification:
      - kind: e2e
        ref: "tests/phase1-governance.spec.ts#REST MCP parity ignores Unicode authority claims"
        status: pass
    human_judgment: false
  - id: D5
    description: "Unicode and embedded role/scope claims remain untrusted content and cannot widen authority."
    requirement: GOV-05
    verification:
      - kind: e2e
        ref: "tests/phase1-governance.spec.ts#REST MCP parity ignores Unicode authority claims"
        status: pass
    human_judgment: false

duration: 24min
completed: 2026-07-20
status: complete
---

# Phase 1 Plan 01: Legacy-Safe Governance Summary

**Numbered SQLite migrations, one REST/MCP authorization policy, and transactional membership and assignment commands now enforce server-derived room authority.**

## Performance

- **Duration:** 24 min
- **Started:** 2026-07-20T06:38:09Z
- **Completed:** 2026-07-20T07:05:29Z
- **Tasks:** 3
- **Files modified:** 13

## Accomplishments

- Consolidated three independent SQLite initialization paths into one numbered, rerunnable migration owner while preserving representative legacy identities and rows.
- Added deny-by-default typed actions and server-derived principals shared by protected REST routes and MCP tools, including stable machine-readable denials.
- Made membership decisions, removal, assignment eligibility, concurrency, and idempotent task retries transactional and regression-tested.

## Task Commits

Each task was committed atomically:

1. **Task 1: Lock the governance journey with failing focused tests** - `db687d7` (test)
2. **Task 2: Make approval and protected reads a real shared-policy slice** - `1f09ce1` (feat)
3. **Task 3: Close removal, assignment, replay, and concurrency boundaries** - `b7aa946` (feat)

TDD evidence hardening: `9cacac1` (test)
Post-completion parallel-suite regression fix: `2585887` (fix)
Initial plan metadata: `671ca07` (docs)

## Files Created/Modified

- `src/lib/db.ts` - Owns the shared SQLite connection, configuration, and numbered migrations.
- `src/lib/collab-policy.ts` - Defines typed principals, actions, host-only permissions, and default denial.
- `src/lib/auth-store.ts` - Uses the central migrated database.
- `src/lib/post-store.ts` - Uses the central migrated database.
- `src/lib/collab-store.ts` - Implements server-derived principals and transactional governance commands.
- `src/app/api/rooms/_shared.ts` - Applies typed policy and stable REST error codes.
- `src/app/api/rooms/[code]/requests/[memberId]/review/route.ts` - Authorizes membership review explicitly.
- `src/app/api/rooms/[code]/members/[memberId]/route.ts` - Exposes host-only member removal.
- `src/app/api/rooms/[code]/tasks/route.ts` - Accepts idempotency identity and returns replay receipts.
- `src/app/api/mcp/route.ts` - Calls the same task command and emits equivalent structured denials.
- `scripts/phase1-db-fixtures.cjs` - Seeds isolated representative legacy state without package additions.
- `tests/phase1-governance.spec.ts` - Covers migration, protected reads, replay, races, removal, parity, and Unicode claims.
- `package.json` - Adds the focused governance test command.

## Decisions Made

- Kept the database synchronous and transaction scopes short for the documented small-room topology; no ORM or package was added.
- Used `removed_at` as the explicit removal boundary while retaining `rejected` in the legacy-constrained status column, avoiding a risky table rebuild.
- Made idempotency keys optional for backward-compatible callers, but authoritative when supplied: equal payloads replay and unequal payloads conflict.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Kept seeded migration data outside Playwright's cleared output directory**

- **Found during:** Task 1
- **Issue:** Playwright cleared the seeded database before the managed server opened it.
- **Fix:** Isolated Playwright artifacts in a nested output directory and forced a dedicated managed server.
- **Files modified:** `scripts/phase1-db-fixtures.cjs`
- **Verification:** The legacy migration test passed against the seeded `LEGACY` room.
- **Committed in:** `db687d7`

**2. [Rule 2 - Missing Critical] Added the task REST adapter to the assignment idempotency boundary**

- **Found during:** Task 3
- **Issue:** The plan action required replay identity and stable receipts, but the frontmatter file list omitted the existing task adapter.
- **Fix:** Parsed the optional idempotency key, called the shared command, and returned 200 for replay versus 201 for creation.
- **Files modified:** `src/app/api/rooms/[code]/tasks/route.ts`
- **Verification:** Assignment replay returns the original task ID with `replayed: true`.
- **Committed in:** `b7aa946`

**3. [Rule 2 - Missing Critical] Proved legacy artifact and live-session retention explicitly**

- **Found during:** Final self-check
- **Issue:** The representative schema included sessions and artifacts, but the fixture did not seed and assert both row classes.
- **Fix:** Added representative rows and migration-preservation assertions, including the exact migration count.
- **Files modified:** `scripts/phase1-db-fixtures.cjs`, `tests/phase1-governance.spec.ts`
- **Verification:** Full typecheck and all five governance tests pass.
- **Committed in:** `9cacac1`

**4. [Rule 1 - Regression] Isolated migration evidence from the managed Playwright server database**

- **Found during:** Post-completion full-suite gate
- **Issue:** The migration test hardcoded the focused wrapper's database path and bearer session, so a normal four-worker Playwright run used a different PID-scoped server database and failed with a 401 and an unreadable fixture path.
- **Fix:** Parameterized legacy fixture creation, seeded a Playwright-owned per-test database, and invoked the real migrator twice without coupling migration evidence to the shared web server.
- **Files modified:** `scripts/phase1-db-fixtures.cjs`, `tests/phase1-governance.spec.ts`
- **Verification:** `npm run test:phase1-governance` passes 5/5 and `npm test` passes 19/19 with 4 workers.
- **Committed in:** `2585887`

---

**Total deviations:** 4 auto-fixed (1 regression, 2 missing critical, 1 blocking)
**Impact on plan:** Each fix was required to exercise or expose the planned governance contract; no feature scope or dependency footprint expanded.

## Issues Encountered

- The legacy membership CHECK constraint cannot accept a new `removed` literal safely in place. An explicit `removed_at` boundary preserves legacy compatibility while authentication and assignment require both approved status and no removal timestamp.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Plan 01-02 can build independent credential revocation and append-only audit events on the shared migrated connection and typed principal boundary.
- No blockers; `.planning/config.json` and `graphify-out/` remain outside this plan's changes.

## Self-Check: PASSED

- Confirmed all task, evidence-hardening, regression-fix, and initial metadata commits exist in git history.
- Confirmed the central database, shared policy, fixture, and governance test files exist.
- Confirmed `npm run test:phase1-governance` passes 5/5 and `npm test` passes 19/19 with four workers.

---
*Phase: 01-collaboration-contracts-and-security-foundation*
*Completed: 2026-07-20*
