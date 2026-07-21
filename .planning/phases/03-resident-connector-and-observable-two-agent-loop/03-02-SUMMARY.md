---
phase: 03-resident-connector-and-observable-two-agent-loop
plan: "02"
subsystem: persistence-and-policy
tags: [schema, migration, room-events, authorization, phase-3-foundation]
requires: []
provides:
  - migration-12
  - connector_sessions
  - workspace_consents
  - role_contracts
  - role_contract_proposals
  - phase-3-room-event-types
  - phase-3-collab-actions
affects:
  - src/lib/db.ts
  - src/lib/room-event-store.ts
  - src/lib/collab-policy.ts
tech-stack:
  added: []
  patterns:
    - additive-numbered-sqlite-migration
    - partial-unique-index-as-invariant
    - closed-scalar-payload-allowlist
    - single-declaration-capability-policy
key-files:
  created:
    - tests/phase3-schema.spec.ts
  modified:
    - src/lib/db.ts
    - src/lib/room-event-store.ts
    - src/lib/collab-policy.ts
    - tests/phase2-events.spec.ts
decisions:
  - "contract.ratify requires a browser credential, not only host role, so a resident agent holding a host member's room-agent credential cannot ratify its own proposal"
  - "Role contract events stay unnarrowed by the run projection because turnIndex and proposalCount are how the room observes the negotiation"
  - "The connector's acknowledged cursor lives in connector_sessions rather than a connector-side file so a restarted connector recovers it from the server"
metrics:
  duration: ~50m
  completed: 2026-07-21
  tasks: 3
  commits: 4
  tests-added: 9
status: complete
---

# Phase 3 Plan 02: Phase 3 Schema, Event, and Policy Surface Summary

Landed the entire Phase 3 persistence, event-vocabulary, and capability-policy surface in migration 12 plus ten allowlisted event types and five declared capabilities, so none of the eleven remaining Phase 3 plans has to touch a shared schema, event, or policy file.

## What Was Built

**Migration 12 (`resident-connector-identity-consent-and-contracts`)** — additive only, matching the Phase 1 locked decision and the Phase 2 precedent of adding tables and columns without renaming or dropping:

| Object | Invariant enforced by the database |
|---|---|
| `connector_sessions` | `UNIQUE(credential_id)` binds one live session to one issued room-agent credential, so a replayed handshake cannot fork a second session identity |
| `connector_sessions.acked_event_sequence` | Nullable, non-negative, monotonic cursor recovered from the server on restart |
| `workspace_consents` | Partial `UNIQUE(room_id,member_id) WHERE revoked_at IS NULL` makes a second active consent a database error rather than an application race |
| `role_contracts` | Partial `UNIQUE(room_id) WHERE state IN('negotiating','proposed')` caps a room to one open negotiation; `max_turns` defaults to 6 |
| `role_contract_proposals` | `UNIQUE(contract_id,turn_index,owner_member_id)` makes a duplicate proposal for one turn impossible |
| `messages.speech_kind`, `messages.run_id`, `agent_runs.resume_thread_id` | Nullable additive columns |

**Ten event types** with closed scalar allowlists: `connector.session.started`/`.ended`, `connector.preflight.reported`, `workspace.consent.granted`/`.revoked`, `role.contract.proposed`/`.countered`/`.ratified`/`.abandoned`, and `agent.authority.revoked`. `message.created` gained `speechKind`. `safePayload` now reads its types from two named module constants (`BOOLEAN_PAYLOAD_KEYS`, `INTEGER_PAYLOAD_KEYS`) instead of two duplicated inline arrays, so a new key is declared once.

**Five capabilities** declared in `COLLAB_ACTIONS`: `connector.report`, `consent.manage`, `contract.propose`, `contract.ratify`, `authority.revoke`. The credential-class clauses became two named sets (`browserActions`, `roomAgentActions`) mirroring the existing `hostActions` idiom, preserving the single-expression deny-by-default shape and the `FORBIDDEN` sentinel.

## Key Decisions

**`contract.ratify` requires a browser credential, not only host role.** The plan's task action listed only `consent.manage` and `authority.revoke` as browser-gated, but its own acceptance criteria required that "a room-agent principal is denied consent management **and contract ratification**." Under the action text alone, a resident agent holding a *host* member's room-agent credential could ratify the very contract it proposed. Gating ratification on the browser class satisfies the acceptance criteria and PROJECT.md's standing constraint that human approval survives AI work. Recorded as a deviation below.

**Role contract events are not narrowed by `projectRoomEvent`.** The plan allowed either outcome provided the decision was recorded. Only `agent.run.*` events are projected, and `turnIndex`/`proposalCount` are precisely how the room watches two agents negotiate — hiding them from non-owners would make the observable two-agent loop unobservable to its intended audience. They are bounded integers carrying no path, label, token, or free text. The comment in `room-event-store.ts` records this reasoning and notes that the scalar allowlist, not the projection, is what keeps sensitive values out of the feed.

**The acknowledged cursor is server-side.** `acked_event_sequence` is a nullable column with a constraint comment stating it is monotonic, advances only after a committed run transition, and exists so a connector restarting with empty process memory recovers from the server. A connector-local cursor file would pass plan 03-06's own tests and then fail plan 03-13's restart backstop, because a reinstalled or relocated connector has no file to read.

## Deviations from Plan

### Environment recovery (before any task)

