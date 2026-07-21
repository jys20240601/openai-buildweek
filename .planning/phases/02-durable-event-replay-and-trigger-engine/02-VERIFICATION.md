---
phase: 02-durable-event-replay-and-trigger-engine
verified: 2026-07-21T05:10:00Z
status: passed
score: 13/13 must-haves verified
behavior_unverified: 0
overrides_applied: 2
re_verification: null
gaps: []
deferred:
  - finding: "WR-03 — listAgentRuns takes BEGIN IMMEDIATE on the shared singleton connection, polled at 1 Hz per open tab"
    decision: "Accepted for the documented small-LAN/classroom scale"
    accepted_by: "jys20240601"
    accepted_at: "2026-07-21T05:40:00Z"
    rationale: "No Phase 2 must_have is unmet. The project constraint scopes this deployment to small rooms and classroom trials, not internet-scale concurrency. Revisit if the judging window is expected to draw many concurrent tabs."
overrides:
  - must_have: "Lease expiring amber label 연결 확인 중"
    reason: "The server projects only active/expired/inactive/unclaimed. Deriving an 'expiring' state client-side would be exactly the clock-based inference Phase 2 removed, and would conflict with the 02-11 prohibition against client timers driving run state. If wanted, 'expiring' must be added to the SERVER projection in a later phase."
    accepted_by: "jys20240601"
    accepted_at: "2026-07-21T05:40:00Z"
  - must_have: "12 flagged prohibitions formally status: unverified"
    reason: "Signed off on the verifier's per-prohibition evidence recorded in unverified_prohibitions: all 12 judged upheld, 10 carrying direct passing negative-test evidence and 2 resting on judgment plus concrete diff/grep evidence. Accepted as part of advancing to Phase 3 rather than re-derived independently."
    accepted_by: "jys20240601"
    accepted_at: "2026-07-21T05:40:00Z"
human_verification:
  - test: "Decide whether the missing amber `연결 확인 중` (lease-expiring) label is accepted as a permanent deviation from 02-UI-SPEC.md line 125, or scheduled as follow-up work."
    expected: "Either an `overrides:` entry is added to this file accepting the server-truth-only lease projection (active/expired/inactive/unclaimed), or a Phase 3 backlog item is opened to add an `expiring` value to the SERVER projection (never a client clock inference)."
    why_human: "Product/design tradeoff. The executor's reasoning is sound — computing `expiring` client-side is exactly the clock-based inference this phase removed, and the 02-11 prohibition forbids client timers driving run state. But the UI-SPEC explicitly names the label, so the contract and the code disagree and only a human can pick which one changes."
  - test: "Decide whether deferred review finding WR-03 (`listAgentRuns` takes `BEGIN IMMEDIATE` on the shared singleton connection, polled at 1 Hz per open tab) is acceptable for the Build Week judging window."
    expected: "Either accepted for the documented small-LAN scale, or the lease sweep is split into its own short transaction and the client re-cadenced to SSE before judging."
    why_human: "Load/robustness judgment against the project constraint 'keep wedig.dev continuously reachable during the judging window'. No Phase 2 must_have is unmet, so this cannot be auto-classified as a gap, but the risk is real and depends on expected concurrent tab count."
  - test: "Human sign-off on the 12 prohibitions declared `status: unverified, flagged: true` across plans 02-01, 02-07, 02-08, 02-10, 02-11, and 02-12."
    expected: "Each prohibition is confirmed upheld and its status advanced from `unverified`, or a specific counterexample is raised."
    why_human: "Prohibitions are negative (must-NOT) claims. This verifier's per-prohibition verdicts below are NON-AUTHORITATIVE LLM-judge findings. 10 of 12 carry direct passing negative-test evidence and 2 are judgment-only; none may be silently absorbed into a green verdict."
