# Phase 5 Full Re-verification Log

**Started:** 2026-07-22T08:39:00+09:00
**Instruction:** Re-run Phase 5 from Plan 05-01 in order; do not skip plans previously marked complete.
**Starting candidate source:** `12c7197be2d9fd1892dcc0a4b4908de5a801b793`
**05-07 source:** Assigned by the clean Task 1 commit after the fixes recorded below.
**Currently deployed source:** `086e43150d6487a806d8daaadc259bf37b8dce3f`

This log records only safe verification facts. Credentials, local workspace paths, process identifiers, OAuth data, and private artifact bodies are excluded.

## Baseline

- Node.js verification runtime: `v22.23.1`.
- Candidate contains the completed Phase 5 integration history and the later autonomous-role/review fixes.
- Public and local health agree on schema version `14` and one build ID.
- Phase 5 Plans 05-01 through 05-06 have summaries; 05-07 remains the only plan without a summary.
- The earlier expedited live capture was stopped before restarting this ordered pass; its raw MKV was retained on the capture computer.

## 05-01 — Public Release Identity and Readiness

**Verified:** 2026-07-22T08:43:50+09:00
**Result:** PASS for the 05-01 contract. The live release remains intentionally `not_frozen`; freezing belongs to 05-07.

| Check | Evidence | Result |
|---|---|---|
| Static contract | TypeScript strict `--noEmit` under Node.js 22 | PASS |
| Browser/API contract | `tests/phase5-release-panel.spec.ts` | 9/9 PASS |
| Public/local API parity | Fixed top-level allowlist, seven version fields, five readiness rows, `Cache-Control: no-store` | PASS |
| Fail-closed invalid input | Invalid public/local slug returns sanitized HTTP 400 | PASS |
| Public Results rendering | One release panel, seven version rows, five readiness rows, one canonical projection | PASS |
| Public safety/layout | No destructive release control; no horizontal overflow at 1180px | PASS |
| Evidence ownership | `ArtifactInput` has no release ID; migration 14 makes an existing non-null artifact release ID immutable | PASS |

Observed live state: `not_frozen`. This is not treated as a failure because the candidate has not passed Plan 05-07 freeze gates yet.

## 05-02 — Durable Windows Production Readiness

**Verified:** 2026-07-22T08:46:57+09:00
**Result:** PASS for the automated 05-02 contract; the real pre-login recovery checkpoint remains open for 05-07 as required by the original plan.

| Check | Evidence | Result |
|---|---|---|
| Runtime | Exact Node.js `v22.23.1` | PASS |
| Isolated Windows lifecycle contract | `tests/phase5-readiness.spec.ts --workers=1` | 5/5 PASS |
| Static contract | TypeScript strict `--noEmit` | PASS |
| Live candidate readiness | Application, database, artifact storage, connector compatibility, and public origin | 5/5 READY |
| Exact version identity | Node `22.23.1`, schema `14`, and the candidate release ID agree | PASS |
| Installed production task | Read-only exact-shape status | DRIFTED |

The installed `WeDig Production` task is a legacy shape and was not silently replaced. The original 05-02 plan explicitly assigns OS-managed credential installation plus real reboot/pre-login observation to 05-07. This remains a blocking 05-07 human checkpoint; no unrelated task, listener, tunnel, or live data was modified during this pass.

## 05-03 — Coordinated Backup and Isolated Restore

**Verified:** 2026-07-22T08:49:54+09:00
**Result:** PASS against both adversarial fixtures and current production data.

| Check | Evidence | Result |
|---|---|---|
| Backup/restore contract | `tests/phase5-backup-restore.spec.ts --workers=1` under Node.js 22 | 7/7 PASS |
| Live coordinated backup | WAL-fenced online backup with DB-derived artifact allowlist | PASS |
| Snapshot integrity | Schema `14`, SQLite integrity `ok`, 153 artifacts | PASS |
| Manifest binding | Detached manifest SHA-256 `46836f6aa21d700bd0b41f7b2ac500e9df0246b8f21d3e4c4dff3f7c56a27383` | PASS |
| Clean isolated restore | Separate restore root and nonproduction loopback port | PASS |
| Representative download | Exact byte size and SHA-256 served from restored state | PASS |

The source production database and artifact tree were read through the coordinated snapshot path. The restore target was new and isolated; no live path, port 3108, production dist, or retained rollback was overwritten.

## 05-04 — Alias-Only Causal Trace

**Verified:** 2026-07-22T08:53:28+09:00
**Result:** PASS for the exporter contract; a new eligible live trace must be produced by the 05-06 external UAT before freeze.

| Check | Evidence | Result |
|---|---|---|
| Trace exporter contract | `tests/phase5-ops-evidence.spec.ts --workers=1` under Node.js 22 | 6/6 PASS |
| Script syntax | Node.js `--check` | PASS |
| Complete alias graph | Request, receipt, event, run, task, revision, review, publication, outcome | PASS in production-shaped store fixture |
| Privacy boundary | IDs remain join-only; credentials, bodies, paths, prompts, reasoning, and raw errors are excluded | PASS |
| Determinism/atomicity | Parallel generation and all interruption boundaries | PASS |
| Current live eligible chain | Published revision with event sequence, producing run, task, and independent review | 0 FOUND |