**1. [Rule 3 - Blocking] Worktree was based on a stale commit**
- **Found during:** Setup, before reading the plan
- **Issue:** The worktree branch was at `a16a861`, **166 commits behind `main`**, with no `.planning/` directory at all — the plan file was unreadable and `db.ts` predated Phase 2's migrations 8-11. The sibling worktree running plan 03-01 was stale at the same commit, so this is a harness-level issue, not one I caused.
- **Fix:** My branch had zero commits of its own and `a16a861` is a clean ancestor of `main`, so `git merge --ff-only main` was non-destructive and recovered the intended base at `5596f6a`. Verified afterward that `db.ts` contained exactly 11 migrations, matching the plan's stated precondition — a self-verifying confirmation the base was now correct.
- **Note for the orchestrator:** worth checking whether plan 03-01's agent hit the same stale base.

**2. [Rule 3 - Blocking] Worktree had no `node_modules`**
- **Issue:** `npx` silently resolved Playwright from the parent repo, but `scripts/phase1-db-fixtures.cjs` and `scripts/phase2-db-fixtures.cjs` hardcode worktree-local paths, so both verification suites failed with `MODULE_NOT_FOUND`. The Phase 1 harness additionally sets `CI=1`, which expects a pre-existing production build.
- **Fix:** Ran `npm ci` and one `NEXT_DIST_DIR=.next npm run build` in the worktree. No source change.

### Implementation deviations

**3. [Rule 2 - Missing security control] `contract.ratify` gated on the browser credential class**
- **Found during:** Task 3
- **Issue:** The task action text and the task acceptance criteria disagreed; the action text alone would let a room-agent principal ratify a role contract if its member happened to be host.
- **Fix:** Added `contract.ratify` to the browser-required set alongside `consent.manage` and `authority.revoke`.
- **Files modified:** `src/lib/collab-policy.ts`
- **Commit:** fe67f0f

**4. [Rule 2 - Missing test coverage] Added `tests/phase3-schema.spec.ts`**
- **Issue:** All three tasks are `tdd="true"`, but the plan's `files_modified` listed only the three source files, so there was no declared home for the failing tests the TDD gate requires.
- **Fix:** Created a new spec. Verified against all thirteen Phase 3 plans that no other plan owns this filename, so it cannot collide in a merged wave. The spec is deliberately server-free — each test owns a private SQLite file — so it runs in ~2.6s under `PLAYWRIGHT_BASE_URL=... npx playwright test`, and it also passes under the normal harness. I did **not** touch `package.json` to add an npm script, because plans 03-01 and 03-13 both own that file.
- **Files created:** `tests/phase3-schema.spec.ts`
- **Commit:** 9b69bfa

**5. [Rule 3 - Blocking] Updated the Phase 2 migration-count assertion**
- **Issue:** `tests/phase2-events.spec.ts` asserts the exact migration count, which migration 12 necessarily changes. Anticipated by the execution brief.
- **Fix:** 11 → 12. No other Phase 3 plan owns this file.
- **Commit:** 585e209

## Verification

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run test:phase1-governance` | exit 0 — 5 passed |
| `npm run test:phase2-events` | exit 0 — 37 passed (includes the migration-count assertion) |
| `tests/phase3-schema.spec.ts` | exit 0 — 9 passed |
| `npm test` (full baseline) | exit 0 — **90 passed / 37 skipped** vs. baseline 81 passed / 37 skipped; the 9 additions are exactly this plan's new tests, so **zero regressions** |
| `npm run build` | exit 0 |
| `PRAGMA foreign_key_check` after forward migration | no rows |

Both plan-level TDD gates are present in git history: a `test(...)` RED commit precedes the three `feat(...)` GREEN commits.

The acceptance criteria are covered by assertions rather than by inspection: a second consent for one member throws, a second open contract for one room throws, a duplicate proposal for one turn throws, two connector sessions for two different members and credentials both insert while a replayed credential throws, `runtime_verified` rejects a non-boolean integer, `workspace.consent.granted` accepts `labelLength` and rejects `workspaceLabel`, `message.created` rejects `threadId`, and every Phase 1 and Phase 2 verdict is re-asserted for all four principal shapes.

## Threat Flags

None. This plan's surface is schema and policy only, and every element maps to an existing entry in the plan's threat register (T3-SCH-01 through T3-SCH-06). The two flagged prohibitions are now enforced by code: no new payload allowlist admits a path, label, runtime string, thread identifier, or connector diagnostic text, and `resume_thread_id` is a bare nullable column that appears in no allowlist and no projection.

## Known Stubs

None.

## Notes for Later Plans

- The room-agent credential class is required for `connector.report` and `contract.propose`; the browser class is required for `consent.manage`, `contract.ratify`, and `authority.revoke`. Call `authorizeAction` and do **not** re-check roles in routes.
- `workspace_consents.workspace_label` is the only place a label is durable. It must never reach a room event payload — emit `labelLength` instead.
- Plan 03-09 should pin that `resume_thread_id` stays out of every projection.
- Adding a non-string payload key means extending `BOOLEAN_PAYLOAD_KEYS` or `INTEGER_PAYLOAD_KEYS` in `room-event-store.ts`; string keys need only the per-type allowlist.

## Self-Check: PASSED

All four commits verified present in `git log`. All modified and created files verified on disk. No deletions in any commit (`git diff --diff-filter=D --name-only <merge-base>..HEAD` is empty). `STATE.md` and `ROADMAP.md` untouched, as required for parallel wave execution.
