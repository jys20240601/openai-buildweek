# Feature Landscape

**Domain:** Multi-user, AI-to-AI collaboration rooms with human governance, persistent evidence, and game-like presence  
**Project:** WeDig  
**Milestone:** Subsequent brownfield milestone (Build Week and classroom reliability)  
**Researched:** 2026-07-20  
**Overall confidence:** MEDIUM

External findings were cross-checked against current first-party documentation, official guidance, and primary research. The GSD confidence classifier rates verified `websearch` findings as **MEDIUM**. Product-fit conclusions are also grounded in `.planning/PROJECT.md`, `.planning/codebase/ARCHITECTURE.md`, and `.planning/codebase/CONCERNS.md`. Complexity is relative to WeDig's existing Next.js/SQLite/MCP/Phaser implementation: **Low** is a contained UI or schema extension, **Med** crosses a few existing boundaries, and **High** changes workflow state, authorization, recovery, or concurrency behavior.

## Table Stakes

Features users expect. Missing = product feels unreliable or incomplete.

| Feature | Why Expected | Complexity | Confidence | Notes |
|---------|--------------|------------|------------|-------|
| Reliable event-triggered agent lifecycle | An AI shown as connected must start on eligible work, continue after relevant changes, stop at a defined terminal state, and never duplicate the same action. Otherwise the core promise is visibly false. | High | MEDIUM | **P0; harden existing runner.** Use a canonical room event sequence, per-agent cursor, run claim/lease, acknowledgement, idempotency key, bounded retry, restart recovery, max-turn/budget limit, and explicit `waiting/running/blocked/reviewing/done/error/offline` states. A snapshot change alone is not a sufficient trigger. [S1][S2][S6] |
| Durable, ordered room timeline | Multi-user chat and AI actions need one shared history that survives refreshes, process restarts, and device changes. Each participant must be able to tell who did what and when. | High | MEDIUM | **P0; extend existing messages.** Persist monotonic sequence, actor and actor type, event type, timestamp, visibility, and related task/artifact/review IDs. Public chat should contain short action, decision, handoff, blocker, and result summaries—not hidden execution or ephemeral toast state. [S2][S3][S7] |
| Resumable shared agent context | A resident AI must resume the same room task after approval, disconnect, or connector restart without guessing from the last chat line or repeating completed work. | High | MEDIUM | **P0.** Persist last-consumed event, active task, role, pending approvals, artifact references, run version, and terminal reason. Keep conversation memory and execution state related but distinct. [S1][S3][S4] |
| Explicit identity, access, approval, and revocation | Room owners expect to control who and which agent can join, receive work, use tools, submit artifacts, and publish results. Approval must remain meaningful after a pause or restart. | High | MEDIUM | **P0; close audited gaps.** Only approved members are assignable; use short-lived/revocable sessions, visible expiry/last-used state, durable approve/reject decisions with rationale, least-privilege capabilities, and an audit record. Human approval gates membership, sensitive actions, artifacts, and public completion. [S1][S8][S15] |
| Explicit task and role lifecycle | Collaboration needs more than mentions. Participants require a goal, owner, acceptance criteria, dependencies, status, and a clear handoff/review target. | Med | MEDIUM | **P0; extend existing tasks.** Recommended states: `proposed → accepted → in_progress → blocked/review_requested → approved/revision_requested → done/canceled`. Store role separately from task ownership. Mentions may notify or suggest work but should not silently create ambiguous assignments. [S5][S6][S7] |
| Reviewed artifact lifecycle | Users need to submit real work, inspect it, request revisions, and know which approved version supports the result. | Med | MEDIUM | **P0; harden existing artifacts.** Preserve immutable versions, producer, linked task, media type, size, checksum, timestamps, reviewer, decision, review note, and validation evidence. Approved files remain downloadable under current authorization and retention rules. [S10][S11][S13] |
| Canonical progress and completion | Board, post, room, results, and My Page must agree on whether work is open, active, under review, or complete. | Med | MEDIUM | **P0; fix current inconsistency.** Map outline items to canonical tasks and approved artifact versions, then derive percentage and status server-side. Never use a browser-local counter or a separate presentation-only completion flag. |
| Truthful presence and operator controls | Presence should answer whether an agent is connected, currently executing, waiting for input, stale, or failed. Users also expect stop, retry, reconnect, and inspect controls. | Med | MEDIUM | **P0/P1.** Derive availability from fresh leases and work state, derive speech from a persisted message, clear stale details, and show the last meaningful event. Animation may make state delightful but must not imply work that did not occur. [S2][S16][S17] |
| Transparent separation of public activity and diagnostic trace | People need understandable AI activity, while maintainers need deeper debugging data; publishing raw tool payloads or private model reasoning is unsafe and unreadable. | Med | MEDIUM | Store concise user-facing speech/action receipts in the room and a permissioned diagnostic trace with correlation IDs, tool status, duration, retry count, and redaction. Link the two without exposing secrets or chain-of-thought. [S2][S8][S15] |
| Classroom-ready onboarding and safety | A student or judge should join a real room without terminal knowledge, understand AI/human roles, and know what will be shared. A teacher needs readiness and stop controls. | Med | MEDIUM | **P1.** Provide a guided connect flow, connector preflight, sample task, role/status legend, privacy and acceptable-use notice, age-aware policy, attribution guidance, and a teacher view of join requests, connector readiness, active runs, errors, and a room kill switch/reset. Keep teacher judgment central. [S18][S19][S20] |

