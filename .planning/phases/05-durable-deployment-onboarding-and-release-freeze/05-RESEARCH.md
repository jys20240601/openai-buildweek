# Phase 5: Durable Deployment, Onboarding, and Release Freeze - Research

**Researched:** 2026-07-21
**Domain:** Windows-hosted Next.js/SQLite/Cloudflare operations, recovery, onboarding UAT, bounded load, and release evidence
**Confidence:** HIGH for repository/runtime inventory; MEDIUM for external platform behavior

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

#### Production continuity and recovery
- Keep `wedig.dev` continuously reachable while candidates are built and tested on isolated ports and data paths.
- Treat the expected WeDig process identity, health payload, schema, build ID, database, artifact directory, and named `wedig-prod` tunnel as one readiness contract.
- Use checked-in Windows-native startup/recovery automation with an explicit install/status/remove lifecycle; never accept an unrelated port 3108 listener as healthy.
- Retain the Phase 4 build/database/artifact rollback until Phase 5 release freeze passes.

#### Backup, restore, and observability
- Back up SQLite and artifact bytes as one coordinated snapshot with an allowlisted manifest and SHA-256 verification.
- Prove restore only into an isolated target first; do not overwrite live production data during the drill.
- Add correlation IDs and structured, redacted operational records sufficient to follow request → event → run → task → artifact → review → outcome without prompts, credentials, private reasoning, or local paths.
- Health and readiness must distinguish application, database, artifact storage, connector compatibility, tunnel/public origin, and version identity.

#### Fresh-user onboarding and filming
- Use the already prepared second computer and separate GitHub account for the external run; identities and credentials must remain independent.
- Success means invite/request, host approval, connector download/preflight, visible Codex speech, task/artifact production, independent review, and host publication without terminal debugging.
- Capture raw real-use footage during this external run. Video editing and advertising narrative remain a separate session and happen after the Phase 5 freeze.
- Record elapsed time, blocked steps, retries, human interventions, machine/account identity separation, and exact released version for later Phase 6 evidence.

#### Load and release freeze
- Test and publish honest small-room classroom limits rather than claiming internet-scale concurrency.
- Freeze a single release manifest that exposes only safe app, connector, Node, Codex compatibility, model-policy, schema, and rubric versions.
- Run the complete release gate, isolated restart/restore/load checks, public health, and representative artifact checksum before declaring the freeze.
- Keep Devpost legal attestation and final submission owner-only; do not mutate concurrent submission-draft files owned by the scoring session.

### the agent's Discretion
- Exact script names, Windows scheduler mechanism, correlation header name, structured-log shape, load fixture size, and judge-facing version placement may follow existing repository patterns as long as the success criteria remain fail-closed and reproducible.

### Additional Specifics
- The user wants the prepared multi-computer, separate-GitHub-account setup used in this phase.
- Phase 5 is the preferred moment for both real-use testing and raw screen recording.
- Project-folder cleanup happens after the release freeze and before upload packaging, with README and judge paths kept prominent.
- Finish quickly, keep progressing without repeated confirmation, and recalculate the complete Phase 5–6 ETA from one hour of observed throughput.

### Deferred Ideas (OUT OF SCOPE)
- Comparative manual copy/paste versus WeDig benchmarks, seeded-defect catch rate, repeated interruption/recovery metrics, ten preserved scenarios, and new-judge reproduction scoring are Phase 6.
- Advertising-video concept, narration, and final editing are handled in the user's separate video session after the Phase 5 freeze.
- Multi-node/shared database or object-storage migration remains v2 scope.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| OPS-01 | An operator can verify application, database, artifact storage, connector compatibility, and public-tunnel readiness through explicit health checks. | A strict readiness contract can reuse `/api/health`, `classroom-status.ps1`, the exact listener check, `cloudflared` metrics, connector ranges, SQLite integrity, and a representative published checksum. |
| OPS-02 | The service automatically restarts after a Windows host or process restart and restores `https://wedig.dev` without accepting an unrelated listener as healthy. | The current task is proven insufficient; use an idempotent one-shot ensure action under a startup/logon/repeating Scheduled Task with install/status/remove, then prove child-process and pre-login host recovery externally. |
| OPS-03 | An operator can create a coordinated database-and-artifact backup, restore it on a clean target, and verify checksums and representative downloads. | Node 22.16+ exposes the SQLite Online Backup API; combine it with a brief `BEGIN IMMEDIATE` writer fence, a DB-derived immutable artifact allowlist, a detached manifest checksum, and an isolated-port restore drill. |
| OPS-04 | An operator can correlate a request, event, run, task, artifact, review, and outcome in structured logs without recording credentials or private reasoning. | Export an allowlisted alias trace from existing `audit_events.request_id`, room-event correlation/cause fields, command receipts, runs, tasks, artifacts, reviews, and publication decisions; do not add raw request/body logging. |
| OPS-05 | A fresh GitHub account on another computer can join by invite, receive approval, connect Codex, produce visible speech, and reach a reviewed artifact without terminal debugging. | The external UAT must distinguish a clean browser with a separate account from a truly never-seen GitHub identity, preserve machine/account separation evidence, and complete the entire governed path while recording footage and interventions. |
| OPS-06 | A small classroom room remains responsive under the documented member, message, presence, task, and artifact load limits. | Use the locked isolated profile: 12 members, 12 SSE clients, 2 protocol connectors, 120 messages, 200 snapshots, 48 tasks, and 12 × 64 KiB artifacts; publish latency distributions and every failure denominator. |
| OPS-07 | The public demo records and displays the deployed app, connector, Node, Codex, model-policy, schema, and rubric versions used for evidence. | Freeze one strict manifest, bind evidence to its release ID server-side, expose a sanitized manifest/readiness response, and render the approved Results release panel without allowing stale/partial values to become Ready. |
</phase_requirements>

## Summary

Phase 5 should harden the topology that is already running, not migrate it. The verified production path is one Windows `next start` process on port 3108, one WAL-mode SQLite database, local immutable artifact blobs, and one locally managed `wedig-prod` Cloudflare tunnel. Local and public health currently agree on service `wedig`, schema 13, and build `9KFdZOFDqOYuP914aVa5L`; the tunnel currently reports four HA connections. [VERIFIED: live process, HTTP, SQLite, and cloudflared metrics probes on 2026-07-21]

