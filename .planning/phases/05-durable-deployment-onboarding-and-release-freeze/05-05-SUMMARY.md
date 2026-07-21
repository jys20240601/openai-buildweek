---
phase: 05-durable-deployment-onboarding-and-release-freeze
plan: "05"
subsystem: classroom-load-evidence
tags: [nextjs, sqlite, sse, mcp, playwright, load-testing, release-evidence]
requires:
  - phase: 04-reviewed-artifacts-and-causal-collaboration-ux
    provides: Durable room events, scoped collaboration operations, command receipts, and reviewed artifact storage
  - phase: 05-durable-deployment-onboarding-and-release-freeze
    plan: "01"
    provides: Frozen-candidate release evidence conventions and fail-closed public claims
provides:
  - Locked classroom-v1 profile and release thresholds with strict pre-side-effect validation
  - Finite dynamic-port runner for real HTTP, SSE, MCP, SQLite, and artifact-byte load
  - Two-attempt exact-key JSON and Markdown evidence with deterministic tail latency and redacted failures
affects: [phase-5-release-freeze, phase-6-evidence]
tech-stack:
  added: []
  patterns:
    - Operational load runs own unique dist, database, artifact, and report roots on loopback dynamic ports
    - Release capacity is claimable only when two exact attempts independently satisfy every workload, latency, continuity, receipt, and checksum fact
key-files:
  created:
    - scripts/phase5-load.mjs
    - tests/phase5-classroom-load.spec.ts
  modified: []
key-decisions:
  - "The advertised envelope is exactly classroom-v1; command-line numeric overrides are rejected before side effects."
  - "Every claimable attempt requires exactly 475 requests, all eleven exact workload fields, 208 distinct response-derived effect keys, and a 1/1 identical-command retry proof backed by uncapped counts from the runner-owned SQLite database."
  - "Attempt status is recomputed from complete redacted evidence instead of trusting a caller-provided passing label."
patterns-established:
  - "Isolated candidate: reject port 3108, wedig.dev, live .data paths, workspace-root outputs, and extra target fields."
  - "Honest evidence pair: fixed-key JSON plus Markdown p50/p95/max, explicit units, both attempt outcomes, all failures, and no averages."
requirements-completed: [OPS-06]
coverage:
  - id: D1
    description: "The exact classroom-v1 profile and every release threshold are immutable and malformed or production-directed inputs fail before mutation."
    requirement: OPS-06
    verification:
      - kind: integration
        ref: "tests/phase5-classroom-load.spec.ts#classroom-v1 locks the exact finite operation totals and release thresholds"
        status: pass
      - kind: integration
        ref: "tests/phase5-classroom-load.spec.ts#SSE handshake and candidate build have bounded owned-only timeout cleanup"
        status: pass
      - kind: security
        ref: "tests/phase5-classroom-load.spec.ts#classroom-v1 refuses production origin port paths and release-profile CLI overrides before mutation"
        status: pass
      - kind: security
        ref: "tests/phase5-classroom-load.spec.ts#runner rejects a canonical output-root junction before its first filesystem or child mutation"
        status: pass
    human_judgment: false
  - id: D2
    description: "Two independent isolated attempts execute the real HTTP, SSE, MCP, SQLite, and artifact paths with exact workload counts."
    requirement: OPS-06
    verification:
      - kind: integration
        ref: "tests/phase5-classroom-load.spec.ts#classroom-v1 real isolated HTTP SSE protocol continuity checksum and receipt uniqueness pass twice"
        status: pass
      - kind: integration
        ref: "tests/phase5-classroom-load.spec.ts#receipt evidence records distinct response effect keys and deterministic backend replay proof"
        status: pass
      - kind: integration
        ref: "tests/phase5-classroom-load.spec.ts#backend retry proof reads uncapped isolated SQLite cardinality and rejects a different-ID duplicate beyond 100 rows"
        status: pass
    human_judgment: false
  - id: D3
    description: "JSON and Markdown retain the two-run denominator, deterministic p50/p95/max, every failure, integrity outcomes, units, and privacy canaries."
    requirement: OPS-06
    verification:
      - kind: integration
        ref: "tests/phase5-classroom-load.spec.ts#report preserves the two-run denominator failed attempt p50 p95 max and fixed redacted keys"
        status: pass
      - kind: integration
        ref: "tests/phase5-classroom-load.spec.ts#claimability requires the exact complete latency sample denominator for every measured class"
        status: pass
      - kind: integration
        ref: "tests/phase5-classroom-load.spec.ts#per-attempt JSON and Markdown preserve exact safe artifact SHA-256 evidence"
        status: pass
      - kind: security
        ref: "tests/phase5-classroom-load.spec.ts#Markdown evidence reports the measured envelope units thresholds and every redacted failure without averages"
        status: pass
    human_judgment: false