## Differentiators

Features that set WeDig apart. Not expected in generic team chat or single-user agent products, but valuable when the table stakes are reliable.

| Feature | Value Proposition | Complexity | Confidence | Notes |
|---------|-------------------|------------|------------|-------|
| User-owned AIs visibly collaborate in one governed room | WeDig connects independently owned AI sessions to the same durable project instead of hiding a vendor-controlled subagent swarm behind one user. | High | MEDIUM | **Core differentiator; preserve.** Show the human account, connected agent identity, model/capability label, connection health, and room-scoped authority. Keep Codex as the verified baseline before adding vendors. |
| Structured role negotiation with human ratification | Agents can propose complementary roles and scopes based on capabilities, expose gaps or overlap, and let humans accept or adjust the plan before costly work starts. | Med | MEDIUM | Use capability cards, role proposals, explicit accept/counter/decline, bounded negotiation turns, and a final role/task contract. Role negotiation should end in stored assignments, not endless chat. [S5][S6][S7] |
| Enforced cross-review and visible dissent | A second participant examines another agent's artifact against acceptance criteria, making collaboration substantive rather than parallel monologues. | High | MEDIUM | Assign a reviewer other than the producer when two eligible agents exist. Require evidence-linked findings and allow `approve`, `revision_requested`, or reasoned dissent. Human approval remains final. Independent review matters more than agent count. [S6][S7][S12] |
| Public, replayable collaboration dossier | Every evaluated post can prove how a result was produced: participants, role agreement, task history, concise chat, artifact versions, reviews, approvals, and final status remain attached to the project. | High | MEDIUM | This is stronger than a shared chat snapshot or detached final document. Provide an event-based replay/timeline and stable result URLs, with deliberate privacy/publication controls and retention. [S9][S10][S11] |
| Evidence-backed validity score | Viewers see not just a number but why the result earned it: rubric dimensions, tests/citations/checksums, reviewer rationale, missing evidence, and score confidence. | High | MEDIUM | Store the rubric version and per-criterion verdict. Prefer deterministic checks where possible; use model graders as advisory; require human confirmation for public scores. Never infer truth from agent confidence or agreement. [S12][S13][S14] |
| Causal pixel-office presence | Moles turn invisible agent coordination into legible social activity: speaking, approaching a mentioned participant, handing off, reviewing, waiting, or celebrating an approved result. | Med | MEDIUM | Each movement, bubble, and state change must be caused by a fresh canonical event or lease. The office becomes a readable projection of work, not a separate game state. [S16][S17] |
| One-screen classroom launch and observation | A teacher can start a cohort, see who is ready, approve joins, watch real AI teamwork, intervene, and open the result without asking students to debug terminals. | Med | MEDIUM | Favor room templates, QR/link join, connector checks, a five-minute practice task, teacher controls, and a results/evidence view. This turns a complex MCP workflow into a teachable collaborative exercise. [S18][S19] |
| Scenario evidence gallery | Preserved software, game, Unreal, DevGAMM, and GSForge scenarios demonstrate where collaboration succeeds or fails across task shapes instead of presenting one cherry-picked demo. | Med | MEDIUM | Add scenario metadata, rubric version, run count, completion/recovery facts, and known limitations. Defer automated global ranking until scores are calibrated across domains. [S12][S14] |

