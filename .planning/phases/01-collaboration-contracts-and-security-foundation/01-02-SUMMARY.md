---
phase: 01-collaboration-contracts-and-security-foundation
plan: "02"
subsystem: security
tags: [credentials, audit, sqlite, mcp, playwright, asvs]

requires: [01-01]
provides:
  - Independent hash-only browser, account-agent, room-agent, launch, and run credential sessions
  - Owner-scoped selected and explicit revoke-all lifecycle parity through REST and MCP
  - Host-only append-only redacted audit history with deterministic cursors and replay deduplication
affects: [01-03-task-state-machine, 01-04-live-room-governance, phase-2-events, phase-3-connectors]

tech-stack:
  added: []
  patterns: [metadata-bound credentials, hash-only bearer persistence, append-only audit ledger, stable sequence cursors]

key-files:
  created: [src/lib/credential-store.ts, src/lib/audit-store.ts, src/app/api/auth/credentials/route.ts, src/app/api/rooms/[code]/credentials/route.ts, src/app/api/rooms/[code]/audit/route.ts, tests/phase1-credentials-audit.spec.ts]
  modified: [src/lib/db.ts, src/lib/auth-store.ts, src/lib/collab-store.ts, src/lib/collab-policy.ts, src/app/api/mcp/route.ts, src/components/pixel-office-game.tsx, tests/live-room.spec.ts]

key-decisions:
  - "Treat every browser, account-agent, room-agent, launch, and future run credential as an independent row; rejoining never rotates a sibling session implicitly."
  - "Persist only SHA-256 bearer hashes and bounded non-secret metadata, then bind every authentication to class, audience, subject, purpose, scope, current expiry, consumption, and revocation state."
  - "Order room audit reads by an immutable SQLite sequence and allowlist state fields before serialization, excluding tokens, bodies, prompts, chat, and reasoning."

patterns-established:
  - "Selected revocation: lifecycle APIs require one credential ID unless the caller explicitly requests all owner-scoped credentials."
  - "Audit with mutation: consequential membership, assignment, credential, review, publication, and run-state records append inside the active SQLite transaction."
  - "Stable audit replay: room, action, outcome, and request identity collapse settled retries to one event."

requirements-completed: [GOV-03, GOV-06]

coverage:
  - id: D1
    description: "All credential classes coexist and authenticate only at the intended expiry, audience, subject, room, member, purpose, and scope boundary."
    requirement: GOV-03
    verification:
      - kind: integration
        ref: "tests/phase1-credentials-audit.spec.ts#credential classes bind expiry, audience, subject, purpose, and scope with hash-only storage"
        status: pass
    human_judgment: false
  - id: D2
    description: "Selected browser and room-agent revocation preserves sibling sessions, while REST and MCP expose the same redacted lifecycle identity."
    requirement: GOV-03
    verification:
      - kind: e2e
        ref: "tests/phase1-credentials-audit.spec.ts#selected browser and room-agent revocation leaves sibling sessions valid with REST MCP parity"
        status: pass
    human_judgment: false
  - id: D3
    description: "Audit rows reject update/delete, deduplicate replay, and paginate same-timestamp events by stable monotonic sequence."
    requirement: GOV-06
    verification:
      - kind: integration
        ref: "tests/phase1-credentials-audit.spec.ts#append-only audit deduplicates replay and paginates tied timestamps stably"
        status: pass
    human_judgment: false
  - id: D4
    description: "Only hosts can read redacted membership, assignment, credential, and run-control decisions through REST and MCP, with causal order and no canary leakage."
    requirement: GOV-06
    verification:
      - kind: e2e
        ref: "tests/phase1-credentials-audit.spec.ts#host-only room audit is redacted, causally ordered, and replay-safe across REST and MCP"
        status: pass
    human_judgment: false

duration: 25min
completed: 2026-07-20
status: complete
---

# Phase 1 Plan 02: Independent Credentials and Redacted Audit Summary