unverified_prohibitions:
  - statement: "Transient SSE presence/listener memory must not become the canonical event store or ordering authority."
    plan: "02-01"
    judge_verdict: upheld
    evidence: "test-tier — `room_events` is the sole ordered store with `UNIQUE(room_id,sequence)`; sequence allocated by `UPDATE rooms SET event_sequence=event_sequence+1 ... RETURNING` inside the mutation transaction (room-event-store.ts:108). `notifyCommittedRoomEvents` fires only post-COMMIT. Restart backstop passes."
    flagged: true
  - statement: "Durable event payloads must not contain credentials, local paths, private reasoning, or raw tool output."
    plan: "02-01"
    judge_verdict: upheld
    evidence: "test-tier — `safePayload` (room-event-store.ts:63) rejects any key outside a per-type allowlist; `message.created` carries only `bodyLength`. `storeCommandReceipt` additionally rejects any receipt JSON matching /token|secret|password|localPath|reasoning|rawOutput/i (command-receipt-store.ts:31). Backstop T2-BCK-03 passes."
    flagged: true
  - statement: "A reconnect must not silently skip a gap, accept an ahead cursor, or advance acknowledgement before event application."
    plan: "02-07"
    judge_verdict: upheld
    evidence: "test-tier — `readRoomEventRange` returns an explicit repair for missing/invalid/ahead/gap (room-event-store.ts:136-145) with contiguity checked per index; `acknowledgeRoomEvents` rejects CURSOR_AHEAD and enforces `expectedVersion` monotonicity. Client advances `appliedCursor` only inside `applyRoom` after state is applied (live-room.tsx:241)."
    flagged: true
  - statement: "SSE listener memory must not be required to recover committed room changes after process restart."
    plan: "02-07"
    judge_verdict: upheld
    evidence: "test-tier — held-out restart fixture in phase2-backstop.spec.ts restarts the server with empty listener maps and replays from SQLite. Passes."
    flagged: true
  - statement: "A stale, expired, revoked, or replaced connector must not retain or recover active claim authority after losing its fence."
    plan: "02-08"
    judge_verdict: upheld
    evidence: "test-tier — closed by the CR-03 fix. `authenticateAgentRunRequest` now rejects revoked/consumed/expired credentials (agent-run-store.ts:279); `commandAgentRun` authorizes before the receipt lookup (agent-run-store.ts:293-307). `active_credential_id` is UNIQUE in schema. Backstop T2-BCK-07 passes."
    flagged: true
  - statement: "Prompt, chat, artifact, or tool-output text must not authorize a wakeup, broaden targets, or increase a causal budget."
    plan: "02-10"
    judge_verdict: upheld
    evidence: "test-tier — all four `routeWakeups` call sites pass canonical DB record fields (`task.ownerMemberId`, validated `assignments[].ownerMemberId`, `approvedHostIds()`, `artifact.member_id`); none pass message/artifact bodies. `deriveWakeupTargets` discards anything failing `/^[A-Za-z0-9._:-]{1,200}$/`. Budgets come from `RUN_BUDGET_DEFAULTS` and row columns only. Backstop T2-BCK-02 passes."
    flagged: true
  - statement: "An agent's own ordinary chatter or control-plane event must not wake that same agent into an unbounded loop."
    plan: "02-10"
    judge_verdict: upheld
    evidence: "test-tier — ordinary `message.created` (collab-store.ts:784-787) calls no routing at all; `deriveWakeupTargets` drops `targetMemberId===actor` (agent-router.ts:53); causation depth is inherited from the actor's active run and charged per hop (collab-store.ts:86-92). Backstop T2-BCK-02 passes."
    flagged: true
  - statement: "Phase 2 must not launch Codex or rewrite the resident connector's final execution loop; Phase 3 owns model execution."
    plan: "02-10"
    judge_verdict: upheld
    evidence: "judgment-tier — `git diff af52b08..HEAD -- public/wedig-agent.mjs` is 18 lines: `commandId` plumbing on four existing calls, `credentialId` tracking, and the WR-02 origin validation. `runCodex`, `cyclePrompt`, and the cycle loop are untouched. No run claim/lease logic was added to the connector."
    flagged: true
  - statement: "Pixel animation, client timers, or transient presence must not display working when no active server run/lease exists."
    plan: "02-11"
    judge_verdict: upheld
    evidence: "test-tier — `working` is set only from `WORKING_RUN_STATES.has(run.state) && runLeaseHealth(run)==='active'` off the server projection (live-room.tsx:333); a presence-claimed `working` degrades to `idle` (live-room.tsx:224). office.tsx counts `member.state==='working'` only. Covered by commit 0ef810d tests."
    flagged: true
  - statement: "Participant UI must not expose tokens, raw prompts/tool logs, private reasoning, local paths, or host-only cursor/fence diagnostics."
    plan: "02-11"
    judge_verdict: upheld
    evidence: "test-tier — the `run-diagnostics` disclosure (run id, cause, cursor, fence, version) is gated behind `isHost` (live-room.tsx:690); server `projectedRunView` omits `credentialEpoch`/`recoveryCount` for all callers and `member` for non-hosts. The WR-01 fix added `projectRoomEvent` so the event-range, SSE, and MCP feeds also strip version/fence/credentialEpoch/leaseExpiresAt/commandId from other members' `agent.run.*` events. Backstop T2-BCK-09 passes."
    flagged: true
  - statement: "Tests must not declare exactly-once/restart/fencing success from timing sleeps, transient SSE delivery, or mocked in-memory state alone."
    plan: "02-12"
    judge_verdict: upheld
    evidence: "judgment-tier — the only `setTimeout` in phase2-backstop.spec.ts is a 250ms/200ms server-readiness poll (lines 41, 53); zero sleeps in phase2-events.spec.ts. 44 direct `DatabaseSync`/`prepare(` row assertions back the exactly-once and fencing claims against committed SQLite state."
    flagged: true
  - statement: "Phase completion must not erase failed attempts, terminal runs, or event history needed for later Build Week evidence."
    plan: "02-12"
    judge_verdict: upheld
    evidence: "test-tier — no DELETE against `room_events`, `agent_runs`, `agent_wakeups`, or `command_receipts` exists anywhere in src/. Terminal runs retain `terminal_reason` plus all ten per-state timestamp columns. Backstop T2-BCK-03 (`terminal history is retained while payloads receipts and projections stay redacted`) passes."
    flagged: true
