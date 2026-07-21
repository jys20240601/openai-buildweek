---
phase: 03-resident-connector-and-observable-two-agent-loop
plan: "11"
subsystem: resident-readiness-and-consent-ui
tags: [react, playwright, identity, presence, consent, accessibility]
requires:
  - phase: 03-resident-connector-and-observable-two-agent-loop
    provides: Server-projected identity, six-state presence, scoped workspace consent, and confined connector execution
provides:
  - Owner-only two-boundary connector readiness panel
  - Verified roster identity with demoted self-reported model claim
  - Pure six-state server presence mapping into labels and office states
  - Focus-managed per-room workspace consent and revocation flow
  - Consent-bound connector command with local-only workspace prompt
affects: [03-12, 03-13, phase-4-hardening, phase-6-evidence]
tech-stack:
  added: []
  patterns:
    - Browser presence is a closed lookup from one server projection, with no run or clock derivation
    - Local prerequisite failures render only booleans plus client-owned allowlisted remediation
key-files:
  created:
    - tests/phase3-ui.spec.ts
  modified:
    - src/components/live-room.tsx
    - src/lib/i18n.ts
    - src/app/live-room.css
    - tests/phase2-ui.spec.ts
key-decisions:
  - "The room fetches connector identity independently and maps agentPresence directly; the run monitor no longer drives office animation."
  - "A workspace capability is retained only in room-scoped sessionStorage so reload in the same tab can reproduce the connector file without persisting an absolute path."
  - "The downloaded command prompts for the absolute workspace path locally and never embeds or uploads the browser-visible workspace label."
patterns-established:
  - "Unmatched runtime strings and unknown capability values have no rendering path."
  - "The never-leaves disclosure is first in DOM order and the unresolved consent sheet is keyboard-escapable while the connector CTA remains disabled."
requirements-completed: [AGNT-01, AGNT-07, AGNT-08, AGNT-09]
coverage:
  - id: D1
    description: "Only the connector owner sees grouped readiness facts; local facts are booleans with closed remediation and no connector-originated text."
    requirement: AGNT-01
    verification:
      - kind: browser
        ref: "tests/phase3-ui.spec.ts#owner-only preflight and verified identity never render connector-originated text"
        status: pass
    human_judgment: false
  - id: D2
    description: "All six server presence values map directly to text and office state, and a transient working claim cannot animate a mole."
    requirement: AGNT-07
    verification:
      - kind: browser
        ref: "tests/phase3-ui.spec.ts#the six server-projected presence values map directly to labels and office states"
        status: pass
      - kind: regression
        ref: "npm run test:phase2-ui"
        status: pass
    human_judgment: false
  - id: D3
    description: "Verified runtime, policy, capabilities, health, and role outrank the explicitly self-reported join label."
    requirement: AGNT-08
    verification:
      - kind: browser
        ref: "tests/phase3-ui.spec.ts#owner-only preflight and verified identity never render connector-originated text"
        status: pass
    human_judgment: false
  - id: D4
    description: "Workspace consent blocks connector download, discloses both data boundaries, restores focus on escape, grants a scoped command capability, and revokes with active-run warning."
    requirement: AGNT-09
    verification:
      - kind: browser
        ref: "tests/phase3-ui.spec.ts#workspace consent is blocking, escapable, explicit, revocable, and required by the connector file"
        status: pass
      - kind: stability
        ref: "npm run test:phase3-ui -- --grep workspace consent --repeat-each=3"
        status: pass
    human_judgment: false
duration: 25min
completed: 2026-07-21
status: complete
---

# Phase 3 Plan 11: Resident Readiness and Consent UI Summary

**The room now shows owner-scoped connector readiness, server-verified identity, six truthful presence states, and an explicit workspace boundary before it can issue a runnable connector file.**

## Performance

- **Duration:** 25 min
- **Started:** 2026-07-21T13:15:00+09:00
- **Completed:** 2026-07-21T13:40:00+09:00
- **Tasks:** 3
- **Files modified:** 5

## Accomplishments

- Added an owner-only readiness panel separating server verification from three local self-reported booleans, with remediation selected solely from a client allowlist.
- Replaced join-label identity with verified runtime, server policy, closed capability labels, connection health, and room role; unmatched runtime text is never rendered.
- Removed run-derived office state and bound the roster and Phaser projection to the server's single six-state `agentPresence` value.
- Added a blocking, focus-managed, responsive consent sheet with both disclosure columns, an unchecked required confirmation, escape, label-only display, and destructive revocation confirmation.
- Wired the downloaded Windows connector to a scoped consent secret and a terminal-only absolute workspace prompt.
- Added all Phase 3 chrome to both Korean and English localization tables.

## Task Commits

1. **Task 1: Pin disclosure, identity, presence, and consent behavior** - `969f1bb` (test)
2. **Tasks 2–3: Implement verified readiness, pure presence, and consent UI** - `e843b72` (feat)

## Files Created/Modified

- `tests/phase3-ui.spec.ts` - Owner-scope, raw-text absence, six-state mapping, consent, focus, download, localization, and color evidence.
- `src/components/live-room.tsx` - Identity polling, presence lookup, readiness panel, consent lifecycle, and connector command wiring.
- `src/lib/i18n.ts` - Matching Korean and English Phase 3 chrome.
- `src/app/live-room.css` - Bounded identity/readiness regions, modal layout, focus states, narrow lime usage, and reduced-motion handling.
- `tests/phase2-ui.spec.ts` - Existing run-monitor fixtures now supply the authoritative presence and already-granted consent expected by Phase 3.

## Decisions Made

- Kept the local absolute path out of React and out of the server entirely; the generated command asks for it after download.
- Stored the separate workspace capability in session storage, never the path, so a same-tab reload can still create the consent-bound connector command.
- Treated an absent agent projection as disconnected only after the identity request completes; no run, task, transient claim, or browser clock can synthesize working.

## Deviations from Plan

- **Updated the Phase 2 UI fixture:** the prior test intentionally derived office working state from `/runs`; Phase 3 makes `/connector` presence authoritative, so the regression fixture now projects that server decision explicitly.
- **Added a terminal path prompt to the generated connector command:** browser sandboxing cannot discover an absolute local path, and prompting locally preserves the plan's no-upload boundary.

## Issues Encountered

- The first compatibility run correctly found the new blocking consent sheet intercepting legacy Phase 2 clicks; granting consent in that fixture restored its intended test scope.
- Initial consent-heading focus was vulnerable to a mount race with the office; focusing on the next animation frame and again when consent data resolves passed three repeated runs.

## User Setup Required

None. On first connector use, the user reads the disclosure, names the workspace, grants room-scoped consent, downloads the command, and enters the absolute path only in the local terminal.

## Verification

- `npm run typecheck` — pass
- `npm run test:phase3-ui` — 4/4 pass
- `npm run test:phase2-ui` — 8/8 pass
- `npm run test:phase3-ui -- --grep "workspace consent" --repeat-each=3` — 3/3 pass

## Next Phase Readiness

- Identity, presence, and workspace consent are ready for Plan 03-12 to add role-contract, lifecycle-speech, and truthful authority-revocation controls.
- Plan 03-13 can now exercise the same consent-bound download path in the real two-connector UAT.

---
*Phase: 03-resident-connector-and-observable-two-agent-loop*
*Completed: 2026-07-21*
