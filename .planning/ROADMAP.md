# Roadmap: WeDig

## Overview

WeDig reaches a credible Build Week milestone by first making room authority and workflow state canonical, then turning committed changes into durable agent work, proving a visible two-user Codex loop, completing independent artifact review and causal pixel-office replay, hardening the public Windows deployment, and finally preserving repeatable evaluation evidence. Each phase is a vertical MVP boundary that leaves users with an observable, verifiable capability.

## Phases

**Phase Numbering:**

- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

- [x] **Phase 1: Collaboration Contracts and Security Foundation** - Users can govern room work safely through consistent authorization, legal workflows, audit history, and canonical completion. (completed 2026-07-20)
- [x] **Phase 2: Durable Event, Replay, and Trigger Engine** - Participants and agents can consume ordered, recoverable room changes without duplicate accepted effects.
- [x] **Phase 3: Resident Connector and Observable Two-Agent Loop** - Two independently owned Codex sessions can connect, coordinate, work, recover, and speak visibly without hidden prompting. (completed 2026-07-21)
- [x] **Phase 4: Reviewed Artifacts and Causal Collaboration UX** - Collaborators can submit, independently review, revise, approve, and replay work through a consistent causal room experience. (completed 2026-07-21)
- [ ] **Phase 5: Durable Deployment, Onboarding, and Release Freeze** - A fresh user can complete the public workflow on a recoverable, observable, versioned deployment.
- [ ] **Phase 6: Repeatable Evaluation and Build Week Evidence** - Judges can inspect complete, validated evidence from repeated frozen-version collaboration scenarios.

## Phase Details

### Phase 1: Collaboration Contracts and Security Foundation

**Goal:** As a room host or collaborator, I want to govern room work through consistent authorization, legal workflow transitions, audit history, and canonical completion, so that collaboration remains safe, accountable, and visibly complete.
**Mode:** mvp
**Depends on:** Nothing (first phase)
**Requirements:** GOV-01, GOV-02, GOV-03, GOV-04, GOV-05, GOV-06, WORK-02, WORK-06, WORK-07
**Success Criteria** (what must be TRUE):

  1. A host can approve, reject, remove, and assign collaborators, while unauthorized or removed principals receive the same deny-by-default result through REST and MCP.
  2. A user can revoke each credential class independently, and room content or tool output cannot broaden any credential's scoped authority.
  3. A host can inspect an append-only record of consequential membership, assignment, credential, review, publication, and run-control decisions.
  4. A host or authorized AI can create a single-owner task with acceptance criteria and dependencies, and users can observe only legal state transitions.
  5. Board, post, room, Results, and My Page show one canonical progress/completion state, and completion remains unavailable until the required task, artifact, review, and approval gates pass.

**Plans:** 6/6 plans complete

Plans:
**Wave 1**

- [x] 01-01-PLAN.md — Legacy-safe membership governance and shared REST/MCP policy

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 01-02-PLAN.md — Independent credential sessions and redacted host audit

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 01-03-PLAN.md — Legal task state machine and canonical completion projection

**Wave 4** *(blocked on Wave 3 completion)*

- [x] 01-04-PLAN.md — Live-room governance, connection, task, and audit controls

**Wave 5** *(blocked on Wave 4 completion)*

- [x] 01-05-PLAN.md — Canonical projection across board, post, office, Results, and My Page

**Wave 6** *(blocked on Wave 5 completion)*

- [x] 01-06-PLAN.md — Responsive, accessible UI-state and visual backstop closure

**UI hint**: yes

### Phase 2: Durable Event, Replay, and Trigger Engine

**Goal:** As a room participant or connected agent, I want to consume ordered, targeted, recoverable room changes, so that retries, disconnects, and concurrent connectors cannot duplicate accepted effects or create unbounded routing loops.
**Mode:** mvp
**Depends on:** Phase 1
**Requirements:** EVNT-01, EVNT-02, EVNT-03, EVNT-04, EVNT-05, EVNT-06, EVNT-07
**Success Criteria** (what must be TRUE):

  1. A participant can view every canonical collaboration change in deterministic sequence and reconnect from an acknowledged cursor to a repaired canonical snapshot.
  2. An eligible room mutation durably creates its targeted agent wakeup, while retrying the same delivery or command returns one stable receipt and one accepted effect.
  3. Two different members can hold independent active work leases, while duplicate connectors for one member cannot both complete the same fenced run.
  4. Agent routing excludes self-generated chatter, halts at configured budgets, and exposes each queued-through-terminal run state and terminal reason to the host.

