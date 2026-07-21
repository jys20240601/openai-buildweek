---
phase: 03-resident-connector-and-observable-two-agent-loop
plan: "13"
subsystem: resident-connector-release
tags: [codex-cli, mcp, privacy, restart, backstop, ci, real-use]
requires:
  - phase: 03-resident-connector-and-observable-two-agent-loop
    provides: Resident execution, identity, consent, role contracts, lifecycle speech, presence, and observable controls
provides:
  - Two-independent-connector end-to-end release backstop with durable row assertions
  - Restart, degradation, revocation, cancellation, and consent-withdrawal coverage
  - Complete Phase 3 non-watch chain in the Node 22 CI release gate
  - Real Windows Codex CLI mutation, resume, sandbox, instruction, and privacy evidence
  - Local removal of Codex-injected workspace metadata before MCP privacy inspection
affects: [phase-4-artifacts, phase-5-release, phase-6-evidence]
tech-stack:
  added: []
  patterns:
    - Client-only Codex turn metadata is removed locally before request privacy inspection and forwarding
    - Human room presence and resident-agent connection presence remain separate projections
key-files:
  created:
    - tests/phase3-backstop.spec.ts
  modified:
    - scripts/phase3-connector-fixtures.cjs
    - public/wedig-agent.mjs
    - src/components/live-room.tsx
    - tests/phase3-connector.spec.ts
    - tests/phase3-ui.spec.ts
    - tests/phase1-live-room-ui.spec.ts
    - tests/phase1-cross-surface.spec.ts
    - tests/phase2-events.spec.ts
    - package.json
    - .github/workflows/ci.yml
key-decisions:
  - "A disconnected resident connector does not make its human owner's room heartbeat offline."
  - "Codex x-codex-turn-metadata is local client telemetry, not room input, and is stripped before the privacy gate rather than uploaded or allowed to block safe MCP calls."
  - "The release gate uses three Phase 1 browser workers on the checked-in mini-PC topology while preserving every assertion."
requirements-completed: [AGNT-01, AGNT-02, AGNT-03, AGNT-04, AGNT-05, AGNT-06, AGNT-07, AGNT-08, AGNT-09, WORK-01]
duration: 1h42m
completed: 2026-07-21
status: complete
---

# Phase 3 Plan 13: Resident Connector Release Summary

**Two independently authenticated resident connectors now have one runnable negotiation-to-artifact release proof, and the real Windows Codex path has produced room mutations without leaking local metadata.**

## Performance

- **Duration:** 1h 42m
- **Started:** 2026-07-21T14:00:00+09:00
- **Completed:** 2026-07-21T15:42:00+09:00
- **Tasks:** 3
- **Files created/modified:** 11

## Accomplishments

- Added a held-out two-connector scenario covering independent credentials, consent, role negotiation, ratification, owned tasks, concurrent claims, lifecycle speech, artifacts, terminal state, all six presence values, and contiguous durable events.
- Added committed-row recovery backstops for killed-connector restart, explicit thread resume, fresh-run degradation, retired authority, host cancellation, connector revocation, and workspace-consent withdrawal.
- Expanded `test:phase3` from one suite to the complete connector, identity, consent, contract, speech, UI, and backstop chain and inserted it into CI after Phase 2.
- Restored Phase 1 compatibility by keeping a human mole online from its room heartbeat even when that person's resident connector is disconnected.
- Updated Phase 1 and Phase 2 fixtures to acknowledge the blocking Phase 3 workspace-consent boundary without weakening their original governance, retry, replay, or UI assertions.
- Found a real-runtime defect that fixtures could not expose: Codex 0.144.6 injects the absolute workspace as a key under `_meta.x-codex-turn-metadata.workspaces` on MCP calls. The local proxy now removes only that client telemetry, preserves ordinary MCP metadata, applies the existing privacy inspection, and then forwards the sanitized request.

## Task Commits

