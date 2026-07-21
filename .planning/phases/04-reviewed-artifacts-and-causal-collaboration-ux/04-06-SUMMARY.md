---
phase: 04-reviewed-artifacts-and-causal-collaboration-ux
plan: "06"
subsystem: release-proof-and-production
tags: [playwright, ci, production, rollback, public-smoke, evidence]
requires:
  - phase: 04-reviewed-artifacts-and-causal-collaboration-ux
    provides: Immutable revisions, independent reviews, causal room UX, and public result dossiers
provides:
  - One browser-backed held-out two-identity proof for every Phase 4 requirement
  - Fail-closed named suites and a complete Node 22 CI release gate
  - Exact production build/schema identity and fixed public dossier smoke verification
  - Redacted real-use evidence with failed-attempt denominators and retained rollback
affects: [phase-5-real-use, phase-6-evidence, devpost, production]
key-files:
  created:
    - tests/phase4-backstop.spec.ts
    - scripts/phase4-real-use.mjs
    - src/app/api/health/route.ts
    - .planning/phases/04-reviewed-artifacts-and-causal-collaboration-ux/04-REAL-USE.md
  modified:
    - scripts/phase4-artifact-fixtures.cjs
    - scripts/start-wedig-production.ps1
    - package.json
    - .github/workflows/ci.yml
key-decisions:
  - "Release evidence must fail closed on zero/all-skipped tests and preserve failed-attempt denominators."
  - "Production readiness is the conjunction of expected process identity, exact build ID, schema 13, public dossier DOM, and checksum-matched bytes."
  - "The production tunnel remains live during candidate build and validation; build, database, and artifacts form one rollback unit."
requirements-completed: [WORK-03, WORK-04, WORK-05, UX-01, UX-02, UX-03, UX-04, UX-05]
duration: 70min
completed: 2026-07-21
status: complete
---

# Phase 4 Plan 06: Held-out Release and Production Proof Summary

**Phase 4 is now browser-proven, regression-gated, deployed as schema 13, and publicly verified against an exact build and artifact checksum.**

## Accomplishments

- Added a held-out full-stack scenario with two distinct identities, resident credentials, runs, exact revision lineage, independent evidence review, host publication, private successor, causal movement, true offline reconnect recovery, and fresh unauthenticated Results/download verification.
- Strengthened the test harness so a missing, zero-test, or all-skipped Phase 4 suite cannot report green; added the complete release chain to Node 22 CI.
- Updated predecessor regressions to the Phase 4 review, publication, and producing-run contracts without weakening their original guarantees.
- Added a safe health response and required the launcher to identify the expected WeDig `next start` listener instead of trusting any process bound to port 3108.
- Built and tested a separate production candidate, retained a coordinated rollback, switched only the verified application process, preserved the Cloudflare tunnel, and verified schema/build identity locally and publicly.
- Recorded honest held-out and public-smoke evidence, including two non-mutating failed smoke attempts and the legacy provenance limitations of the curated production artifact.

## Verification

- `npm run typecheck` — pass
- `npm run build` — pass
- Phase 1 database/browser — 5/5 and 40/40
- Phase 2 events/UI/backstop — 37/37, 8/8, 18/18
- Phase 3 named suites — pass
- Phase 4 schema/artifacts/review/causal/UI/Results/backstop — 4/4, 6/6, 5/5, 7/7, 4/4, 5/5, 1/1
- Remaining regression suite — 24/24
- Candidate health — service `wedig`, schema 13, expected build ID
- `https://wedig.dev` public smoke — HTTP 200 surfaces and checksum-matched exact download
- Complete `npm run test:release` gate — exit 0 in 524.368 seconds (2026-07-21 20:08:19–20:17:03 KST), with no failing stage

## Deviations from Plan

### Auto-fixed issues

1. Migrated stale predecessor tests from mutable/self review to independent append-only review and human publication.
2. Linked Phase 3 room-agent artifact submissions to their active producing runs.
3. Replaced unreliable `networkidle` production probing with an exact rendered-dossier readiness check.
4. Added explicit release process identity and build/schema health because port-only checks could accept an unrelated listener.

## User Setup Required

Phase 5 now requires the prepared second computer and separate GitHub account for the external onboarding/real-use run. Record raw real-use footage during that run; finalize narration and edits after the Phase 5 freeze.

## Next Phase Readiness

- The Phase 4 code and public surface are frozen and ready for multi-computer real-use testing.
- Rollback is retained through the Phase 5 freeze.
- Owner-only Devpost legal attestation and final submission remain untouched.

---
*Phase: 04-reviewed-artifacts-and-causal-collaboration-ux*
*Completed: 2026-07-21*
