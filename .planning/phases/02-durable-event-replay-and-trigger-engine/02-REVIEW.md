---
phase: 02-durable-event-replay-and-trigger-engine
reviewed: 2026-07-21T00:00:00Z
depth: standard
files_reviewed: 46
files_reviewed_list:
  - .github/workflows/ci.yml
  - public/wedig-agent.mjs
  - scripts/phase2-db-fixtures.cjs
  - src/app/api/agent-launch/exchange/route.ts
  - src/app/api/mcp/route.ts
  - src/app/api/posts/[slug]/room/join/route.ts
  - src/app/api/rooms/[code]/artifacts/[artifactId]/download/route.ts
  - src/app/api/rooms/[code]/artifacts/route.ts
  - src/app/api/rooms/[code]/credentials/route.ts
  - src/app/api/rooms/[code]/event-range/route.ts
  - src/app/api/rooms/[code]/events/ack/route.ts
  - src/app/api/rooms/[code]/events/route.ts
  - src/app/api/rooms/[code]/heartbeat/route.ts
  - src/app/api/rooms/[code]/join/route.ts
  - src/app/api/rooms/[code]/mention-assignments/route.ts
  - src/app/api/rooms/[code]/messages/route.ts
  - src/app/api/rooms/[code]/requests/[memberId]/review/route.ts
  - src/app/api/rooms/[code]/route.ts
  - src/app/api/rooms/[code]/runs/[runId]/rekey/route.ts
  - src/app/api/rooms/[code]/runs/[runId]/route.ts
  - src/app/api/rooms/[code]/runs/route.ts
  - src/app/api/rooms/[code]/tasks/route.ts
  - src/app/api/rooms/_shared.ts
  - src/app/api/rooms/route.ts
  - src/app/game.css
  - src/app/live-room.css
  - src/components/live-room.tsx
  - src/components/office.tsx
  - src/components/pixel-office-game.tsx
  - src/lib/agent-router.ts
  - src/lib/agent-run-store.ts
  - src/lib/collab-policy.ts
  - src/lib/collab-store.ts
  - src/lib/command-receipt-store.ts
  - src/lib/credential-store.ts
  - src/lib/db.ts
  - src/lib/i18n.ts
  - src/lib/room-event-store.ts
  - tests/live-room.spec.ts
  - tests/phase1-credentials-audit.spec.ts
  - tests/phase1-cross-surface.spec.ts
  - tests/phase1-governance.spec.ts
  - tests/phase1-ui-states.spec.ts
  - tests/phase2-backstop.spec.ts
  - tests/phase2-events.spec.ts
  - tests/phase2-ui.spec.ts
findings:
  critical: 4
  warning: 4
  info: 0
  total: 8
status: issues_found
---

# Phase 2: Code Review Report

**Reviewed:** 2026-07-21
**Depth:** standard
**Files Reviewed:** 46
**Status:** issues_found

## Summary

The event log, fingerprinting, payload allowlist, and routing-input hygiene hold up well. `deriveWakeupTargets` is genuinely text-free: every `candidateMemberIds` value at the four `routeWakeups` call sites (`collab-store.ts:645,821,903,970`) comes from a canonical DB record or a structured, membership-validated field — no prompt, chat body, or artifact text reaches routing or budget code. Self-exclusion, the NFC/shape canonicalization, and the `MAX_ROUTING_TARGETS` cap are correct. `appendRoomEvent`'s `safePayload` allowlist and `storeCommandReceipt`'s size + secret-substring guard keep receipts and events free of tokens and raw output. Claim/rekey correctly authorize *before* the replay lookup.

The defects concentrate in the fenced run lifecycle. Two of the six causal budgets do not actually bound anything on the host-retry path: the retry counter is never written back to the source run, and the wall-clock check is applied against the *source* run's dead deadline instead of the retry's fresh one. `commandAgentRun` also inverts the auth ordering that `claimAgentRun`/`rekeyAgentRunAuthority` get right, and `authenticateAgentRunRequest` accepts credentials that were revoked by a terminal transition. Finally, the wakeup-routing insert makes a legitimate host governance action (rejecting an artifact) fail permanently once the submitter is removed from the room.

