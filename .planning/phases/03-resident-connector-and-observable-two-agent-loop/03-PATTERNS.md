# Phase 3: Resident Connector and Observable Two-Agent Loop - Pattern Map

**Mapped:** 2026-07-21
**Requirements:** AGNT-01..AGNT-09, WORK-01
**Analogs found:** 6 strong / 8 areas (2 areas are genuinely new)

Conventions judged against `AGENTS.md` (repo root): kebab-case modules, named exports, `auth`-first store functions, uppercase sentinel errors (`INVALID_INPUT`, `FORBIDDEN`, `FENCE_MISMATCH`), `BEGIN IMMEDIATE` transactions, `{ error: string }` JSON at REST, MCP failures as `isError` results, no `any`, `@/*` imports, sparse constraint-only comments.

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `public/wedig-agent.mjs` (rewrite) | connector runtime | event-driven + process supervision | itself (existing baseline) | self / extend |
| `src/lib/agent-identity-store.ts` (new) | store | CRUD + projection | `src/lib/agent-run-store.ts` (`projectedRunView`), `src/lib/collab-store.ts` (`memberView`) | role-match |
| `src/lib/agent-speech.ts` or extension of `collab-store.createMessage` | store/validator | request-response | `createMessage` in `src/lib/collab-store.ts` + `validAiChat` in `src/app/api/mcp/route.ts` | exact |
| host run-control UI/route work | component + route | request-response | `commandAgentRun` + `allowedActions` in `src/lib/agent-run-store.ts`; run panel in `src/components/live-room.tsx` | exact (already exists) |
| `src/components/live-room.tsx`, `src/components/office.tsx` (extend) | component | polling + projection | themselves (Plan 02-11 contract) | self / extend |
| `src/lib/work-contract-store.ts` (new, WORK-01) | store | event-driven state machine | `transitionTask` / `createMentionAssignments` in `src/lib/collab-store.ts` | partial only — see below |
| `src/lib/workspace-consent-store.ts` (new, AGNT-09) | store | CRUD + capability | `credential-store.ts` + `roomCredentials`/`revokeRoomCredential` in `collab-store.ts` | partial only — see below |
| `src/app/api/mcp/route.ts` (extend) | adapter | request-response | itself | self / extend |
| `src/app/api/rooms/[code]/**/route.ts` (new endpoints) | route | request-response | `src/app/api/rooms/_shared.ts` consumers | exact |

---

## Pattern Assignments

### 1. Connector lifecycle and Codex process supervision (AGNT-01, AGNT-02, AGNT-04)

**Closest file:** `public/wedig-agent.mjs` (124 lines) — this IS the analog. **Extend, do not replace the shape.**

Patterns it already establishes and Phase 3 must preserve:

- **Strict env validation before any network call** (lines 3-13): regex-pins `WEDIG_AGENT_LAUNCH` (`^ocl_[A-Za-z0-9_-]{43}$`), `WEDIG_ROOM_CODE` (`^[A-Z0-9]{6}$`), and the origin (protocol, no userinfo, no path) *because the values are spliced into a single-quoted PowerShell argument*. Any new env var AGNT-09 adds (workspace path, consent token) must be validated at the same point with the same rigor — a local path is spliced into the same command line.
- **One-time launch-code exchange, then short-lived token rotation** (`exchange` / `refresh` / `revoke`, lines 30-50): every mutating call carries `commandId: crypto.randomUUID()`; refresh passes `replaceCredentialId`; `revoke()` runs in a `finally` so the credential dies with the window. AGNT-04 restart-resume must reuse `refresh`'s `replaceCredentialId` idea rather than inventing a new session concept.
- **Uniform fetch wrapper with sentinel errors** (`json`, lines 23-28): `401 -> "WeDig connection expired"`, other non-OK -> `WeDig server ${status}`. The main loop breaks on `"expired"` (line 117). Prerequisite checks for AGNT-01 belong in this same throw-a-plain-Error style.
- **Change detection via a content signature, not a cursor** (`signature`, lines 60-67, and the loop at 94-120). **This is the main thing Phase 3 replaces.** Phase 2 already ships `list_room_events` with a monotonic cursor and `claim_agent_run` with wakeups; AGNT-02 ("exactly one eligible work cycle from a room event") means the connector should poll wakeups/events and claim, not diff a JSON signature. Keep the comment discipline at line 106 — that comment documents exactly the race the new cursor design must also answer.
- **Bounded child-process supervision** (`runCodex`, lines 73-85): `spawn("powershell", ["-NoLogo","-NoProfile","-Command", ...])`, prompt passed as base64 through stdin to survive UTF-8, `windowsHide:true`, `stdio:["ignore","pipe","inherit"]`, a `setTimeout(() => child.kill(), 10*60_000)` cleared on close, and a resolve-never-reject promise returning `{exitCode, actions}`. Both `close` and `error` are handled. Copy this shape verbatim for the AGNT-09 workspace-scoped spawn.
- **Secret containment in the spawn** (line 77-78): token passed only via `env.WEDIG_ROOM_TOKEN`, referenced by `mcp_servers.wedig_room.bearer_token_env_var`, and then excluded from the model's shell view by `shell_environment_policy.exclude=['WEDIG_ROOM_TOKEN']`. AGNT-09's "secrets never leave the computer" requirement extends this exact mechanism.
- **`--sandbox read-only` and `--skip-git-repo-check`** (line 77). AGNT-09 changes this: a selected local workspace means a `cwd` and a widened sandbox. That is the single highest-risk edit in the phase; the read-only default is the current safety property.
- **Self-limiting termination** (lines 104, 110): two consecutive zero-action cycles auto-stop. Phase 2's budget system (`RUN_BUDGET_DEFAULTS`, `checkRunBudgets` in `src/lib/agent-router.ts`) now owns this server-side; the connector heuristic should defer to server `BUDGET_EXHAUSTED` rather than duplicate it.