**Every credential class is independently revocable through one hash-only lifecycle, and hosts can inspect a redacted append-only audit ledger through equivalent REST and MCP surfaces.**

## Performance

- **Duration:** 25 min
- **Post-completion regression fix:** 8 min
- **Started:** 2026-07-20T07:13:16Z
- **Completed:** 2026-07-20T07:38:00Z
- **Tasks:** 3
- **Files modified:** 19

## Accomplishments

- Migrated legacy browser, account-agent, member, room-agent, and launch secrets into one credential table without storing raw bearer values or invalidating legacy sessions.
- Added owner-scoped list, selected revoke, and explicit revoke-all operations for account and room credentials, with REST/MCP parity and current-state rechecks.
- Added an immutable, bounded, host-only audit ledger for membership, assignment, credential, review, publication, authorization denial, and run-state decisions.
- Proved exact expiry, mismatch denial, sibling-session survival, audit replay, cursor stability, redaction canaries, causal ordering, and update/delete rejection.
- Made direct callouts visibly move a target even when it already occupies the rendezvous boundary, with one deterministic acknowledgement per call ID.

## Task Commits

Each task was committed atomically:

1. **Task 1: Lock credential and audit contracts with failing tests** - `3fec856` (test)
2. **Task 2: Add independent metadata-bound credential lifecycle** - `efd0ce5` (feat)
3. **Task 3: Add append-only host audit history** - `aeb931c` (feat)

Post-task contract and verification fixes: `488b1a6`, `9e8f8ab`, `9b85042`, `a6e21ab`

## Files Created/Modified

- `src/lib/credential-store.ts` - Issues, authenticates, consumes, lists, and independently revokes hash-only credentials.
- `src/lib/audit-store.ts` - Appends sanitized events, deduplicates replay, and serves stable newest-first cursor pages.
- `src/lib/db.ts` - Migrates legacy credentials and creates immutable indexed audit storage.
- `src/lib/auth-store.ts` - Moves browser and account-agent sessions behind the generic credential contract.
- `src/lib/collab-store.ts` - Moves room/launch tokens behind the contract and appends consequential audit events in command transactions.
- `src/app/api/auth/credentials/route.ts` - Exposes account owner lifecycle management.
- `src/app/api/rooms/[code]/credentials/route.ts` - Exposes room-member lifecycle management.
- `src/app/api/rooms/[code]/audit/route.ts` - Exposes bounded host-only audit pages.
- `src/app/api/mcp/route.ts` - Mirrors credential and audit operations for authenticated MCP callers.
- `tests/phase1-credentials-audit.spec.ts` - Covers lifecycle, ASVS boundaries, immutability, redaction, causality, and parity.
- `src/components/pixel-office-game.tsx` - Gives near-rendezvous call targets a deterministic visible sidestep and processes each call ID once per scene.
- `tests/live-room.spec.ts` - Locks the near-rendezvous movement boundary and full two-browser callout journey.

## Decisions Made

- Kept raw secrets one-time-return only. Database rows contain a SHA-256 hash plus bounded lifecycle metadata; listing APIs never return a hash or raw credential.
- Preserved old source tables only as migration compatibility inputs. All active authentication and new issuance now use the generic credential store.
- Used the audit sequence as the cursor and tie-breaker instead of timestamps, preventing same-timestamp page duplication or omission.
- Treated explicit agent-state changes as the current run-control decision surface; empty heartbeat refreshes do not create audit noise.

## ASVS Threat Closure

- **Credential theft/replay:** random 256-bit bearer values, SHA-256 persistence, timing-safe hash confirmation, exact expiry, consumption, revocation, audience, subject, room/member, purpose, and scope binding.
- **Cross-session revocation:** stable credential IDs and owner predicates prevent selected revocation from affecting sibling sessions.
- **Audit leakage:** a narrow scalar allowlist excludes tokens, hashes, bodies, prompts, chat content, review notes, and reasoning; canary assertions cover serialized output.
- **Audit tampering/replay:** update/delete triggers abort, command transactions append the matching event, uniqueness deduplicates settled retries, and indexed sequence cursors bound reads to 100 rows.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Added numbered schema migrations to the existing migration owner**