duration: 149min
completed: 2026-07-22
status: complete
---

# Phase 5 Plan 05: Classroom Load Evidence Summary

**The locked classroom-v1 envelope now passes twice on isolated state with bounded execution, exact operations, continuous SSE history, backend-observed idempotent retry effects, inspectable SHA-256 values, and publishable tail-latency evidence.**

## Performance

- **Duration:** 149 min
- **Started:** 2026-07-21T23:02:46+09:00
- **Completed:** 2026-07-22T01:32:02+09:00
- **Tasks:** 3 implementation tasks + 11 audit remediations
- **Files created/modified:** 3

## Accomplishments

- Locked 12 members, 12 SSE readers, 2 protocol connector sessions, 120 messages, 200 authenticated snapshots, 48 tasks, 12 64-KiB artifacts, bounded presence, health, public-page, and two-attempt counts.
- Exercised the real Next.js route, SQLite, durable SSE, MCP JSON-RPC, command-receipt, artifact-write, and authenticated artifact-download paths on unique loopback ports and disposable roots.
- Recorded 950/950 successful HTTP operations across the final two attempts, 416/416 distinct response effect keys, 2/2 identical-command replays with the same returned receipts/effects, and authoritative room totals of 120 before and after each retry with one matching signature and zero duplicate backend effects; also recorded 24/24 byte-and-SHA-256 artifact matches and zero gaps, timeouts, unexpected 5xx responses, or failed operations.
- Emitted exact-key JSON and Markdown with p50/p95/max, sample counts, explicit UTF-8/code-point/raw-byte/monotonic-time units, fixed thresholds, both attempt outcomes, and every redacted failure.
- Made claimability exact and fact-derived: each attempt must carry the complete classroom-v1 profile, all eleven workload fields, exactly 475/475 operations, exactly 208 distinct receipt IDs and response effect keys, a 1/1 replay proof, an ID-independent backend signature cardinality of one before and after retry, authoritative uncapped total-message cardinality of 120 before and after retry, explicit zero failure counters, and every other integrity/latency gate.
- Required exact latency denominators for every claimable attempt: 20 health, 200 snapshot, 193 mutation, and 5 public-page samples; omitted, failed, extra, or unknown samples fail closed.
- Bounded SSE handshakes at 10 seconds and candidate builds at 5 minutes; timeout termination targets only the child owned by the runner and outer cleanup remains authoritative.
- Published all 12 expected, metadata, and downloaded SHA-256 values per attempt in fixed-key JSON and a 24-row Markdown table without file paths, bodies, credentials, or private content.
- Canonicalized the complete output/build/dist/database/artifact/report layout and rejected junction/reparse aliases before the first filesystem or child-process mutation, including adversarial aliases to protected `.data` and a controlled external target.
- Put the first write inside the guarded lifecycle and made child, attempt, build, dist, and metadata cleanup independent and best-effort while preserving and separately reporting the original failure.

## Task Commits

Each task was committed atomically:

1. **Task 1: Lock the finite classroom load contract in RED** - `f662bca` (test)
2. **Task 2: Run the finite protocol-aware classroom profile** - `4ebf446` (feat)
3. **Task 3: Report the honest passing envelope and every failed attempt** - `c1a4ee3` (feat)

Audit remediations were also committed atomically:

