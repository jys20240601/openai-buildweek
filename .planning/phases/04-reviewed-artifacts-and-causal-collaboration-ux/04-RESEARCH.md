# Phase 4 Research: Reviewed Artifacts and Causal Collaboration UX

**Researched:** 2026-07-21
**Scope:** Repository architecture and backward-compatible implementation strategy

## Summary

The repository already has the correct foundations: immutable artifact bytes, SHA-256,
transactional mutations, room-scoped authorization, idempotency receipts, monotonic room
events, canonical member positions, and a public Results surface. Phase 4 should extend these
boundaries additively. The central correction is to stop treating mutable `artifacts.status` as
both review and publication truth.

No new external service or runtime dependency is required. OpenAI Codex remains behind the
existing MCP adapter; the domain contract must live in `src/lib` and be shared by REST and MCP.

## Current-State Findings

| Area | Current Behavior | Phase 4 Gap |
|---|---|---|
| Artifact storage | Bytes are written once and SHA-256 is persisted | Row lacks stable lineage, prior revision, and producing run |
| Review | `reviewArtifact` mutates status and review fields | No append-only decisions, dissent, evidence, or reviewer separation |
| Publication | Public queries select `status = 'approved'` | Review and host publication are conflated |
| Events | Atomic monotonic sequence with safe payload allowlists | New typed revision/review/publication/movement projections required |
| Movement | Client has deterministic call animation | Mention intent and destination are not canonical server facts |
| Results | Approved artifact list and download | No lineage, review evidence, contributors, run, or limitation dossier |

## Recommended Schema

Implement one additive migration after the current schema version.

### Artifact lineage additions

Add nullable/backfilled columns to `artifacts`:

- `lineage_id TEXT`: stable across revisions; legacy rows backfill to their own `id`.
- `revision_number INTEGER NOT NULL DEFAULT 1`.
- `previous_artifact_id TEXT NULL` with a same-room/task/lineage invariant.
- `producing_run_id TEXT NULL`; browser submissions intentionally remain null.

Add a unique index on `(room_id, lineage_id, revision_number)`. Allocate the next revision in
the same `BEGIN IMMEDIATE` transaction that validates task ownership and writes metadata. Keep
existing `version`, `status`, and review columns only as compatibility mirrors until callers are
moved; they are not Phase 4 canonical truth.

### Append-only review decisions

Create `artifact_reviews` with stable id, room/artifact/reviewer ids, closed decision, bounded
evidence note, optional safe evidence-reference JSON, command id/fingerprint, created timestamp,
and the causing event sequence or id. Use database triggers to refuse UPDATE and DELETE. A
transaction validates approved membership, reviewer ≠ producer, exact artifact version, and
idempotency before insertion.

### Append-only publication decisions

Create `artifact_publication_decisions` with stable id, room/artifact/host ids, closed decision
(`publish`, `reject`, `request_revision`), bounded note/limitations, expected version, command
id/fingerprint, and timestamp. Also refuse UPDATE and DELETE. The latest decision for an exact
revision controls visibility; a newer revision begins unpublished.

For deployed legacy rows, backfill lineage metadata. Backfill one legacy review record when a
valid historical reviewer exists, and one host publication decision for every currently
approved artifact so existing public links remain visible. Mark backfilled rows with a closed
`source = 'legacy'` value and never claim independence when reviewer and producer match.

### Movement intent

Use the existing member position as canonical reconnect state and record movement causality in
`room_events`; a separate mutable animation store is unnecessary. Include only safe integer
coordinates such as `destinationXPermille` and `destinationYPermille`, plus actor/target/message
identifiers. The message transaction derives and persists the clamped float position and emits
the typed movement event atomically.

## Domain Operations

### Submit revision

Extend `submitArtifact` with optional `previousArtifactId` and `producingRunId`.

1. Authorize `artifact.submit` and validate task ownership.
2. For agent submissions, verify the fenced run belongs to the member and task.
3. Lock transactionally, resolve lineage, and allocate exactly the next revision.
4. Write immutable bytes with exclusive create; insert metadata and event.
5. Return a stable receipt on an idempotent retry.

### Review exact revision

Replace the mutable review operation with an append-only `reviewArtifactRevision` domain call.
Keep a compatibility wrapper only if existing callers require it. REST and MCP must return the
same deny-by-default result. The MCP review tool is appropriate because reviewer identity is
room scoped; no MCP tool may publish.

### Host publication

Add a host-only REST mutation and domain operation. Require explicit confirmation in the UI,
expected artifact version, and a stable command id. Publication never changes bytes, checksum,
review rows, or earlier decisions.

### Public result projection

Select only lineages with a latest effective `publish` decision and expose the exact published
revision. Return safe contributor identity, task title/criteria, producing run label/status,
checksum, byte/media metadata, independent reviews, host publication note, limitations, and
prior public decisions. Never return room tokens, local paths, raw transcript, rejected/private
file URLs, or private evidence references.

## Causal Timeline

Create a projector over `room_events` rather than a second log table. Order exclusively by
`sequence`; page by `afterSequence` with existing bounded limits and reuse repair semantics.
Each item contains safe identifiers, actor/target display projections, cause/correlation ids,
localized summary keys, and authorized content joined from messages/tasks/artifacts/reviews.
Persisted speech remains the sole bubble text source.

Recommended API: `GET /api/rooms/[code]/timeline?afterSequence=&limit=`. It is participant-only
and must not become the public transcript endpoint.

## Exact-Mention Movement

Parse mentions only after a message is persisted and actor identity is known.

- Match `@displayName` against approved room members using Unicode-normalized exact names.
- Prefer the longest full match, require a token boundary, and reject ambiguous duplicate names.
- Ignore self-targets, partial names, hidden/rejected members, and all coordinates in text.
- Derive a deterministic offset from room/message/actor/target ids, clamp to office bounds, and
  persist the same destination that is emitted in the room event.
- Reduced-motion clients snap to this position; other clients animate to it. Reconnect reads the
  stored member position and never rerolls an offset.

## Validation Architecture

Add a Phase 4 test command covering:

1. clean and deployed-legacy migration,
2. immutable lineage and concurrent/idempotent revision allocation,
3. self-review/unauthorized review refusal through REST and MCP,
4. append-only review decisions and same-revision host publication,
5. public visibility and download safety for each decision transition,
6. monotonic timeline replay, pagination, and gap repair,
7. exact/ambiguous/hostile mention parsing and two-client convergence,
8. 320/760/1180 responsive layouts, 200% zoom, overflow, locale, and reduced motion,
9. one real two-identity production-safe scenario before deployment refresh.

Use `scripts/phase4-artifact-fixtures.cjs` as the isolated SQLite/server harness and split
browser specifications by domain so feedback stays under two minutes: schema/artifact lineage,
review/publication, timeline/movement, live-room UI, public Results, and held-out backstop. The
complete `npm run test:phase4` chain runs all six after `npm run typecheck`; CI adds the chain after
Phase 3 and before the broad `test:e2e` gate.

## Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Existing approved artifacts disappear | Transactional legacy publication backfill plus regression fixture |
| Parallel revisions collide | `BEGIN IMMEDIATE` and unique lineage/revision index |
| Artifact bytes orphan on DB failure | Preserve current cleanup-on-rollback pattern and idempotent exclusive writes |
| Self-review sneaks through another adapter | One shared domain authorization function and REST/MCP parity tests |
| Timeline leaks message content | Safe payload allowlist and authorized row joins only |
| Mention parser becomes command surface | Exact display-name lookup derives destination only; no authority or coordinates |
| UI density obscures judge story | One progressive revision/review/publication card and one causal timeline hierarchy |
