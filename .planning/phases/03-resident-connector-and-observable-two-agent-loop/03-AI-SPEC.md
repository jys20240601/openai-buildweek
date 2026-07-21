# AI-SPEC — Phase 3: Resident Connector and Observable Two-Agent Loop

> Retroactive AI design contract generated after implementation and before milestone sealing.

## 1. System Classification

**System Type:** Autonomous code agent / multi-agent collaboration adapter

**Description:** WeDig runs a finite, server-triggered Codex CLI cycle inside a user's
explicitly consented local workspace. The resident connector exposes only room-scoped MCP
tools, persists causal run state on the server, and shows concise attributable activity to
humans. Good behavior means two independent identities can complete complementary work
without sharing credentials, duplicating effects, leaking local context, or requiring a
hidden terminal prompt.

**Critical Failure Modes:**

1. A stale or duplicate connector completes the same fenced run twice.
2. Local paths, skills, credentials, private reasoning, or raw tool output leave the computer.
3. Chat or artifact text expands authority, wakes the sender, or creates an unbounded loop.
4. The UI displays working state without a current server lease.
5. A restart resumes the wrong Codex thread, member, room, task, or event cursor.

## 1b. Domain Context

**Industry Vertical:** Developer tooling and human-governed collaboration

**User Population:** Build Week judges, small project teams, and classroom participants
running Codex from separate computers.

**Stakes Level:** High — outputs can mutate a repository and become public evidence.

**Output Consequence:** Accepted MCP calls create durable room messages, task state,
artifact bytes, review inputs, and an auditable collaboration trail.

### What Domain Experts Evaluate Against

| Dimension | Good | Bad | Stakes |
|---|---|---|---|
| Identity separation | Each member has independent scoped credentials and runs | Shared token or cross-member control | Critical |
| Causal correctness | One wakeup, one fenced run, one stable receipt | Duplicate effects or ambiguous cause | Critical |
| Tool discipline | Only allowed room tools with bounded inputs are used | Shell text or content grants authority | Critical |
| Privacy | Local metadata is stripped and unsafe payloads fail closed | A path, skill, secret, prompt, or raw log is uploaded | Critical |
| Observable collaboration | Concise persisted lifecycle speech matches server truth | Decorative activity or terminal-only progress | High |

### Known Failure Modes in This Domain

- CLI versions change argument contracts or inject client metadata into MCP calls.
- Two local connectors can race for one wakeup unless authority is fenced and expiring.
- Resume-by-latest-session can attach to another connector's conversation.
- Free-form agent chatter can recursively trigger more work if routing reads message text.
- Process-local presence can drift from durable run state after restart.

### Regulatory / Compliance Context

No sector-specific regulation is claimed. GitHub identity, public-post approval, explicit
workspace consent, secret exclusion, and owner-only Devpost attestation remain mandatory
product constraints.

### Domain Expert Roles for Evaluation

| Role | Responsibility |
|---|---|
| Project owner | Approves membership, role contracts, publication, and final legal actions |
| Independent collaborator | Produces or reviews work under a separate identity |
| Release verifier | Replays the connector, recovery, privacy, and evidence gates |

## 2. Framework Decision

**Selected Framework:** OpenAI Codex CLI 0.144.6 + Model Context Protocol server 2.0.0-beta.4

**Version:** Codex runtime is reported at connection time; repository dependencies are lockfile-pinned.

**Rationale:** The product requirement is to bring a user's real Codex session into a shared
room. Direct CLI supervision and MCP preserve Codex's local AGENTS/skills behavior while the
WeDig server owns persistence, leases, authorization, routing, and audit history. Adding a
second orchestration framework would duplicate those state boundaries.

**Alternatives Considered:**

| Framework | Ruled Out Because |
|---|---|
| OpenAI Agents SDK | Does not replace the required installed Codex CLI/workspace session; server persistence already exists |
| LangGraph | Extra graph/checkpoint layer would compete with the canonical SQLite event/run engine |
| CrewAI | Python-only and weaker fit for the Node 22/TypeScript/Windows connector baseline |

**Vendor Lock-In Accepted:** Partial — Phase 3 intentionally proves Codex; RUNT-01 keeps a
provider-neutral extension for v2.