1. **F-01: Require exact complete evidence before claimability** - `e3f238b` (fix)
2. **F-02: Canonicalize target ancestors and reject reparse aliases** - `503bbf4` (fix)
3. **F-03: Clean every owned child and generated root in `finally`** - `85e3847` (fix)
4. **R2-F01: Require the exact latency sample denominator for every measured class** - `0d4d4d8` (fix)
5. **R2-F02: Canonicalize the complete layout before the first mutation** - `bbdce87` (fix)
6. **R2-F03: Preserve primary failures through independent best-effort cleanup** - `9edd33e` (fix)
7. **R3-F01: Bound SSE handshakes and owned candidate builds** - `e7a3ca3` (fix)
8. **R3-F02: Publish exact safe artifact SHA-256 evidence** - `0f584f9` (fix)
9. **R3-F03: Record identical-command replay and distinct response effect keys** - `b7f9a1b` (fix)
10. **R4-F01: Replace the generated-ID tautology with an ID-independent snapshot signature** - `dc7b4ec` (fix)
11. **R5-F01: Prove uncapped retry cardinality from the isolated SQLite database** - `1a39fa7` (fix)

## Files Created/Modified

- `tests/phase5-classroom-load.spec.ts` - Exact profile, threshold, metric-unit, percentile, isolation, privacy, denominator, Markdown, and full two-attempt integration contract.
- `scripts/phase5-load.mjs` - Strict profile/target validation, isolated candidate build/start/cleanup, real workload driver, metrics and integrity accounting, redaction, aggregation, and JSON/Markdown persistence.
- `.planning/phases/05-durable-deployment-onboarding-and-release-freeze/05-05-SUMMARY.md` - Execution, verification, decisions, deviations, and handoff evidence.

## Decisions Made

- Counted every HTTP attempt in total operations while keeping exact workload counters for the public classroom-v1 dimensions; setup and integrity reads cannot disappear from the denominator.
- Opened all 12 SSE readers from cursor zero and required every durable sequence from 1 through the final snapshot sequence exactly once for each reader.
- Used two real MCP sessions per attempt: issuance, initialize, tool discovery, and a server-validated connector-session report.
- Measured request/response/payload strings with UTF-8 bytes, user text by Unicode code-point iteration, artifact content as decoded raw bytes, and latency with `performance.now()`.
- Used nearest-rank p50/p95 and max without an average or inferred larger capacity.
- Kept report fields fixed and normalized all failure labels, counts, targets, and attempt facts before persistence or stdout.
- Required 208 receipt IDs per attempt—the exact create/join, protocol issuance/report, presence, message, task, and artifact receipt envelope—and cross-checked the unique ID set against its summary.
- Treated missing and extra evidence fields as fixed gate failures; incomplete evidence can never silently normalize to a passing attempt.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Made the missing-profile fixture survive JSON transport**
- **Found during:** Task 2 contract implementation
- **Issue:** An `undefined` patch property disappeared during the helper's JSON serialization, so the intended missing-field negative case reconstructed a complete profile.
- **Fix:** Added an explicit deletion sentinel in the test helper and used it for the missing `sseReaders` case.
- **Files modified:** `tests/phase5-classroom-load.spec.ts`
- **Verification:** All malformed profile cases reject before side effects.
- **Committed in:** `4ebf446`

**2. [Rule 1 - Bug] Matched presence and artifact verification to canonical API units**
- **Found during:** Task 2 first real isolated trial
- **Issue:** Initial presence positions used office-scale coordinates while the API contract requires normalized 0..1 values. Binary downloads also needed raw `arrayBuffer()` handling rather than text decoding, and artifact media had to use the server allowlist.
- **Fix:** Sent one normalized position per member, submitted allowlisted base64 content, and hashed the raw downloaded bytes.
- **Files modified:** `scripts/phase5-load.mjs`
- **Verification:** Final runs pass 24/24 presence writes and 24/24 artifact round trips across two complete suite executions.
- **Committed in:** `4ebf446`

