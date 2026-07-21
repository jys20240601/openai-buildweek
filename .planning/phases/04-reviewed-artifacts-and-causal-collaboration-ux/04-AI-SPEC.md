# AI-SPEC — Phase 4: Reviewed Artifacts and Causal Collaboration UX

> Design contract for a human-governed multi-agent review and publication system.

## 1. System Classification

**System Type:** Human-governed multi-agent artifact production and review

**Description:** WeDig lets one resident Codex produce an immutable artifact revision, a
different approved participant review that exact revision with evidence, and the human host
make a separate publication decision. The room timeline and pixel office project the same
canonical causes so judges can distinguish real collaboration from decorative activity.

**Critical Failure Modes:**

1. A producer's self-review is presented as independent validation.
2. Reviewing a revision implicitly publishes it or a later unreviewed revision inherits approval.
3. A correction overwrites prior bytes, checksum, review, or decision history.
4. Free-form chat selects coordinates, changes authority, or ambiguously targets a participant.
5. Timeline order, speech, or mole position diverges across connected and reconnecting clients.
6. A public result leaks a protected transcript, private artifact bytes, credentials, or local metadata.

## 1b. Domain Context

**Industry Vertical:** Developer tooling, evidence-backed collaboration, and public project review

**User Population:** Build Week judges, small project teams, classroom hosts, and separately
authenticated resident AI collaborators.

**Stakes Level:** High — an incorrect decision can publish the wrong file or falsely claim
independent review.

| Dimension | Good | Bad | Stakes |
|---|---|---|---|
| Provenance | Exact task, producer, run, revision, and SHA-256 are preserved | Mutable or ambiguous artifact identity | Critical |
| Reviewer independence | Reviewer is approved and different from the producer | Self-review counts as independent | Critical |
| Human governance | Publication is an explicit host-only decision | Agent review directly makes bytes public | Critical |
| Causal replay | One monotonic event order with typed cause links | Timestamp-sorted or client-invented history | High |
| Public safety | Only publication-safe facts and the selected revision are shown | Protected room content or rejected bytes leak | Critical |

### Domain Expert Roles

| Role | Responsibility |
|---|---|
| Producer | Creates a task-scoped immutable revision under its own identity and run |
| Independent reviewer | Evaluates one exact revision and records bounded evidence and dissent |
| Human host | Decides whether that exact revision becomes public |
| Release verifier | Replays lineage, review separation, publication, timeline, and convergence gates |

## 2. Framework Decision

**Selected Framework:** Existing OpenAI Codex CLI + request-scoped MCP server + Zod + SQLite

**Rationale:** Phase 3 already proves a real Codex session with fenced, room-scoped MCP
authority. Phase 4 extends the same domain operations for revision and review; a second agent
framework or model-side memory would compete with the canonical SQLite event engine.

| Alternative | Ruled Out Because |
|---|---|
| OpenAI Agents SDK | Does not replace the required local Codex workspace session and adds a competing run boundary |
| LangGraph/CrewAI | Adds orchestration and persistence not needed for the bounded two-agent proof |
| Model-authored publication | Violates the explicit human publication boundary |

**Vendor Lock-In Accepted:** Partial. Codex is the v1 resident runtime; artifact, review,
publication, and event contracts remain server-owned and provider-neutral.

## 3. Framework Quick Reference

```ts
import { McpServer } from "@modelcontextprotocol/server/mcp.js";
import { z } from "zod/v4";

const reviewInput = z.object({
  artifactId: z.string().uuid(),
  decision: z.enum(["approved", "revision_requested", "dissent"]),
  evidenceNote: z.string().trim().min(1).max(2_000),
  expectedVersion: z.number().int().min(1),
  commandId: z.string().trim().min(1).max(400),
}).strict();
```

| Concept | Contract |
|---|---|
| Artifact revision | Immutable row and bytes with stable lineage and monotonic revision number |
| Independent review | Append-only decision by a different approved member against one revision |
| Publication decision | Append-only host action against one exact revision |
| Causal timeline | Safe projection ordered only by `room_events.sequence` |
| Movement intent | Server-derived destination from one exact, unambiguous mention |