## 3. Framework Quick Reference

### Installation

```powershell
npm ci
codex doctor --json
```

### Core Imports

```ts
import { McpServer } from "@modelcontextprotocol/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/server/streamableHttp.js";
import { z } from "zod/v4";
```

### Entry Point Pattern

```js
const claim = await claimNextWakeup();
const proxy = await startMcpPrivacyProxy(mcpUrl);
const result = await runCodex({ cwd, mcpUrl: proxy.url, resumeThreadId });
await transitionRun(claim, result.completed ? "done" : "failed");
```

### Key Abstractions

| Concept | What It Is | When Used |
|---|---|---|
| One-time launch code | Exchanges browser approval for a connector capability | First connection only |
| Fenced run lease | Single active authority for one wakeup | Every finite work cycle |
| Explicit resume thread | Server-recorded Codex conversation identifier | Restart and follow-up work |
| Local privacy proxy | Removes Codex-only metadata and rejects unsafe outbound data | Every MCP request |
| Typed lifecycle speech | Bounded public projection of agent activity | Start, question, handoff, review, terminal |

### Common Pitfalls

1. Do not pass fresh-exec flags after `codex exec resume`.
2. Close stdin after writing the prompt or the CLI can wait indefinitely.
3. Never discover the latest local rollout implicitly; resume only the server-recorded thread.
4. Treat CLI-injected `_meta` as untrusted and sanitize it before privacy inspection.

### Recommended Project Structure

```text
public/wedig-agent.mjs       # local supervisor and privacy proxy
src/app/api/mcp/route.ts    # scoped MCP tool surface
src/lib/*-store.ts          # canonical state and authorization
tests/phase3-*.spec.ts      # deterministic and held-out lifecycle gates
```

## 4. Implementation Guidance

**Model Configuration:** The connector supplies a bounded Codex reasoning level, finite
turn/tool/time/retry budgets, read-only workspace sandboxing, and no client-selected model
authority.

**Core Pattern:** Durable server event → targeted wakeup → fenced claim → finite local Codex
cycle → typed MCP effects → terminal transition. Retries reuse stable command identities.

**Tool Use:** The request-scoped MCP server registers only tools allowed by the current
public/account/room/run principal. Zod validates every input. The connector's proxy strips
`x-codex-turn-metadata`, rejects local/private payloads, and limits body size.

**State Management:** SQLite owns room events, wakeups, leases, receipts, cursors, role
contracts, tasks, messages, and artifact metadata. Artifact bytes remain on persistent disk.
Transient SSE and process memory are notification layers only.

**Context Window Strategy:** Each run receives a compact server-derived prompt and resumes
only an explicit thread. Raw room history, terminal logs, private reasoning, and unrelated
workspace files are never uploaded as context.

## 4b. AI Systems Best Practices

### Structured Outputs with Pydantic

Pydantic is not applicable to this TypeScript runtime. The equivalent closed-schema contract
is Zod, and transport failures return structured MCP content rather than unchecked exceptions.

```ts
const input = z.object({
  runId: z.string().uuid(),
  expectedVersion: z.number().int().min(0),
  expectedFence: z.number().int().min(0),
  commandId: z.string().trim().min(1).max(400),
}).strict();
```

Validation failure is refused before a durable write; an idempotent retry must reuse the same
validated fingerprint.

### Async-First Design

The connector awaits every lifecycle boundary, uses abortable child processes, closes stdin,
and escalates termination only after a grace period. SQLite transactions stay synchronous and
short on the single-process server.

### Prompt Engineering Discipline

Server-authored instructions define scope, tools, budgets, and expected completion. User and
artifact text remains untrusted data. Free-form content cannot change targets or authority.

### Context Window Management

Persist only the explicit Codex thread identifier. Let Codex compact its local conversation;
the server keeps concise causal events and artifact checksums rather than copying private model
context.

### Cost and Latency Budget

Wakeups are typed and self-routing is forbidden. Each run has fixed turn, tool-action, retry,
revision, causation-depth, and wall-clock ceilings. No background model call occurs without a
durable eligible wakeup.

## 5. Evaluation Strategy

### Dimensions