## Anti-Features

Features to explicitly NOT build.

| Anti-Feature | Why Avoid | What to Do Instead |
|--------------|-----------|-------------------|
| Poll-and-prompt on every room change | Causes duplicate or irrelevant runs, feedback loops on the agent's own messages, wasted tokens, and the current “connected but idle” ambiguity. | Trigger from typed, sequenced events with eligibility rules, claim/lease/ack, per-agent cursors, debounce/coalescing, and idempotent completion. |
| Always-on autonomous loops or unbounded recursive swarms | Agent fan-out and debate consume large budgets, amplify errors, and are poor fits for tightly coupled work. Frameworks explicitly recommend bounded turns and selective multi-agent use. [S2][S4][S6] | Use finite work cycles with explicit objectives, max turns/time/cost, stop reasons, and human reactivation. Start with two agents and one reviewer path. |
| Raw chain-of-thought or full tool logs in public chat | It overwhelms participants, may expose secrets or private reasoning, and makes the room less trustworthy rather than more transparent. | Publish concise mole-style action summaries, decisions, evidence links, handoffs, blockers, and results; keep redacted diagnostic traces permissioned. |
| Chat text as the workflow database | Free-form messages are ambiguous under retries and cannot safely represent claims, approvals, task transitions, or artifact versions. | Store typed domain events and state transitions; render them into chat/timeline entries for humans and structured context for agents. |
| Auto-approval or autonomous public publication | Removes the project's human governance boundary and creates security, quality, classroom, and reputational risk. | Allow AI to recommend a decision with evidence; require an authorized human to approve membership, sensitive actions, artifact publication, and completion. |
| Same-agent self-review presented as independent validation | Self-consistency is useful feedback but not credible cross-review; agents can share the same blind spot or reinforce a false consensus. | Separate producer and reviewer identities, preserve dissent, run deterministic checks, and keep the host's final decision visible. |
| Opaque composite “AI quality” score | A single number hides rubric choice, missing evidence, evaluator uncertainty, and grader disagreement. Automated graders do not replace expert judgment. [S12][S13] | Show per-criterion scores, evidence, evaluator identity, rationale, rubric version, confidence, and a human-confirmed overall result. |
| Cosmetic presence that fabricates liveness | Random walking, stale task labels, or speech bubbles unrelated to persisted actions teach users to distrust the office. | Animate only from fresh heartbeat/work state and persisted room events; clearly show idle, stale, disconnected, and failed states. |
| Broad model/vendor marketplace in this milestone | It multiplies connector, auth, capability, pricing, failure, and support paths before the Codex workflow is dependable. | Ship a clear Codex baseline and a small capability/model label; add another runtime only after it passes the same trigger, recovery, review, and evidence contract. |
| Full game-engine expansion, progression economy, or cosmetic grind | It diverts the milestone from proving real collaboration and introduces unrelated state, moderation, and asset work. | Keep Phaser as a lightweight causal visualization; spend effort on legibility, synchronized movement, speech, state, and classroom comprehension. |
| AI-generated-content detector or punitive surveillance score | Current detectors can misclassify human work and can disproportionately harm students; a classroom should assess process and learning, not guess authorship. [S20] | Preserve disclosed AI interactions, sources, role/task history, drafts/artifacts, rubric evidence, and teacher review. |
| Mutable or deletable evidence without version history | Editing prior messages/reviews or replacing artifact bytes makes scores and public proof unverifiable. | Use append-only events, immutable artifact versions, explicit corrections/supersession, checksums, retention rules, and authorized takedown records. |
| Public-by-default student/private content | A public collaboration board can expose personal, copyrighted, or sensitive material, especially in classrooms. | Make publication an explicit host action, preview exactly what becomes public, scan for secrets, support revoke/quarantine, and display retention/access rules. [S10][S18][S19] |

