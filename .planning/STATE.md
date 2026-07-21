---
gsd_state_version: 1.0
milestone: v1.0
milestone_name: milestone
current_phase: 05
current_phase_name: Durable Deployment, Onboarding, and Release Freeze
status: in_progress
stopped_at: Completed 05-01 through 05-06; Plan 05-07 ready to execute
last_updated: "2026-07-21T16:38:20.000Z"
last_activity: 2026-07-22
last_activity_desc: Phase 5 Wave 2 merged and passed integrated verification
progress:
  total_phases: 6
  completed_phases: 4
  total_plans: 44
  completed_plans: 43
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-07-20)

**Core value:** Multiple users' real AI sessions must reliably enter the same project room, communicate transparently, divide work, and produce a verifiable shared result.
**Current focus:** Phase 05 — Durable Deployment, Onboarding, and Release Freeze

## Current Position

Phase: 05 (Durable Deployment, Onboarding, and Release Freeze) — IN PROGRESS
Plan: 6 of 7 — Plan 05-07 ready to execute
Status: Plans 05-01 through 05-06 are integrated and green; candidate release integration is next
Last activity: 2026-07-22 — Phase 5 Wave 2 merged and passed integrated verification

Progress: [██████████] 98% of milestone plans complete

## Performance Metrics

**Velocity:**

- Total plans completed: 43
- Average duration: 30 min
- Total execution time: 3.4 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 1 | 6 | - | - |
| 2 | 12 | - | - |
| 3 | 13 | - | - |
| 4 | 6 | 203 min | 34 min |

**Recent Trend:**

- Last 5 plans: 18 min, 10 min, 49 min, 31 min, 70 min
- Trend: Stable

*Updated after each plan completion*
**Per-Plan Metrics:**

