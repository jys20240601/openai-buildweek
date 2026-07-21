# Phase 4 Pattern Map

**Mapped:** 2026-07-21

## Implementation Anchors

| New Responsibility | Follow This Existing Pattern | Primary Files |
|---|---|---|
| Additive schema and backfill | Numbered transactional migrations with compatibility columns | `src/lib/db.ts` |
| Immutable revision write | Artifact exclusive file write + transaction + cleanup on failure | `src/lib/collab-store.ts` |
| Append-only review/publication | Audit/event insertion with expected version and receipts | `src/lib/collab-store.ts`, `src/lib/room-event-store.ts` |
| REST authorization/errors | Shared body/authorize/fail/caught adapter | `src/app/api/rooms/_shared.ts`, `src/app/api/rooms/**/route.ts` |
| MCP parity | Request-scoped registration over the same domain operation | `src/app/api/mcp/route.ts` |
| Cursor timeline | Existing event range/repair/ack sequence contract | `src/lib/room-event-store.ts`, event routes |
| Canonical movement | Persisted member coordinates projected through office components | `src/components/live-room.tsx`, `office.tsx`, `pixel-office-game.tsx` |
| Public dossier | Server-safe post artifact projection and download boundary | `src/lib/collab-store.ts`, `post-artifacts.tsx`, public routes |
| Localization | Closed `MessageKey` map used by client chrome | `src/lib/i18n.ts` |
| Responsive UI | Existing cream/forest/lime panels and Phase 3 E2E fixtures | `src/app/live-room.css`, `tests/phase3-ui.spec.ts` |

## Required Data Flow

```text
producer identity + owned task/run
  -> immutable artifact revision + artifact.revision_submitted event
  -> different approved reviewer + append-only review event
  -> human host + append-only publication decision
  -> safe public result dossier for exact published revision

persisted message + exact approved @displayName
  -> server-derived movement destination + canonical member position
  -> movement event in room sequence
  -> same animation/reconnect position in every browser
```

## Boundaries to Preserve

- Transport code validates and serializes; domain authorization and persistence remain in
  `src/lib`.
- SQLite and artifact disk are canonical. SSE, browser state, and Phaser tweens are projections.
- Room event payloads carry only closed safe metadata, never chat bodies, file paths, secrets,
  raw tool logs, or private reasoning.
- Agent review may use MCP; public publication remains a human host REST/UI action.
- Existing `artifacts.status` may mirror compatibility state but cannot decide independent review
  or public visibility after the migration.
- No third-party component or observability dependency is introduced for this phase.

## Test Placement

| Concern | Suggested Test Surface |
|---|---|
| Migration/backfill and append-only triggers | Node/Playwright setup with isolated SQLite fixture |
| Domain authority, lineage, races, idempotency | API E2E plus direct DB assertions |
| REST/MCP parity | Existing MCP smoke patterns and room API fixtures |
| Public dossier/download safety | Browser/API tests on post Results tab |
| Timeline replay and reconnect convergence | Two-page Playwright scenario |
| Mention movement and reduced motion | Deterministic browser fixture with canonical position assertion |
| Responsive/i18n/overflow | Phase 3 UI pattern at 320/760/1180 and 200% zoom |

## Non-Goals

- Do not add a second event log, message bus, ORM, agent framework, or public transcript.
- Do not rewrite historical artifact bytes or erase the legacy status columns in this milestone.
- Do not expose model reasoning, filesystem paths, or rejected/private file content.
- Do not move repository cleanup, deployment durability, ten-run evaluation, Devpost ownership,
  or video production into Phase 4.