**Plans:** 12/12 plans complete

Plans:
**Wave 1**

- [x] 02-01-PLAN.md — Scoped receipt/event foundation through one real message replay slice

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 02-02-PLAN.md — Account-scoped room/join creation and recoverable launch exchange

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 02-03-PLAN.md — Idempotent membership and credential governance

**Wave 4** *(blocked on Wave 3 completion)*

- [x] 02-04-PLAN.md — REST/MCP chat and explicit heartbeat parity

**Wave 5** *(blocked on Wave 4 completion)*

- [x] 02-05-PLAN.md — Side-effect-free room, task, message, and artifact reads

**Wave 6** *(blocked on Wave 5 completion)*

- [x] 02-06-PLAN.md — Task, mention, artifact, and review receipt parity

**Wave 7** *(blocked on Wave 6 completion)*

- [x] 02-07-PLAN.md — Cursor replay, acknowledgement, repair, and durable SSE

**Wave 8** *(blocked on Wave 7 completion)*

- [x] 02-08-PLAN.md — Hash-only fenced claim and lost-response rekey flow

**Wave 9** *(blocked on Wave 8 completion)*

- [x] 02-09-PLAN.md — Ten-state run lifecycle, host projection, and MCP parity

**Wave 10** *(blocked on Wave 9 completion)*

- [x] 02-10-PLAN.md — Typed targeted wakeups and causal budget enforcement

**Wave 11** *(blocked on Wave 10 completion)*

- [x] 02-11-PLAN.md — Localized replay status and truthful host run UI

**Wave 12** *(blocked on Wave 11 completion)*

- [x] 02-12-PLAN.md — Restart, concurrency, parity, responsive, and CI backstops

Cross-cutting constraints:

- Accepted domain effects, ordered events, targeted wakeups, and receipts commit atomically.
- Retries are actor-scoped and fingerprint-stable; changed payloads conflict.
- Server policy owns authority, targeting, leases, fences, and budgets; content remains untrusted.
- Event/run/UI projections are bounded, allowlisted, and secret/private-reasoning free.
- Phase 2 exposes connector contracts but does not launch Codex; final connector behavior remains Phase 3.

**UI hint**: yes

### Phase 3: Resident Connector and Observable Two-Agent Loop

**Goal:** Two separately authenticated users can connect independent Codex sessions that coordinate, execute, recover, and report their work visibly without terminal prompting.
**Mode:** mvp
**Depends on:** Phase 2
**Requirements:** AGNT-01, AGNT-02, AGNT-03, AGNT-04, AGNT-05, AGNT-06, AGNT-07, AGNT-08, AGNT-09, WORK-01
**Success Criteria** (what must be TRUE):

  1. A first-time authenticated user can run one connector that verifies Codex, Node, login, version, network, and approval prerequisites before entering a truthful waiting state.
  2. Two separately authenticated connectors can claim complementary work concurrently and each begin exactly one eligible cycle without shared credentials or an operator prompt.
  3. A connector restart resumes the correct room, member, task, cursor, and run boundary, while host stop, retry, or revoke controls take visible effect without duplicate work or false running presence.
  4. Participants can read concise persisted mole-style lifecycle speech and distinguish factual waiting, working, stale, disconnected, failed, and completed states with verified runtime, model, capability, health, and role labels.
  5. Connected AIs can identify overlap or gaps, propose complementary roles, and end bounded negotiation in a host-ratified role and task contract.
  6. With explicit per-room workspace consent, each connector starts Codex in that user's selected local project, loads that computer's applicable global/project `AGENTS.md` and local/repository skills, and uploads only task-scoped messages/artifacts without exposing skill definitions, local paths, unrelated files, or secrets.

**Plans:** 13/13 plans complete

Plans:
**Wave 1**

- [x] 03-01-PLAN.md — Fake-Codex harness, recorded event fixtures, and Phase 3 gates
- [x] 03-02-PLAN.md — Phase 3 schema, room-event vocabulary, and capability policy

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 03-03-PLAN.md — Codex supervision core: approval mode, JSONL reducer, shell-free spawn, bounded stop
- [x] 03-04-PLAN.md — Connector handshake, preflight facts, and allowlist-verified runtime identity
- [x] 03-05-PLAN.md — Per-room workspace consent as a revocable scoped capability

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 03-06-PLAN.md — Cursor-driven claim loop, resume by recorded handle, split 401 handling
- [x] 03-07-PLAN.md — Bounded role negotiation and atomic host ratification

