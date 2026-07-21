---
phase: 03-resident-connector-and-observable-two-agent-loop
plan: "12"
subsystem: observable-room-controls
tags: [role-contract, speech, run-control, playwright, responsive, accessibility]
requires:
  - phase: 03-resident-connector-and-observable-two-agent-loop
    provides: Ratifiable role contracts, typed lifecycle speech, authority revocation, and verified UI foundations
provides:
  - Four-state host-ratified role-contract card with server counters and actions
  - Seven localized lifecycle-speech chips with untranslated inert bodies
  - Truthful run revocation with row-local pending state and no optimistic office mutation
  - Responsive and adversarial browser backstops at the locked widths and double zoom
affects: [03-13, phase-4-hardening, phase-6-evidence]
tech-stack:
  added: []
  patterns:
    - Governance controls render only from server-returned allowedActions and carry optimistic-concurrency fields
    - User and AI authored text always renders through React text nodes without markup interpretation
key-files:
  created: []
  modified:
    - src/components/live-room.tsx
    - src/components/office.tsx
    - src/lib/i18n.ts
    - src/app/live-room.css
    - tests/phase3-ui.spec.ts
    - tests/phase2-ui.spec.ts
    - tests/phase1-ui-states.spec.ts
key-decisions:
  - "Role-contract ratify and reject controls depend exclusively on the server's allowedActions projection."
  - "All run controls are host UI, and revoke joins cancel/retry without changing office state until the next connector presence projection."
  - "Lifecycle speech kind is mapped from the stored speechKind field; the client never classifies a message body."
patterns-established:
  - "Long proposal collections stay in a 360px bounded scroll region and all new actions retain 44px targets."
  - "Ratified roles flow into identity and task-owner text only after the server projects the ratified state."
requirements-completed: [AGNT-05, AGNT-06, WORK-01]
coverage:
  - id: D1
    description: "All contract states, the server counter, inert proposals, server actions, and ratified role propagation render correctly."
    requirement: WORK-01
    verification:
      - kind: browser
        ref: "tests/phase3-ui.spec.ts#role contracts use server counters and actions while speech kinds remain typed and untranslated"
        status: pass
    human_judgment: false
  - id: D2
    description: "Seven persisted speech kinds map to localized chips while hostile bodies remain untranslated inert text."
    requirement: AGNT-05
    verification:
      - kind: browser
        ref: "tests/phase3-ui.spec.ts#role contracts use server counters and actions while speech kinds remain typed and untranslated"
        status: pass
    human_judgment: false
  - id: D3
    description: "Revoke carries version and fence, disables one row, and changes no mole until a later presence projection."
    requirement: AGNT-06
    verification:
      - kind: browser
        ref: "tests/phase3-ui.spec.ts#revoke disables one row and leaves the office unchanged until server presence changes"
        status: pass
      - kind: regression
        ref: "npm run test:phase2-ui"
        status: pass
    human_judgment: false
  - id: D4
    description: "Contract, identity, consent labels, and speech remain contained and inert across 320, 760, 1180, and 200 percent zoom."
    requirement: WORK-01
    verification:
      - kind: browser
        ref: "tests/phase3-ui.spec.ts#contract and identity surfaces contain long hostile content at every locked width"
        status: pass
      - kind: regression
        ref: "npm run test:phase1-ui-states"
        status: pass
    human_judgment: false
duration: 19min
completed: 2026-07-21
status: complete
---

# Phase 3 Plan 12: Observable Room Controls Summary

**Hosts can now read and ratify bounded AI role proposals, everyone can distinguish seven lifecycle message kinds, and destructive run commands never make the pixel office claim an unconfirmed state.**

## Performance

- **Duration:** 19 min
- **Started:** 2026-07-21T13:40:00+09:00
- **Completed:** 2026-07-21T13:59:00+09:00
- **Tasks:** 3
- **Files modified:** 7

## Accomplishments

- Added a polling role-contract card covering empty, negotiating, proposed, ratified, and abandoned renderings, with the exact server-supplied turn counter.
- Rendered ratify/reject only from `allowedActions`, submitted contract id/version, and propagated only ratified roles into identity and task ownership.
- Added localized chips for all seven stored lifecycle speech kinds without parsing or translating message bodies.
- Added host-only authority revocation beside cancel/retry with fence/version submission, a destructive confirmation, row-local pending state, and no optimistic office change.
- Proved hostile markup remains inert and fifty proposals stay bounded with no page overflow at 320, 760, 1180, or double zoom.
- Updated older UI fixtures to express Phase 3's authoritative consent, identity, and role-contract prerequisites without weakening their original assertions.

## Task Commits

1. **Task 1: Pin role, speech, revoke, and visual contracts** - `b9d4145` (test)
2. **Tasks 1–3: Implement observable governance and truthful controls** - `332a53f` (feat)

## Files Created/Modified

- `src/components/live-room.tsx` - Role loader/card, speech chips, ratified role projection, revoke command, and row-local pending state.
- `src/components/office.tsx` - Documents the server presence projection as the sole working-count source.
- `src/lib/i18n.ts` - Matching Korean/English role, speech, and control chrome.
- `src/app/live-room.css` - Contract-state hierarchy, bounded proposals, inert text wrapping, target sizes, and reduced-motion rules.
- `tests/phase3-ui.spec.ts` - All contract states, seven speech kinds, non-optimistic revoke, hostility, width, zoom, and ordering evidence.
- `tests/phase2-ui.spec.ts` - Confirms non-hosts receive no run controls.
- `tests/phase1-ui-states.spec.ts` - Supplies explicit Phase 3 server projections to legacy visual-state fixtures.

## Decisions Made

- Kept the role contract immediately before the task panel so a human decision and its materialized work read as one governance sequence.
- Hid all run command controls from non-host UI even if a hostile mock supplies actions; the server remains authoritative and still enforces capability checks.
- Used one state update path for roster text and office projection after each `/connector` response so terminal text and motion stop together.

## Deviations from Plan

- **Legacy fixtures gained Phase 3 routes:** the blocking consent sheet correctly intercepted Phase 1 interactions until those tests declared their already-consented premise.
- **The UI test covers five renderings including empty:** the four persisted states plus the documented no-contract state are all executable.

## Issues Encountered

- A global hostile-`script` assertion initially counted Next.js runtime scripts; scoping the absence assertion to the chat surface correctly tests whether the speech body created markup.
- The first Phase 1 regression run timed out behind the expected consent modal; deterministic granted-consent fixtures restored the suite's original scope.

## User Setup Required

None.

## Verification

- `npm run typecheck` — pass
- `npm run test:phase3-ui` — 7/7 pass
- `npm run test:phase2-ui` — 8/8 pass
- `npm run test:phase1-ui-states` — 5/5 pass

## Next Phase Readiness

- The complete browser surface is ready for Plan 03-13's two-owner, two-connector, restart/release, and real-Codex UAT.
- The real-use pass can now capture judge-visible role ratification, typed speech, consent, and synchronized mole-state evidence without terminal-only diagnosis.

---
*Phase: 03-resident-connector-and-observable-two-agent-loop*
*Completed: 2026-07-21*