**3. [Rule 3 - Blocking] Restored Next.js-generated metadata after isolated candidate builds**
- **Found during:** Task 2 workspace-integrity check
- **Issue:** `next build` rewrote `next-env.d.ts` and extended `tsconfig.json` with the unique dist path even though the candidate itself was isolated.
- **Fix:** Snapshot both files before the build and restore their exact bytes in `finally`; cleanup remains limited to the runner-owned generated roots and child process.
- **Files modified:** `scripts/phase5-load.mjs`
- **Verification:** Repeated runner executions leave the tracked worktree unchanged.
- **Committed in:** `4ebf446`

**4. [Rule 2 - Missing Critical] Derived report claims from evidence instead of declared status**
- **Found during:** Task 3 report-boundary review
- **Issue:** The first aggregator normalized report fields but still accepted an input attempt's declared `passed` status.
- **Fix:** Recomputed status from totals, workload completion, all four latency classes and thresholds, SSE continuity, receipt uniqueness, artifact checksums, and sanitized failures; missing evidence adds a fixed gate failure.
- **Files modified:** `scripts/phase5-load.mjs`, `tests/phase5-classroom-load.spec.ts`
- **Verification:** A deliberately mislabeled failed attempt remains in the denominator and blocks claimability.
- **Committed in:** `c1a4ee3`

**5. [Audit F-01 - Critical] Rejected incomplete and non-exact attempt evidence**
- **Found during:** Pre-merge audit
- **Issue:** A synthetic 441-operation attempt with no profile or workload fields could still be counted as passed, and receipt evidence only checked self-consistency rather than the exact expected count.
- **Fix:** Required exact attempt/profile/workload/total/size/latency/integrity/failure schemas, the complete operation denominator, exactly 208 nonempty unique receipt IDs, matching receipt counts, and explicit zero 5xx/timeouts. Every malformed or omitted fact now adds a fixed gate failure.
- **Files modified:** `scripts/phase5-load.mjs`, `tests/phase5-classroom-load.spec.ts`
- **Verification:** Exhaustive mutations cover every profile field, every workload field and counter, every total counter, extras, empty/duplicate receipts and effects, and omitted/unknown failure fields; a complete 950/950 control remains claimable.
- **Committed in:** `e3f238b`

**6. [Audit F-02 - Critical] Closed junction/reparse containment aliases**
- **Found during:** Pre-merge audit
- **Issue:** Lexical `test-results` containment accepted a junction whose canonical ancestor resolved to protected `.data` outside the worktree.
- **Fix:** Walked lexical ancestors for reparse points, resolved the nearest existing ancestor with native realpath semantics, and required every canonical target to remain below the canonical test-results root and outside canonical live paths.
- **Files modified:** `scripts/phase5-load.mjs`, `tests/phase5-classroom-load.spec.ts`
- **Verification:** The adversarial junction is rejected and its mutation canary remains absent; ordinary isolated targets and direct production-path negatives still pass.
- **Committed in:** `503bbf4`

**7. [Audit F-03 - Critical] Guaranteed child and generated-root cleanup on exceptions**
- **Found during:** Pre-merge audit
- **Issue:** Build/dist cleanup lived only on the success path, and server shutdown had no forced fallback or outer ownership sweep.
- **Fix:** Tracked build and server children, added graceful-then-forced bounded shutdown, moved child/build/dist/attempt cleanup into `finally`, and serialized the two real runner lifecycle tests to avoid shared Next metadata races.
- **Files modified:** `scripts/phase5-load.mjs`, `tests/phase5-classroom-load.spec.ts`
- **Verification:** A test-only exception immediately after server readiness exits nonzero and records zero owned children with all generated roots absent; a following normal two-attempt execution passes.
- **Committed in:** `85e3847`

**8. [Re-audit R2-F01 - Critical] Required exact latency samples rather than merely nonempty arrays**
- **Found during:** Second pre-merge audit
- **Issue:** Claimability accepted undersampled latency arrays and therefore could publish percentiles from fewer observations than the locked workload promised.
- **Fix:** Derived exact per-attempt denominators from classroom-v1—health 20, snapshot 200, mutation 193 including the retry, public page 5—and rejected missing, extra, failed/non-positive, and unknown samples or classes.
- **Files modified:** `scripts/phase5-load.mjs`, `tests/phase5-classroom-load.spec.ts`
- **Verification:** Seventeen negative variants cover omission, one missing, one extra, invalid samples, and unknown classes; aggregate counts are exactly 40/400/386/10 across two passing attempts.
- **Committed in:** `0d4d4d8`