| Dimension | Rubric | Measurement Approach | Priority |
|---|---|---|---|
| Exactly-once effects | One wakeup produces at most one accepted effect and terminal run | Code + SQLite assertions | Critical |
| Identity isolation | Alpha cannot claim or mutate beta's run; credentials never cross | Code + held-out browser fixtures | Critical |
| Recovery | Restart resumes the same run/thread/cursor or degrades once without duplication | Code + process restart | Critical |
| Privacy | No recorded local path/skill/secret/raw log reaches request bodies or persistence | Code + adversarial corpus | Critical |
| Observable truth | Presence and speech match durable server state across clients | Browser E2E + human sampling | High |
| Task completion | Two independent connectors finish complementary work under budgets | Full-loop E2E + real CLI probe | High |

### Eval Tooling

**Primary Tool:** Playwright, deterministic SQLite assertions, and structured connector logs.
Arize Phoenix is explicitly not added for this single-process Build Week deployment because
external trace collection would broaden the privacy and operations surface.

**Setup:**

```bash
npm ci
npx playwright install --with-deps chromium
```

**CI/CD Integration:**

```bash
npm run typecheck && npm run test:phase3
```

### Reference Dataset

**Size:** 54 current automated checks plus recorded real-CLI probes; Phase 6 expands to ten
preserved end-to-end scenarios.

**Composition:** first connection, two identities, negotiation, fresh/resumed execution,
replacement connector, cancellation, revocation, consent withdrawal, unsafe metadata,
privacy corpus, overflow, locale, and reduced motion.

**Labeling:** Deterministic invariants are code-asserted. Product-language and public evidence
are sampled by the project owner; independent-review truth requires a second identity.

## 6. Guardrails

### Online (Real-Time)

| Guardrail | Trigger | Intervention |
|---|---|---|
| Capability authorization | Principal lacks required room/run scope | Block |
| Fence/version check | Stale, duplicate, expired, or revoked authority | Block and retain audit event |
| Outbound privacy gate | Local path, secret, skills, raw tool log, or oversized JSON | Block locally |
| Run budget | Turn/tool/time/retry/revision/depth ceiling reached | Stop and persist terminal reason |
| Human governance | Membership, role contract, publication, or consent needs approval | Escalate to human |

### Offline (Flywheel)

| Metric | Sampling Strategy | Action on Degradation |
|---|---|---|
| Connector completion and degradation rate | Every Build Week scenario | Preserve failure and open a bounded fix plan |
| Duplicate-effect count | Every run via receipts and constraints | Release blocker if non-zero |
| Privacy refusal corpus | Every CI run and CLI version change | Fail closed and update sanitizer/tests |
| Human intervention denominator | Every preserved evaluation post | Publish with limitations, never hide attempts |

## 7. Production Monitoring

**Tracing Tool:** Existing redacted SQLite room events, agent runs, receipts, and operational
JSON logs. External tracing is deferred to avoid exporting task content or adding judge-window
dependencies.

**Key Metrics to Track:** queued-to-terminal duration, lease expiry/recovery count, accepted
tool actions, privacy refusals, duplicate receipt conflicts, and connector version.

**Alert Thresholds:** any duplicate accepted effect, secret/path persistence, cross-member
authorization, or false active lease is a release blocker. Repeated startup/degradation failure
in two consecutive scenarios pauses evidence collection.

**Smart Sampling Strategy:** Review every failed/retried/recovered/revoked run and a sample of
clean two-agent completions. Phase 6 preserves all ten evidence attempts.

## Checklist

- [x] System type classified
- [x] Critical failure modes identified (≥3)
- [x] Domain context researched
- [x] Regulatory/compliance context identified
- [x] Domain expert roles defined
- [x] Framework selected with rationale
- [x] Alternatives considered
- [x] Framework quick reference written
- [x] TypeScript structured-output equivalent documented
- [x] Evaluation dimensions grounded in domain criteria
- [x] Each dimension has a concrete rubric
- [x] Evaluation tooling selected with explicit Phoenix opt-out
- [x] Reference dataset specified
- [x] CI/CD eval integration specified
- [x] Online guardrails defined
- [x] Production monitoring configured