## Critical Issues

### CR-01: Retry budget is bypassable — `retries_used` is never written back to the source run

**File:** `src/lib/agent-run-store.ts:307-317`

**Issue:** The retry path reads `Number(row.retries_used)+1` and writes that value into the *new* wakeup and the *new* run row (lines 313, 315). It never updates the source run's `retries_used`, and it issues no `UPDATE agent_runs` against the source row at all — so the source run's `version` and `fence_generation` also stay put.

`enforceBudgets(connection,row,{retries:1},now)` at line 309 therefore always evaluates `row.retries_used + 1 > max_retries` against a counter that is frozen at its claim-time value.

Concrete failure: a run `R0` fails with `retries_used=0`, `max_retries=3`. Host retries `R0` with `expectedVersion=v`, `expectedFence=f` → allowed, creates `R1` (`retries_used=1`). Host retries `R0` again with the *same* `v`/`f` and a fresh `commandId` → `0 + 1 > 3` is still false → allowed, creates `R2`. This repeats without bound. Each iteration inserts a new `agent_wakeups` row and a new claimable `agent_runs` row, so a host (or anything driving the host browser credential / MCP `retry_agent_run`) can spawn unlimited agent runs from one terminal run while the retry ceiling reports itself as unused. The ceiling only binds if the host happens to retry the newest run in the chain each time.

`tests/phase2-backstop.spec.ts:482` does not catch this because it forces the state with `patchRun(runId,{retries_used:RUN_BUDGET_DEFAULTS.maxRetries})` — it verifies `checkRunBudgets` fires on a high counter, never that a real retry advances the counter.

**Fix:** Charge the retry against the source row inside the same transaction, with the fence guard that every other transition uses:

```ts
const bumped=connection.prepare(
  "UPDATE agent_runs SET retries_used=retries_used+1,version=?,updated_at=? WHERE id=? AND state=? AND version=? AND fence_generation=?"
).run(expectedVersion+1,now,runId,fromState,expectedVersion,expectedFence);
if(Number(bumped.changes)!==1)throw new Error("FENCE_MISMATCH");
const retriesUsed=Number(row.retries_used)+1;
```

Bumping `version` also makes the replayed `expectedVersion` stale, which independently closes the loop.

---

### CR-02: Host retry becomes permanently impossible after the source run's wall clock elapses, and the emitted event reports a version/fence that was never applied

**File:** `src/lib/agent-run-store.ts:181-196, 309`

**Issue:** Two coupled defects in `budgetTerminal`/`enforceBudgets` on the retry path.

1. `enforceBudgets(connection,row,{retries:1},now)` calls `checkRunBudgets(budgetStateOf(row),...)`, and `budgetStateOf(row)` carries the *source* run's `deadline_at`. `checkRunBudgets` (`agent-router.ts:79`) returns `time_budget_exhausted` whenever `deadlineAt <= now`. A source run's `deadline_at` is claim-time + `max_wall_ms` (15 min default). So any run the host tries to retry more than 15 minutes after it was claimed is rejected with `BUDGET_EXHAUSTED`/`time_budget_exhausted` — regardless of `retries_used`. Worse, the first such attempt writes an `agent.run.budget_exhausted` event, and the `settled` guard at line 183-184 then makes every subsequent attempt fail the same way forever. The `host.retry` wakeup kind is effectively dead for any run older than its original wall-clock window. That the retry path computes a *fresh* `deadline_at` for the new run (line 315) confirms a fresh wall clock is the intent.