The live database contains published historical revisions, but none currently combines a resident producing run with exact independent review and publication. This is not hidden or substituted with a browser-only artifact. Plan 05-06 must create the genuine external two-agent chain, after which the exporter will be run again and its JSON/Markdown hashes bound into 05-07.

## 05-05 — Measured Classroom Load Envelope

**Verified:** 2026-07-22T08:55:35+09:00
**Result:** PASS. A fresh two-attempt classroom-v1 report is claimable.

| Check | Evidence | Result |
|---|---|---|
| Complete load contract | `tests/phase5-classroom-load.spec.ts --workers=1` under Node.js 22 | 19/19 PASS |
| Fixed profile | 12 members/SSE readers, 2 protocol connectors, 120 messages, 200 snapshots, 48 tasks, 12 64-KiB artifacts | PASS twice |
| Operation denominator | 950 planned, 950 attempted, 950 passed, 0 failed | PASS |
| Integrity | Event continuity, receipt uniqueness, artifact checksums | PASS |
| Health latency | p95 14.49 ms, max 16.06 ms | PASS |
| Snapshot latency | p95 59.37 ms, max 61.40 ms | PASS |
| Mutation latency | p95 75.84 ms, max 79.69 ms | PASS |
| Public-page latency | p95/max 97.98 ms | PASS |
| Report binding | JSON SHA-256 `f33147f56bc32df638403b9125e781838c05d885cb6622e242d2e4ba9051e221`; Markdown SHA-256 `ba60d9d5acfca53c37be4fa5682c92c691706cd618ebb261ebe59111abc1e95a` | PASS |

These are isolated small-classroom measurements, not an internet-scale claim. The runner contacted neither production port 3108 nor the public origin and retained every attempt in the denominator.

## 05-06 — External UAT Contract and Rehearsal

**Verified:** 2026-07-22T09:06:20+09:00
**Result:** PASS for the Node.js 22 automated rehearsal and privacy validator. Real external proof remains intentionally pending until the exact candidate is deployed in 05-07.

| Check | Evidence | Result |
|---|---|---|
| External UAT contract | `tests/phase5-external-uat.spec.ts --workers=1` under Node.js 22 | 4/4 PASS |
| Static contract | TypeScript strict `--noEmit` | PASS |
| Independent-context journey | Request/approval, persisted Codex speech, task/run, artifact, independent review, host publication, public checksum | PASS in automated rehearsal |
| Privacy and forgery rejection | Secret/path/private-text canaries, forged trace, fake media containers, incomplete proof | PASS |
| Template/schema parity | Added required pre-freeze/frozen manifest digest and reboot-end fields; clarified exact validator inputs | FIXED AND REVERIFIED |
| Existing real room | Approved participants but no messages, tasks, runs, artifacts, reviews, publications, or complete trace | NOT ELIGIBLE YET |
| Exact deployed candidate | Public deployment still identifies the earlier source rather than this candidate | PENDING 05-07 |
| Fresh external identity | Previously used participant accounts cannot satisfy the never-seen identity attestation | PENDING USER CHECKPOINT |

The preparation recordings and failed connector-button attempt were retained as failed-attempt evidence, not promoted as successful UAT. The final run must start after candidate cutover, include one genuinely never-seen GitHub identity on a separate machine, preserve all retries/interventions, complete the governed artifact chain, and finish with trace export plus reboot recovery. Only that run can close OPS-05.

## 05-07 — Candidate Integration (Task 1 in progress)

**Verified:** 2026-07-22T09:22:00+09:00
**Result:** The full Phase 5 command graph passes locally on exact Node.js 22.23.1. Source commit, CI, cutover, external UAT, reboot, and freeze remain pending.

| Check | Evidence | Result |
|---|---|---|
| Stale Phase 3 cardinality remediation | Exact task, peer-review, and role-kickoff wakeup composition plus resume semantics | FIXED |
| Phase 3 backstop | `test:phase3-backstop` | 4/4 PASS |
| Phase 5 controller safety | Node test suite | 13/13 PASS |
| Phase 5 full command graph | `npm run test:phase5` under Node.js 22 | PASS, zero skipped/failing suites |
| Safe live cutover primitive | Exact old-listener verification, candidate task start, bounded health checks, rollback | IN PROGRESS |
| Exact candidate CI | New source commit not created yet | PENDING |

The first full `test:release` attempt reached the final regression group after passing typecheck, build, and Phases 1–5, then failed one stale source-text assertion in `tests/live-room.spec.ts`. The product prompt now allows evidence-backed independent AI review while retaining human-only publication, so the historical assertion that AI never approves or rejects was no longer the contract. The regression now asserts review-versus-publication separation and the exact human-host publication boundary; the complete regression group passes 24/24. A second full release graph is required before the source commit is created.

**Full release rerun:** PASS on exact Node.js `v22.23.1` in 827.1 seconds. The one fail-closed command graph completed typecheck, production build, Phases 1–5, the cutover contract, and the 24-test regression group with exit code 0.