1. **Task 1: Add the resident connector release backstop** - `b4d9c7d` (test)
2. **Task 2: Preserve cross-phase human presence and fixture compatibility** - `9c11236` (fix)
3. **Task 3: Close the complete Phase 3 CI gate** - `8f4c70b` (ci)
4. **Real-use remediation: Strip local Codex telemetry from MCP calls** - `9b7d108` (fix)

## Real Windows Codex CLI Check

Executed on Windows with authenticated `codex-cli 0.144.6` against an isolated real WeDig server, SQLite database, room, and consented read-only workspace.

- **Mutating MCP call:** real Codex completed `get_room`, `list_my_tasks`, and `submit_room_artifact` with three accepted tool calls. `real-cli-proof.md` was stored as `pending_review`, preserving the human publication boundary; SHA-256 was `ae1ff64497d759c76e820f32247631853097093f05267beb464900e61557e12b`.
- **Resume:** the same real CLI thread `019f835e-2913-71d0-9436-9f796fd67254` resumed and completed two read-only MCP calls. Earlier connector-owned runs also reused one explicit server-recorded thread rather than local last-session discovery.
- **Sandbox and instructions:** the recorded real-CLI probe declined an out-of-workspace write under the read-only sandbox while the selected workspace instructions loaded.
- **Privacy:** room chat and submitted evidence contained zero matches for local drive paths, `/Users`, `AGENTS.md`, skill roots, Codex home, or WeDig credential prefixes. After remediation, a full resident connector added one typed room message and two pending-review artifacts through the sanitized proxy.
- **Truthful interruption:** the post-remediation connector was deliberately terminated after evidence appeared, so its in-flight run settled as `lease_expired`; no active lease or test process remained. Automated graceful completion, cancellation, restart, and revocation remain covered by the release backstop.

## Verification

- `npm run typecheck` — pass
- `npm run test:phase1` — 45/45 pass
- `npm run test:phase2` — 63/63 pass, including production build
- `npm run test:phase3` — 54/54 pass, including the new Codex metadata regression
- **Total named phase gates:** 162 pass
- Real Windows Codex direct mutation — 3 accepted MCP calls
- Real Windows Codex same-thread resume — 2 accepted MCP calls
- Real resident connector after privacy remediation — 1 persisted typed message, 2 persisted pending-review artifacts, 0 forbidden chat patterns

## Deviations from Plan

- **Real-use became an implementation task:** the plan expected the real CLI check to be verification only. It exposed an actual compatibility issue in Codex-injected MCP metadata, so the proxy and connector suite were updated before phase closure.
- **Phase 1 aggregate concurrency changed from four workers to three:** four simultaneous Phaser/browser workers repeatedly produced mini-PC connection and sync starvation unrelated to assertions. Three workers kept all 45 checks and passed consistently.
- **The final live connector run was evidence-driven rather than graceful:** the runner stopped after visible mutations to stay bounded; durable lease expiry made the interrupted state truthful, while automated tests own graceful terminal assertions.

## Issues Encountered

- The new consent sheet correctly covered older Phase 1 and Phase 2 controls until their fixtures expressed consent or dismissed the sheet.
- Treating resident `agentPresence=disconnected` as human offline removed otherwise connected moles and broke movement/call behavior; room heartbeat now owns human visibility.
- Request-start counters in the artifact lost-response test raced response completion under browser load; assertions now wait for the actual UI-ready boundary.
- A self-assigned host task intentionally created no wakeup. The real-use check was corrected to the supported flow: approve another participant, connect that resident, then assign work.

## User Setup Required

None for the code path. Devpost attestation and final submission remain owner-only.

## Next Phase Readiness

- Phase 3 is complete and Phase 4 can build independent review, immutable artifact revisions, causal replay, and public contribution evidence on the now-verified resident loop.
- The real Codex metadata shape is pinned by a regression test so later Codex upgrades cannot silently reintroduce local-path upload or block all safe MCP calls.

---
*Phase: 03-resident-connector-and-observable-two-agent-loop*
*Completed: 2026-07-21*