2. When `fromState` is terminal (which it always is on the retry path — `RETRYABLE_STATES`), the `if(BUDGET_STATES.has(fromState))` block at line 186 is skipped, so no row is updated. But `nextVersion=Number(row.version)+1` and `nextFence=Number(row.fence_generation)+1` are computed at line 185 *unconditionally* and emitted in the event payload at line 195. The durable event log therefore publishes a `version`/`fenceGeneration` pair for that run that does not exist in `agent_runs`. Any consumer that drives optimistic concurrency off the event stream (the documented replay contract) will send a stale `expectedVersion`/`expectedFence` on its next command and get `FENCE_MISMATCH`.

**Fix:** Do not charge the source run's wall clock to a retry, and only report incremented counters when a row actually changed:

```ts
// enforceBudgets call for retry: exclude the time ceiling, the retry gets a fresh deadline
enforceBudgets(connection,{...row,deadline_at:null},{retries:1},now);

// budgetTerminal
const changedRow=BUDGET_STATES.has(fromState);
const nextVersion=changedRow?Number(row.version)+1:Number(row.version);
const nextFence=changedRow?Number(row.fence_generation)+1:Number(row.fence_generation);
```

---

### CR-03: `commandAgentRun` resolves the idempotency receipt before any authorization check, and `authenticateAgentRunRequest` accepts revoked and expired run credentials

**File:** `src/lib/agent-run-store.ts:271-281, 289-302`

**Issue:** Two mutually reinforcing ordering defects.

`authenticateAgentRunRequest` (line 274) uses `credentialForSecretRecord`, which — unlike `credentialForSecret` — has **no** `revoked_at IS NULL`, `consumed_at IS NULL`, or `expires_at>?` predicate (`credential-store.ts:139-143`). It therefore returns a valid principal for a run token that a terminal transition, a host cancel, a lease expiry, or a rekey already revoked.

`commandAgentRun` then does the receipt lookup at line 289 **before** the `auth.revokedAt` check (line 290), before `assertMember` (line 292), before `assertHost` (line 293), and before the run-credential re-validation at lines 299-301. `claimAgentRun` (line 210-211) and `rekeyAgentRunAuthority` (line 249-250) authorize first; this handler does not.

Concrete failure: a connector claims run `R`, transitions `running → done` with `commandId=X`. The terminal transition revokes credential `C` and advances the fence (line 356). Anyone still holding token `T` for `C` — a stale connector process, a leaked copy, or a member since removed from the room — replays `PATCH /api/rooms/{code}/runs/R` with the identical body and `commandId=X`. `authenticateAgentRunRequest` accepts `T`, `findCommandReceipt` hits, and the handler returns HTTP 200 with the run projection (`mutationReplayResult`) without ever reaching line 290, line 292, or the credential re-check. The route's revoked-token guard (`runs/[runId]/route.ts:14`) only fires on a thrown error, so the successful replay slips past it. `auth.expiresAt` is never consulted anywhere, so a merely-expired token behaves the same.

This directly violates the phase's stated posture that terminal transitions revoke authority and that replay must not restore it. Even limited to a read, it lets a revoked capability and a removed member keep reading run state.

**Fix:** Filter validity in the authenticator and move the replay lookup behind the authorization block:

```ts
// credential-store / authenticateAgentRunRequest
if(credential.revokedAt||credential.consumedAt||credential.expiresAt<=new Date().toISOString())return undefined;

// commandAgentRun: run the guards first
if(auth.credentialClass==="run"&&auth.revokedAt)throw new Error("UNAUTHORIZED");
const row=...;if(!row)throw new Error("RUN_NOT_FOUND");
assertMember(auth,connection);
if(action==="cancel"||action==="retry")assertHost(auth,now,connection);
else{ /* run-credential + lease + active_credential_id checks */ }
const replay=findCommandReceipt(connection,receiptKey,fingerprint);
if(replay){connection.exec("COMMIT");return mutationReplayResult(replay);}
```

---

### CR-04: Rejecting an artifact whose submitter was removed from the room fails permanently with a misleading 400

