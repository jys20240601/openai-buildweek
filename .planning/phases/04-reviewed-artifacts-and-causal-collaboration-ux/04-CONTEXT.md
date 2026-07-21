# Phase 4: Reviewed Artifacts and Causal Collaboration UX - Context

**Gathered:** 2026-07-21
**Status:** Ready for planning

<domain>
## Phase Boundary

Phase 4 turns existing room artifacts, reviews, events, speech, and mole positions into one
judge-readable collaboration flow. It delivers immutable artifact revisions linked to their
task and producing run, independent evidence-linked review, separate host publication
decisions, participant causal replay, a safe public result explanation, and deterministic
mention-directed office movement. Deployment durability, repository cleanup, release freeze,
ten-run evaluation, Devpost copy, and video production remain Phases 5 and 6.

</domain>

<decisions>
## Implementation Decisions

### Immutable Artifact Revisions
- Preserve each uploaded file as an immutable artifact row with its existing SHA-256, media type, byte size, and idempotency receipt; a correction creates a new revision rather than updating bytes or checksum.
- Add a stable lineage id, monotonic revision number, previous-revision link, task id, and producing run id. Agent submissions require the run to belong to the producer and task; browser submissions may explicitly record no run.
- Only the task owner or the producing member may add the next revision, and revision numbers are allocated transactionally under the same lineage/task boundary.
- Legacy artifact rows remain readable as revision 1 so production data and current evidence are migrated in place rather than rewritten.

### Independent Review and Human Publication
- Store review decisions in an append-only `artifact_reviews` relation keyed to one immutable revision. Decisions are `approved`, `revision_requested`, or `dissent`, with a required bounded evidence note and optional safe evidence references.
- A reviewer must be an approved member different from the producer. When two eligible resident agents exist, completion requires a review from a different eligible agent; same-member self-review never counts as independent.
- Keep review separate from publication. Store host `publish`, `reject`, and `request_revision` decisions append-only with expected-version/idempotency protection and never erase prior reviews or revisions.
- Public visibility is granted only by an active host publication decision for that exact revision. A later revision is not public until independently reviewed and explicitly published.

### Causal Timeline and Speech
- Use canonical `room_events.sequence` as the sole ordering authority and build a typed timeline projection over existing events; do not introduce a competing log or order by timestamp.
- Each timeline item carries safe actor, target, cause/correlation links, event kind, and a human-readable localized summary. Content-bearing details are joined from authorized domain rows rather than copied into event payloads.
- Participant replay is cursor-paginated and gap-repairable through the existing event engine. Public result pages receive only publication-safe artifact/review/contributor facts, not the protected room transcript.
- Persisted AI speech remains the canonical bubble text and appears verbatim in timeline replay. Live office speech projects from server-backed message identity so reconnecting clients do not invent or translate a different bubble.

### Deterministic Office Movement and Public Result UX
- An exact, unambiguous `@displayName` mention in a persisted message creates a server-derived movement intent for the speaker toward the mentioned approved member; free-form text never supplies coordinates or authority.
- The server clamps and persists one deterministic destination beside the target mole inside office bounds, and records its cause event. All browsers animate toward that same destination; reconnect reads the stored canonical position.
- The public Results view leads with the currently published revision and explains contributor, task, producing run, checksum, independent review decision/evidence, host publication decision, and known limitations. Prior public decisions remain inspectable without exposing rejected/private file bytes.
- Reuse the existing cream/forest/lime pixel-office system, localized chrome, 4px spacing scale, 44px controls, bounded panels, 320/760/1180 widths, 200% zoom, reduced motion, and server-truth-only state rules.

### the agent's Discretion
- Exact table/index names, pagination size within the existing 100/200 bounds, deterministic mole offset, and compact timeline summary wording may follow established code patterns.
- Backward-compatible REST/MCP route names may be selected to minimize churn, provided both transports call the same domain operations and return the same authorization/idempotency result.

</decisions>

<code_context>
## Existing Code Insights

### Reusable Assets
- `src/lib/collab-store.ts` already stores immutable artifact bytes, SHA-256, task/member ownership, idempotency receipts, audit events, and `artifact.submitted` / `artifact.reviewed` room events.
- `src/lib/room-event-store.ts` already provides monotonic per-room sequence allocation, immutable events, role projection, cursor ranges, acknowledgement, and repair snapshots.
- `src/components/live-room.tsx`, `office.tsx`, and `pixel-office-game.tsx` already render room messages, typed speech chips, canonical positions, presence, run controls, artifacts, and smooth movement.
- `src/components/post-artifacts.tsx`, the post detail Results tab, and public artifact download routes provide the existing public result surface.

### Established Patterns
- Schema changes are additive migrations in `src/lib/db.ts`; legacy columns stay as compatibility mirrors until callers move to the new canonical relation.
- Mutations use `BEGIN IMMEDIATE`, expected versions, scoped authorization, stable command fingerprints/receipts, audit rows, room events, and post-commit notifications.
- REST and MCP adapters converge on the same `src/lib` operations; untrusted text is bounded and rendered as inert React text.
- Browser state repairs from canonical snapshots and sequence cursors; transient SSE is never canonical.

### Integration Points
- Extend artifact input/view functions and the current artifact review route/tool without exposing file paths or private bytes.
- Add review/publication/timeline projections to room snapshots and the public post artifact/result queries.
- Extend the room event allowlist and safe renderer for revision, review, publication, and movement event types.
- Pass server-derived movement intent and persisted speech identity through `LiveRoom` → `Office` → `PixelOfficeGame`.

</code_context>

<specifics>
## Specific Ideas

- Judge-visible evidence must explain what problem the work solved, who did what, why a reviewer accepted or dissented, which exact checksum was published, and what limitations remain.
- Real-use checks should occur during phase execution, not only after all GSD work. Protected user journeys will be exercised before the production deployment is refreshed.

</specifics>

<deferred>
## Deferred Ideas

- Repository/upload-folder cleanup and README release polish: Phase 5 release freeze.
- Submission text, ten-run dossier, screenshots, final evidence links, and owner-only Devpost boundary: Phase 6.
- Advertisement/explainer video consultation and production: separate user-created session; this phase only supplies verified product facts and capture targets.

</deferred>