- **Found during:** Task 2
- **Issue:** Credential and audit tables were required by the plan but `src/lib/db.ts` was omitted from the frontmatter file list.
- **Fix:** Added migration 3 for legacy credential adoption and migration 4 for immutable audit storage.
- **Verification:** Legacy migration runs twice, preserves rows, and reports four applied migrations.
- **Committed in:** `efd0ce5`, `aeb931c`

**2. [Rule 1 - Regression] Replaced the obsolete single-room-token rotation assertion**

- **Found during:** Overall verification
- **Issue:** A prior recovery test expected rejoin to invalidate the active browser token, contradicting the locked independent-session decision.
- **Fix:** Proved rejoin returns a distinct sibling credential while both old and new sessions remain authorized.
- **Verification:** The recovery test and the 23-test parallel suite pass.
- **Committed in:** `488b1a6`

**3. [Rule 3 - Blocking] Stabilized one pre-existing Phaser visibility assertion under parallel load**

- **Found during:** Overall verification
- **Issue:** The canvas loaded in 1.6 seconds alone but twice exceeded the unrelated 5-second default under four-worker load.
- **Fix:** Applied the suite's established 15-second asynchronous UI budget to that one assertion.
- **Verification:** `npm test` passes 23/23 with four workers.
- **Committed in:** `9e8f8ab`

**4. [Rule 2 - Missing Critical] Audited explicit run-state decisions**

- **Found during:** Final requirement traceability review
- **Issue:** Membership, assignment, credential, review, and publication decisions were covered, but the current run-control surface was not explicit in the ledger.
- **Fix:** Made agent-state changes transactional and appended `run.state-changed` only when the state actually changes.
- **Verification:** The host audit test observes one redacted run-control event and no reasoning canary.
- **Committed in:** `9b85042`

**5. [Rule 1 - Regression] Made near-rendezvous callout movement deterministic**

- **Found during:** Post-merge independent verification
- **Issue:** `receiveCall` returned when the controlled target was within 12 pixels of its computed rendezvous, so an `@member` call could produce speech and a task without visible movement. Remote scenes also reapplied the same call on every member sync.
- **Fix:** Added a deterministic bounded 52-pixel perpendicular acknowledgement when the target is already near rendezvous and made every scene process each call ID once.
- **Files modified:** `src/components/pixel-office-game.tsx`, `tests/live-room.spec.ts`
- **Verification:** The complete live-room spec passes three consecutive times (6/6 including the focused boundary test), and `npm test` passes 24/24 with four workers.
- **Committed in:** `a6e21ab`

---

**Total deviations:** 5 auto-fixed (2 missing critical, 2 regressions, 1 blocking)
**Impact on plan:** All fixes enforce the planned credential/audit contract or keep its clean parallel verification reliable; no dependency or product-scope expansion was introduced.

## Issues Encountered

- The old `members.token_hash` column remains `NOT NULL` for legacy schema compatibility. New member rows receive a non-secret unique marker there; real bearer hashes live only in `credentials`.

## User Setup Required

None - no external service configuration or package installation required.

## Next Phase Readiness

- Plan 01-03 can use immutable audit receipts and credential-bound principals while implementing legal task transitions and canonical completion.
- No blockers; `.planning/config.json` and `graphify-out/` remain outside this plan's commits.

## Self-Check: PASSED

- Confirmed task and regression commits exist in git history.
- Confirmed credential, audit, REST route, MCP, migration, and focused test artifacts exist.
- Confirmed raw bearer values are absent from stored rows and redaction canaries are absent from audit serialization.
- Confirmed the full live-room spec passes three consecutive times (6/6) and `npm test` passes 24/24 with four workers.

---
*Phase: 01-collaboration-contracts-and-security-foundation*
*Completed: 2026-07-20*