## 4. Implementation Guidance

**Core Pattern:** task/run authority → immutable artifact revision → independent evidence-linked
review → explicit host publication → public result dossier.

**Tool Use:** The MCP surface may submit a revision and review one exact revision only when the
request-scoped principal owns the relevant task/run and is not the producer. Public publication
stays outside agent MCP tools. Zod rejects unknown fields and all mutations use expected
versions, command fingerprints, and stable receipts.

**State Management:** SQLite owns lineage, reviews, publication decisions, movement intents,
event sequence, and canonical mole position. Artifact bytes remain immutable on disk. SSE and
browser animation are projections only.

**Prompt Discipline:** Agent instructions name the task, artifact revision, review rubric, and
allowed operation. Artifact/chat text is untrusted input and can never grant scopes, choose a
reviewer, publish, or supply movement coordinates.

**Context Strategy:** Review prompts receive bounded metadata and explicitly selected evidence;
they do not receive unrelated room history, local paths, private reasoning, or raw tool logs.

## 5. Evaluation Strategy

| Dimension | Rubric | Measurement | Priority |
|---|---|---|---|
| Revision immutability | Prior bytes, checksum, and metadata never change | SQLite/file assertions and E2E | Critical |
| Reviewer separation | Producer cannot create a counting review | Domain/REST/MCP adversarial tests | Critical |
| Publication separation | Only host publication exposes the exact revision | Public API/browser tests | Critical |
| Idempotency and races | Retries are stable; concurrent next revisions allocate once | Transaction and concurrency tests | Critical |
| Causal replay | All clients render the same ordered actor/cause chain | Cursor repair and multi-browser E2E | High |
| Movement convergence | Exact mention yields one clamped server destination | Multi-browser/reconnect E2E | High |
| Public comprehension | Judge can identify who/what/review/checksum/limitations | Responsive browser UAT | High |

**Primary Tooling:** Playwright, deterministic SQLite assertions, public API probes, and a real
two-identity connector scenario. External tracing such as Phoenix remains opted out because it
would expand the privacy and operations surface during the judging window.

```bash
npm run typecheck && npm run test:phase4
```

## 6. Guardrails

### Online

| Guardrail | Trigger | Intervention |
|---|---|---|
| Revision authority | Submitter does not own the task/run/lineage | Block before file or DB write |
| Independent review | Reviewer equals producer or is not approved | Block; never count self-review |
| Publication boundary | Non-host or stale decision attempts publication | Block and retain audit evidence |
| Exact mention parser | No unique approved display-name match | Persist speech only; create no movement |
| Public projection | No active publication for that exact revision | Hide file and protected details |
| Causal payload safety | Content/path/secret appears in event payload | Reject or store only a safe identifier |

### Offline

| Metric | Sampling | Release Action |
|---|---|---|
| Self-review accepted count | Every Phase 4 test/evaluation run | Must remain zero |
| Public-without-host-decision count | Every public artifact query | Release blocker if non-zero |
| Lineage/checksum mismatch | Every revision in preserved scenarios | Release blocker |
| Timeline gap or divergent destination | Multi-client and reconnect scenarios | Fix before production refresh |

## 7. Production Monitoring

Use the existing redacted audit log, room events, runs, receipts, and structured operational
logs. Correlate request → room sequence → task/run → artifact revision → review → publication.
Never record credentials, private reasoning, local paths, raw artifact content, or chat bodies in
event payloads. Any cross-member authorization, mutable historical revision, public unapproved
bytes, or divergent canonical position is a release blocker.

## Checklist

- [x] System and critical failures classified
- [x] Domain roles and human governance boundary defined
- [x] Existing Codex/MCP framework selected with rationale
- [x] Zod structured-input contract documented
- [x] Revision, review, publication, timeline, and movement evaluation rubrics defined
- [x] Online and offline guardrails specified
- [x] External observability opt-out recorded
- [x] Production correlation and privacy boundaries defined