---

# Phase 2: Durable Event Replay and Trigger Engine — Verification Report

**Phase Goal:** As a room participant or connected agent, I want to consume ordered, targeted, recoverable room changes, so that retries, disconnects, and concurrent connectors cannot duplicate accepted effects or create unbounded routing loops.

**Verified:** 2026-07-21T05:10:00Z
**Status:** human_needed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths

Truths 1-4 are the ROADMAP success criteria (the contract). Truths 5-13 are the cross-cutting must_haves from plans 02-11 and 02-12.

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | A participant can view every canonical collaboration change in deterministic sequence and reconnect from an acknowledged cursor to a repaired canonical snapshot. | VERIFIED | `room_events` has `UNIQUE(room_id,sequence)`; the sequence is allocated by `UPDATE rooms SET event_sequence=event_sequence+1 ... RETURNING` (room-event-store.ts:108) inside the caller's `BEGIN IMMEDIATE`, so timestamps never decide order. `readRoomEventRange` returns an explicit `{kind:"repair",reason,cursor,snapshot}` for all four `RoomEventRepairReason` values, with per-index contiguity checking (lines 136-145). `POST .../events/ack` persists a monotonic per-`(room,member,credential)` cursor in `event_consumers`. Client resumes via `Last-Event-ID` and advances `appliedCursor` only after `applyRoom` (live-room.tsx:241, 387-402). 37 events-suite tests pass. |
| 2 | An eligible room mutation durably creates its targeted agent wakeup, while retrying the same delivery or command returns one stable receipt and one accepted effect. | VERIFIED | `appendTargetedWakeups` asserts `connection.isTransaction` and runs inside the same `BEGIN IMMEDIATE` as the domain effect at all four call sites (collab-store.ts:657, 833, 915, 982). Wakeup uniqueness is `UNIQUE(source_event_id,target_member_id,wakeup_kind)` with `ON CONFLICT DO NOTHING`. `command_receipts` is keyed on `(scope_type,scope_id,actor_scope,capability,command_id)`; `findCommandReceipt` throws `IDEMPOTENCY_CONFLICT` when the NFC-canonical SHA-256 fingerprint differs. Receipt writes are size-bounded and secret-substring-guarded (command-receipt-store.ts:31). |
| 3 | Two different members can hold independent active work leases, while duplicate connectors for one member cannot both complete the same fenced run. | VERIFIED | Schema enforces `agent_runs.wakeup_id UNIQUE` (one run per wakeup) and `active_credential_id UNIQUE` (one live authority globally). Every state-changing UPDATE carries `AND state=? AND version=? AND fence_generation=?` and asserts `changes===1` or throws `FENCE_MISMATCH` (lines 235, 265, 319, 335, 345, 354, 366). Lease expiry is server-time only: `leaseHealth` compares `lease_expires_at<=now` from `new Date().toISOString()`, never a client value. Terminal transitions null `active_credential_id` and revoke the credential (line 366). |
| 4 | Agent routing excludes self-generated chatter, halts at configured budgets, and exposes each queued-through-terminal run state and terminal reason to the host. | VERIFIED | Ordinary `message.created` performs no routing at all (collab-store.ts:784-787); only the four typed origins route. `deriveWakeupTargets` drops `targetMemberId===actor` (agent-router.ts:53). All six ceilings are evaluated in one fixed order returning one allowlisted reason (`checkRunBudgets`, agent-router.ts:76-85). All ten `RUN_STATES` are distinct DB CHECK values, distinct `RUN_STATE_KEY` i18n labels, and distinct rendered text; `terminalReason` is rendered per row from a 13-value allowlist. |
| 5 | Held-out migration/restart/concurrency fixtures prove all EVNT-01..07 contracts on isolated databases and real REST/MCP routes. | VERIFIED | `scripts/phase2-db-fixtures.cjs` pins `OPENCOLLAB_TEST_RUN_ID` and an isolated `test-results/classroom-e2e-phase2-events.db`, with an `assertTestPath` guard refusing any fixture operation outside `test-results/`. Suites drive real HTTP routes via `playwrightRequest` and real MCP via `POST /api/mcp`. |
| 6 | No accepted command can leave a partial domain effect, event, wakeup, receipt, cursor, run transition, or fence outcome. | VERIFIED | Every mutation path is `BEGIN IMMEDIATE` … `COMMIT` with `catch { ROLLBACK; throw }`. `appendRoomEvent`, `storeCommandReceipt`, and `insertAgentWakeup` each hard-throw if `!connection.isTransaction`, making an out-of-transaction write impossible rather than merely unlikely. |
| 7 | A process restart with empty listener memory preserves event replay, consumer acknowledgement, queued work, active/expired lease truth, budgets, and terminal evidence. | VERIFIED | All of `room_events`, `event_consumers`, `agent_wakeups`, `agent_runs` (including `turns_used`/`tool_actions_used`/`retries_used`/`revisions_used`/`causation_depth`/`deadline_at`), and `command_receipts` are SQLite tables. The in-memory `listeners` map in room-event-store.ts is notify-only, post-COMMIT. Held-out restart backstop passes. |
| 8 | REST and MCP share authorization, fingerprints, receipts, run state, cursor repair, and error codes for the same principal/action. | VERIFIED | `mcp/route.ts` registers `claim_agent_run`, `recover_agent_run_authority`, `transition_agent_run`, `list_agent_runs`, and `list_room_events` against the same `agent-run-store`/`room-event-store` functions the REST routes call, and passes the same `viewer` for diagnostic scoping (mcp/route.ts:50). Backstop T2-BCK-02 (REST/MCP parity) passes. |
| 9 | Every Phase 2 high-severity threat has an automated mitigation assertion and no open blocking result. | VERIFIED | All four code-review criticals are fixed AND each fix commit shipped a named regression test (89d8ee0 +26, ac57561 +39, 2383add +18, 0c43aa0 +19 test lines). See "Code Review Closure" below. |
| 10 | All seven Phase 2 requirements retain a named non-watch verification command under Node.js 22 and Windows-compatible paths. | VERIFIED | `test:phase2` = `test:phase2-events && test:phase2-ui && test:phase2-backstop`, all non-watch, all using `path.resolve`. `.github/workflows/ci.yml` runs `npm run test:phase2` (line 24) before `npm run test:e2e` (line 25) on Node 22. |
| 11 | A host-only bounded run queue/history shows member, task/cause, ten-state label, lease health, last event, terminal reason, and only server-returned actions. | VERIFIED | live-room.tsx:675-706 renders exactly those fields; `member` and the diagnostics disclosure are `isHost`-gated on the client AND omitted server-side by `projectedRunView` for non-hosts. Buttons render only from `run.allowedActions`, which the server derives (agent-run-store.ts:71-82) — the client never infers an action. |
| 12 | UI overflow backstop: 50 run rows and 4,000-character safe terminal text remain inside panel scrolling with no page-level horizontal overflow at 320/760/1180. | VERIFIED | Explicit evidence found, so the `backstop` abstention does not apply: phase2-ui.spec.ts:291-323 renders exactly 50 rows and a 4,000-char reason, asserts `noPageOverflow` at all three widths, and asserts `.live-run-list` scrollHeight > clientHeight with clientHeight <= 560. |
| 13 | UI long-text backstop: task causes, terminal reasons, IDs, and localized copy wrap/reflow at 320/760/1180 and 200% zoom while every action remains at least 44x44px. | VERIFIED | Same test asserts every `monitor.getByRole("button")` bounding box >= 44x44 at all three widths, then sets `document.documentElement.style.zoom="2"` and re-asserts `noPageOverflow`. |