**9. [Re-audit R2-F02 - Critical] Moved complete canonical layout validation before every mutation**
- **Found during:** Second pre-merge audit
- **Issue:** The run-root check was lexical and later target checks happened after report/build directory creation, allowing an output-root junction to receive mutations before rejection.
- **Fix:** Constructed the entire fixed layout up front, checked exact relationships, reparse ancestors, nearest existing canonical ancestors, test-results containment, run-root containment, and live-data exclusion before metadata restoration, mkdir, build, artifact, report, or server activity.
- **Files modified:** `scripts/phase5-load.mjs`, `tests/phase5-classroom-load.spec.ts`
- **Verification:** A controlled output-root junction outside the worktree exits nonzero and remains completely empty; the protected `.data` alias test also remains green.
- **Committed in:** `bbdce87`

**10. [Re-audit R2-F03 - Critical] Made failure cleanup independent without masking the primary error**
- **Found during:** Second pre-merge audit
- **Issue:** The first report mkdir preceded `try`, and a thrown safety check or `rmSync` in `finally` could skip later targets and replace the original failure; metadata restoration had the same sequential-failure risk.
- **Fix:** Moved the first mkdir into the guarded lifecycle, captured and rethrew the original error after cleanup, attempted each owned child and each prevalidated root independently, normalized cleanup diagnostics, and restored both generated metadata files independently.
- **Files modified:** `scripts/phase5-load.mjs`, `tests/phase5-classroom-load.spec.ts`
- **Verification:** An actual blocked report mkdir still attempts and removes both attempt roots, build, and dist; an injected attempt-1 removal failure retains the original post-start failure while attempt-2, build, dist, and the owned server are cleaned.
- **Committed in:** `9edd33e`

**11. [Independent audit R3-F01 - Critical] Bounded SSE handshakes and candidate builds**
- **Found during:** Independent final audit
- **Issue:** The SSE opening fetch used an indefinitely live abort controller, and the candidate `next build` child had no execution deadline.
- **Fix:** Raced SSE response headers against a 10-second abort deadline and candidate builds against a 5-minute deadline; only the child registered in the runner-owned set is terminated, with the outer lifecycle retaining its independent cleanup sweep.
- **Files modified:** `scripts/phase5-load.mjs`, `tests/phase5-classroom-load.spec.ts`
- **Verification:** A hanging fake handshake aborts promptly, a hanging owned Node child is terminated and removed from the ownership set, and an unowned sibling process remains alive until the test explicitly removes it.
- **Committed in:** `e7a3ca3`

**12. [Independent audit R3-F02 - Critical] Preserved exact public SHA-256 evidence**
- **Found during:** Independent final audit
- **Issue:** Per-attempt evidence retained only artifact match counts, so reviewers could not inspect the exact expected, stored-metadata, and downloaded-byte digests.
- **Fix:** Added 12 fixed-shape checksum records per attempt, validated lowercase 64-hex digests and exact equality, preserved them in JSON, and rendered all 24 attempt/artifact rows in Markdown without paths, names, bodies, credentials, or private content.
- **Files modified:** `scripts/phase5-load.mjs`, `tests/phase5-classroom-load.spec.ts`
- **Verification:** Exact values survive JSON/Markdown normalization; omitted, truncated, malformed, and mismatched digest evidence fails claimability; the real run publishes 24/24 matched rows.
- **Committed in:** `0f584f9`

**13. [Independent audit R3-F03 - Critical] Recorded identical-command replay and response-derived effect keys**
- **Found during:** Independent final audit
- **Issue:** Distinct receipt IDs alone did not demonstrate server replay semantics or prove that one repeated command created no duplicate accepted effect.
- **Fix:** Added one measured identical-message retry per attempt and required HTTP replay status, `replayed: true`, the same receipt ID, and the same returned message ID. Also recorded 208/208 distinct response-derived effect keys independently from receipt IDs. The later R4 audit correctly identified that the initial snapshot check filtered by that returned ID and therefore did not independently prove backend row cardinality.
- **Files modified:** `scripts/phase5-load.mjs`, `tests/phase5-classroom-load.spec.ts`
- **Verification:** Both real attempts record 1/1 returned replay evidence and 208/208 distinct response effect keys; negative mutations of every response proof field fail closed.
- **Committed in:** `b7f9a1b`

