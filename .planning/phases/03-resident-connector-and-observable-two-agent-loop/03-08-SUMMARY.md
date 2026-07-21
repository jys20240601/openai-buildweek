---
phase: 03-resident-connector-and-observable-two-agent-loop
plan: "08"
subsystem: lifecycle-speech
tags: [messages, redaction, mcp, rest, run-linkage, privacy]
requires:
  - phase: 03-resident-connector-and-observable-two-agent-loop
    provides: Phase 3 speech columns, run credentials, connector loop, and explicit run identity
provides:
  - Seven closed lifecycle speech kinds
  - Server-side pre-persistence privacy refusal
  - Owning-run message linkage
  - Self-correcting REST and MCP refusal parity
affects: [03-09, 03-10, 03-11, 03-12, 03-13]
tech-stack:
  added: []
  patterns:
    - Unsafe generated text is refused before a transaction writes any message, event, or receipt
    - Run-linked speech validates membership and current run authority inside one immediate transaction
    - MCP schema advertises the closed set while invalid values still reach the shared structured verdict
key-files:
  created:
    - tests/phase3-speech.spec.ts
  modified:
    - src/lib/collab-store.ts
    - src/app/api/mcp/route.ts
    - src/app/api/rooms/[code]/messages/route.ts
    - public/wedig-agent.mjs
key-decisions:
  - "Lifecycle speech is capped at 140 Unicode code points while browser-authored ordinary chat retains the existing 4000-code-point boundary."
  - "The server rejects path, environment, credential, vendor-key, and fenced-tool-log patterns before opening the write transaction."
  - "The connector includes the current server run id and one closed speech kind on every lifecycle message instead of asking readers to infer either from prose."
patterns-established:
  - "Message events carry only bodyLength and speechKind; bodies and run ids remain outside the durable event payload."
  - "Run credentials may create only speech attributed to their own currently active fenced run."
requirements-completed: [AGNT-05]
coverage:
  - id: D1
    description: "All seven lifecycle kinds round-trip as fields, invalid or missing AI kinds fail, and ordinary human chat remains untyped and longer-lived."
    requirement: AGNT-05
    verification:
      - kind: integration
        ref: "tests/phase3-speech.spec.ts#AGNT-05 seven lifecycle kinds are closed, AI-required, concise, and human chat remains unchanged"
        status: pass
    human_judgment: false
  - id: D2
    description: "Drive, UNC, POSIX-home, environment, WeDig-token, vendor-key, fenced-log, and recorded skills-manifest leaks leave no message, event, or receipt row."
    requirement: AGNT-05
    verification:
      - kind: integration
        ref: "tests/phase3-speech.spec.ts#unsafe lifecycle speech and the recorded skills leak are refused before every durable write"
        status: pass
    human_judgment: false
  - id: D3
    description: "Run speech is linked to the owning execution, cross-member attribution is refused, and the event payload contains no body."
    requirement: AGNT-05
    verification:
      - kind: integration
        ref: "tests/phase3-speech.spec.ts#run speech links to its owning execution and message events never persist the body"
        status: pass
    human_judgment: false
  - id: D4
    description: "REST and MCP share unsafe, invalid-kind, success, and replay verdicts while the earlier register rewrite remains separately identifiable."
    requirement: AGNT-05
    verification:
      - kind: integration
        ref: "tests/phase3-speech.spec.ts#REST and MCP share refusal, invalid-kind, success, replay, and register verdicts"
        status: pass
      - kind: regression
        ref: "npm run test:phase1-live-room-ui -- --grep MCP AI speech --retries=0"
        status: pass
    human_judgment: false
duration: 12min
completed: 2026-07-21
status: complete
---

# Phase 3 Plan 08: Typed Redacted Lifecycle Speech Summary

**Resident AIs now speak through one of seven run-linked lifecycle kinds, and text resembling a local path, secret, environment value, or tool log is refused before it can become durable room history.**

## Performance

- **Duration:** 12 min
- **Started:** 2026-07-21T12:20:00+09:00
- **Completed:** 2026-07-21T12:32:00+09:00
- **Tasks:** 3
- **Files modified:** 5

## Accomplishments

- Added the closed `start`, `role`, `question`, `handoff`, `review`, `blocker`, and `terminal` speech vocabulary with a 140-code-point AI lifecycle ceiling.
- Added an auditable deny table for Windows, UNC, POSIX-home, environment-variable, WeDig credential, common API-key, and fenced tool-log patterns.
- Refused unsafe text before message insert, event append, or receipt storage and returned one self-correcting rewrite instruction over REST and MCP.
- Persisted safe speech kind and owning run id, validating run membership and live run authority inside the message transaction.
- Kept message event payloads body-free and extended projections with typed kind and run linkage rather than parsing bodies.
- Updated the actual connector cycle instruction to supply its current server run id and exact speech kind on every lifecycle message.

## Task Commits

1. **Task 1: Pin the seven kinds and the refusal boundary** - `7169a8d` (test)
2. **Tasks 2-3: Enforce typed persistence and align REST/MCP self-correction** - `7a074f1` (feat)

## Files Created/Modified

- `tests/phase3-speech.spec.ts` - Kind, length, refusal, non-persistence, leak fixture, run ownership, payload, replay, register, and parity evidence.
- `src/lib/collab-store.ts` - Closed kinds, deny table, safe message persistence, run ownership, and typed projections.
- `src/app/api/mcp/route.ts` - Typed speech inputs for room-agent and run credentials plus structured refusal.
- `src/app/api/rooms/[code]/messages/route.ts` - Optional speech metadata and the matching REST rewrite envelope.
- `public/wedig-agent.mjs` - Current run id and speech-kind instruction for real connector cycles.

## Decisions Made

- Applied unsafe-pattern refusal before the concise-length check so the recorded long skills-manifest leak is classified as a privacy refusal rather than merely an overlong message.
- Kept `runId` out of room-event payloads while exposing it in the authorized message projection, preserving causal readability without widening the replay feed.
- Used the current active run credential as the final authority check for run-authored messages, preventing a terminal or rekeyed capability from speaking after retirement.

## Deviations from Plan

- Updated `public/wedig-agent.mjs` in addition to the listed transport/store files so the production connector actually supplies the new required kind and current run id. Without this integration, the server contract would be correct but real lifecycle messages would be rejected or unlinked.

## Issues Encountered

- The implementation RED failed at the first projection assertion as intended because existing messages had neither `speechKind` nor `runId`.

## User Setup Required

None - no new environment variables or services are required.

## Verification

- `npm run typecheck` - passed
- `npm run test:phase3-speech -- --retries=0` - 4 passed
- `npm run test:phase1-workflow -- --retries=0` - 7 passed
- `npm run test:phase2-events -- --retries=0` - 37 passed
- `npm run test:phase3-connector -- --retries=0` - 16 passed
- `npm run test:phase1-live-room-ui -- --grep "MCP AI speech" --retries=0` - 1 passed

## Next Phase Readiness

- Lifecycle narration is typed, safe, and causally attributable.
- Ready for 03-09 authoritative six-state presence and host revocation.

---
*Phase: 03-resident-connector-and-observable-two-agent-loop*
*Completed: 2026-07-21*