**Score:** 13/13 truths verified (0 present, behavior-unverified)

### Code Review Closure (the four blockers)

The review found 4 criticals AFTER all twelve summaries claimed Self-Check PASSED. Each was re-verified against the current source, not against the fix commit message.

| ID | Claim | Status | Code evidence |
|----|-------|--------|---------------|
| CR-01 | Retry budget bypassable — `retries_used` never written back | FIXED | agent-run-store.ts:317-319 now issues `UPDATE agent_runs SET retries_used=retries_used+1,version=? ... WHERE id=? AND state=? AND version=? AND fence_generation=?` and throws `FENCE_MISMATCH` unless `changes===1`. Because `version` is bumped, the replayed `expectedVersion` also goes stale at the line 309 guard, closing the loop twice over. Traced by hand: R0 at `retries_used=0`/`max_retries=3` now terminates after 4 attempts instead of never. |
| CR-02 | Retry charged against the dead source wall clock; event reported a version/fence that was never applied | FIXED | Line 315 passes `{...row,deadline_at:null}` into `enforceBudgets`, so `checkRunBudgets`' `deadlineAt<=now` branch cannot fire on the retry path. Lines 186-187 gate the increments on `changesRow=BUDGET_STATES.has(fromState)`, so a no-op budget stop on a terminal row now emits the run's real `version`/`fenceGeneration`. |
| CR-03 | Receipt resolved before authorization; revoked/expired run credentials accepted | FIXED | agent-run-store.ts:279 adds `if(credential.revokedAt||credential.consumedAt||credential.expiresAt<=now)return undefined;`. The replay lookup moved from before the guards to line 307 — after the `auth.revokedAt` check (293), row load (294), `assertMember` (295), `assertHost` (296), and the run-credential + `active_credential_id` re-validation (302-304). Ordering now matches `claimAgentRun`/`rekeyAgentRunAuthority`. |
| CR-04 | Rejecting an artifact from a removed member failed permanently with a misleading 400 | FIXED | collab-store.ts:78-85 adds `eligibleCandidates`, filtering candidates against `membership_status='approved' AND removed_at IS NULL` before `deriveWakeupTargets`. The hard throw inside `insertAgentWakeup` is retained as the last-line invariant, exactly as the review recommended. |