The largest readiness gaps are operational rather than product-flow gaps. The registered `WeDig Production` task is interactive-user, logon-only, has `RestartCount=0`, and its action exits after spawning children, so it does not prove crash or pre-login recovery. The live database is in WAL mode with a non-empty WAL, so copying only the main SQLite file is invalid. The Phase 4 rollback is internally consistent—schema 12, 115 DB artifact rows, 115 files, and 115/115 byte/hash matches—but it has no coordinated manifest. Production runs Node 24.18.0 while CI targets an unpinned Node 22 line, and the working `node_modules` is not clean-install reproducible. [VERIFIED: Task Scheduler, process, filesystem, `npm ls`, and read-only database probes]

The fastest reliable implementation is six small, fail-closed seams: strict readiness, recoverable Scheduled Task lifecycle, coordinated backup/isolated restore, alias-only trace export, bounded isolated load, and a frozen release manifest plus Results panel. Existing durable relations already contain most of the OPS-04 chain; adding raw logging would increase leakage risk without improving causal proof. External UAT and filming should occur after the candidate manifest exists but before it is marked frozen, so the produced artifact is bound to the exact candidate release that the final gate promotes. [VERIFIED: repository event/run/artifact/review model; Phase 5 CONTEXT]

**Primary recommendation:** Build and test a candidate on isolated paths, run recovery/backup/trace/load gates, deploy it without dropping `wedig.dev`, perform the real second-PC/never-seen-account UAT and raw recording, then atomically promote that same release ID to a frozen manifest only after every automated and manual gate passes.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|--------------|----------------|-----------|
| Windows process/host recovery | OS operations | Next.js health endpoint | Task Scheduler owns launch/retry; application health proves the exact listener is useful. [VERIFIED: current startup script and task inventory] |
| Tunnel readiness | OS/external edge | API/backend | `cloudflared` process/metrics prove local connectivity; public health proves end-to-end routing to the same build. [VERIFIED: Cloudflare monitoring docs; live metrics] |
| Coordinated backup and restore | Database/storage | Operations scripts | SQLite and blob files are canonical; scripts must create and validate a closed snapshot without changing production. [VERIFIED: `src/lib/db.ts`, `collab-store.ts`] |
| Correlation evidence | Database/domain | Operations scripts | Durable audit/event/receipt/run/artifact records already own causal identity; the exporter only aliases and joins them. [VERIFIED: schema inventory] |
| Fresh-user onboarding | Browser/client | API + resident connector | GitHub identity, approval, download, preflight, speech, work, review, and publication cross browser, API, and local Codex boundaries. [VERIFIED: current architecture and Phase 4 backstop] |
| Classroom load validation | Validation/evidence | API/database/realtime | Load runs against isolated data and measures real HTTP/SSE/SQLite behavior without becoming product code. [VERIFIED: test isolation pattern] |
| Frozen version identity | API/backend | Storage + Results UI | The server owns freeze/readiness truth; the browser renders one exact allowlisted response and cannot promote state. [VERIFIED: UI-SPEC] |

## Current Production and Runtime Inventory

### Checked-in and live topology

| Item | Observed state | Consequence |
|------|----------------|-------------|
| WeDig listener | Expected repository `next start --hostname 0.0.0.0 --port 3108` is the only port-3108 listener. | Preserve the exact command-line/process-identity guard. [VERIFIED: CIM + TCP probe] |
| Local/public health | Both return `{service:"wedig", schemaVersion:13, buildId:"9KFdZOFDqOYuP914aVa5L"}`. | This is the Phase 4 baseline and rollback comparison. [VERIFIED: HTTP probes] |
| Cloudflare Tunnel | `cloudflared` 2026.7.2 runs `wedig-prod`; metrics are on 127.0.0.1:20242 and report 4 HA connections. | Pin an explicit loopback metrics port in managed startup and require `ha_connections >= 1`. [VERIFIED: process and metrics probes] |
| Windows scheduled task | `WeDig Production`, interactive `J`, Limited, one Logon trigger, Ready, `RestartCount=0`, no next run. | It cannot satisfy crash/pre-login recovery. [VERIFIED: ScheduledTasks CIM] |
| Windows service | No WeDig/OpenCollab/cloudflared service registered. | Service state is not a fallback today. [VERIFIED: Win32_Service inventory] |
| SQLite | WAL mode, schema 13, `PRAGMA integrity_check=ok`; main DB, `-wal`, and `-shm` are active. | Never copy the main DB alone. [VERIFIED: read-only SQLite/filesystem probe] |
| Live artifacts | 115 artifact rows and 115 files; 115/115 size and SHA-256 matches. | The DB row set is a usable closed artifact allowlist. [VERIFIED: read-only verifier] |
| Phase 4 rollback | Schema 12 DB plus 115 files; integrity passes and all hashes match; no manifest/checksum file. | Retain it, but do not call it an OPS-03 backup. [VERIFIED: backup audit] |
| Production Node | v24.18.0, npm 11.16.0. | Record the actual runtime and keep Node 22 compatibility separately. [VERIFIED: local CLI] |
| CI Node | `.github/workflows/ci.yml` requests major `22`, not an exact patch. | Set a minimum compatible patch of 22.16.0 for `node:sqlite.backup`, and record the resolved CI/runtime version in release evidence. [VERIFIED: CI config; Node docs] |
| Codex | `codex-cli 0.144.6`; server supports `>=0.144.0 <1.0.0`. | Release manifest can truthfully record tested and compatible versions. [VERIFIED: local CLI; connector-session store] |
| Connector | Connector reports 1.0.0; server accepts `>=1.0.0 <2.0.0`. | Centralize the duplicated version before freeze. [VERIFIED: connector and server source] |
| PowerShell | Windows PowerShell 5.1.26100.8875 available; `pwsh` absent. | All checked-in operational automation must remain PowerShell 5.1 compatible. [VERIFIED: local CLI] |
| Playwright | 1.61.1 locked; Chromium suite and isolated DB/artifact paths exist. | Reuse Playwright for UI/state and controlled multi-context tests. [VERIFIED: lockfile/config] |
| External UAT | A second computer and separate GitHub account are user-prepared, but never-seen-account status and machine identity are not programmatically proven. | Make these explicit manual evidence fields; do not overclaim OPS-05. [VERIFIED: CONTEXT; environment boundary] |

### Runtime State Inventory