**14. [Independent audit R4-F01 - Critical] Replaced the generated-ID tautology with an ID-independent snapshot signature**
- **Found during:** Fourth independent final audit
- **Issue:** The R3 retry check counted final snapshot rows by the original generated message ID. A retry-created duplicate row with a different ID was invisible, so the check could report one effect despite two command-correlated backend rows.
- **Fix:** Added a RED regression with two rows carrying different generated IDs but the same exact observable body, member ID, and author name. The runner matched that signature rather than any generated ID, while the same returned receipt/effect checks remained separate response evidence and the 208/208 field was renamed `responseEffectKeys`. The later R5 audit correctly found that the room snapshot itself was capped at 100 rows, so its unchanged total was not authoritative for the 120-message workload.
- **Files modified:** `scripts/phase5-load.mjs`, `tests/phase5-classroom-load.spec.ts`
- **Verification:** The adversarial different-ID duplicate failed the signature proof, but total backend cardinality remained unresolved until R5 because only the newest 100 snapshot rows were observable.
- **Committed in:** `dc7b4ec`

**15. [Independent audit R5-F01 - Critical] Proved uncapped retry cardinality from isolated SQLite**
- **Found during:** Fifth independent final audit
- **Issue:** Room snapshots cap messages at 100 while classroom-v1 creates 120. A reported 100-to-100 snapshot total could not prove that the backend remained at 120 rows after retry.
- **Fix:** Added a RED SQLite fixture with 120 target-room messages, an out-of-scope matching row in another room, and a 121st same-room duplicate with a different generated ID. The runner now opens only its prevalidated isolated database read-only, applies a one-second SQLite busy timeout, parameterizes the exact room/body/member query, records only total and signature counts, and closes the connection in `finally`. Counts are read immediately before and after retry; capped snapshots are no longer used for cardinality evidence.
- **Files modified:** `scripts/phase5-load.mjs`, `tests/phase5-classroom-load.spec.ts`
- **Verification:** The fixture reads 120 total and one signature for the target room, ignores the other-room match, then reads 121 total and two signatures after the different-ID duplicate and fails the proof. Both real attempts record authoritative totals 120 before/after/expected and signature matches 1 before/after with zero duplicate backend effects; reports expose no body or database path.
- **Committed in:** `1a39fa7`

---

**Total deviations:** 15 auto-fixed (2 bugs, 1 blocking workspace-integrity fix, 1 missing critical report guard, and 11 audit findings across five passes)
**Impact on plan:** All fixes preserve the exact planned envelope and strengthen isolation, metric correctness, and evidence honesty. No larger capacity claim or production mutation was added.

## Issues Encountered

- The plan's Windows child-process RED probe using `spawnSync('npx.cmd', ...)` returned local Node 24 `EINVAL`; the installed Playwright Node CLI produced the required RED result with eight discovered tests, one intended marked failure, and zero skips. The exact `npx playwright` commands succeeded for the later targeted and full gates.
- The first implementation trial honestly recorded two failed attempts because all 24 presence writes used the wrong coordinate unit. The runner was corrected before Task 2 acceptance, and fresh two-attempt candidate reports passed in full.
- The shared test environment briefly reported that Playwright's configured port 3107 was already in use while reusing the available managed test server. Both full commands exited zero; the load candidates themselves used fresh dynamic loopback ports and never contacted port 3108 or the public origin.
- The pre-merge audit found that factual gates were not yet schema-complete, lexical containment did not defeat junction aliases, and success-path cleanup was too narrow. All three findings received failing adversarial tests before their fixes and separate traceable commits.
- The second audit found undersampled latency evidence, a preflight ordering gap at the generated run root, and cleanup error masking. Each received a failing regression first, an atomic fix commit carrying its R2 finding ID, and a fresh full-suite verification.
- The independent final audit found two unbounded waits, count-only SHA evidence, and receipt-only uniqueness evidence. All three received RED-first behavioral/report contracts, atomic R3 commits, and a new isolated two-attempt report; the unrelated sibling worktree server already using port 3107 was observed and left untouched.
- The fourth audit found that the R3 generated-ID snapshot filter was tautological for backend cardinality. R4-F01 received a RED regression with a different generated ID, an atomic fix, a fresh two-attempt report, and a full verification pass without contacting production.
- The fifth audit found that the API snapshot used by R4 exposed only 100 of the workload's 120 messages. R5-F01 received a RED 120-row SQLite regression, an atomic read-only isolated-database fix, a fresh two-attempt run, and a full verification pass without opening any live database.