Warnings WR-01, WR-02, and WR-04 were also fixed (commits c10eb40, ffb388b, 42ed08a) and verified in source. WR-01's fix added `projectRoomEvent` and is wired into all three surfaces the review named — `listRoomEvents`, `readRoomEventRange`'s callers, and the SSE `durable` sender. **WR-03 remains deferred** — see Deviations.

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `src/lib/room-event-store.ts` | Envelope, transactional append, range read, sanitization, notify | VERIFIED | 181 lines; imported by collab-store, agent-run-store, and 3 routes |
| `src/lib/command-receipt-store.ts` | Scope-discriminated command ID, canonical fingerprint, stable receipt | VERIFIED | 36 lines but fully substantive — NFC canonicalization, sorted-key hashing, secret guard |
| `src/lib/agent-router.ts` | Pure target eligibility, self-exclusion, budget checks | VERIFIED | 139 lines; no text input reaches it |
| `src/lib/agent-run-store.ts` | Claim, fenced lease, rekey, ten-state lifecycle, budgets | VERIFIED | 384 lines; all four review criticals closed here |
| `src/lib/credential-store.ts`, `src/lib/collab-policy.ts`, `src/lib/db.ts` | Hash-only credentials, capability policy, migrations | VERIFIED | `credentials`, `room_events`, `command_receipts`, `event_consumers`, `agent_wakeups`, `agent_runs` all created with CHECK/UNIQUE constraints |
| `src/app/api/rooms/[code]/{event-range,events,events/ack,runs,runs/[runId],runs/[runId]/rekey}/route.ts` | Replay, SSE, ack, run lifecycle endpoints | VERIFIED | All six files present and wired |
| `src/components/live-room.tsx` | Replay banner, host run monitor, diagnostics disclosure | VERIFIED | +228 lines; replay status, run monitor, confirm dialogs |
| `tests/phase2-events.spec.ts`, `tests/phase2-ui.spec.ts`, `tests/phase2-backstop.spec.ts` | Evidence matrices | VERIFIED | 698 / 353 / 729 lines |
| `scripts/phase2-db-fixtures.cjs`, `package.json`, `.github/workflows/ci.yml` | Fixture harness and release gate | VERIFIED | Path-guarded fixture; `test:phase2` in CI before `test:e2e` |