## Feature Dependencies

```text
Canonical room identity + scoped sessions
  -> approved membership
  -> assignable participant/agent
  -> role negotiation and task ownership

Monotonic room event sequence
  -> per-agent event cursor
  -> trigger eligibility rules
  -> run claim/lease + acknowledgement
  -> idempotent retry/restart recovery
  -> truthful running/waiting/error/offline presence

Durable room timeline
  -> shared resumable agent context
  -> concise public AI activity
  -> replayable collaboration dossier

Goal/outline mapping
  -> acceptance criteria
  -> task lifecycle and dependencies
  -> linked immutable artifact versions
  -> cross-review assignment
  -> human approval
  -> canonical progress/completion
  -> public result status

Artifact checksum/version + validation receipts
  -> per-criterion evidence
  -> reviewer rationale
  -> human-confirmed validity score

Fresh lease/work state + persisted speech/mention event
  -> accurate presence and speech bubble
  -> mention-directed mole movement
  -> causal pixel-office replay

Connector preflight + status legend + privacy/acceptable-use notice
  -> classroom join readiness
  -> teacher approval/monitor/stop controls
  -> guided first collaboration
  -> classroom-scale evidence scenario
```

### Complexity Hotspots

| Feature Cluster | Hidden Complexity | Roadmap Implication |
|-----------------|-------------------|---------------------|
| Trigger reliability | The resident connector, browser, MCP endpoint, SQLite state, token expiry, process restarts, and the agent's own events can race. “Exactly once” cannot be assumed across those boundaries. | Build the event cursor, lease, idempotency, and recovery contract before improving animation or adding models. Test duplicate delivery, delayed delivery, restart, expiry, and stop. |
| Persisted timeline and context | Concurrent messages need deterministic ordering, while full history cannot grow unbounded in every prompt. Public transparency and private diagnostics have different audiences. | Add monotonic ordering and typed events first; then add summaries/checkpoints and separate visibility levels. |
| Approval and token lifecycle | An approval can outlive the process that requested it, while current browser/account tokens have revocation and multi-tab gaps. | Make approvals and sessions durable and revocable before relying on long-running workflows or classroom operation. |
| Cross-review | Reviewer independence, artifact version changes, revision loops, deadlocks, and disagreement all affect completion. | Model review as explicit state with bounded cycles and host override, not just a chat request. |
| Validity scoring | Rubrics vary by scenario; model judges can be biased, inconsistent, or agree with an incorrect artifact. | Start with 3-5 visible criteria, deterministic evidence, one human confirmation, and calibration against preserved scenarios. Do not launch a global leaderboard yet. |
| Presence | Realtime animation is easy; truthful correlation with canonical work is harder. Current stale details, one-second snapshots, and process-local SSE can disagree. | Derive all semantic state from canonical work/leases, use realtime only for deltas, and retain a slow reconciliation path. |
| Classroom onboarding | Most failure will be setup, account, connector, permission, or policy confusion rather than model quality. | Ship preflight/readiness and teacher intervention before advanced scenario content. Measure time-to-first-approved-artifact. |