**File:** `src/lib/collab-store.ts:968-971`, `src/lib/agent-router.ts:106-107`

**Issue:** `reviewArtifact` loads the artifact by id + room only — it never checks that `artifact.member_id` is still an approved, non-removed member. On the `rejected` branch it calls `routeWakeups(... candidateMemberIds:[asString(artifact.member_id)] ...)`, which reaches `insertAgentWakeup`. That function requires the target to be currently approved:

```sql
SELECT 1 FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL
```

and throws `INVALID_INPUT` otherwise (`agent-router.ts:107`). `routeWakeups` does not catch it, so the exception propagates out of `reviewArtifact`, the whole `BEGIN IMMEDIATE` transaction rolls back, and `caught` maps `INVALID_INPUT` to `400 {"error":"Invalid input"}`.

Concrete failure: member M submits artifact A (status `pending_review`). Host removes M from the room. Host then reviews A. `approved` succeeds — the approve branch never calls `routeWakeups`. `rejected` returns 400 "Invalid input" every time, with no path to success. A stays `pending_review` forever, the human review boundary the project treats as mandatory is unusable for that artifact, and the error text points the host at their own input rather than at the removed member.

**Fix:** Routing a wakeup to an ineligible member is an expected, benign outcome, not a command failure. Filter candidates against current membership before insertion so the review still commits:

```ts
// routeWakeups, before deriveWakeupTargets
const eligible=input.candidateMemberIds.filter((id)=>db().prepare(
  "SELECT 1 FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL"
).get(id,auth.roomId));
const targets=deriveWakeupTargets({...,candidateMemberIds:eligible});
```

Keep the hard throw inside `insertAgentWakeup` as the last-line invariant.

## Warnings

### WR-01: Run fence, version, and lease diagnostics of *other* members' runs are readable by every approved member

**File:** `src/app/api/rooms/[code]/events/route.ts:22`, `src/app/api/rooms/[code]/event-range/route.ts:11`, `src/app/api/mcp/route.ts:50`

**Issue:** The product deliberately scopes run diagnostics two ways: `listAgentRuns` (`agent-run-store.ts:367`) restricts non-hosts to `member_id=?`, and the run-monitor UI gates the diagnostics block behind `isHost` (`live-room.tsx:690`). The durable event surface does neither. `listRoomEvents`/`readRoomEventRange` return `view(row)` verbatim, and the SSE handler serializes the whole event: `send(\`id: ${event.sequence}\nevent: room\ndata: ${JSON.stringify(event)}\n\n\`)`.

Concrete failure: member B (non-host) opens `GET /api/rooms/{code}/event-range?after=0&limit=200` with their ordinary room bearer token and receives every `agent.run.claimed|renewed|transitioned|rekeyed|expired|budget_exhausted` event for member A's runs, including `payload.fenceGeneration`, `payload.version`, `payload.credentialEpoch`, `payload.leaseExpiresAt`, `payload.terminalReason`, plus `targetId` (A's run id), `targetMemberId`, `causeEventId`, and `commandId`. A room-agent credential belonging to any member gets the same via MCP `list_room_events`. This is not privilege escalation — `commandAgentRun` still requires the matching run credential or host role — but it contradicts the phase's stated confidentiality boundary and the scoping the REST/UI layers went out of their way to enforce.

**Fix:** Project events per requester before serialization — for `agent.run.*` events, drop the `fenceGeneration`/`version`/`credentialEpoch`/`leaseExpiresAt`/`commandId` fields unless `auth.role==="host"` or `event.targetMemberId===auth.memberId`. Apply the same filter in `readRoomEventRange`'s caller, `listRoomEvents`, and the SSE `durable` sender so all three surfaces agree.

---

### WR-02: `WEDIG_ORIGIN` is interpolated unescaped into a `powershell -Command` string

**File:** `public/wedig-agent.mjs:72-75`