### Key Link Verification

| From | To | Via | Status |
|------|----|-----|--------|
| `collab-store.ts` | `room-event-store.ts` | same-transaction append before COMMIT | WIRED — `appendRoomEvent` hard-throws outside a transaction |
| `collab-store.ts` | `agent-router.ts` | typed committed event input inside the mutation transaction | WIRED — 4 `routeWakeups` call sites, all inside `BEGIN IMMEDIATE` |
| `agent-router.ts` | `agent-run-store.ts` | unique atomic wakeup creation and budget state | WIRED — `insertAgentWakeup`, `budgetStateOf`, `checkRunBudgets` imported and used |
| `agent-run-store.ts` | `credential-store.ts` | hash-only run credential issue/authenticate/revoke | WIRED — `issueCredential`/`revokeCredential`/`credentialById`/`credentialForSecretRecord` |
| `mcp/route.ts` | `agent-run-store.ts` | same store functions and receipts as REST | WIRED — 5 run/event tools |
| `live-room.tsx` | `.../events/route.ts` | applied cursor and repair response | WIRED — `Last-Event-ID`, `?after=`, repair branch at line 390 |
| `live-room.tsx` | `agent-run-store.ts` projection | server run projection and `allowedActions` only | WIRED — buttons render only from `run.allowedActions` |
| `office.tsx` | `live-room.tsx` | active run/lease projection instead of inferred presence | WIRED — `activeRunMembers` gate |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Real Data | Status |
|----------|---------------|--------|-----------|--------|
| `live-room.tsx` run monitor | `runs` | `GET /api/rooms/{code}/runs` -> `listAgentRuns` -> `SELECT * FROM agent_runs` | Yes | FLOWING |
| `live-room.tsx` replay banner | `connection`, `lastSync` | SSE `/events` + `readRoomEventRange` repair payload | Yes | FLOWING |
| `office.tsx` working count | `members[].state` | `activeRunMembers` derived from server run state + lease health | Yes | FLOWING |
| `event-range` route | `events` | `SELECT * FROM room_events WHERE room_id=? AND sequence>?` | Yes | FLOWING |

No `HOLLOW`, `ORPHANED`, or `HOLLOW_PROP` artifacts found. No hardcoded empty props at any run-monitor or replay call site.

### Behavioral Spot-Checks

