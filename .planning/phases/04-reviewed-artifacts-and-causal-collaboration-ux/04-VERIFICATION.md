---
phase: 04-reviewed-artifacts-and-causal-collaboration-ux
verified: 2026-07-21T11:17:03Z
status: passed
score: 8/8 must-haves verified
behavior_unverified: 0
re_verification: null
gaps: []
---

# Phase 4: Reviewed Artifacts and Causal Collaboration UX — Verification Report

**Phase Goal:** Collaborators and public viewers can follow immutable work through independent review, host approval, causal room replay, and consistent game-like presentation.

**Verified commit:** `3efcbebd50583d83b65d43e905222c3172f8cb0d`

## Goal Achievement

| # | Truth | Status | Evidence |
|---|---|---|---|
| 1 | Artifact revisions are immutable, checksum-backed, and linked to the producing task and run. | VERIFIED | Phase 4 schema and artifact suites passed 4/4 and 6/6. |
| 2 | A producer cannot self-review and an independent reviewer decides the exact revision with evidence. | VERIFIED | Review/publication suite passed 5/5, including self-review refusal and exact-revision separation. |
| 3 | Only the human host can publish the reviewed revision while prior and unpublished revisions remain intact. | VERIFIED | Host publication and fresh unauthenticated 404 checks passed. |
| 4 | One ordered causal timeline links speech, task, run, artifact, review, movement, and terminal events. | VERIFIED | Causal suite passed 7/7 with contiguous held-out event sequences 1 through 34. |
| 5 | Two real browser contexts render identical persisted AI speech and server-derived mention movement. | VERIFIED | Held-out browser backstop passed 1/1. |
| 6 | A disconnected client recovers missed committed events, canonical position, completed task, and completed run. | VERIFIED | Cursor advanced from 29 to 34 during the offline interval and the replacement browser converged. |
| 7 | A public viewer sees only the approved dossier and downloads checksum-identical bytes without authentication. | VERIFIED | Results suite passed 5/5 and public `wedig.dev` smoke returned HTTP 200 with exact SHA-256 bytes. |
| 8 | Responsive, hostile-content, reduced-motion, predecessor-regression, build, and fail-closed release gates remain green. | VERIFIED | UI suite passed 4/4, regression 24/24, production build passed, and the complete release command exited 0. |

**Score:** 8/8 truths verified; 0 behavior-unverified.

## Verification Commands

The final complete release command ran from 2026-07-21 20:08:19 through 20:17:03 KST and exited 0 after 524.368 seconds:

```text
npm run test:release  PASS
```

It covered typecheck, production build, all Phase 1–4 named suites, the Phase 4 held-out backstop, and the remaining 24/24 regression tests. The local Windows run used Node 24.18.0; checked-in CI remains pinned to the required Node 22 clean-install path.

## Production Evidence

- Local and public health returned service `wedig`, schema 13, and build `9KFdZOFDqOYuP914aVa5L`.
- The fixed public result at `https://wedig.dev/posts/quest-mrskk64e-d19a5d/result` rendered successfully.
- Artifact `d1f790d7-f105-4a0a-b4f3-038a55ee746a` downloaded as 8,295 bytes with SHA-256 `e66a6e98237f4dafea2b9879af1ff4e8c994ead0fcc94ab3cecfe878890ca68d`.
- Public projection inspection found zero forbidden keys.

## Known Boundaries

- The curated production artifact predates Phase 4, so unavailable run, review, publication, and limitation provenance is labeled rather than fabricated.
- Phase 5 owns the fresh external GitHub-account and second-computer onboarding journey, raw footage, restart recovery, backup restore, load, and version-freeze proof.
- Devpost legal attestation and final submission remain owner-only.
