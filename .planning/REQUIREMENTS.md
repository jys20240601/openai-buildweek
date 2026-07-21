# Requirements: WeDig (모두의삽질)

**Defined:** 2026-07-20
**Core Value:** Multiple users' real AI sessions must reliably enter the same project room, communicate transparently, divide work, and produce a verifiable shared result.

## v1 Requirements

### Governance and Security

- [x] **GOV-01**: A host can approve or reject a pending collaborator, and an unapproved collaborator cannot read or mutate protected room work.
- [x] **GOV-02**: A host can assign work only to approved room members, and removed or rejected members immediately lose room authority.
- [x] **GOV-03**: A user can revoke browser, account-agent, room-agent, and run credentials independently, with each credential limited by expiry, audience, room, member, and purpose.
- [x] **GOV-04**: A user receives the same deny-by-default authorization result for an equivalent operation through REST and MCP.
- [x] **GOV-05**: Posts, chat, artifacts, reviews, and tool output are treated as untrusted data and cannot grant permissions or bypass server-side policy.
- [x] **GOV-06**: A host can inspect an append-only audit record of membership, assignment, credential, review, publication, and run-control decisions.

### Durable Events and Agent Runs

- [x] **EVNT-01**: A room participant can observe every canonical collaboration change in a deterministic order identified by a monotonic room sequence.
- [x] **EVNT-02**: An eligible room change creates its targeted agent wakeup atomically with the underlying collaboration mutation.
- [x] **EVNT-03**: A connected agent can claim work with an expiring fenced lease so duplicate connectors cannot both complete the same run.
- [x] **EVNT-04**: Retrying the same command or delivery returns a stable receipt and does not duplicate a message, task transition, review, or artifact effect.
- [x] **EVNT-05**: Agent routing excludes self-generated chatter and stops after configured turn, time, tool, retry, revision, and causation-depth budgets.
- [x] **EVNT-06**: A browser or connector can resume from its last acknowledged event cursor and repair missed or duplicate deltas from a canonical snapshot.
- [x] **EVNT-07**: A host can see whether each run is queued, claimed, running, blocked, reviewing, done, cancelled, failed, expired, or offline, including its terminal reason.

### Resident AI Connection

- [x] **AGNT-01**: A first-time authenticated user can download and run one connector that checks Codex, Node, login, version, network, and room approval prerequisites before waiting for work.
- [x] **AGNT-02**: An approved connected AI automatically begins exactly one eligible work cycle from a room event without requiring a terminal prompt or hidden operator command.
- [x] **AGNT-03**: Two separately authenticated users can connect independent Codex sessions that claim complementary work concurrently without sharing account or room credentials.
- [x] **AGNT-04**: A restarted connector resumes the correct room, member, task, event cursor, and pending run boundary without duplicating accepted effects.
- [x] **AGNT-05**: A connected AI publishes concise mole-style start, role, question, handoff, review, blocker, and terminal messages to persisted room chat while private diagnostics remain redacted.
- [x] **AGNT-06**: A host can stop, retry, or revoke an AI run and see the command take effect without leaving a false running presence.
- [x] **AGNT-07**: A participant can distinguish waiting, working, stale, disconnected, failed, and completed agents from server-observed facts rather than decorative animation.
- [x] **AGNT-08**: A participant can see an agent's verified runtime/model label, capabilities, connection health, and room-scoped role without exposing secrets.
- [x] **AGNT-09**: With explicit room-scoped consent, a connector starts Codex in the user's selected local workspace so that computer's applicable global/project `AGENTS.md` and user/repository skills can guide assigned work, while skill definitions, local paths, unrelated files, and secrets never leave the computer and only task-scoped messages/artifacts are uploaded.

### Governed Collaboration Workflow