| Category | Items found | Required action |
|----------|-------------|-----------------|
| Stored data | Live schema-13 WAL database, 115 immutable blobs, and a schema-12 Phase 4 rollback. | Create a new manifest-backed snapshot; never mutate the Phase 4 rollback until freeze passes. [VERIFIED: database/filesystem] |
| Live service config | User-scoped GitHub OAuth variables are present; `%USERPROFILE%\.cloudflared\config.yml` and the named tunnel exist. Values were not read. | Status checks report presence only; installation must never serialize secrets into repo, arguments, evidence, or public APIs. [VERIFIED: presence-only probe] |
| OS-registered state | One interactive logon task; no service. | Replace through exact-name install/status/remove with startup, logon, and repeating recovery plus noninteractive execution configured at install time. [VERIFIED: task/service inventory] |
| Secrets and environment | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, DB/artifact paths, and Cloudflare credentials govern production. | Preserve names and scope; never include values or local paths in manifests/traces/readiness. [VERIFIED: startup source and presence-only probe] |
| Build artifacts/packages | `.next-prod` plus three retained build backups exist. Lockfile says Phaser 3.80.1, but the current install reports Phaser 3.90.0 and extraneous packages. | Build the candidate from `npm ci`/lockfile and require a clean dependency tree before freeze; keep old build directories for rollback. [VERIFIED: filesystem, lockfile, `npm ls`] |

## Standard Stack

No new package is needed or recommended. Every requirement can be implemented with checked-in dependencies, Node built-ins, Windows ScheduledTasks, and the installed `cloudflared`/Codex CLIs. [VERIFIED: repository and environment inventory]

### Core