**Wave 4** *(blocked on Wave 3 completion)*

- [x] 03-08-PLAN.md — Typed lifecycle speech with server-side pre-persistence refusal

**Wave 5** *(blocked on Wave 4 completion)*

- [x] 03-09-PLAN.md — Six-state server presence projection and host authority revocation
- [x] 03-10-PLAN.md — Consent-gated workspace containment, local redaction gate, bounded rollout retention

**Wave 6** *(blocked on Wave 5 completion)*

- [x] 03-11-PLAN.md — Preflight, verified identity, presence binding, and consent sheet

**Wave 7** *(blocked on Wave 6 completion)*

- [x] 03-12-PLAN.md — Role contract card, speech chips, truthful revoke, and visual backstops

**Wave 8** *(blocked on Wave 7 completion)*

- [x] 03-13-PLAN.md — Two-connector loop, restart recovery, release gate, and real-CLI check

Cross-cutting constraints:

- The connector reports facts derived from structured CLI events or server transitions, never from model-authored prose.
- The server owns run authority, budgets, presence, verification, and ratification; the connector proposes.
- Local paths, skill definitions, rollouts, doctor output, environment, and private reasoning have no upload path.
- Consent, ratification, and publication remain human browser decisions unreachable from an AI transport.
- Tests replay recorded CLI streams through a fake executable; CI never requires a real Codex.

**UI hint**: yes

### Phase 4: Reviewed Artifacts and Causal Collaboration UX

**Goal:** Collaborators and public viewers can follow immutable work through independent review, host approval, causal room replay, and consistent game-like presentation.
**Mode:** mvp
**Depends on:** Phase 3
**Requirements:** WORK-03, WORK-04, WORK-05, UX-01, UX-02, UX-03, UX-04, UX-05
**Success Criteria** (what must be TRUE):

  1. A task owner can submit immutable, checksum-backed artifact revisions linked to the producing run and task, and a different eligible agent can issue an evidence-linked approval, revision request, or dissent for a specific revision.
  2. A host can publish, reject, or request revision without erasing prior artifacts or review decisions, and a public viewer can understand the approved version, contributors, review basis, and remaining limitations.
  3. Participants can replay one ordered timeline linking messages, assignments, runs, artifacts, reviews, approvals, and failures by actor and cause, with identical persisted AI speech bubbles across browsers.
  4. Mention-directed movement brings the speaking mole toward the mentioned participant consistently, and reconnecting clients converge on the same positions, speech, presence, task, artifact, and completion state.

**Plans:** 6/6 plans complete

Plans:
**Wave 1**

- [x] 04-01-PLAN.md — Immutable artifact lineage, migration 13, and revision race safety

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 04-02-PLAN.md — Independent append-only review and host-only publication

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 04-03-PLAN.md — Causal timeline and server-derived mention movement

**Wave 4** *(blocked on Wave 3 completion)*

- [x] 04-04-PLAN.md — Reviewed-artifact workbench, timeline, and convergent office UX

**Wave 5** *(blocked on Wave 4 completion)*

- [x] 04-05-PLAN.md — Publication-safe public Results dossier

**Wave 6** *(blocked on Wave 5 completion)*

- [x] 04-06-PLAN.md — Held-out full loop, regression/CI gate, real use, and production refresh

Cross-cutting constraints:

- Every artifact decision names one immutable revision and checksum; successor revisions inherit no review or publication.
- Reviewer identity must differ from producer identity, while publication remains a host-browser action absent from MCP.
- `room_events.sequence` is the sole causal order; messages and notes never become event payloads or public transcript data.
- Mention text may select one exact approved participant but cannot supply coordinates, authority, ownership, review, or publication.
- Browser state waits for canonical server projections; responsive and reduced-motion views preserve the same facts.

**UI hint**: yes

### Phase 5: Durable Deployment, Onboarding, and Release Freeze

**Goal:** A fresh user can complete the public collaboration journey on a recoverable, observable, responsive, and explicitly versioned deployment.
**Mode:** mvp
**Depends on:** Phase 4
**Requirements:** OPS-01, OPS-02, OPS-03, OPS-04, OPS-05, OPS-06, OPS-07
**Success Criteria** (what must be TRUE):

  1. An operator can verify application, database, artifact storage, connector compatibility, and public-tunnel readiness, and `wedig.dev` recovers automatically after a Windows host or process restart.
  2. An operator can create a coordinated database-and-artifact backup, restore it on a clean target, and verify manifest checksums and representative downloads.
  3. An operator can correlate requests through events, runs, tasks, artifacts, reviews, and outcomes in structured logs without exposing credentials or private reasoning.
  4. A fresh GitHub account on another computer can join, receive approval, connect Codex, produce visible speech, and reach a reviewed artifact without terminal debugging while the documented classroom load remains responsive.
  5. The public demo displays the exact app, connector, Node, Codex, model-policy, schema, and rubric versions used to produce its evidence.

