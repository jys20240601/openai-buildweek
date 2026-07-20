---
phase: 01-collaboration-contracts-and-security-foundation
reviewed: 2026-07-20T12:21:35Z
depth: standard
files_reviewed: 49
files_reviewed_list:
  - package.json
  - playwright.config.ts
  - public/wedig-agent.mjs
  - scripts/phase1-db-fixtures.cjs
  - src/app/api/auth/credentials/route.ts
  - src/app/api/mcp/route.ts
  - src/app/api/rooms/_shared.ts
  - src/app/api/rooms/[code]/audit/route.ts
  - src/app/api/rooms/[code]/credentials/route.ts
  - src/app/api/rooms/[code]/events/route.ts
  - src/app/api/rooms/[code]/tasks/route.ts
  - src/app/api/rooms/[code]/tasks/[taskId]/route.ts
  - src/app/game.css
  - src/app/globals.css
  - src/app/live-room.css
  - src/app/me/page.tsx
  - src/app/page.tsx
  - src/app/posts/[slug]/page.tsx
  - src/app/posts/[slug]/result/page.tsx
  - src/components/audit-panel.tsx
  - src/components/board.tsx
  - src/components/credential-panel.tsx
  - src/components/language-toggle.tsx
  - src/components/live-room.tsx
  - src/components/locale-provider.tsx
  - src/components/office.tsx
  - src/components/pixel-office-game.tsx
  - src/components/post-artifacts.tsx
  - src/components/post-detail.tsx
  - src/components/projection-panel.tsx
  - src/components/result-view.tsx
  - src/lib/audit-store.ts
  - src/lib/auth-store.ts
  - src/lib/collab-policy.ts
  - src/lib/collab-projection.ts
  - src/lib/collab-store.ts
  - src/lib/credential-store.ts
  - src/lib/db.ts
  - src/lib/i18n.ts
  - src/lib/post-store.ts
  - tests/live-room.spec.ts
  - tests/phase1-credentials-audit.spec.ts
  - tests/phase1-cross-surface.spec.ts
  - tests/phase1-governance.spec.ts
  - tests/phase1-live-room-ui.spec.ts
  - tests/phase1-ui-states.spec.ts
  - tests/phase1-workflow-projection.spec.ts
  - src/app/api/rooms/[code]/artifacts/[artifactId]/review/route.ts
  - src/app/api/rooms/[code]/mention-assignments/route.ts
findings:
  critical: 0
  warning: 3
  info: 0
  total: 3
status: issues_found
---

# Phase 01 Code Review

Reviewed: 2026-07-20T12:21:35Z
Depth: standard
Files reviewed: 49
Status: issues found
Review mode: gsd-code-reviewer generic-agent workaround

## Summary

The iteration-two fixes close all four prior critical findings and five of the six prior warnings. The former cross-surface projection warning is only conditionally fixed: synchronization works while the Office tab is mounted, but stops on the other tabs. Two additional robustness gaps remain in newly exposed artifact submission and credential-denial paths.

The supplied verification result (`npm test`, 53/53 passing) is acknowledged, but the passing suite does not exercise the three paths below.

## Narrative Findings (AI reviewer)

## Warnings

### WR-01 [WARNING]: Live projection synchronization stops outside the Office tab

**Files:** `src/components/post-detail.tsx:55`, `src/components/office.tsx:19`, `tests/phase1-cross-surface.spec.ts:249`

**Issue:** `PostDetail` conditionally mounts `Office` only while the Office tab is selected (`src/components/post-detail.tsx:55-65`). `Office` is the sole owner of the room snapshot callback that updates the parent projection (`src/components/office.tsx:19-23`). Switching to Progress or Artifacts therefore unmounts the live room polling/SSE path. A peer or resident agent can mutate the room while those tabs are visible, leaving the post header and selected projection stale until the user returns to Office. The cross-surface test mutates the room while Office is still mounted and only then switches tabs (`tests/phase1-cross-surface.spec.ts:249-264`), so it does not cover this recurrence of the prior projection finding.

**Fix:** Keep a lightweight room-projection subscription in a tab-independent parent/hook, or keep the synchronization owner mounted independently of the visible tab. Add a test that switches away from Office, performs a peer/API mutation, and verifies the header and active tab update without reopening Office.

### WR-02 [WARNING]: Ambiguous artifact submission retries create duplicate artifacts

**Files:** `src/components/live-room.tsx:384`, `src/lib/collab-store.ts:674`

**Issue:** Every `submitArtifact` attempt creates a fresh `idempotencyKey` with `clientId()` (`src/components/live-room.tsx:384-400`). If the server commits but the response is lost, the catch path leaves the selected inputs available for retry; the next click uses a new key. The store deduplicates only the same member/key pair (`src/lib/collab-store.ts:674-690`), so the retry creates a second pending artifact instead of recovering the first submission. This is now judge-visible because the fixed UI renders artifact submission, but no lost-response artifact test covers it.

**Fix:** Retain a stable artifact operation key for the normalized task/file/text submission until success or an input change, and reconcile an ambiguous failure with a snapshot before allowing a new operation. Add a lost-response retry test that proves only one artifact is stored.

### WR-03 [WARNING]: Room-agent credential REST denials surface as internal errors

**Files:** `src/app/api/rooms/[code]/credentials/route.ts:8`, `src/lib/collab-store.ts:354`, `src/lib/collab-policy.ts:28`, `tests/phase1-credentials-audit.spec.ts:207`

**Issue:** Both credential route methods call default room authorization and then invoke domain methods that require `credential.manage` (`src/app/api/rooms/[code]/credentials/route.ts:8-21`). A room-agent bearer therefore passes the default read check, then `roomCredentials` or `revokeRoomCredential` throws at the policy boundary (`src/lib/collab-store.ts:354-373`; `src/lib/collab-policy.ts:28-31`). Neither method catches that failure, so a valid denial escapes as an unhandled 500 rather than the stable 403 response and shared authorization-denied audit path. The current negative coverage checks only that credential tools are absent from MCP (`tests/phase1-credentials-audit.spec.ts:207-208`), not direct REST access. Credential mutation remains blocked, so this is an error-handling and observability warning rather than a security blocker.

**Fix:** Authorize both route methods with `authorize(request, code, "credential.manage")`, or translate domain failures through the shared `caught` helper. Add direct room-agent GET and DELETE tests that expect 403 and verify no credential state changes.

---

_Reviewed: 2026-07-20T12:21:35Z_
_Reviewer: the agent (gsd-code-reviewer; generic-agent workaround)_
_Depth: standard_