**Also extend:** the `.cmd` generator in `src/components/live-room.tsx` `downloadConnector()` (~line 618). It already does AGNT-01's prerequisite checks in batch (`where node`, `where codex`, `where curl.exe`, `codex login status`, with per-failure `:no_node` / `:no_codex` / `:no_curl` / `:no_login` labels and a self-deleting `(goto) 2>nul & del "%~f0"`). AGNT-01's version/network/approval checks belong here or in the `.mjs` preflight, following the same labelled-goto style.

### 2. Server-side agent identity, capability, and health projection (AGNT-07, AGNT-08)

**Closest file:** `src/lib/agent-run-store.ts` — specifically `privateRunView` / `projectedRunView` / `leaseHealth` / `allowedActions` (lines 54-101).

The established contract to copy:

- `leaseHealth(row, now)` derives `"unclaimed" | "expired" | "inactive" | "active"` from state plus `lease_expires_at <= now`. **This is the model for AGNT-07's "stale / disconnected" facts** — derive from timestamps at read time, never store a health column.
- Two views per row: an internal `privateRunView` and a caller-scoped `projectedRunView(row, auth, now, connection)` that adds `member: {id, displayName}` only when `auth.role === "host"` (line 100). AGNT-08's "without exposing secrets" projection must use the same host/member split.
- `allowedActions(auth, row)` (lines 71-82) computes permitted verbs server-side from credential class, role, and state. Do the same for agent capability labels — do not let the client infer what an agent can do.
- Read paths open `BEGIN IMMEDIATE`, run `expireDueRuns` to settle overdue leases, project, `COMMIT`, then `notifyCommittedRoomEvents` outside the transaction (`listAgentRuns`, lines 372-380). Any new `listAgentIdentities` must follow this exact order.

**Secondary analog:** `memberView` in `src/lib/collab-store.ts` (line ~158) shows the snake_case-to-camelCase translation and the `AGENT_STATES` allowlist fallback (`AGENT_STATES.includes(...) ? ... : "idle"`) — copy that defensive default for any new enum column.

**Verification note for AGNT-08:** `agentLabel` today is free text supplied by the client (`heartbeat` accepts any string up to 100 chars, `collab-store.ts` line 540; the browser defaults it to `"Codex"` in `live-room.tsx`). "Verified runtime/model label" therefore requires a **new** server-side attestation path — the connector must report runtime facts under its room-agent credential and the server must mark client-asserted labels as unverified. There is no existing verification analog.

### 3. Persisted agent chat / speech messages (AGNT-05)

**Closest file:** `createMessage` in `src/lib/collab-store.ts` (lines 774-790). Match quality: exact.

Copy the whole shape:

