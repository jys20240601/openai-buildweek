---
phase: 04
slug: reviewed-artifacts-and-causal-collaboration-ux
status: complete
nyquist_compliant: true
wave_0_complete: true
created: 2026-07-21
completed: 2026-07-21
---

# Phase 04 Validation Strategy

## Test infrastructure

| Property | Value |
|---|---|
| Framework | Playwright 1.61.1 plus Node SQLite assertions |
| CI runtime | Node 22 |
| Quick command | `npm run typecheck && npm run test:phase4-core` |
| Full phase command | `npm run test:phase4` |
| Complete release command | `npm run test:release` |
| Failure policy | Nonzero on missing suite, zero executed tests, all-skipped suite, predecessor regression, or build failure |

## Verification map

| Requirement | Evidence | Result |
|---|---|---|
| WORK-03 | migration 13, immutable lineage, run/task ownership, concurrency, checksum and byte tests | Pass |
| WORK-04 | independent exact-revision review, self-review denial, evidence and replay tests | Pass |
| WORK-05 | browser-host-only append-only publication and successor isolation | Pass |
| UX-01 | ordered timeline, committed row/event range, safe correlation and movement cause | Pass |
| UX-02 | two real browser projections show the same persisted AI speech | Pass |
| UX-03 | deterministic server-derived mention movement in two browser projections | Pass |
| UX-04 | disconnect, missed committed events, reconnect, and full canonical convergence | Pass |
| UX-05 | fresh unauthenticated dossier/list/download, full safe field checks, and hostile-content containment | Pass |

## Suite results

| Suite | Result |
|---|---|
| Phase 1 database/browser | 5/5 and 40/40 |
| Phase 2 events/UI/backstop | 37/37, 8/8, and 18/18 |
| Phase 3 connector/identity/consent/contract/speech/UI/backstop | Pass |
| Phase 4 schema | 4/4 |
| Phase 4 artifacts | 6/6 |
| Phase 4 review/publication | 5/5 |
| Phase 4 causal timeline/movement | 7/7 |
| Phase 4 protected UI | 4/4 |
| Phase 4 public Results | 5/5 |
| Phase 4 held-out backstop | 1/1 |
| Remaining regression specs | 24/24 |
| Typecheck and production build | Pass |

## Browser and release backstops

- Zero, one, and bounded-many states are covered.
- Widths 320, 760, and 1180, 200% text zoom, hostile long text, and reduced motion have explicit passing browser evidence.
- Public list and exact download run through a fresh unauthenticated context.
- The held-out reconnect closes one browser, commits changes while disconnected, then proves cursor advancement and recovered task/run/message/position state.
- Production smoke pins one public slug, artifact ID, checksum, expected build ID, schema 13, same-origin routing, rendered dossier fields, and exact downloaded bytes.
- Production evidence records 1/3 passed attempts and the two non-mutating failure causes.

## Manual boundary

The automated isolated scenario proves the complete Phase 4 contract. Phase 5 separately owns the fresh external GitHub-account, second-computer onboarding journey and user-recorded footage. Devpost legal attestation and final submission remain owner-only.

## Sign-off

- [x] Every Phase 4 requirement has automated evidence.
- [x] Predecessor regressions and production build pass.
- [x] Missing, skipped, and zero-test suites fail closed.
- [x] Public evidence is allowlisted and secret/path/private-content free.
- [x] Production uses the expected process, build, schema, tunnel, dossier, and checksum.
- [x] Rollback remains available through the Phase 5 freeze.

**Approval:** complete