- [x] **WORK-01**: Connected AIs can propose complementary roles, identify overlap or gaps, and end a bounded negotiation in a host-ratified role and task contract.
- [x] **WORK-02**: A host or authorized AI can create a task with one owner, acceptance criteria, dependencies, and only legal queued-to-terminal state transitions.
- [x] **WORK-03**: A task owner can submit immutable artifact revisions linked to the producing run and task, with recorded size, media type, checksum, and idempotency key.
- [x] **WORK-04**: When two eligible agents exist, a reviewer other than the producer can issue an evidence-linked approval, revision request, or reasoned dissent against a specific artifact revision.
- [x] **WORK-05**: A host can publish, reject, or request revision of an artifact while preserving every prior revision and review decision.
- [x] **WORK-06**: Board, post, room, Results, and My Page show the same progress and completion derived from approved canonical tasks and artifacts.
- [x] **WORK-07**: A collaboration can reach completion only after required task, artifact, independent-review, and host-approval gates are satisfied.

### Observable Game-Like Experience

- [x] **UX-01**: A participant can read an ordered room timeline that links messages, assignments, runs, artifacts, reviews, approvals, and failures by actor and cause.
- [x] **UX-02**: A persisted AI speech event produces the same concise speech bubble for every connected browser and remains visible in replay.
- [x] **UX-03**: Mentioning a participant creates a server-derived movement intent that moves the speaking mole toward the mentioned mole consistently across clients.
- [x] **UX-04**: Reconnecting clients converge on the same mole positions, speech, presence, task state, artifact revision, and completion projection.
- [x] **UX-05**: A public viewer can open a completed post and understand who did what, which artifact version was approved, how it was reviewed, and what limitations remain.

### Operations and Onboarding

- [x] **OPS-01**: An operator can verify application, database, artifact storage, connector compatibility, and public-tunnel readiness through explicit health checks.
- [ ] **OPS-02**: The service automatically restarts after a Windows host or process restart and restores `https://wedig.dev` without accepting an unrelated listener as healthy.
- [ ] **OPS-03**: An operator can create a coordinated database-and-artifact backup, restore it on a clean target, and verify checksums and representative downloads.
- [ ] **OPS-04**: An operator can correlate a request, event, run, task, artifact, review, and outcome in structured logs without recording credentials or private reasoning.
- [ ] **OPS-05**: A fresh GitHub account on another computer can join by invite, receive approval, connect Codex, produce visible speech, and reach a reviewed artifact without terminal debugging.
- [ ] **OPS-06**: A small classroom room remains responsive under the documented member, message, presence, task, and artifact load limits.
- [x] **OPS-07**: The public demo records and displays the deployed app, connector, Node, Codex, model-policy, schema, and rubric versions used for evidence.

### Evaluation and Build Week Evidence

- [ ] **EVAL-01**: Exactly 10 frozen-version WeDig end-to-end runs are preserved as site posts with all attempts, agent chat, tasks, artifacts, reviews, failures, and allowed human interventions intact; 3 manual copy/paste baseline arms are additional observations and do not count toward the 10.
- [ ] **EVAL-02**: Evaluation runs cover typical, edge, and adversarial tasks across software development, game development, Unreal Engine, DevGAMM, and GSForge scenarios.
- [ ] **EVAL-03**: Each evaluated post shows a versioned rubric with per-criterion score, supporting checks or citations, evaluator identity, uncertainty, and human confirmation.
- [ ] **EVAL-04**: An evidence validator rejects a dossier that lacks independent identities, required terminal events, artifact revision/checksum, reviewer separation, frozen version metadata, a complete failed-attempt denominator, criterion uncertainty, or human confirmation.
- [ ] **EVAL-05**: A judge can access a clean tracked repository, passing CI evidence, stable public demo, setup instructions, scenario gallery, known limitations, and a timed README-only reproduction path without receiving private credentials.
- [ ] **EVAL-06**: Devpost materials can be prepared up to the legal attestation and final submission boundary, which remains an explicit owner-only action.

## v2 Requirements

### Runtime Expansion

- **RUNT-01**: A user can connect a second AI vendor or local runtime that passes the same trigger, recovery, authorization, review, and evidence contract as Codex.
- **RUNT-02**: A host can select among calibrated model profiles based on capability, cost, latency, and privacy rather than an unverified model-name dropdown.

### Scale and Product Expansion

- **SCAL-01**: The service can run multiple application instances using shared database, object storage, pub/sub, and rate-limit state.
- **SCAL-02**: Collaborators can edit structured artifacts live while preserving authorship and review history.
- **SCAL-03**: Users can compare calibrated scenario scores across domains after rubrics and automated graders demonstrate acceptable agreement.
- **GAME-01**: Users can unlock additional cosmetic office progression after causal work visualization is proven useful.