- `authorizeAction(auth, "message.create")` first, then `normalizedText(body, 4000)` and `normalizedText(commandId, 400)`, then `commandFingerprint({body: normalized})` and `receiptKey(auth, "message.create", normalizedCommand)`.
- `BEGIN IMMEDIATE`; look up `findCommandReceipt`; on hit, re-read the row and return `{...messageView(row), replayed:true, receipt}`; on corruption throw `COMMAND_RECEIPT_CORRUPT`.
- Insert, then `roomEvent({type:"message.created", targetType:"message", ..., payload:{bodyLength:[...normalized].length}})` — **note the payload carries only length, not content**. That redaction habit is exactly what AGNT-05's "private diagnostics remain redacted" needs.
- `storeCommandReceipt(..., {start:event.sequence, end:event.sequence})`, `commitRoomEvents(event)`, return `{...message, replayed:false, receipt}`.
- `catch(error){ try{db().exec("ROLLBACK");}catch{} throw error; }`

**Register-validation analog:** `validAiChat` in `src/app/api/mcp/route.ts` (lines 23-31) plus `aiChatRewrite()` (line 22). It enforces `^\[AI·<label>\] <speech>$`, requires Hangul, caps 220 code points, forbids newlines, allows 1-2 sentences, and rejects honorific endings via a single regex. On failure it returns a structured `AI_CHAT_REWRITE_REQUIRED` error carrying `rewriteInstruction` so the model can self-correct — **copy that self-correcting-error idiom** for the AGNT-05 lifecycle message kinds (start, role, question, handoff, review, blocker, terminal). Extending `validAiChat` with an optional `kind` field is a better fit than adding a parallel validator.

**Gap:** messages today have no `kind` and no link to a run. AGNT-05's lifecycle taxonomy needs a new nullable column plus a `runId` foreign key; follow the additive-migration style used elsewhere in `collab-store.ts`.

### 4. Host control commands over a running agent (AGNT-06)

**Closest file:** `src/lib/agent-run-store.ts` `commandAgentRun` (lines 287-370). Match quality: exact — **this is already built; AGNT-06 is mostly wiring, not new domain logic.**

Already reusable as-is:

- Actions `renew | transition | complete | release | cancel | retry`, with `cancel`/`retry` gated by `assertHost` (browser credential class + host role + live credential) and connector actions gated by run-credential ownership (`text(row.active_credential_id) !== auth.credentialId -> FORBIDDEN`).
- **"No false running presence"** is already solved: `cancel` sets `state='cancelled'`, bumps `fence_generation`, nulls `active_credential_id`, and calls `revokeCredential(activeId, ...)` in the same transaction (lines 344-347). A cancelled run's connector cannot renew because its credential is dead — see the `authenticateAgentRunRequest` comment at line 278. Then `expireRow` / `expireDueRuns` sweep stale leases at read time.
- `retry` (lines 312-327) charges the retry to the *source* run before spawning a fresh `queued` run + wakeup, so a replayed `expectedVersion`/`expectedFence` pair cannot fan out. Reuse, do not reimplement.
- REST/MCP surface already exists: `cancel_agent_run` / `retry_agent_run` MCP tools (`src/app/api/mcp/route.ts` lines 62-70) and the `PATCH /api/rooms/[code]/runs/[id]` call in `live-room.tsx` (~line 480).
- Error translation: `runCommandFailure` in `route.ts` line 17 maps `FENCE_MISMATCH -> STALE_FENCE`, `WAKEUP_UNAVAILABLE -> CLAIM_CONFLICT`, etc. Add any new sentinel to that one map.