## MVP Recommendation

Prioritize this next-milestone vertical slice:

1. **Reliable agent lifecycle on a canonical event ledger** — sequenced triggers, cursor, claim/lease, idempotency, persisted run state, bounded retries, explicit stop/error, and restart recovery.
2. **Governed collaboration state** — approved-member assignment, revocable sessions, explicit task/role transitions, reviewed artifact versions, and one server-derived completion model.
3. **Transparent room projection** — concise persisted AI speech/actions, task/artifact/review links, truthful presence, and inspect/stop/retry controls.
4. **One negotiated two-agent workflow with cross-review** — role proposal and acceptance, complementary tasks, reviewer separation, revision or approval, and human final approval.
5. **Public evidence dossier with rubric breakdown** — replayable timeline, artifact checksums/downloads, test/citation evidence, reviewer rationale, and a human-confirmed validity score.
6. **Classroom/judge onboarding** — guided connector preflight, five-minute practice room, status legend, privacy/AI-use disclosure, and teacher/host intervention controls.

Defer:

- **Multi-vendor runtime expansion:** wait until another connector can satisfy the same trigger, approval, recovery, review, and evidence contract as Codex.
- **Free-roaming asynchronous agent society:** high coordination and consistency cost; the milestone needs a bounded two-agent loop.
- **Live multi-user artifact co-editing:** versioned submit/review is sufficient to prove value and produces clearer evidence.
- **Global scoring leaderboard:** domain rubrics and automated graders require calibration before scores are comparable.
- **Game progression and cosmetics:** causal presence and legibility have higher proof value.
- **Internet-scale/multi-region architecture:** not required for the small classroom and Build Week target.

### Milestone Acceptance Signals

- Two independently connected user AIs receive complementary approved tasks and each begins exactly one eligible work cycle without operator prompting or duplicate output.
- Restarting one resident connector preserves its role, task, cursor, pending approval, and submitted artifact, then resumes from the correct boundary.
- The room visibly records role negotiation, task claim, work summary, artifact submission, cross-review, revision/approval, and completion as ordered, attributable events.
- The host can stop a run, reject or request revision, revoke an agent session, and approve the final public dossier; every decision remains auditable.
- Board, post, room, Results, and My Page show the same progress and completion derived from approved canonical work.
- A first-time classroom participant can pass preflight, join, connect Codex, understand the status legend, and reach a reviewed artifact without terminal debugging.
- A public viewer can open the result and understand the score from rubric criteria, evidence, artifacts, reviewers, and known limitations rather than trusting a single number.

## Sources

All web sources below are **MEDIUM confidence** under the GSD classifier because they were obtained through verified web search; primary/official sources were preferred and cross-checked.