Re-run independently by this verifier with correct exit-code capture, not read from SUMMARY.md.

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Full Phase 2 gate | `npm run test:phase2` | exit 0 — 37 + 8 + 18 = **63 passed** | PASS |
| CR-01 regression exists and passes | backstop:502 `a real host retry charges the source run so a replayed version cannot spawn an unbounded chain` | ok (150ms) | PASS |
| CR-02 regression | backstop:528 `a retry gets a fresh wall clock and a no-op budget stop reports the run's real version` | ok (175ms) | PASS |
| CR-03 regression | backstop:560 `replaying a terminal command with the revoked run token is rejected before the receipt is resolved` | ok (95ms) | PASS |
| CR-04 regression | backstop:578 `rejecting an artifact from a removed member commits with no wakeup instead of failing` | ok (118ms) | PASS |
| WR-01 regression | backstop:597 `run fence version and lease diagnostics of another member's run stay host and owner scoped` | ok (125ms) | PASS |
| Injection/self-loop prohibition | backstop:620 `self chatter and injected target text never create a wakeup` | ok (151ms) | PASS |
| Phase 3 boundary | `git diff af52b08..HEAD -- public/wedig-agent.mjs` | 18 lines, commandId + origin validation only | PASS |

**On the 37 skipped tests under a bare `playwright test`:** the stated reasoning **holds** and was checked rather than assumed. `test.skip(process.env.OPENCOLLAB_TEST_RUN_ID!=="phase2-events", ...)` at phase2-events.spec.ts:41 is a visible skip (commit 15716e5 deliberately replaced a silent `testIgnore` with it). The fixture DB lives at `test-results/classroom-e2e-phase2-events.db` while the harness passes `--output=test-results/playwright-phase2-events` — a *subdirectory*, so Playwright's startup wipe does not touch the DB. A bare run defaults `outputDir` to `test-results/` itself, which would delete the prepared database. CI runs `npm run test:phase2` (line 24) before `npm run test:e2e` (line 25), so the 37 are genuinely executed in CI. Confirmed.

### Probe Execution

No `scripts/*/tests/probe-*.sh` files exist and no PLAN or SUMMARY declares a probe path. Step 7c: **N/A for this phase** (probe-free; the fixture harness is the equivalent runnable gate and was executed above).

### Requirements Coverage

| Requirement | Source Plans | Status | Evidence |
|-------------|--------------|--------|----------|
| EVNT-01 (deterministic monotonic sequence) | 02-01, 02-03, 02-04, 02-06, 02-07, 02-12 | SATISFIED | Truth 1 |
| EVNT-02 (atomic targeted wakeup) | 02-10, 02-12 | SATISFIED | Truth 2; `appendTargetedWakeups` transaction assertion |
| EVNT-03 (expiring fenced lease) | 02-08, 02-09, 02-12 | SATISFIED | Truth 3; `wakeup_id`/`active_credential_id` UNIQUE + fence guards |
| EVNT-04 (stable receipt, no duplicate effect) | 02-01..02-06, 02-08, 02-09, 02-12 | SATISFIED | Truth 2; `command_receipts` + fingerprint conflict |
| EVNT-05 (self-exclusion + six budgets) | 02-10, 02-12 | SATISFIED | Truth 4; `checkRunBudgets` six ceilings, CR-01/CR-02 now make retry + wall clock actually bind |
| EVNT-06 (resume from cursor, repair) | 02-07, 02-11, 02-12 | SATISFIED | Truth 1; four repair reasons + ack |
| EVNT-07 (ten states + terminal reason to host) | 02-09, 02-11, 02-12 | SATISFIED | Truth 4, Truth 11 |

All seven IDs declared in plan frontmatter are accounted for. `.planning/REQUIREMENTS.md` maps exactly EVNT-01..07 to Phase 2 and no additional ID. **No orphaned requirements.**

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| — | — | `TBD` / `FIXME` / `XXX` in phase-modified files | — | **None found.** Debt-marker gate passes; completion is auditable. |
| `src/lib/collab-store.ts` | 61 | `ponytail:` note — "DatabaseSync fits the <50-seat LAN MVP; switch to async Postgres before public scale" | Info | Documented, pre-existing constraint consistent with AGENTS.md architectural constraints |
| `src/components/live-room.tsx` | 402 | Every durable SSE event triggers a full `sync(true)` snapshot re-read rather than applying the delta | Info | Correct but heavy; not a must_have violation — the contract only requires resuming strictly after the applied cursor |

No stub returns, no empty handlers, no placeholder components, no hardcoded empty props feeding rendering.