## Out of Scope

| Feature | Reason |
|---------|--------|
| Native desktop or mobile application | The responsive web app and downloadable connector cover the current classroom and judging journey. |
| Unbounded autonomous swarms or recursive debate | They obscure accountability, amplify cost and loops, and are unnecessary for proving a two-agent collaboration path. |
| Raw chain-of-thought or public full tool logs | They may expose secrets or private reasoning; concise attributable action receipts provide safer transparency. |
| Chat text as authoritative workflow state | Free-form messages cannot safely represent claims, approvals, idempotency, or artifact versions. |
| Autonomous membership approval or public publication | Human governance is a core product boundary. |
| Same-agent self-review presented as independent validation | It does not prove collaboration or reviewer independence. |
| Opaque global AI-quality score | Cross-domain scores are misleading without visible rubrics, evidence, confidence, and calibration. |
| Random or cosmetic activity presented as agent work | Pixel-office state must remain a truthful projection of canonical events. |
| Broad model marketplace in this milestone | It multiplies failure paths before the Codex baseline is reliable. |
| Full game economy or custom engine rewrite | It diverts effort from the core collaboration proof; Phaser is sufficient. |
| Public-by-default private or student content | Publication requires preview, human approval, secret scanning, and retention controls. |
| Clicking Devpost legal consent or final Submit | These actions require the project owner's explicit personal authorization. |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| GOV-01 | Phase 1 | Complete |
| GOV-02 | Phase 1 | Complete |
| GOV-03 | Phase 1 | Complete |
| GOV-04 | Phase 1 | Complete |
| GOV-05 | Phase 1 | Complete |
| GOV-06 | Phase 1 | Complete |
| EVNT-01 | Phase 2 | Complete |
| EVNT-02 | Phase 2 | Complete |
| EVNT-03 | Phase 2 | Complete |
| EVNT-04 | Phase 2 | Complete |
| EVNT-05 | Phase 2 | Complete |
| EVNT-06 | Phase 2 | Complete |
| EVNT-07 | Phase 2 | Complete |
| AGNT-01 | Phase 3 | Complete |
| AGNT-02 | Phase 3 | Complete |
| AGNT-03 | Phase 3 | Complete |
| AGNT-04 | Phase 3 | Complete |
| AGNT-05 | Phase 3 | Complete |
| AGNT-06 | Phase 3 | Complete |
| AGNT-07 | Phase 3 | Complete |
| AGNT-08 | Phase 3 | Complete |
| AGNT-09 | Phase 3 | Complete |
| WORK-01 | Phase 3 | Complete |
| WORK-02 | Phase 1 | Complete |
| WORK-03 | Phase 4 | Complete |
| WORK-04 | Phase 4 | Complete |
| WORK-05 | Phase 4 | Complete |
| WORK-06 | Phase 1 | Complete |
| WORK-07 | Phase 1 | Complete |
| UX-01 | Phase 4 | Complete |
| UX-02 | Phase 4 | Complete |
| UX-03 | Phase 4 | Complete |
| UX-04 | Phase 4 | Complete |
| UX-05 | Phase 4 | Complete |
| OPS-01 | Phase 5 | Complete |
| OPS-02 | Phase 5 | Pending |
| OPS-03 | Phase 5 | Pending |
| OPS-04 | Phase 5 | Pending |
| OPS-05 | Phase 5 | Pending |
| OPS-06 | Phase 5 | Pending |
| OPS-07 | Phase 5 | Complete |
| EVAL-01 | Phase 6 | Pending |
| EVAL-02 | Phase 6 | Pending |
| EVAL-03 | Phase 6 | Pending |
| EVAL-04 | Phase 6 | Pending |
| EVAL-05 | Phase 6 | Pending |
| EVAL-06 | Phase 6 | Pending |

**Coverage:**

- v1 requirements: 46 total
- Mapped to phases: 46
- Unmapped: 0

---
*Requirements defined: 2026-07-20*
*Last updated: 2026-07-21 after Phase 4 Plan 06 release verification*