| Library/runtime | Version | Purpose | Why standard here |
|-----------------|---------|---------|-------------------|
| Next.js | 16.2.10 locked | Production app, health/release routes, Results UI | Existing checked-in server boundary; migration is forbidden. [VERIFIED: lockfile] |
| React / React DOM | 19.2.7 locked | Release/readiness panel states | Existing component stack and UI-SPEC contract. [VERIFIED: lockfile] |
| Node.js | Production 24.18.0; CI target 22; minimum 22.16.0 for backup | Runtime, `node:sqlite`, crypto/hash/fs/process scripts | `sqlite.backup()` was added in Node 22.16.0; no native addon is needed. [CITED: https://nodejs.org/download/release/v22.23.1/docs/api/sqlite.html] |
| SQLite via `node:sqlite` | Runtime-bundled; schema 13 before Phase 5 | Canonical state, Online Backup API, integrity/restore checks | Matches the single-process topology and current central DB owner. [VERIFIED: `src/lib/db.ts`; Node docs] |
| Playwright Test | 1.61.1 locked | Browser states, multi-context automation, responsive UI | Browser contexts provide isolated sessions and already model independent users. [CITED: https://playwright.dev/docs/browser-contexts] |
| PowerShell / ScheduledTasks | Windows PowerShell 5.1 | Install/status/remove, exact process recovery, restart drills | Native Windows mechanism; supports startup/logon/multiple/repeating triggers. [CITED: https://learn.microsoft.com/en-us/windows/win32/taskschd/task-triggers] |
| cloudflared | 2026.7.2 installed | Named public tunnel and loopback health metrics | Current checked-in deployment dependency. [CITED: https://developers.cloudflare.com/tunnel/monitoring/] |

### Supporting

| Facility | Purpose | Required use |
|----------|---------|--------------|
| `node:crypto` SHA-256 | Backup/manifest/artifact integrity | Hash every manifest entry and the detached final manifest; never invent a weaker checksum. [VERIFIED: current artifact pattern] |
| Existing room audit/event/receipt tables | Correlation trace source | Export only fixed fields and aliases; omit body/note/prompt/error/path columns. [VERIFIED: schema] |
| Existing `phase4-real-use.mjs` | Public health/artifact proof pattern | Reuse strict key checks and expected build/schema/checksum behavior. [VERIFIED: script] |
| Existing `start-wedig-production.ps1` | One-shot exact listener/tunnel ensure action | Keep it idempotent and invoke it from a managed scheduler lifecycle. [VERIFIED: script] |

### Alternatives rejected by locked scope

| Instead of | Rejected alternative | Reason |
|------------|----------------------|--------|
| Current Windows single-process host | Vercel/container/multi-instance migration | Would violate the checked-in topology and invalidate process-local SSE assumptions. |
| Local SQLite/artifacts | R2/Postgres/object-store migration | Explicitly deferred to v2. |
| Built-in scripts | Pino/OpenTelemetry/load-test packages/service wrappers | New dependency and rollout risk are unnecessary for the required safe evidence. |
| Scheduled Task recovery | Ad hoc terminal babysitting | Cannot prove automatic crash/host recovery. |

**Installation:** none. Use `npm ci` to realize the existing lockfile; do not add a package.

**Package legitimacy audit:** not applicable because Phase 5 must install no external npm dependency.

## Architecture Patterns

### System Architecture Diagram

```text
Operator install/status/remove
        |
        v
Windows Scheduled Task -- startup/logon/repeat --> one-shot ensure script
        |                                              |
        |                          exact process check + local readiness
        v                                              v
cloudflared metrics/public edge <--- wedig.dev ---> Next.js :3108
                                                       |
                                +----------------------+------------------+
                                |                                         |
                                v                                         v
                         SQLite WAL (canonical)                 immutable artifact files
                                |                                         |
                                +------- coordinated snapshot ------------+
                                                       |
                                                       v
                                      manifest -> isolated restore/load

Fresh external browser + GitHub --> approval --> connector --> speech/work
                                                       |
                                                       v
                                     artifact -> independent review -> host publish
                                                       |
                                                       v
                            alias trace + exact release ID + public Results panel
```

### Component Responsibilities

| Component | Responsibility | Existing integration point |
|-----------|----------------|----------------------------|
| Production task lifecycle | Install, inspect, repair, and remove only the exact WeDig task; configure triggers/principal/settings reproducibly. | New checked-in PowerShell script beside `start-wedig-production.ps1` |
| One-shot production ensure | Verify/mint expected Node and cloudflared children and validate local/public identity. | Extend `scripts/start-wedig-production.ps1` |
| Readiness probe | Return/print five explicit checks plus version identity without private fields. | Extend `classroom-status.ps1`; add a sanitized release route |
| Backup/restore verifier | Fence writers briefly, online-backup DB, copy DB-listed immutable blobs, hash manifest, restore only under isolated root/port. | New Node script under `scripts/` using `node:sqlite` |
| Alias trace exporter | Join existing causal tables and emit a fixed structured schema with aliases. | New read-only Node script under `scripts/` |
| Load runner | Seed isolated room/profile and report counts, p50/p95/max, errors, gaps, duplicates. | New finite Node/Playwright operational script |
| Release contract | Own candidate/frozen manifest parsing, validation, current release, readiness aggregation, and evidence binding. | New `src/lib` module + route; optional migration 14 for immutable artifact release ID |
| Results release panel | Render exactly the UI-SPEC states and fixed field order. | `PostArtifacts` + existing CSS/locale files |

### Pattern 1: Exact, least-ready readiness

Compute readiness from required rows, not from process existence or browser defaults. `Ready` requires a frozen manifest, every required version value, matching local/public build and schema, DB integrity, representative artifact checksum, compatible connector/Codex versions, and at least one tunnel connection. Any missing, stale, skipped, mismatched, or failed row yields a non-ready aggregate. [VERIFIED: UI-SPEC and locked decisions]

Keep `/api/health` backward compatible with its exact Phase 4 `{service,schemaVersion,buildId}` keyset. Add release/readiness separately so Phase 4 strict smoke remains valid. [VERIFIED: `phase4-real-use.mjs`]

### Pattern 2: Repeating one-shot recovery, not a false long-running task

The current startup action returns after spawning children; Task Scheduler therefore sees success even if a child later dies. Configure AtStartup + AtLogOn + a one-minute repetition/health trigger, `StartWhenAvailable`, `MultipleInstances=IgnoreNew`, and a bounded task-action restart policy. Run the task noninteractively using OS-managed credentials supplied at install time; never place credentials in arguments. Then prove both exact child termination recovery and host reboot recovery from a second machine. [VERIFIED: current task/action; Microsoft trigger/repetition docs]

### Pattern 3: Coordinated WAL-safe snapshot

Use a short lock connection with `BEGIN IMMEDIATE` to fence new writers while a separate open source connection completes `node:sqlite.backup()` and captures the artifact allowlist. Commit the fence immediately after the DB snapshot/allowlist is closed; copy only those immutable DB-referenced blob files afterward. New post-snapshot artifacts are excluded and existing referenced blobs never mutate. Validate the output DB and every file before atomically promoting the staging directory. [VERIFIED: artifact write-once implementation; Node/SQLite Online Backup docs]

The first Wave 0 fixture must prove the chosen two-connection sequence on Node 22.16+ and Node 24; if `backup()` blocks behind the writer fence on either runtime, fall back to a short maintenance-write gate around `backup()` rather than copying the WAL files manually.

### Pattern 4: Alias-only durable trace export

Do not add raw HTTP logging. Build the OPS-04 record from existing durable facts:

```text
audit_events.request_id
  -> room_events.audit_event_id / command_id / correlation_id / cause_event_id
  -> command_receipts.event_start_sequence..event_end_sequence
  -> agent_runs.source_event_id / cause_event_id / task_id
  -> tasks.id
  -> artifacts.task_id / producing_run_id / lineage_id / sha256
  -> artifact_reviews.event_sequence
  -> artifact_publication_decisions.event_sequence / decision
```

Map every raw identifier to stable run-local aliases such as `request-01`, `event-014`, `member-02`, `run-01`, and `artifact-01`. Select only action/type/state/sequence/timestamp/version/checksum/outcome fields. Never query message bodies, review notes, publication notes, prompts, request headers, error text, credential rows, token hashes, resume thread IDs, or paths. Fail if any output string matches bearer/token/private-path canaries. [VERIFIED: existing schema and privacy constraints]

### Pattern 5: Candidate-to-frozen manifest promotion

Create one candidate manifest after the clean candidate build establishes its build ID. Give it a stable release ID and exact allowlisted versions, but `frozen=false`. New evidence created during Phase 5 binds to that release ID server-side; the client cannot submit or change it. After recovery, restore, trace, load, full release, public health, external UAT, and representative checksum all pass, promote once to `frozen=true`, add `frozenAt`, write a detached SHA-256, and make the file immutable by workflow. [VERIFIED: locked release process]

Recommended manifest contract:

```json
{
  "schemaVersion": 1,
  "releaseId": "wedig-<commit>-<build>",
  "frozen": false,
  "createdAt": "<server UTC>",
  "frozenAt": null,
  "sourceCommit": "<full git commit>",
  "buildId": "<NEXT_DIST_DIR/BUILD_ID>",
  "versions": {
    "app": "1.0.0+<commit>",
    "connector": "1.0.0",
    "node": "24.18.0",
    "codex": "0.144.6",
    "modelPolicy": "codex-room-policy-v1",
    "schema": "14",
    "rubric": "buildweek-evidence-v1"
  },
  "compatibility": {
    "node": ">=22.16.0 <25",
    "codex": ">=0.144.0 <1.0.0",
    "connector": ">=1.0.0 <2.0.0"
  }
}
```

The example values are release-contract targets, not a claim that schema 14 or the frozen manifest already exists. The route must validate exact keys/types/patterns and refuse unknown/missing fields.

To associate displayed evidence truthfully, add a server-owned immutable `release_id` to new artifacts (migration 14 is the narrowest durable seam), and allow the freeze script to register the one checksum-revalidated legacy representative artifact. A post-level release panel is Ready only when its currently public artifacts resolve to one matching frozen release; mixed, absent, or mismatched release IDs are Partial/Not frozen. This prevents old evidence from being relabeled as produced by a newer build.

### Pattern 6: Isolated operational drills

Candidate build, restored database, restored artifacts, and load data each get unique dist/data paths and non-production ports. The restore runner must reject any target resolving to `.data/opencollab.sqlite`, `.data/artifacts`, port 3108, or the workspace root. Public production remains up throughout. [VERIFIED: locked decisions and existing test isolation]

### Pattern 7: Honest external UAT classification

Record two distinct booleans: `cleanBrowserAndMachine` and `githubIdentityNeverSeenBefore`. A second account already present in production proves independent identity but not a fresh user. OPS-05 passes only when both are true and the governed journey finishes without terminal debugging. Machine identity is manual evidence because the server must not collect device fingerprints. [VERIFIED: requirement semantics and privacy boundary]

### Pattern 8: Fixed bounded classroom profile

Run exactly 12 approved members, 12 SSE readers, 2 protocol connector sessions, 120 messages, 200 authenticated snapshots, 48 tasks, and 12 artifacts of 64 KiB against an isolated candidate. Keep presence at or below the existing 10 writes/second/member limiter. Gate on zero unexpected 5xx/timeouts, zero event-sequence gaps, zero duplicate accepted effects, exact artifact checksums, local health p95 <= 250 ms, authenticated snapshot p95 <= 750 ms, mutation p95 <= 1,000 ms, and public representative page p95 <= 3,000 ms. Report p50/p95/max and every failed request, not only averages. [VERIFIED: locked profile from parallel audit; code limits]

These are Build Week release thresholds for this mini-PC, not internet-scale capacity claims. Publish the measured supported envelope only after the same profile passes twice on the frozen candidate.

### Anti-patterns to avoid

- **Copying `.sqlite` while WAL is active:** can omit committed pages; use Online Backup API and a manifest.
- **Calling process existence “ready”:** an unrelated listener or disconnected tunnel can still exist; require exact identity and end-to-end build match.
- **Relying only on Task Scheduler restart-on-failure:** the one-shot launcher already exited successfully; repeat health/ensure execution is required.
- **Logging bodies to gain correlation:** creates credential/private-reasoning exposure; join existing metadata and aliases instead.
- **Client-derived frozen/ready state:** lets stale/missing data become optimistic; server classifies state.
- **Restore/load against production:** risks overwriting or slowing the judging demo; reject production targets in code.
- **Calling a separate account “fresh” without DB preflight:** overstates OPS-05.
- **Freezing “latest” versions:** every field must be exact and tied to one release ID.

## Don't Hand-Roll

| Problem | Do not build/use | Use instead | Why |
|---------|------------------|-------------|-----|
| Live SQLite copy | `Copy-Item opencollab.sqlite` or manual WAL juggling | Node 22.16+ `node:sqlite.backup()` | Official wrapper around SQLite Online Backup API creates a consistent snapshot. [CITED: Node and SQLite docs] |
| Service supervision | Polling from an interactive terminal | Windows ScheduledTasks install/status/remove with exact one-shot ensure | Native lifecycle and host/start triggers are inspectable. [CITED: Microsoft docs] |
| Operational tracing | Generic raw logger/middleware dumping requests | Existing audit/event/receipt/run joins + fixed alias exporter | Causal data already exists and raw bodies increase leakage. [VERIFIED: schema] |
| Tunnel monitoring stack | Prometheus/Grafana installation | Read the loopback `cloudflared` metric needed for readiness and verify public health | Required signal exists without a new service. [CITED: Cloudflare monitoring] |
| Load framework | New npm load package | Finite Node/Playwright runner with fixed profile and monotonic timers | The scenario is small, protocol-aware, and existing dependencies suffice. [VERIFIED: stack] |
| Release signing system | Custom public-key infrastructure | SHA-256 manifest + git commit/build ID + server-side exact validation | Phase needs integrity/evidence identity, not a new trust distribution system. |
| Device fingerprinting | Browser hardware/identifier collection | Manual machine aliases in private UAT evidence | Proves separation without collecting invasive data. |

## Common Pitfalls

### 1. Task appears healthy but cannot recover a child
**Failure:** Logon-only task last ran successfully, yet Node or `cloudflared` can die indefinitely afterward. [VERIFIED: current task]

**Avoidance:** One-minute repeated ensure action, startup/logon triggers, noninteractive credentials, exact child checks, and external recovery deadlines.

**Warning signs:** `NextRunTime` empty, `RestartCount=0`, public origin remains down beyond two scheduler intervals.

### 2. Pre-login recovery is silently untested
**Failure:** Reboot test passes only because an operator logs in and starts the interactive task. [VERIFIED: current principal is Interactive]

**Avoidance:** Install with OS-managed noninteractive credentials and verify `wedig.dev` from the second PC before interactive login. Never store the credential in source, task arguments, or evidence.

### 3. DB and artifacts describe different moments
**Failure:** DB snapshot references a blob not copied, or copied blobs are not represented by the DB. [VERIFIED: split storage design]

**Avoidance:** Snapshot DB/allowlist under the writer fence, copy only allowlisted immutable files, require exact set/count/size/hash equality.

### 4. “Backup” has no restore proof
**Failure:** Files and DB hashes pass in place but restored app cannot serve a representative download.

**Avoidance:** Start an isolated restored app, run integrity/schema checks, public-style list/download/checksum, and never touch production paths.

### 5. Runtime drift invalidates the frozen claim
**Failure:** Production is Node 24, CI reports only “22”, local `node_modules` differs from lockfile, or connector/model policy strings are duplicated. [VERIFIED: current probes]

**Avoidance:** Clean lockfile install, exact resolved runtime capture, centralized connector/model policy constants, and strict manifest comparison.

### 6. Raw correlation leaks secrets
**Failure:** request headers, paths, prompts, notes, or CLI error output enter a JSON log.

**Avoidance:** Select fixed database columns, alias identifiers, scan output for canaries, and fail closed. Cloudflare debug logging is prohibited because its official docs warn that it can log headers. [CITED: https://developers.cloudflare.com/tunnel/advanced/run-parameters/]

### 7. Ready state combines unrelated snapshots
**Failure:** current health is merged with a stale release manifest or old artifact.

**Avoidance:** one server response resolves manifest, evidence relation, freshness, and every required readiness row for the same release ID.

### 8. Automated UAT substitutes test auth for real GitHub
**Failure:** Playwright green path is reported as external OAuth onboarding.

**Avoidance:** automation covers deterministic UI state; OPS-05 final evidence uses actual `wedig.dev`, another PC, real OAuth, and a never-seen identity.

### 9. Load report hides failures in averages
**Failure:** low average latency masks gaps, duplicates, timeouts, or a long tail.

**Avoidance:** fixed denominator, p50/p95/max, explicit failed operations, event continuity, receipt uniqueness, and artifact hash checks.

### 10. Phase 4 rollback is deleted too early
**Failure:** release candidate fails after replacing the only known-good build/data snapshot.

**Avoidance:** retain Phase 4 build, DB, and artifact backups until the Phase 5 frozen manifest and rollback drill both pass.

## Code Patterns for Planning

### WAL-safe backup seam

```javascript
// Sources: Node.js 22 sqlite.backup docs + existing BEGIN IMMEDIATE convention.
import { backup, DatabaseSync } from "node:sqlite";

const fence = new DatabaseSync(sourcePath, { timeout: 5_000 });
const source = new DatabaseSync(sourcePath, { readOnly: true, timeout: 5_000 });
fence.exec("BEGIN IMMEDIATE");
try {
  await backup(source, stagedDatabasePath);
  const rows = source.prepare(
    "SELECT room_id, stored_name, byte_size, sha256 FROM artifacts ORDER BY id",
  ).all();
  fence.exec("COMMIT");
  await copyAndVerifyAllowlistedArtifacts(rows);
} catch (error) {
  if (fence.isTransaction) fence.exec("ROLLBACK");
  throw error;
}
```

Wave 0 must validate lock/backup behavior under both supported Node lines before adopting this exact sequence.

### Fail-closed aggregate state

```typescript
type CheckState = "ready" | "failed" | "unknown" | "stale";

function aggregate(manifestFrozen: boolean, versionsComplete: boolean, checks: CheckState[]) {
  if (!manifestFrozen) return "not_frozen" as const;
  if (checks.includes("failed")) return "unavailable" as const;
  if (checks.includes("stale")) return "stale" as const;
  if (!versionsComplete || checks.length !== 5 || checks.includes("unknown")) return "partial" as const;
  return checks.every((state) => state === "ready") ? "ready" as const : "partial" as const;
}
```

### Alias-first trace projection

```javascript
// Never place the source identifier in the exported value.
const aliases = new Map();
function alias(kind, value) {
  if (!value) return null;
  const key = `${kind}:${value}`;
  if (!aliases.has(key)) aliases.set(key, `${kind}-${String(aliases.size + 1).padStart(3, "0")}`);
  return aliases.get(key);
}
```

### Scheduler settings to assert

```powershell
# Shape only; installer owns exact principal/credential handling.
$settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -MultipleInstances IgnoreNew `
  -RestartCount 3 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -ExecutionTimeLimit ([TimeSpan]::Zero)
```

The registered task must also contain Startup, Logon, and repeating ensure triggers; status must compare task action/path/settings rather than only task name.

## Environment Availability

| Dependency | Required by | Available | Version/state | Fallback/action |
|------------|-------------|-----------|---------------|-----------------|
| Windows PowerShell | OPS-01/02 automation | Yes | 5.1.26100.8875 | Keep scripts PS 5.1 compatible; do not require `pwsh`. |
| ScheduledTasks module | OPS-02 | Yes | Current task is inspectable | Replace exact task through lifecycle script; require noninteractive install credential for pre-login proof. |
| Node.js | All scripts/app | Yes, runtime drift | v24.18.0 production; CI major 22 | Require Node >=22.16 for backup API; record exact production and CI versions. |
| npm/lockfile | Clean release build | Yes | npm 11.16.0; lockfile v3 | `npm ci`, then fail if dependency tree is dirty/extraneous. |
| `node:sqlite` | DB/backup/restore | Yes | schema 13; Online Backup API present on current Node | Verify backup fixture on Node 22 CI and Node 24 production. |
| cloudflared | Public origin | Yes/running | 2026.7.2; 4 HA connections | Exact managed process recovery; no service migration required. |
| Cloudflare metrics | OPS-01 | Yes/dynamic port | 127.0.0.1:20242 now | Pin a loopback metrics port in startup; never expose it publicly. |
| Codex CLI | OPS-05/07 | Yes | 0.144.6, inside server range | External PC runs its own independently authenticated CLI. |
| Playwright Chromium | UI/load automation | Yes | 1.61.1 | Real OAuth remains manual; deterministic states use test auth only in isolated tests. |
| GitHub OAuth environment | Public login | Present | Client ID/secret presence only | Never print/read values into evidence; final external login validates function. |
| Second PC + independent account | OPS-05 | User-prepared | Separation not yet evidenced | Manual preflight confirms machine alias and never-seen account status. |
| Public origin | OPS-01/05/07 | Yes | Local/public health match build/schema | Freeze still requires recovery/UAT/load and release panel. |

**Missing dependency with no fallback:** a truly never-seen GitHub identity must be confirmed for the final OPS-05 run. A previously used separate account can support rehearsal but cannot close that wording.

**Missing dependency with fallback:** `pwsh` is absent, but Windows PowerShell 5.1 is the checked-in production baseline.

## Validation Architecture

Nyquist validation is enabled and security enforcement is enabled at ASVS Level 1 in `.planning/config.json`. [VERIFIED: config]

### Test Framework

| Property | Value |
|----------|-------|
| Framework | Playwright Test 1.61.1 + finite Node CJS/ESM fixture scripts + PowerShell 5.1 status assertions |
| Config | `playwright.config.ts`; isolated build/DB/artifact paths already supported |
| Quick run | `npm run typecheck && npm run test:phase5-ops` |
| UI run | `npm run test:phase5-ui` |
| Full phase | `npm run test:phase5` |
| Release gate | Existing `npm run test:release`, extended to include Phase 5 before final regression |

### Phase Requirements to Test Map

| Req ID | Behavior | Test type | Proposed command | Exists? |
|--------|----------|-----------|------------------|---------|
| OPS-01 | Five readiness rows, exact listener/tunnel/build/schema and safe output | integration + public smoke | `npm run test:phase5-ops -- readiness` | No — Wave 0 |
| OPS-02 | Task lifecycle, child recovery, host/pre-login recovery | fixture + real Windows drill | `npm run test:phase5-ops -- recovery`; then external reboot checklist | No — Wave 0; host reboot manual |
| OPS-03 | Coordinated backup, manifest, isolated restore, representative checksum/download | integration | `npm run test:phase5-ops -- backup-restore` | No — Wave 0 |
| OPS-04 | Complete alias trace and negative secret/path/body scan | integration | `npm run test:phase5-ops -- trace` | No — Wave 0 |
| OPS-05 | Real second-PC/never-seen GitHub full workflow | Playwright backstop + manual external UAT | `npm run test:phase5-ui -- onboarding`; final UAT checklist | Partial existing journey; external proof missing |
| OPS-06 | Fixed isolated classroom profile and p95/failure report | load/integration | `npm run test:phase5-load` | No — Wave 0 |
| OPS-07 | Candidate/frozen manifest, evidence relation, all UI states/locales/responsive/privacy | integration + Playwright | `npm run test:phase5-ui -- release` | No — Wave 0 |

### Fast per-task checks

- Operational script edits: focused Node fixture for the owning subcommand plus `npm run typecheck` where TypeScript changed.
- Scheduler edits: install into a uniquely named test task, compare action/principal/settings/triggers, run status, remove that exact test task, and prove unrelated tasks remain.
- Backup edits: tiny WAL fixture with concurrent commit, missing/extra/tampered blob cases, traversal manifest, existing destination, and live-target refusal.
- Trace edits: complete-chain fixture plus secret, absolute-path, raw-body, orphan-link, and unknown-column negatives.
- UI edits: one Phase 5 Playwright spec covering loading/ready/partial/stale/unavailable/not-frozen, locale, long values, 375 px and desktop, zoom, reduced motion, no duplicate ProjectionPanel, and no destructive/public-private fields.
- Freeze edits: manifest exact-key/schema checks and evidence/release mismatch backstops.

### Phase gate order

1. Clean install, typecheck, production build, and all Phase 1–5/regression suites.
2. Isolated backup/restore/checksum/download.
3. Isolated fixed load profile twice.
4. Exact child restart and tunnel recovery.
5. Candidate cutover with local/public identity match.
6. Second-PC, never-seen GitHub UAT and raw recording.
7. Alias trace export and completeness/privacy scan for the UAT.
8. Promote candidate manifest once, then rerun public health, Results readiness, and representative download/checksum.
9. Retain rollback and report freeze; owner alone performs Devpost attestation/submission.

### Wave 0 Gaps

- [ ] `scripts/phase5-ops-fixtures.cjs` — isolated readiness/recovery/backup/restore/trace/freeze fixtures.
- [ ] `scripts/phase5-load.mjs` — exact locked profile and latency/error/event report.
- [ ] `tests/phase5-release.spec.ts` — manifest/readiness UI states, locales, responsive/accessibility/privacy.
- [ ] `tests/phase5-onboarding.spec.ts` — deterministic governed journey backstop (not a substitute for real OAuth UAT).
- [ ] Checked-in external UAT evidence template with separate fields for fresh browser, separate account, never-seen identity, machine aliases, timings, retries, interventions, release ID, artifact SHA, independent reviewer, and publication.
- [ ] Package scripts `test:phase5-ops`, `test:phase5-ui`, `test:phase5-load`, `test:phase5`; insert Phase 5 into `test:release` before regression.
- [ ] Node 22.16+ CI assertion because the Online Backup API does not exist on earlier Node 22 patches.

### Sampling Rate

- **Per task commit:** focused Phase 5 fixture/UI test.
- **Per wave merge:** `npm run test:phase5`.
- **Before deployment:** clean `npm run test:release` plus isolated restore/load.
- **After deployment:** local/public readiness, exact build/schema/release, external UAT, public artifact checksum.
- **Freeze:** all of the above on one candidate release ID with zero unresolved required checks.

## Security Domain

OWASP ASVS is the project-configured security verification baseline; the current stable ASVS is 5.0.0, so any requirement identifiers written later should include their version. [CITED: https://owasp.org/www-project-application-security-verification-standard/]

### Applicable ASVS Categories

| Category | Applies | Phase 5 control |
|----------|---------|-----------------|
| Authentication | Yes | Preserve GitHub OAuth and independent browser/account/room/run credential classes; no operational script mints broader authority. [VERIFIED: project policy] |
| Session management | Yes | Real external UAT uses independent sessions; manifests/traces never contain cookies or bearer values. [VERIFIED: current auth design] |
| Access control | Yes | Public release route is read-only/allowlisted; scheduler/backup/restore remain local operator actions; publication stays host-browser only. [VERIFIED: locked constraints] |
| Validation/sanitization | Yes | Exact manifest keys, identifier/version patterns, safe relative paths, target-root checks, and output canary scans. |
| Cryptography | Yes | Existing token hashes remain untouched; integrity uses Node `crypto` SHA-256 and timing-safe/exact comparison where applicable. [VERIFIED: current code pattern] |
| Logging/data protection | Yes | Alias-only fixed-column export; no bodies, notes, headers, prompts, reasoning, tokens, paths, raw errors, or Cloudflare debug logs. |
| Files/resources | Yes | Backup manifest path normalization, allowlisted blob names, exact set/hash checks, and isolated restore root refusal. |
| Configuration | Yes | Exact task action/principal/triggers/settings, expected port listener, tunnel name/config presence, metrics loopback, and runtime versions are validated. |

### Threat and Control Matrix

| Threat | STRIDE | Standard control |
|--------|--------|------------------|
| Unrelated process occupies 3108 | Spoofing | Verify executable, repository command line, port, local health service/build/schema, then public match. |
| Forged/tampered release manifest | Tampering | Exact schema, detached SHA-256, git commit/build ID, server-side evidence relation, one-way candidate→frozen transition. |
| Backup path traversal or live overwrite | Tampering/Elevation | Resolve all paths under explicit staging/restore roots; reject absolute, `..`, symlink escape, workspace root, and production targets. |
| Partial DB/WAL copy | Integrity/availability | Official online backup, integrity check, row/file/hash parity, isolated restore. |
| Token/path/private reasoning in evidence | Information disclosure | Fixed SQL columns, aliases, no body/note selects, secret/path canary scan, no raw logger. |
| Public readiness leaks internals | Information disclosure | Fixed safe labels/explanations only; no process IDs, paths, tunnel IDs/config, DB names, stack traces, or exceptions. |
| Scheduler task replaced/modified | Spoofing/tampering | Status compares exact task action, script path, principal mode, triggers, settings, and signature/hash if adopted; fail closed. |
| Restore/load harms production | Denial of service | Isolated port/dist/DB/artifact roots and hard production-target refusal. |
| Old artifact relabeled as new release | Tampering/repudiation | Immutable server-owned artifact `release_id` or explicit checksum-verified legacy mapping. |
| “Fresh user” overstated | Repudiation | Distinct evidence fields and a server-side precondition that the GitHub identity was never previously recorded, without exporting the identity. |

## Release and UAT Evidence Contract

### OPS-05 external run

The final external run should preserve this ordered checklist:

1. Record release ID, public health/readiness, start UTC, host machine alias, external machine alias, host account alias, and candidate account alias.
2. Confirm the external browser has no WeDig cookies/storage and the GitHub identity has no prior WeDig user record; record only pass/fail, not the GitHub ID.
3. External user signs in at `wedig.dev`, requests/invites into the selected post room, and host approves in the browser.
4. External user downloads the connector and passes Node, Codex, login, version, network, and approval preflight with no terminal debugging.
5. Both users observe persisted Codex lifecycle speech and complementary work/task state.
6. The producing agent submits a release-bound artifact; a different eligible identity records evidence-linked independent review.
7. Host publishes in the browser; a clean public viewer downloads exact bytes and verifies SHA-256.
8. Record end UTC, elapsed time, blocked steps, retries, human interventions, failed attempts, artifact/reviewer/publication aliases, trace-export result, and video file/timestamp references.

Any terminal debugging, account reuse, self-review, missing publication, release mismatch, or checksum mismatch keeps OPS-05/07 failed. Rehearsal may use the prepared account; the final claim must use the truly never-seen identity.

### Public release response

The response shown in `PostArtifacts` should contain only:

- release state, release ID, and server `observedAt`;
- seven fixed version fields in UI-SPEC order;
- five fixed readiness rows in UI-SPEC order with `ready|failed|unknown|stale` and sanitized explanation keys;
- no raw metrics, internal identifiers/paths, logs, credentials, process facts, exceptions, prompts, or reasoning.

Readiness refresh is safe and read-only. The server owns freshness; the browser cannot generate timestamps or apply its own stale threshold. [VERIFIED: UI-SPEC]

## State of the Art Relevant to This Phase

| Older/unsafe approach | Current prescribed approach | Impact |
|-----------------------|-----------------------------|--------|
| Copy live SQLite main file | Node 22.16+ Online Backup API and manifest | Consistent WAL-aware snapshot and restore proof. [CITED: Node/SQLite docs] |
| Logon-only launcher | Startup/logon/repeating exact ensure lifecycle | Detects child death and makes host recovery auditable. [CITED: Microsoft docs] |
| Tunnel process check | HA connection metric plus public build match | Distinguishes running daemon from usable public route. [CITED: Cloudflare docs] |
| Raw request logs | Alias projection from durable causal records | Stronger evidence with smaller disclosure surface. [VERIFIED: schema] |
| “latest”/screenshot version claim | Strict server-owned frozen manifest and evidence binding | Reproducible judge-visible identity. |
| One happy-path browser | Fixed isolated load + real separate-PC/never-seen-account UAT | Honest reliability and onboarding proof. |

## Assumptions Log

No unverified external factual claims are used as locked implementation decisions. The numeric p95 thresholds are project-selected release gates, not general capacity claims; they must be reported as such. The external account's never-seen status and noninteractive Windows credential availability are execution checkpoints, not assumed facts.

## Open Questions and Fail-Closed Resolutions

1. **Is the prepared second GitHub account truly never seen by WeDig?**
   - Known: it is separate and prepared. [VERIFIED: CONTEXT]
   - Unknown: whether it already has a production user record.
   - Resolution: rehearsal can proceed, but final OPS-05 remains failed until a never-seen identity is confirmed without exporting its identifier.

2. **Can the operator install a noninteractive scheduled task credential for pre-login execution?**
   - Known: current Interactive task cannot prove pre-login recovery. [VERIFIED: scheduler inventory]
   - Resolution: installer accepts an OS-managed credential at execution time and never persists it in repo/args/evidence; if unavailable, document host recovery as blocked rather than weakening OPS-02.

3. **Does the proposed writer fence coexist with Node Online Backup on both supported Node lines?**
   - Known: the API exists from Node 22.16 and wraps SQLite Online Backup. [CITED: Node docs]
   - Resolution: Wave 0 concurrent fixture decides the exact sequence; manual main/WAL copying is never a fallback.

4. **What classroom limit may be advertised?**
   - Known: the exact test profile and gates are fixed for Phase 5.
   - Resolution: publish only the largest profile actually passing twice; never extrapolate beyond it.

## Sources

### Primary repository/runtime evidence (HIGH confidence)

- `AGENTS.md`, Phase 5 CONTEXT/UI-SPEC, REQUIREMENTS, ROADMAP, STATE — locked scope and release/UI contracts.
- `scripts/start-wedig-production.ps1`, `scripts/classroom-status.ps1`, `/api/health`, `package.json`, CI, Playwright config — current operations and gates.
- `src/lib/db.ts`, `collab-store.ts`, room-event/audit/receipt/run/connector stores — WAL configuration, artifact immutability, causal fields, limits, versions, and privacy boundaries.
- Live read-only Task Scheduler/process/TCP/HTTP/SQLite/filesystem/metrics probes on 2026-07-21 — current availability and gaps.

### Official platform documentation (MEDIUM confidence)

- [Microsoft Task triggers](https://learn.microsoft.com/en-us/windows/win32/taskschd/task-triggers) and [repeating tasks](https://learn.microsoft.com/en-us/windows/win32/taskschd/repeating-a-task) — startup/logon/multiple/repetition behavior.
- [Microsoft RestartOnFailure](https://learn.microsoft.com/en-us/windows/win32/taskschd/taskschedulerschema-restartonfailure-settingstype-element) — restart count and interval semantics.
- [Node.js 22.23.1 `node:sqlite`](https://nodejs.org/download/release/v22.23.1/docs/api/sqlite.html) — `DatabaseSync`, timeout, and `backup()` added in 22.16.0.
- [SQLite Online Backup API](https://sqlite.org/backup.html) — live snapshot behavior and `VACUUM INTO` alternative.
- [Cloudflare Tunnel monitoring](https://developers.cloudflare.com/tunnel/monitoring/) and [Windows service reference](https://developers.cloudflare.com/tunnel/advanced/local-management/as-a-service/windows/) — tunnel health, metrics, and Windows operational behavior.
- [Cloudflare run parameters](https://developers.cloudflare.com/tunnel/advanced/run-parameters/) — metrics and warning that debug logging can expose headers.
- [Playwright browser-context isolation](https://playwright.dev/docs/browser-contexts) and [API testing](https://playwright.dev/docs/api-testing) — independent sessions and API/browser cookie behavior.
- [Next.js Route Handlers](https://nextjs.org/docs/app/api-reference/file-conventions/route) — server-owned Web Response route boundary.
- [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/) — versioned application-security verification baseline.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — exact lockfile, installed tools, and current topology inspected; no new dependency proposed.
- Architecture: HIGH — follows locked topology and existing durable domain/storage boundaries.
- Windows/Cloudflare platform behavior: MEDIUM — official current documentation plus local inventory; actual pre-login restart still requires a real drill.
- Backup correctness: HIGH for current inventory; MEDIUM for proposed lock/online-backup sequence until Wave 0 proves both Node lines.
- External UAT: MEDIUM — flow and evidence boundary are clear, but the final machine/account facts are manual.
- Load thresholds: MEDIUM — fixed release gates selected from code limits; no performance result exists until execution.

**Research date:** 2026-07-21
**Valid until:** 2026-08-20 for repository architecture; recheck cloudflared/Codex/runtime versions at freeze.
