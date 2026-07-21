---
phase: 03-resident-connector-and-observable-two-agent-loop
plan: "10"
subsystem: resident-workspace-containment
tags: [codex, workspace, consent, privacy, mcp-proxy, retention]
requires:
  - phase: 03-resident-connector-and-observable-two-agent-loop
    provides: Revocable workspace consent, resumable connector runs, and unsafe-speech refusal
provides:
  - Consent-gated Codex execution in one validated real workspace
  - Read-only fresh and resumed execution with no extra-directory or sandbox bypass
  - Local privacy gate for connector bodies and Codex MCP tool requests
  - Consent-revocation monitor that stops an in-flight Codex process
  - Immutable fail-safe rollout retention protecting resumable conversations
affects: [03-11, 03-12, 03-13, phase-6-evidence]
tech-stack:
  added: []
  patterns:
    - A localhost MCP proxy refuses local-path and secret-bearing tool arguments before remote upload
    - Retention enumerates only canonical rollout names beneath a resolved sessions root
key-files:
  created: []
  modified:
    - public/wedig-agent.mjs
    - src/app/api/rooms/[code]/workspace-consent/route.ts
    - scripts/phase3-fake-codex.mjs
    - tests/phase3-connector.spec.ts
key-decisions:
  - "The workspace path is mandatory local connector input, resolved once, and printed only in the connector terminal."
  - "A room-agent must present the independent workspace-consent capability on every consent check; its resident credential is insufficient."
  - "Codex talks to a loopback privacy proxy rather than directly to the remote MCP endpoint so unsafe tool arguments are refused on the owning machine."
  - "Rollout retention is fixed at seven days or fifty files, except every protected resumable conversation survives both ceilings."
patterns-established:
  - "All connector-owned JSON request bodies are built at one upload helper after recursive local projection."
  - "When consent cannot be reconfirmed, no new cycle starts and an active child is stopped through the existing bounded stop path."
requirements-completed: [AGNT-09]
coverage:
  - id: D1
    description: "Codex never starts without the room/member consent capability and runs only in the validated absolute directory under a read-only sandbox."
    requirement: AGNT-09
    verification:
      - kind: integration
        ref: "tests/phase3-connector.spec.ts#consent gates execution, confines the workspace, and keeps local facts out of captured bodies"
        status: pass
      - kind: integration
        ref: "tests/phase3-connector.spec.ts#revoked workspace consent stops an in-flight local process on the next check"
        status: pass
    human_judgment: false
  - id: D2
    description: "Recorded skills-manifest paths are refused locally in connector payloads and in MCP tool calls before the remote server receives them."
    requirement: AGNT-09
    verification:
      - kind: integration
        ref: "tests/phase3-connector.spec.ts#the local outbound gate refuses the recorded skills leak before body construction"
        status: pass
      - kind: integration
        ref: "tests/phase3-connector.spec.ts#consent gates execution, confines the workspace, and keeps local facts out of captured bodies"
        status: pass
      - kind: regression
        ref: "npm run test:phase3-speech"
        status: pass
    human_judgment: false
  - id: D3
    description: "Rollout cleanup is immutable, path-confined, preserves active/latest resume handles, and performs zero deletion without a trustworthy run projection."
    requirement: AGNT-09
    verification:
      - kind: integration
        ref: "tests/phase3-connector.spec.ts#rollout retention is immutable, protects resumable threads, and fails closed"
        status: pass
    human_judgment: false
duration: 17min
completed: 2026-07-21
status: complete
---

# Phase 3 Plan 10: Consent-Bound Workspace Execution Summary

**A resident Codex now works in one explicitly consented real project directory while a loopback gate keeps local paths, secrets, diagnostics, reasoning, and rollout data off the WeDig wire.**

## Performance

- **Duration:** 17 min
- **Started:** 2026-07-21T12:57:00+09:00
- **Completed:** 2026-07-21T13:14:00+09:00
- **Tasks:** 4
- **Files modified:** 4

## Accomplishments

- Added strict absolute-directory validation, shell-metacharacter refusal, canonical resolution, and explicit read-only fresh/resume Codex arguments.
- Required the connector to present the separately scoped workspace-consent capability on every check and stopped active execution immediately after server-side revocation.
- Consolidated connector request-body construction behind one recursive local privacy projection.
- Routed real Codex MCP traffic through a loopback proxy that rejects the recorded drive-letter, UNC, POSIX-home, environment, credential, fenced-log, and decoded text-artifact leak shapes before forwarding.
- Added a fixed seven-day/fifty-file rollout policy that protects active, latest, and current resume handles and skips all deletion when the server projection or local session root is unavailable.
- Proved that a workspace `AGENTS.md` marker is read from the selected cwd without entering any captured request body.

## Task Commits

1. **Task 1: Pin containment, consent, redaction, and retention** - `7ddb823` (test)
2. **Tasks 2–4: Consent-gated workspace, upload projection, and rollout retention** - `02dd5c1` (feat)
3. **Task 3 hardening: Gate actual MCP uploads locally** - `105b346` (feat)

## Files Created/Modified

- `public/wedig-agent.mjs` - Workspace validation, consent monitoring, one upload constructor, localhost MCP privacy proxy, and fail-safe rollout pruning.
- `src/app/api/rooms/[code]/workspace-consent/route.ts` - Room-agent consent-capability validation without disclosing labels or paths.
- `scripts/phase3-fake-codex.mjs` - Deterministic workspace-instruction and local-MCP-gate probes.
- `tests/phase3-connector.spec.ts` - Consent, cwd, sandbox, captured-wire, revocation, instruction, and retention evidence.

## Decisions Made

- Kept the absolute path entirely local; the server continues to know only the user-chosen workspace label.
- Added a loopback proxy after review showed that Codex-originated MCP bodies otherwise bypassed the connector's own upload helper.
- Allowed the one-time launch code only in its protocol exchange field; every other connector-body string uses the full local deny table.
- Protected the newest known resume handle in addition to every non-terminal handle so the next cursor-driven cycle cannot be stranded between runs.

## Deviations from Plan

- **Added `workspace-consent/route.ts`:** the plan named the connector and test files, but presenting the independent capability required the existing GET route to validate its header for room-agent callers.
- **Extended the fake CLI:** instruction loading and pre-server MCP refusal cannot be proven in Linux CI without a deterministic local probe.
- **Added a localhost MCP proxy:** the first implementation gated connector lifecycle bodies, but review found that real Codex MCP tool calls use their own HTTP client. The proxy closes that actual upload path rather than relying on the server as the first refusal layer.

## Issues Encountered

- The RED suite initially showed exactly five missing boundaries while all sixteen prior connector tests stayed green.
- A post-GREEN data-flow review found the direct MCP-client bypass; the recorded skills leak now exercises the loopback refusal and is absent from the remote capture proxy.

## User Setup Required

None yet. Plan 03-11 owns the browser consent sheet and download command that supply the local workspace and one-time consent capability to this connector.

## Verification

- `npm run typecheck` — pass
- `npm run test:phase3-connector` — 21/21 pass
- `npm run test:phase3-speech` — 4/4 pass
- `npm run test:phase3-consent` — 5/5 pass

## Next Phase Readiness

- The runtime boundary is ready for Plan 03-11 to expose owner-only readiness and the blocking consent/download flow.
- The existing production process remains on its prior isolated build; the checked-in connector requires the upcoming UI command wiring before a newly downloaded connector can launch.

---
*Phase: 03-resident-connector-and-observable-two-agent-loop*
*Completed: 2026-07-21*