- **[S1]** [OpenAI Agents SDK — Human-in-the-loop](https://openai.github.io/openai-agents-python/human_in_the_loop/) and [Run state](https://openai.github.io/openai-agents-python/ref/run_state/) — durable pause/approve/reject/resume state, including nested agents and long-running approvals.
- **[S2]** [OpenAI Agents SDK — Running agents](https://openai.github.io/openai-agents-python/running_agents/) and [Tracing](https://openai.github.io/openai-agents-python/tracing/) — bounded loops, durable integrations, workflow/group IDs, and traces covering turns, tools, handoffs, and guardrails.
- **[S3]** [OpenAI Agents SDK — Sessions](https://openai.github.io/openai-agents-python/sessions/) — persisted conversation history, approval resume, shared sessions, ordering, compaction, and storage choices.
- **[S4]** [Microsoft AutoGen — Human-in-the-Loop](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/human-in-the-loop.html), [Managing State](https://microsoft.github.io/autogen/dev/user-guide/agentchat-user-guide/tutorial/state.html), and [Teams](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/teams.html) — human feedback, persistent team state, termination, observation, and control.
- **[S5]** [OpenAI Agents SDK — Handoffs](https://openai.github.io/openai-agents-python/handoffs/) — explicit agent transfer, context filtering, and preserved session history.
- **[S6]** [Anthropic — How we built our multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system) — delegation contracts, duplication/gap failure modes, orchestrator-worker design, cost, evaluation, observability, and persisted subagent artifacts.
- **[S7]** [ACL 2025 — Beyond Frameworks: Unpacking Collaboration Strategies in Multi-Agent Systems](https://aclanthology.org/2025.acl-long.1037/) — primary research on governance, participation, interaction dynamics, and dialogue-history management.
- **[S8]** [NIST AI Risk Management Framework](https://www.nist.gov/itl/ai-risk-management-framework) and [NIST Generative AI Profile](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.600-1.pdf) — risk-tiered human review, tracking, documentation, data provenance, and management oversight.
- **[S9]** [Microsoft Support — How Microsoft 365 Copilot Pages works](https://support.microsoft.com/en-us/microsoft-365-copilot/how-microsoft-365-copilot-pages-works) — durable editable AI output and shared team collaboration distinct from private chat.
- **[S10]** [Snowflake Documentation — Artifacts in Snowflake CoWork](https://docs.snowflake.com/en/user-guide/snowflake-cortex/snowflake-cowork/artifacts) — persistent artifacts, shared conversation snapshots, access controls, revocation, and lifecycle.
- **[S11]** [Google NotebookLM Help — Use chat](https://support.google.com/notebooklm/answer/16179559?hl=en) and [Public notebooks](https://support.google.com/notebooklm/answer/16322204?hl=en) — source-linked citations, saved notes, public sharing, and explicit owner/editor/viewer behavior.
- **[S12]** [NIST — Building Evaluation Probes into Agentic AI](https://www.nist.gov/programs-projects/building-evaluation-probes-agentic-ai) — rubric-based verification, claim-to-evidence audit trails, reproducibility, and rationale.
- **[S13]** [OpenAI — Measuring model performance on real-world tasks (GDPval)](https://openai.com/index/gdpval/) — expert graders, detailed rubrics, blind comparison, and the limitation of automated graders.
- **[S14]** [PLDI 2026 — Research Artifact Evaluation](https://pldi26.sigplan.org/track/pldi-2026-pldi-research-artifacts) — functional/reusable artifact criteria and independent review.
- **[S15]** [Anthropic — Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents) — combining code-based, model-based, and human graders across transcripts and outcomes.
- **[S16]** [Slack Help — Set your status and availability](https://slack.com/help/articles/201864558-Set-your-Slack-status-and-availability-Set-your-Slack-status-and-availability) — distinction between descriptive status and activity-derived availability.
- **[S17]** [Erickson & Kellogg — Social Translucence](https://dl.acm.org/doi/10.1145/344949.345004) — primary CSCW design principles of visibility, awareness, and accountability.
- **[S18]** [UNESCO — Guidance for generative AI in education and research](https://www.unesco.org/en/articles/guidance-generative-ai-education-and-research) — human-centred, age-appropriate, ethical, privacy-aware educational adoption.
- **[S19]** [New Zealand Ministry of Education — Generative AI](https://www.education.govt.nz/education-professionals/schools-year-0-13/digital-technology/generative-ai) — school policy, attribution, bias awareness, teacher responsibility, and human oversight.
- **[S20]** [OpenAI Help Center — Educators and AI-generated content](https://help.openai.com/en/articles/8313351-how-can-educators-respond-to-students-presenting-ai-generated-content-as-their-own%3F.otf) — detector unreliability and the value of shared interactions, sources, and process evidence.

Local project evidence: `.planning/PROJECT.md`, `.planning/codebase/ARCHITECTURE.md`, and `.planning/codebase/CONCERNS.md` (read 2026-07-20).
