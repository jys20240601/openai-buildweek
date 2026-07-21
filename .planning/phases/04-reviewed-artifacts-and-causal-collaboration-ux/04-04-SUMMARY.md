---
phase: 04-reviewed-artifacts-and-causal-collaboration-ux
plan: "04"
subsystem: reviewed-artifact-causal-room-ui
tags: [react, phaser, artifacts, review, publication, timeline, accessibility, i18n]
requires:
  - phase: 04-reviewed-artifacts-and-causal-collaboration-ux
    provides: Immutable artifact revisions, independent reviews, publication decisions, causal timeline, and movement intent APIs
provides:
  - Exact-revision artifact workbench separating submission, independent review, and human publication
  - Protected causal timeline with canonical ordering, repair, paging, and verbatim speech
  - Server-destination speaker movement shared by ordinary messages and atomic mention assignments
  - Paired Korean and English chrome with responsive, keyboard, and reduced-motion behavior
affects: [phase-4-public-dossier, phase-4-real-use, phase-5-onboarding, phase-6-evidence]
tech-stack:
  added: []
  patterns:
    - Server-returned allowed actions are the only source of review and publication controls
    - Exact revision, checksum, and append-only history stay visible through confirmation and retry
    - Canonical movement intent drives the speaking mole while focused inputs pause local traversal
key-files:
  created:
    - src/components/artifact-workbench.tsx
    - src/components/causal-timeline.tsx
  modified:
    - src/components/live-room.tsx
    - src/components/pixel-office-game.tsx
    - src/lib/collab-store.ts
    - src/lib/i18n.ts
    - src/app/live-room.css
    - tests/phase4-ui.spec.ts
key-decisions:
  - "Revision, independent review, and host publication remain separate regions and separate retry identities."
  - "Public artifact projections omit private evidence notes and references while retaining publication rationale and limitations."
  - "Atomic host mention assignments emit the same caused movement intent as ordinary exact-mention messages."
  - "Fullscreen keeps the game visible and bounds the collaboration column with intentional local scrolling."
patterns-established:
  - "Confirmation dialogs name the exact revision and checksum, trap focus, close on Escape, and restore their trigger."
  - "Timeline repair reloads from the canonical cursor without discarding already authorized rows on ordinary retry failures."
requirements-completed: [UX-01, UX-02, UX-03, UX-04]
coverage:
  - id: D1
    description: "Participants can inspect exact revision lineage, independent evidence, and append-only human publication without receiving forbidden actions."
    requirement: WORK-03, WORK-04, WORK-05
    verification:
      - kind: integration
        ref: "tests/phase4-review.spec.ts and tests/phase4-ui.spec.ts"
        status: pass
    human_judgment: false
  - id: D2
    description: "The protected timeline preserves canonical sequence, causal focus, pagination, repair, and verbatim speech."
    requirement: UX-01, UX-02
    verification:
      - kind: integration
        ref: "tests/phase4-causal.spec.ts and tests/phase4-ui.spec.ts"
        status: pass
    human_judgment: false
  - id: D3
    description: "Exact mention movement uses one server destination for the speaker across direct messages, atomic assignments, reconnect, focus pause, and reduced motion."
    requirement: UX-03, UX-04
    verification:
      - kind: integration
        ref: "tests/live-room.spec.ts, tests/office-movement.spec.ts, and tests/phase1-live-room-ui.spec.ts"
        status: pass
    human_judgment: false
duration: 49min
completed: 2026-07-21
status: complete
---

# Phase 4 Plan 04: Reviewed Artifact and Causal Room UX Summary

**The live room now presents immutable revisions, independent evidence, human publication, causal replay, and speaker movement as one responsive server-owned workflow.**

## Performance

- **Duration:** 49 min
- **Started:** 2026-07-21T17:43:43+09:00
- **Completed:** 2026-07-21T18:32:50+09:00
- **Tasks:** 3
- **Files created/modified:** 12

## Accomplishments

- Added an artifact workbench with lineage heads, exact checksums, producer-safe review actions, evidence-linked decisions, host-only publication, append-only histories, and retry-stable command identities.
- Added a protected causal timeline with canonical sequence, safe summaries, verbatim speech, cause focus, cursor loading, repair, and retained authorized content on retry.
- Removed client message parsing from live movement and converted the normalized server destination into Phaser coordinates for the speaking mole.
- Added the missing movement event to atomic host mention assignments so the real host UI path matches ordinary mention behavior.
- Added paired Korean/English chrome, portal confirmation dialogs, keyboard focus management, local overflow, responsive layouts, and reduced-motion convergence.

## Task Commits

1. **Task 1: Pin the protected room UX contract in red browser tests** - `fb27e0e` (test)
2. **Tasks 2-3: Build the reviewed workbench, causal timeline, and convergent office UX** - `6710d6e` (feat)

## Verification

- `npm run typecheck` - pass
- `node scripts/phase4-artifact-fixtures.cjs test causal` - 7/7
- `node scripts/phase4-artifact-fixtures.cjs test ui` - 4/4
- `npm run test:phase1-live-room-ui` - 10/10
- `npm run test:classroom` - 2/2
- Focused review suite - 5/5
- Focused office movement suite - 2/2

## Deviations from Plan

### Auto-fixed Issues

**1. Corrected normalized server movement coordinates at the Phaser boundary**
- **Found during:** Task 3 UI review
- **Issue:** A normalized `0..1` destination was initially treated as canvas pixels.
- **Fix:** Convert to canvas dimensions and clamp only after conversion.
- **Verification:** The browser observes the speaker reaching the server-projected destination.

**2. Closed public evidence and action-projection gaps**
- **Found during:** Task 2 adversarial review
- **Issue:** Public DTOs retained private review evidence fields, and the workbench needed complete publication history and explicit allowed actions.
- **Fix:** Redacted public evidence notes/references, returned full append-only publication history, and projected role-scoped actions and blockers.
- **Verification:** Review 5/5 and public projection assertions pass.

**3. Preserved retry identity and confirmation accessibility**
- **Found during:** Task 2 browser regression
- **Issue:** Upload, review, and publication retries could create fresh command identities; confirmation focus was not fully modal.
- **Fix:** Retained signature-bound command ids through failure and added portal, inert background, focus trap, Escape, and trigger restoration.
- **Verification:** Phase 4 UI 4/4 and Phase 1 room UI 10/10 pass.

**4. Added movement to the atomic host assignment path**
- **Found during:** Final classroom regression
- **Issue:** Ordinary exact-mention messages emitted movement, but the host UI's atomic mention-assignment endpoint did not.
- **Fix:** Resolve the exact approved target and append the caused movement event in the same transaction as message and task creation.
- **Verification:** Classroom collaboration 2/2 and mention retry/pause regressions pass.

---

**Total deviations:** 4 auto-fixed correctness, privacy, retry, and accessibility issues.
**Impact on plan:** No scope expansion; the fixes make the intended room workflow true on the actual host UI path.

## User Setup Required

None for this plan. Multi-computer GitHub-account real-use verification remains scheduled for Phase 5 after Phase 4 release gating.

## Next Phase Readiness

- Plan 04-05 can build the public Results dossier from redacted published artifact projections and complete UX-05.
- Plan 04-06 can run the held-out full loop, real-use check, regression/CI gate, and production refresh.
- The existing production deployment remains untouched until that release gate.

---
*Phase: 04-reviewed-artifacts-and-causal-collaboration-ux*
*Completed: 2026-07-21*
