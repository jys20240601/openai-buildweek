# Phase 5: Durable Deployment, Onboarding, and Release Freeze - Context

**Gathered:** 2026-07-21
**Status:** Ready for planning
**Mode:** Autonomous decisions from prior user direction and completed phases

<domain>
## Phase Boundary

Make the checked-in Windows single-process deployment recoverable, observable, backup-verifiable, externally usable from a fresh GitHub account and second computer, responsive at documented classroom limits, and frozen to an explicit judge-visible version. Preserve the existing Next.js/SQLite/local-artifact/Cloudflare topology; Phase 6 owns comparative scoring and the ten-run evidence dossier.

</domain>

<decisions>
## Implementation Decisions

### Production continuity and recovery
- Keep `wedig.dev` continuously reachable while candidates are built and tested on isolated ports and data paths.
- Treat the expected WeDig process identity, health payload, schema, build ID, database, artifact directory, and named `wedig-prod` tunnel as one readiness contract.
- Use checked-in Windows-native startup/recovery automation with an explicit install/status/remove lifecycle; never accept an unrelated port 3108 listener as healthy.
- Retain the Phase 4 build/database/artifact rollback until Phase 5 release freeze passes.

### Backup, restore, and observability
- Back up SQLite and artifact bytes as one coordinated snapshot with an allowlisted manifest and SHA-256 verification.
- Prove restore only into an isolated target first; do not overwrite live production data during the drill.
- Add correlation IDs and structured, redacted operational records sufficient to follow request → event → run → task → artifact → review → outcome without prompts, credentials, private reasoning, or local paths.
- Health and readiness must distinguish application, database, artifact storage, connector compatibility, tunnel/public origin, and version identity.

### Fresh-user onboarding and filming
- Use the prepared five-computer setup: the mini-PC remains the production host and four client computers, each already signed in to a distinct GitHub and Codex identity, run external UAT; identities and credentials must remain independent.
- Success means invite/request, host approval, connector download/preflight, visible Codex speech, task/artifact production, independent review, and host publication without terminal debugging.
- Capture raw real-use footage during this external run. Video editing and advertising narrative remain a separate session and happen after the Phase 5 freeze.
- Record elapsed time, blocked steps, retries, human interventions, machine/account identity separation, and exact released version for later Phase 6 evidence.

### Load and release freeze
- Test and publish honest small-room classroom limits rather than claiming internet-scale concurrency.
- Freeze a single release manifest that exposes only safe app, connector, Node, Codex compatibility, model-policy, schema, and rubric versions.
- Run the complete release gate, isolated restart/restore/load checks, public health, and representative artifact checksum before declaring the freeze.
- Keep Devpost legal attestation and final submission owner-only; do not mutate concurrent submission-draft files owned by the scoring session.

### the agent's Discretion
- Exact script names, Windows scheduler mechanism, correlation header name, structured-log shape, load fixture size, and judge-facing version placement may follow existing repository patterns as long as the success criteria remain fail-closed and reproducible.

</decisions>

<code_context>
## Existing Code Insights

### Reusable Assets
- `scripts/start-wedig-production.ps1` already performs candidate start, exact listener verification, health checks, and named-tunnel handling.
- `scripts/classroom-status.ps1`, `/api/health`, Phase 4 public smoke, and the coordinated Phase 4 rollback provide the initial operational probe and evidence patterns.
- The three synchronous SQLite stores share `OPENCOLLAB_DB_PATH`; artifact bytes share `OPENCOLLAB_ARTIFACT_DIR`.
- Phase 4 already exposes safe public dossier/checksum evidence and a fail-closed `npm run test:release` chain.

### Established Patterns
- PowerShell owns Windows production operations; ESM/CJS scripts emit automation-facing JSON; Playwright owns multi-browser and public journeys.
- All protected mutations retain server-side authorization and append-only audit/event evidence.
- Tests isolate build, database, artifact, and port paths; production cutover happens only after candidate validation.

### Integration Points
- Operational scripts live in `scripts/` and package entry points in `package.json`.
- Health/version routes live under `src/app/api/`; judge-visible version details belong on an existing public results/about surface.
- Request and workflow correlation crosses `src/app/api/rooms/_shared.ts`, `src/lib/room-events.ts`, and `src/lib/collab-store.ts`.
- External real-use proof should extend Phase 4's evidence-runner conventions without storing tokens, local paths, or private bodies.

</code_context>

<specifics>
## Specific Ideas

- The user confirmed five ready computers total: one mini-PC production host plus four powered-on-on-demand clients with distinct GitHub and Codex logins. Use at least two clients in Phase 5 UAT and reserve all four for parallel Phase 6 scenarios.
- Phase 5 is the preferred moment for both real-use testing and raw screen recording.
- Project-folder cleanup happens after the release freeze and before upload packaging, with README and judge paths kept prominent.
- Finish quickly, keep progressing without repeated confirmation, and recalculate the complete Phase 5–6 ETA from one hour of observed throughput.

</specifics>

<deferred>
## Deferred Ideas

- Comparative manual copy/paste versus WeDig benchmarks, seeded-defect catch rate, repeated interruption/recovery metrics, ten preserved scenarios, and new-judge reproduction scoring are Phase 6.
- Advertising-video concept, narration, and final editing are handled in the user's separate video session after the Phase 5 freeze.
- Multi-node/shared database or object-storage migration remains v2 scope.

</deferred>