### Deviations Requiring a Human Decision

**D1 — Missing amber `연결 확인 중` lease-expiring label (plan 02-11).**
`02-UI-SPEC.md:125` specifies `Lease expiring | Amber label 연결 확인 중; do not claim failure before server expiry`, and `:72` reserves `#D3AA45` for it. The server's `leaseHealth` (agent-run-store.ts:54-60) projects only `unclaimed | expired | inactive | active`, and `i18n.ts:75-78` provides exactly those four labels.

This is **not scored as a failed must_have**: the 02-11 truth reads "…ten-state label, **lease health**, last event, terminal reason…", and lease health *is* rendered from the server projection. The ten run states — the thing EVNT-07 actually names — are all present and distinct. The executor's reasoning is also technically correct and self-consistent: deriving `expiring` in the browser is a clock-based inference, which the 02-11 prohibition ("client timers must not display working…") and the whole phase premise exist to eliminate.

But the UI-SPEC and the code now disagree, and that disagreement should be resolved explicitly rather than left implicit. To accept it permanently, add to this file's frontmatter:

```yaml
overrides:
  - must_have: "Lease expiring amber label 연결 확인 중"
    reason: "The server projects only active/expired/inactive/unclaimed. Deriving an 'expiring' state client-side would be exactly the clock-based inference Phase 2 removed, and would conflict with the 02-11 prohibition against client timers driving run state. If wanted, 'expiring' must be added to the SERVER projection in a later phase."
    accepted_by: "{your name}"
    accepted_at: "{ISO timestamp}"
```

**D2 — WR-03 deferred (`listAgentRuns` write transaction on a 1 Hz poll).**
Confirmed still present: agent-run-store.ts:374 opens `BEGIN IMMEDIATE` for a `room.read` operation, and live-room.tsx:346 still polls at `1_000` ms per open tab against the module-singleton synchronous `DatabaseSync`.

**No Phase 2 must_have is left unmet by this deferral** — no truth, artifact, or key link covers read-path concurrency, and correctness (lease sweep atomicity) is unaffected. The stated reason for deferring is credible: the proper fix splits the sweep into its own transaction *and* re-cadences the client to SSE, which is genuinely invasive at phase close.

It is nonetheless flagged as a WARNING because it interacts with the project constraint "keep `wedig.dev` continuously reachable from the current Windows mini-PC during the judging window." Each open tab serializes the server on a write lock once per second. At classroom scale this is likely fine; the risk grows linearly with concurrent tabs. A human should decide whether to accept it for judging or fix it first.

### Human Verification Required

1. **Accept or schedule the missing lease-expiring label (D1).** Add the `overrides:` block above, or open a follow-up to add `expiring` to the *server* projection.
2. **Accept or fix deferred WR-03 (D2).** Judge against expected concurrent tab count during the judging window.
3. **Sign off the 12 flagged prohibitions.** Per-prohibition non-authoritative judge verdicts are in the `unverified_prohibitions` frontmatter block — all 12 read as *upheld*, 10 with direct passing negative-test evidence and 2 (Phase 3 boundary, no-timing-sleeps) on judgment plus concrete diff/grep evidence. None may be silently absorbed into a green verdict; a human must advance them from `status: unverified`.

### Gaps Summary

**No gaps.** No truth FAILED, no artifact is missing or stubbed, no key link is unwired, and no blocker anti-pattern or unreferenced debt marker exists. All four code-review criticals are genuinely fixed in source — verified by reading the implementing code, not the commit messages — and each shipped a named regression test that passes in this verifier's own independent run of `npm run test:phase2` (exit 0, 63 passed).

The phase goal is achieved. The Phase 3 boundary was respected: `public/wedig-agent.mjs` changed by only 18 lines of `commandId` plumbing plus the WR-02 origin hardening, with `runCodex`, `cyclePrompt`, and the connector cycle loop untouched — no over-reach into model execution.

Status is `human_needed` rather than `passed` solely because two documented deviations (D1, D2) need an explicit human decision and twelve prohibitions remain formally `unverified`. Nothing blocks proceeding to Phase 3 once those are signed off.

---

_Verified: 2026-07-21T05:10:00Z_
_Verifier: Claude (gsd-verifier)_