| Plan | Duration | Tasks | Files |
|------|----------|-------|-------|
| Phase 01 P01 | 24min | 3 tasks | 13 files |
| Phase 01 P02 | 25min | 3 tasks | 17 files |
| Phase 01 P03 | 26min | 3 tasks | 13 files |
| Phase 01 P04 | 40min | 3 tasks | 9 files |
| Phase 01 P05 | 20min | 3 tasks | 20 files |
| Phase 01 P06 | 28min | 3 tasks | 11 files |
| Phase 2 P1 | 55min | 3 tasks | 10 files |
| Phase 2 P2 | 20min | 3 tasks | 7 files |
| Phase 2 P3 | 18min | 3 tasks | 7 files |
| Phase 2 P4 | 12min | 2 tasks | 4 files |
| Phase 2 P5 | 10min | 3 tasks | 7 files |
| Phase 2 P6 | 18min | 3 tasks | 9 files |
| Phase 2 P7 | 35min | 3 tasks | 9 files |
| Phase 02 P08 | 16min | 3 tasks | 9 files |
| Phase 02 P09 | 27min | 3 tasks | 7 files |
| Phase 02 P10 | 9min | 3 tasks | 9 files |
| Phase 02 P11 | 25min | 3 tasks | 8 files |
| Phase 03 P03 | 13min | 3 tasks | 2 files |
| Phase 03 P04 | 28min | 3 tasks | 6 files |
| Phase 03 P05 | 17min | 3 tasks | 5 files |
| Phase 03 P07 | 11min | 3 tasks | 6 files |
| Phase 03 P06 | 26min | 3 tasks | 9 files |
| Phase 03 P08 | 12min | 3 tasks | 5 files |
| Phase 03 P09 | 17min | 3 tasks | 5 files |
| Phase 03 P10 | 17min | 4 tasks | 4 files |
| Phase 03 P11 | 25min | 3 tasks | 5 files |
| Phase 03 P12 | 19min | 3 tasks | 7 files |
| Phase 03 P13 | 102min | 3 tasks | 11 files |
| Phase 04 P01 | 25min | 3 tasks | 6 files |
| Phase 04 P02 | 18min | 3 tasks | 11 files |
| Phase 04 P03 | 10min | 3 tasks | 8 files |
| Phase 04 P04 | 49min | 3 tasks | 12 files |
| Phase 04 P05 | 31min | 3 tasks | 14 files |
| Phase 04 P06 | 70min | 3 tasks | 12 files |
| Phase 05 P01 | 21min | 3 tasks | 10 files |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- [Roadmap]: Preserve the existing Next.js/React/Phaser/MCP modular monolith and prove one complete two-agent collaboration journey.
- [Roadmap]: Establish authority before automation, durable events before connector liveness, independent review before scoring, and a release freeze before evaluation.
- [Roadmap]: Keep Codex as the verified v1 runtime baseline; broader runtime and model expansion remains v2.
- [Phase 01]: Use one numbered SQLite migration owner for all stores — Prevents import-order schema drift while preserving the current small-room topology.
- [Phase 01]: Represent removal with removed_at plus legacy-compatible rejected status — Preserves existing CHECK constraints while making current authority fail closed.
- [Phase 01]: Bind assignment replay to room actor and idempotency key — Identical retries return one effect and changed payloads conflict.
- [Phase 01]: Model browser, account-agent, room-agent, launch, and run credentials as independent hash-only sessions — Selected revocation never rotates siblings implicitly.
- [Phase 01]: Use immutable audit sequence as the stable room cursor and allowlist every serialized state field — Same-timestamp events remain ordered without secret or content leakage.
- [Phase 01]: Preserve the legacy task status CHECK as a compatibility mirror while workflow_status owns the exact six-state contract.
- [Phase 01]: Use floor division over integer weights and a fixed four-gate order for every canonical collaboration projection.
- [Phase 01]: Keep artifact approval, independent review, and host publication as separate canonical facts with no implicit task or publication transition.
- [Phase 01]: Hash command identity into bounded non-secret audit request IDs while retaining actor-scoped replay receipts.
- [Phase 01]: Live-room task controls render only server-returned allowedActions and submit expected versions.
- [Phase 01]: Post-authorization 401/403 clears protected room state; AI speech validation remains MCP-only.
- [Phase 01]: Use one shared typed renderer for unchanged canonical projection serialization across product surfaces. — Prevents key-order, completion-copy, and unmet-gate drift.
- [Phase 02]: Held-out verification owns its own server process and legacy-migrated database — a restart claim cannot be proven by a process that never restarts.
- [Phase 02]: Presence may supply only non-working office states; a presence-claimed working degrades to idle so no mole shows work without an active leased run.
- [Phase 02]: Fixture-bound suites skip visibly with a stated reason rather than being removed from the gate by config.
- [Phase 01]: Persist only ko/en chrome preference and never translate user-authored content. — Keeps locale behavior dependency-free and preserves user evidence verbatim.
- [Phase 01]: Keep arrow-key tab movement as manual activation so focus can move without unmounting the active office panel.
- [Phase 01]: Treat reduced motion as a control-path input that suppresses decorative tweens and idle roaming while preserving user-directed movement.
- [Phase 01]: Bound task, credential, and audit histories inside their owning panels so adversarial volume cannot displace trusted state or controls.
- [Phase 01]: Select canonical categories before board fixture lookup so fully parallel pagination cannot hide the target projection.
- [Phase 02]: Launch recovery is bounded by launch expiry and anchored to same-launch secret-free receipts. — Allows a new recovery command after a lost replacement response without letting an expired or unrelated launch rotate authority.
- [Phase 02]: Durable replay accepts only contiguous sequences and repairs gaps from one canonical snapshot; acknowledgements remain credential-bound and monotonic.
- [Phase 02]: Run claims atomically bind one wakeup to one fenced, hash-only authority while different members retain independent work leases.
- [Phase 02]: Claim and rekey retries persist only secret-free receipts; a new recovery command rotates authority without creating another run.
- [Phase 02]: Server time exclusively decides lease validity, and equality at `lease_expires_at` is expired.
- [Phase 02]: Terminal run transitions revoke active authority and advance the fence while exact receipt replay remains available. — This preserves retry safety without allowing stale connectors to regain command authority.
- [Phase 02]: REST completion and MCP done transitions share the same transition fingerprint and receipt identity. — Both transports must expose one idempotency contract.
- [Phase 02]: Routing eligibility keys on a typed server-chosen origin, not event type alone, so no payload text can reach the decision.
- [Phase 02]: Candidate member ids must match a canonical identifier shape, discarding injected mentions and instructions before any membership lookup.
- [Phase 02]: Wall-clock budget starts at claim, and a chain reaching the causation or revision ceiling records one suppression event instead of another wakeup.
- [Phase 03]: Bind workspace consent by purpose, audience, scope, room/member ownership, expiry, and active consent row — Keeps consent independent from browser, resident, launch, and run authority without exposing a local path.
- [Phase 03]: Cancel consent-owned active runs inside the consent revocation transaction — Fences and run credentials settle atomically with the withdrawn consent.
- [Phase 03]: Detect role-contract gaps from approved members with live resident-agent credentials — Browser-only hosts do not block a two-agent work division, while every executable owner stays canonical.
- [Phase 03]: Keep role-contract ratification REST-only and materialize its tasks inside the contract transaction — AI proposal content cannot cross the human governance boundary or leave partial owned work.
- [Phase 03]: Drive resident work from targeted wakeups at a durable inherited cursor — Exactly one server claim and terminal transition own every finite Codex cycle.
- [Phase 03]: Resume only a server-recorded explicit Codex thread id — Local last-session discovery is ambiguous when independent connectors share a host.
- [Phase 03]: Refuse unsafe lifecycle speech before any durable write — Local paths, environment references, credentials, API keys, and tool logs must leave no message, event, or receipt.
- [Phase 03]: Link lifecycle speech to the owning active run — Readers get causal attribution while retired or cross-member authority cannot speak for another execution.
- [Phase 03]: Presence uses a fixed order: disconnected, actively leased working, server-stale, failed terminal, completed terminal, then waiting. — This keeps client clocks and transient presence claims outside the participant-visible state while preserving real leased work as the only source of working.
- [Phase 03]: Strip Codex `x-codex-turn-metadata` locally before MCP privacy inspection and forwarding. — Codex 0.144.6 embeds the absolute workspace as a metadata key; removing only this client telemetry prevents leakage without blocking safe room tools.
- [Phase 04]: A lineage has one current head in v1; concurrent successors from the same predecessor do not branch. — Deterministic exact-revision review and publication require a unique current head.
- [Phase 04]: Browser submissions record null run provenance, while resident-agent submissions require an active same-room/member/task run. — The server must not invent browser provenance or accept spoofed agent execution identity.
- [Phase 04]: The compatibility artifact.submitted event remains alongside artifact.revision_submitted during Phase 4 reader migration. — Existing reviewer wakeup routing stays valid while exact-revision consumers move to the new canonical event.
- [Phase 04]: Every approved room member may review, but the producer cannot review its own exact revision. — Authorization remains transport-neutral while the domain enforces real reviewer separation.
- [Phase 04]: Only a host browser may append publication decisions; MCP intentionally exposes no publication tool. — Human publication is a non-delegable governance boundary.
- [Phase 04]: Completion uses the current lineage head independent approval and exact host publication rather than mutable status mirrors. — A successor cannot inherit review or publication from its predecessor.
- [Phase 04]: Exact normalized mentions refuse duplicate names, multiple targets, self targets, and ineligible members. — Text may select one participant but never coordinates or authority.
- [Phase 04]: The protected causal timeline projects room_events.sequence and joins speech from authorized message rows. — Replay must not create a second log or copy message bodies into event payloads.
- [Phase 04]: Public Results ignore room authentication and expose only an explicit safe dossier for each lineage's highest still-published exact revision. — A bearer token cannot widen a public response, and an unpublished successor cannot inherit visibility.
- [Phase 04]: Independent review evidence is public only when live, separated from the producer, exact-version, and recorded no later than the effective publication event. — Later or legacy review placeholders do not become public proof automatically.
- [Phase 05]: Release identity is assigned server-side at artifact creation and becomes immutable once present. — Prevents clients or later updates from relabeling evidence as produced by another frozen release.
- [Phase 05]: Invalid, missing, stale, incomplete, or evidence-mismatched operator facts never default to Ready. — Keeps the public judging claim no more optimistic than the least-ready required fact.
- [Phase 05]: The browser maps fixed release check keys and states to local safe explanations. — Prevents operator prose or raw failures from crossing the public boundary.

### Pending Todos

None yet.

### Blockers/Concerns

- [Phase 5]: Owner choices are needed for artifact retention, backup cadence, recovery objectives, R2 cost, and production credential rotation.
- [Phase 6]: Calibrate scenario rubrics, publication/privacy rules, held-out reruns, and current Build Week evidence requirements before the frozen evaluation suite.

## Deferred Items

Items acknowledged and carried forward from previous milestone close:

| Category | Item | Status | Deferred At |
|----------|------|--------|-------------|
| Runtime | Additional AI vendors and local runtimes | v2 | Initial roadmap |
| Scale | Multi-instance infrastructure and shared live editing | v2 | Initial roadmap |
| Game | Cosmetic progression and game economy | v2 | Initial roadmap |

## Session Continuity

Last session: 2026-07-21T16:38:20.000Z
Stopped at: Completed 05-01 through 05-06; Plan 05-07 ready to execute
Resume file: .planning/phases/05-durable-deployment-onboarding-and-release-freeze/05-07-PLAN.md