**Genuinely missing for AGNT-06:** "revoke" as a host verb distinct from cancel (revoke the member's room-agent credential so the connector cannot claim *again*). The mechanism exists — `revokeRoomCredential` in `collab-store.ts` (line ~518, browser-credential-only, receipted, audited) — but it is self-service, scoped to the caller's own member. Extending it to a host-over-member action is a small, well-precedented change.

### 5. Participant-visible agent state in the office UI (AGNT-07, AGNT-08)

**Closest files:** `src/components/live-room.tsx` and `src/components/office.tsx`. **This contract was just set in Plan 02-11 — Phase 3 must not weaken it.**

The contract, verbatim from the code:

- `live-room.tsx` line 219-225, with its two-line comment:
  - *"Only a server-reported active run holding a valid lease may render working state; tasks and transient presence never imply it."*
  - *"Presence may supply the non-working states only; a presence-claimed `working` degrades to idle rather than to working."*
  - Implementation: `state: member.online !== false && activeRunMembers.current.has(member.id) ? "working" : member.agentState && member.agentState !== "idle" && member.agentState !== "working" ? member.agentState : "idle"`.
- `activeRunMembers` is populated only in `loadRuns()` (line ~332): `new Set(next.filter(run => WORKING_RUN_STATES.has(run.state) && runLeaseHealth(run) === "active").map(run => run.memberId))`, with the comment *"Only a server-reported active run holding a live lease may drive working state anywhere in the room."*
- `runLeaseHealth = (run) => run.lease?.health ?? run.leaseHealth ?? "inactive"` (line 114) — defaults to inactive, never to active.
- `office.tsx` line 18-19 restates it: *"LiveRoom marks a member working only from an active server run with a valid lease, so this count never outruns server facts."*
- `office.tsx` line 41-42 guards the other half: `console.assert(emptyRoom({}).members.length === 0, "empty office must not create placeholder moles")` with the ponytail note that only approved real connections reach Phaser.

**Rule for Phase 3:** AGNT-07's additional states (`stale`, `disconnected`, `failed`, `completed`) must be derived the same way — extend `AgentRun.state` / `leaseHealth` consumption and the `RUN_STATE_KEY` i18n map (line ~106, `src/lib/i18n.ts`), **not** the presence/`agentState` path. Presence remains a decoration channel that can only ever downgrade. Fetch pattern to copy: `loadRuns` uses `AbortSignal.any([controller.signal, AbortSignal.timeout(5_000)])`, a single in-flight controller ref, and a `finally` that clears the ref.

### 6. Two-agent negotiation producing a host-ratified contract (WORK-01)

**Genuinely new.** A grep for `proposal|ratif|negotiat` across `src/`, `public/`, and `scripts/` returns nothing. There is no proposal object, no ratification gate, no bounded-negotiation state machine.

Do not force an analogy — but three existing pieces should be composed rather than reinvented:

1. **Bounded rounds** already have a home: `src/lib/agent-router.ts` `RUN_BUDGET_DEFAULTS` (`maxTurns:12`, `maxWallMs:900_000`, `maxCausationDepth:8`) and `checkRunBudgets` / `BUDGET_TERMINAL_REASONS`. "Bounded negotiation" should be a causation-depth/turn budget, not a new timer.
2. **Host ratification** has a precedent in shape only: `reviewJoinRequest` and `reviewArtifact` in `collab-store.ts` — host-only `authorizeAction`, an `approved`/`rejected` decision column, an `auditEvent` with `before`/`after`, and a `roomEvent`. Model contract ratification on `artifact.review` rather than on task transitions.
3. **The contract's output** is tasks, and that path exists: `createMentionAssignments` (`collab-store.ts` line 792) already creates *multiple* owned tasks in one receipted transaction with `authorizeAction(auth,"task.create")` + `authorizeAction(auth,"message.create")` and a 50-assignment cap. A ratified contract materializing into N tasks should reuse this function or copy its transaction shape exactly.

New surface needed: a `negotiation`/`role_proposal` table with a state machine (`proposed -> countered -> converged -> ratified | abandoned`), a new `COLLAB_ACTIONS` entry in `src/lib/collab-policy.ts` (that array plus `hostActions` is the single place authorization is declared), matching MCP tools, and room event types.

### 7. Per-room workspace consent and local-workspace containment (AGNT-09)

**Genuinely new on the consent side.** No `consent` or `workspace` identifier exists anywhere in the codebase.

The closest *capability* analog is the credential system, and it is a strong structural fit:

- `src/lib/credential-store.ts` + `issueCredential(...)` calls in `agent-run-store.ts` (line 229): a credential is `{credentialClass, audience, roomId, memberId, purpose, scopes, expiresAt, secretPrefix}`. Room-scoped workspace consent is naturally *a scope on a credential*, not a separate concept — `scopes:["workspace.execute"]` with `audience: "room:<id>"` and an explicit `expiresAt`.
- `roomCredentials(auth, request)` / `revokeRoomCredential(auth, credentialId, all, commandId)` in `collab-store.ts` (lines ~505-535) is the consent-management UI pattern: browser-credential-only, receipted, audited with `capability:"credential.revoke"`, and surfaced through `list_room_credentials` / `revoke_room_credential` MCP tools (`route.ts` lines 72-78). Consent grant/withdraw should appear in the same list and use the same revoke path — one place for the user to see and kill everything.
- `AGENTS.md` constraint to honor: *"Browser session cookies, account agent tokens, room membership tokens, room agent tokens, and one-time launch codes are distinct capabilities; do not interchange them."* Workspace consent is a sixth distinct capability.

**The containment half has no analog at all.** Today the connector runs `--sandbox read-only` with no `cwd` (`wedig-agent.mjs` line 77). Allowing a user-selected workspace means: the local path must never be sent to the server (the strongest existing precedent for content-free telemetry is `payload:{bodyLength:...}` in `createMessage`); the path must be validated at the same point as the other env vars (line 8-13) since it lands in a PowerShell string; and only `submit_room_artifact` / `send_room_message` may carry data outward. Plan this as new work with an explicit threat note, not as an extension of anything.

---

## Shared Patterns

### Fenced idempotent mutation (apply to every new store function)
**Source:** `src/lib/agent-run-store.ts` lines 287-370, `src/lib/collab-store.ts` lines 774-790.

Order is load-bearing and is documented at `agent-run-store.ts` line 306 (*"Claim and rekey authorize before resolving a receipt; a replay must never hand run state to a retired capability"*):

1. Normalize/validate inputs -> `INVALID_INPUT` (`command()`, `identifier()`, `integer()` helpers, lines 37-40).
2. `commandFingerprint({...})` + `key(auth, capability, commandId)`.
3. `connection.exec("BEGIN IMMEDIATE")`.
4. **Authorize first** (`assertMember` / `assertHost` / `assertRoomAgent`).
5. Then `findCommandReceipt`; on hit `COMMIT` and return `{...stored, replayed:true, receipt}`.
6. Check `fence_generation` -> `FENCE_MISMATCH`, then `version` -> `STALE_VERSION`.
7. Conditional `UPDATE ... WHERE id=? AND state=? AND version=? AND fence_generation=?`; assert `changes === 1` or throw `FENCE_MISMATCH`.
8. `appendRoomEvent(...)`, `storeCommandReceipt(...)`, `COMMIT`, then `notifyCommittedRoomEvents(event)` **after** commit.
9. `catch(error){ try{connection.exec("ROLLBACK");}catch{} throw error; }`

Signature convention: `fn(auth, input, connection: DatabaseSync = database())`.

### Authorization declaration
**Source:** `src/lib/collab-policy.ts` (whole file, 35 lines).
Every new capability goes in the `COLLAB_ACTIONS` `as const` array and, if restricted, in `hostActions` or the credential-class clauses of `authorizeAction`. Do not scatter role checks into route handlers.

### MCP tool registration
**Source:** `src/app/api/mcp/route.ts` lines 38-114.
Nest tools under credential-class guards (`if(auth.credentialClass==="room-agent")`, `if(auth.credentialClass==="browser"&&auth.role==="host")`, `if(runAuth)`), declare `annotations: READ` or `{...WRITE, idempotentHint:true}`, take `commandId: z.string().trim().min(1).max(400)` on every mutation, and wrap the body in `try{return result(...)}catch(error){return runCommandFailure(error,"...")}`. Never throw across the MCP boundary.

### REST route error translation
**Source:** `src/app/api/rooms/_shared.ts` (`body`, `text`, `authorize`, `fail`, `caught`) plus the denial audit at line 40.
New room routes import only what they need and return `Response.json` directly.

### Audit + room event pairing
**Source:** `auditEvent(auth, {...})` then `roomEvent({..., auditEventId: audit.id, ...})` in `collab-store.ts` (e.g. lines 373, 528).
Every governance-relevant decision writes both, inside the same transaction, with `before`/`after` and a deterministic `requestId`.

## No Analog Found

| Concern | Requirement | Reason |
|---|---|---|
| Role proposal / counter / convergence state machine | WORK-01 | No proposal or negotiation concept exists anywhere in `src/`. |
| Host ratification of a multi-party contract | WORK-01 | Only single-object review (`membership.review`, `artifact.review`) exists. |
| Per-room workspace consent grant/withdraw | AGNT-09 | No `consent` or `workspace` identifier in the codebase; credential scoping is the nearest structural fit. |
| Local workspace containment / non-read-only sandbox | AGNT-09 | Connector is hard-coded `--sandbox read-only` with no `cwd`. |
| Verified runtime/model attestation | AGNT-08 | `agentLabel` is unvalidated free text supplied by the client. |
| Connector prerequisite reporting to the server | AGNT-01 | `.cmd` checks are local-only and produce no server-visible readiness fact. |

## Metadata

**Search scope:** `src/lib/`, `src/app/api/`, `src/components/`, `public/`, `scripts/`
**Key files read:** `AGENTS.md`, `.planning/REQUIREMENTS.md`, `.planning/ROADMAP.md`, `public/wedig-agent.mjs`, `src/lib/agent-run-store.ts`, `src/app/api/mcp/route.ts`, `src/components/office.tsx`, `src/lib/collab-policy.ts`, plus targeted ranges of `src/lib/collab-store.ts`, `src/lib/agent-router.ts`, and `src/components/live-room.tsx`
**Date:** 2026-07-21