**Issue:** `const mcp = new URL("/api/mcp", base).href;` is spliced into a single-quoted PowerShell fragment: `-c "mcp_servers.wedig_room.url='${mcp}'"`. `base` comes from `process.env.WEDIG_ORIGIN` and is only checked for an `http:`/`https:` protocol (line 10). The WHATWG URL serializer does **not** percent-encode `'` in the userinfo component, so `WEDIG_ORIGIN=http://x'$(...)'@host/` produces an `href` containing a literal `'` that terminates the quoted argument and injects into the command.

The rest of the command string is already hardened against exactly this: `code` and `reasoning` are regex-validated (lines 7-8), and the prompt is deliberately base64-encoded before interpolation (line 73) rather than embedded raw. The origin is the one remaining unvalidated splice, so the mitigation is inconsistent rather than absent by design. The normal flow writes `WEDIG_ORIGIN` from the site's own origin (`live-room.tsx:617`), which keeps practical reachability low, but any process or user that can set the env var before launch gets code execution in the connector's context.

**Fix:** Reject an origin that carries userinfo or any character outside the expected set before building the command:

```js
if (base.username || base.password || !/^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(base.origin)) throw new Error("Invalid WeDig origin");
```

or pass the MCP URL through an environment variable the way `WEDIG_ROOM_TOKEN` already is.

---

### WR-03: The read-only run listing opens a write transaction and is polled once per second per client

**File:** `src/lib/agent-run-store.ts:362-370`, `src/components/live-room.tsx:346`

**Issue:** `loadRuns` is scheduled with `window.setInterval(() => void loadRuns(), 1_000)` for every connected member, and each call lands in `listAgentRuns`, which begins with `connection.exec("BEGIN IMMEDIATE")` — an exclusive write transaction — then runs `expireDueRuns` and, per returned run, three extra queries inside `projectedRunView`. `database()` hands every request the same module-singleton synchronous `DatabaseSync` handle, so each poll serializes the whole server on a write lock and blocks the event loop, once per second per open tab, purely to service a `room.read` operation.

This is flagged as a correctness/robustness concern rather than a throughput one: a read endpoint taking `BEGIN IMMEDIATE` is what makes the polling interval load-bearing, and the phase's own constraint is "keep `wedig.dev` continuously reachable during the judging window."

**Fix:** Split the lease sweep from the read. Run `expireDueRuns` in its own short `BEGIN IMMEDIATE` (or move it onto the claim/command paths, which already expire lazily at `agent-run-store.ts:296`), and serve the listing from `committedRead`-style `BEGIN`. Raise the client interval to match the existing snapshot reconcile cadence and let the SSE `agent.run.*` events drive refreshes instead of the timer.

---

### WR-04: An empty replay cursor is classified as `invalid` instead of `missing`

**File:** `src/lib/room-event-store.ts:121-122`, `src/app/api/rooms/[code]/events/route.ts:11`, `src/app/api/rooms/[code]/event-range/route.ts:10`

**Issue:** Both route handlers normalize an empty cursor with `rawCursor!==""&&Number(rawCursor)`, which yields the boolean `false` — not `""` — for `?after=`. `readRoomEventRange` tests `after===undefined||after===null||after===""` first (never matches `false`), then falls through to the `typeof after!=="number"` branch and reports `reason:"invalid"`.

A client that has simply never held a cursor is therefore told its cursor was malformed. Repair still happens, so no data is lost, but the four `RoomEventRepairReason` values are the phase's diagnostic contract for *why* a replay was repaired, and `missing` versus `invalid` is precisely the distinction an operator would use to tell "fresh consumer" apart from "corrupted consumer" in the audit trail.

**Fix:** Normalize to `undefined` at the boundary so the intended branch is reached:

```ts
const after = rawCursor === null || rawCursor === "" ? undefined : Number(rawCursor);
```

---

_Reviewed: 2026-07-21_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
