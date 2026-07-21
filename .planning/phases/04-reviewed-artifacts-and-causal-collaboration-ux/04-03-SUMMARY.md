---
phase: 04-reviewed-artifacts-and-causal-collaboration-ux
plan: "03"
subsystem: causal-timeline-mention-movement
tags: [events, timeline, unicode, movement, replay, nextjs]
requires:
  - phase: 04-reviewed-artifacts-and-causal-collaboration-ux
    provides: Exact revisions, independent reviews, and publication events from plans 04-01 and 04-02
provides:
  - Exact NFC-aware approved-member mention resolution with ambiguity refusal
  - Deterministic server-owned movement intents persisted with message causation and member position
  - Participant-authorized causal timeline projected from the canonical room event sequence
  - Verbatim authorized speech replay with cursor repair and safe event redaction
affects: [phase-4-room-ui, phase-4-public-dossier, phase-4-real-use, phase-5-release, phase-6-evidence]
tech-stack:
  added: []
  patterns:
    - Timeline is a protected projection of room_events.sequence rather than a second log
    - Mention text selects at most one approved member while the server alone derives coordinates
key-files:
  created:
    - src/lib/mention-movement.ts
    - src/lib/collab-timeline.ts
    - src/app/api/rooms/[code]/timeline/route.ts
    - tests/phase4-causal.spec.ts
  modified:
    - src/lib/collab-store.ts
    - src/lib/room-event-store.ts
    - scripts/phase4-artifact-fixtures.cjs
    - tests/phase2-events.spec.ts
key-decisions:
  - "One normalized display name may resolve only when exactly one approved, non-removed member owns it and no different eligible mention is present."
  - "Movement destinations are bounded integer permille facts derived only from room, message, source, and target identifiers."
  - "Timeline ordering, pagination, and repair remain owned by room_events.sequence; message bodies are joined from authorized rows and never copied into event payloads."
patterns-established:
  - "Message and movement commit atomically, with movement caused by the message event and the speaker position persisted in the same transaction."
  - "Timeline responses omit command and audit identities while retaining viewer-scoped event payload projection."
requirements-completed: []
coverage:
  - id: D1
    description: "Exact Unicode mention matching creates one deterministic bounded movement only for an unambiguous eligible target and reconnect reads the persisted position."
    requirement: UX-03
    verification:
      - kind: integration
        ref: "tests/phase4-causal.spec.ts#MOV4-01..04"
        status: pass
      - kind: other
        ref: "node scripts/phase4-artifact-fixtures.cjs test causal"
        status: pass
    human_judgment: false
  - id: D2
    description: "Protected timeline pages canonical events in sequence order, joins exact speech, exposes cause links, and returns canonical cursor repair."
    requirement: UX-01, UX-02
    verification:
      - kind: integration
        ref: "tests/phase4-causal.spec.ts#CAUS4-01..03"
        status: pass
      - kind: other
        ref: "npm run test:phase2-events"
        status: pass
    human_judgment: false
  - id: D3
    description: "Two clients and a reconnect observe one movement intent and the same persisted speaker position without trusting hostile coordinate text."
    requirement: UX-04
    verification:
      - kind: integration
        ref: "tests/phase4-causal.spec.ts#MOV4-03"
        status: pass
    human_judgment: false
duration: 10min
completed: 2026-07-21
status: complete
---

# Phase 4 Plan 03: Causal Timeline and Mention Movement Summary

**Messages now create safe server-owned movement facts, and approved participants can replay one actor/cause/speech timeline directly from the durable room sequence.**

## Performance

- **Duration:** 10 min
- **Started:** 2026-07-21T17:22:00+09:00
- **Completed:** 2026-07-21T17:32:00+09:00
- **Tasks:** 3
- **Files created/modified:** 8

## Accomplishments

- Added NFC-normalized exact mention resolution covering prefix names, token boundaries, duplicate normalized names, multiple targets, self mentions, and pending or removed members.
- Persisted deterministic integer-permille movement, message causation, and the speaker's canonical position atomically, including stable receipt replay and snapshot recovery.
- Added a no-store protected timeline endpoint that pages the existing event sequence, joins authorized speech verbatim, projects safe identities and causes, and uses existing repair snapshots.
- Preserved the Phase 2 durability contract after migrating old review expectations: causal tests passed 7/7 and the full event suite passed 37/37.

## Task Commits

1. **Task 1: Pin causal replay and exact mention behavior in red tests** - `483b086` (test)
2. **Task 2: Derive and persist one server-owned mention movement** - `90298a1` (feat)
3. **Task 3: Build the authorized causal timeline projection** - `804f666` (feat)

## Decisions Made

- Longest-name selection resolves prefix overlap only at the same mention offset; distinct eligible targets or duplicate normalized names refuse movement instead of guessing.
- The movement event contains only identifiers and bounded permille coordinates. Message text, paths, tokens, prompts, and reasoning remain outside its payload.
- The timeline exposes stable summary keys and safe scalar arguments but never command or audit identifiers; ordinary participant run diagnostics still use the established Phase 2 projection.
- UX requirements remain open until Plan 04 connects these server facts to the visible room timeline, speech bubble, and office animation.

## Deviations from Plan

### Auto-fixed Issues

**1. Replaced destructive timestamp and gap fixtures with append-only-safe isolated fixtures**
- **Found during:** Task 3
- **Issue:** Initial tests attempted to update and delete room events, correctly triggering the append-only guard.
- **Fix:** Seeded identical timestamps and noncontiguous sequences in isolated databases without mutating committed history.
- **Verification:** Causal suite 7/7.

**2. Migrated Phase 2 review assertions to the Phase 4 independent review contract**
- **Found during:** Task 3 regression
- **Issue:** Three Phase 2 assertions still expected migration 12 or mutable host self-review.
- **Fix:** Updated the migration count and exercised evidence-backed review from a different approved participant.
- **Verification:** Focused failures 3/3, then full Phase 2 event suite 37/37.

---

**Total deviations:** 2 auto-fixed test-contract issues.
**Impact on plan:** No product scope expansion; both fixes preserve append-only history and the review boundary established earlier in Phase 4.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Plan 04-04 can render the protected workbench and timeline directly from `latestMovementIntent` and `/timeline` without parsing chat for authority or coordinates.
- Production remains on the previous stable build until the Phase 4 held-out release gate.

---
*Phase: 04-reviewed-artifacts-and-causal-collaboration-ux*
*Completed: 2026-07-21*