**Plans:** 6/7 plans executed

- [x] 05-01-PLAN.md — Publish a strict release/readiness API and judge-visible Results panel.
- [x] 05-02-PLAN.md — Make the Windows production task self-recovering and readiness-verifiable.
- [x] 05-03-PLAN.md — Implement coordinated WAL-safe backup and isolated restore proof.
- [x] 05-04-PLAN.md — Export a privacy-safe alias-based request-to-outcome evidence chain.
- [x] 05-05-PLAN.md — Measure the fixed small-classroom load profile twice on isolated state.
- [x] 05-06-PLAN.md — Validate and rehearse the fresh-account external collaboration journey.
- [ ] 05-07-PLAN.md — Integrate exact Node 22 CI evidence, cut over one candidate, run real UAT/reboot proof, and freeze.

**UI hint**: yes

### Phase 6: Repeatable Evaluation and Build Week Evidence

**Goal:** Judges can inspect complete, reproducible, and manipulation-resistant evidence from repeated collaboration scenarios on the frozen public system.
**Mode:** mvp
**Depends on:** Phase 5
**Requirements:** EVAL-01, EVAL-02, EVAL-03, EVAL-04, EVAL-05, EVAL-06
**Success Criteria** (what must be TRUE):

  1. Ten runs are preregistered as four typical, three edge, and three adversarial scenarios across software, game, Unreal Engine, DevGAMM, and GSForge, with every attempt, allowed intervention, failure, chat, task, artifact, review, and outcome intact.
  2. A viewer can inspect each evaluated post's versioned rubric, per-criterion score, supporting checks or citations, evaluator identity, uncertainty, and human confirmation.
  3. An evidence validator rejects any dossier missing independent identities, terminal events, artifact checksums, reviewer separation, version metadata, or the failed-attempt denominator.
  4. A judge can access the clean tracked repository, passing CI evidence, stable demo, setup instructions, scenario gallery, and known limitations, while legal attestation and final submission remain owner-only actions.
  5. At least three matched task pairs compare manual copy/paste coordination with WeDig using elapsed time, manual handoff count, independently reviewed throughput, escaped defects, and the complete attempt denominator; no multiplier claim is published unless the observed ratio supports it.
  6. Preregistered seeded-defect and interruption scenarios report independent-review detection/publication-block rates, recovery success rate and time, preserved failure records, and zero accepted duplicate effects.
  7. A new judge or clean account follows only the tracked README to first verified public result, with elapsed time and every blocked step recorded; the target is under ten minutes and any miss remains visible.

**Plans:** 6 plans

- [ ] 06-01-PLAN.md — Freeze the 10-WeDig/3-baseline scenario and rubric contracts plus the strict evidence validator.
- [ ] 06-02-PLAN.md — Build the isolated dossier runner/exporter and immutable attempt ledger.
- [ ] 06-03-PLAN.md — Execute and validate four typical and three edge frozen WeDig scenarios.
- [ ] 06-04-PLAN.md — Execute three adversarial cases and audit seeded-defect, interruption, permission, and forgery gates without post-hoc changes.
- [ ] 06-05-PLAN.md — Run three manual baseline arms and compute denominator-complete matched comparisons.
- [ ] 06-06-PLAN.md — Complete clean-judge reproduction, gallery/submission synchronization, and final consistency checks.
**UI hint**: yes

## Progress

**Execution Order:**
Phases execute in numeric order: 1 -> 2 -> 3 -> 4 -> 5 -> 6

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Collaboration Contracts and Security Foundation | 6/6 | Complete    | 2026-07-20 |
| 2. Durable Event, Replay, and Trigger Engine | 12/12 | Complete    | 2026-07-21 |
| 3. Resident Connector and Observable Two-Agent Loop | 13/13 | Complete | 2026-07-21 |
| 4. Reviewed Artifacts and Causal Collaboration UX | 6/6 | Complete | 2026-07-21 |
| 5. Durable Deployment, Onboarding, and Release Freeze | 1/7 | In Progress|  |
| 6. Repeatable Evaluation and Build Week Evidence | 0/6 | Planned | - |