## User Setup Required

None. The runner creates and removes only its isolated build/database/artifact roots, retains its redacted report pair under its unique ignored test-results directory, and requires no production values.

## Next Phase Readiness

- Plan 05-07 can execute this runner against the frozen candidate and preserve the resulting classroom-v1 JSON/Markdown pair.
- The only claim supported is the exact twice-passing classroom-v1 profile; the runner rejects numeric overrides and does not extrapolate.
- No implementation blocker remains.

## Verification

- RED contract: 8 discovered, 7 passed, 1 intended `PHASE5_RED_LOAD_EXPECTED` failure, 0 skipped.
- Targeted plan gate: `npx playwright test tests/phase5-classroom-load.spec.ts --grep "classroom-v1|continuity|checksum"` - 4 passed.
- Full final gate: `$env:PLAYWRIGHT_BASE_URL='http://127.0.0.1:1'; node node_modules/@playwright/test/cli.js test tests/phase5-classroom-load.spec.ts --reporter=line` - 19 passed using one serialized worker in 54.3 seconds. The dummy base URL disables the unrelated managed server; this specification exercises only runner-owned dynamic loopback candidates.
- Static gate: `npm run typecheck` - passed.
- Latest report inspection: attempt denominator 2, passed attempts 2, failed attempts 0, claimable true, 950/950 operations, 208/208 unique receipts and 208/208 distinct response effect keys in each attempt, 1/1 identical-command retries with the same returned receipt/effect, backend signature matches 1 before and 1 after, authoritative total-message cardinality 120 before/after/expected, and zero duplicate backend retry effects; per-attempt latency samples are exactly 20/200/193/5, aggregate samples exactly 40/400/386/10, 24/24 exact SHA rows, and privacy canaries absent.
- Preflight/cleanup inspection: the controlled junction target stayed empty, the blocked-mkdir case attempted all four root cleanups, the injected removal failure did not skip later roots, the retained normal run root contains only `reports`, and zero active load-runner or candidate-server children remain.

## Self-Check: PASSED

- Created paths verified: `scripts/phase5-load.mjs`, `tests/phase5-classroom-load.spec.ts`, and `.planning/phases/05-durable-deployment-onboarding-and-release-freeze/05-05-SUMMARY.md`.
- Task commits verified: `f662bca`, `4ebf446`, and `c1a4ee3`; remediation commits verified: `e3f238b`, `503bbf4`, `85e3847`, `0d4d4d8`, `bbdce87`, `9edd33e`, `e7a3ca3`, `0f584f9`, `b7f9a1b`, `dc7b4ec`, and `1a39fa7`.
- Branch verified: `worktree-agent-phase5-05` in `C:/Workspace/02. Projects/01. openai-buildweek-worktrees/phase5-05`.
- Base ancestry verified: `d89013c183becd31d93c5546fbefddb5fa30cb96` is the unchanged plan base.
- No production request, port 3108 process, live database/artifact content, account secret, room capability, or resident process was used or mutated; both reparse adversarial tests resolved filesystem metadata only and left their controlled/protected mutation targets untouched, and the unrelated 3107 sibling-worktree server was not terminated or changed.
- The negative self-check marker is absent.

---
*Phase: 05-durable-deployment-onboarding-and-release-freeze*
*Completed: 2026-07-22*
