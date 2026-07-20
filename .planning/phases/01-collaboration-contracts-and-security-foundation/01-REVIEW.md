---
phase: 01-collaboration-contracts-and-security-foundation
reviewed: 2026-07-20T11:07:20Z
depth: standard
files_reviewed: 47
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
findings:
  critical: 4
  warning: 6
  info: 0
  total: 10
status: issues_found
---

# Phase 01 Code Review

**Reviewed:** 2026-07-20T11:07:20Z  
**Depth:** standard  
**Files Reviewed:** 47  
**Status:** issues_found

## Summary

The phase establishes useful server-owned task and projection primitives, but it is not safe to ship as the collaboration/security foundation yet. Agent credentials can administer human credentials and finalize artifact approval, the browser cannot complete one advertised legal task transition, and repeated artifact review changes can commit without a corresponding causal audit event. Several UI paths also diverge from their canonical server state or from the locked accessibility contract.

## Narrative Findings (AI reviewer)

## Critical Issues

### CR-01 [BLOCKER]: Agent-scoped credentials can revoke human and sibling credentials

**Files:** `src/app/api/mcp/route.ts:46-59`, `src/lib/auth-store.ts:78-106`, `src/lib/collab-store.ts:350-368`  
**Issue:** `currentAgentUser` authenticates an `account-agent` credential with only `draft.write`, but the resulting MCP server registers `list_account_credentials` and `revoke_account_credential`. Likewise, every room principal, including a `room-agent`, receives `list_room_credentials` and `revoke_room_credential`. The backing revoke functions scope only by user/member ownership, not by the caller's credential class or a management scope, so an AI token can enumerate and revoke browser sessions, sibling agents, launches, or every credential with `all:true`. This breaks the required separation between account, browser, and room-agent capabilities and gives a compromised agent a direct human-session denial-of-service primitive.

**Fix:** Reserve credential enumeration and sibling/revoke-all operations for an interactive browser principal carrying a dedicated `credential.manage` scope. Do not register those MCP tools for account-agent or room-agent principals. If an agent needs disconnect support, expose only a self-revoke operation bound to the currently presented credential ID. Add negative tests proving account-agent and room-agent tokens cannot list or revoke browser/sibling credentials.

### CR-02 [BLOCKER]: Resident AI can cross the human artifact-approval boundary

**Files:** `src/app/api/mcp/route.ts:84-87`, `src/lib/collab-policy.ts:25-29`, `src/lib/collab-store.ts:596-602`, `src/components/live-room.tsx:481-499`, `public/wedig-agent.mjs:63-64`  
**Issue:** `review_room_artifact` is registered for every authenticated room credential. Authorization checks only the member's host role, so a host-owned `room-agent` can set an artifact to `approved`; the resident prompt explicitly tells it to do so. Approved artifacts are immediately returned by the public artifact query. Meanwhile, the active Live Room renders neither the already-implemented artifact submission handler nor human review controls. The only judge-visible automated path therefore lets AI perform the approval that makes an artifact public, contrary to the project's mandatory human approval boundary.

**Fix:** Enforce `auth.credentialClass === "browser"` (and a dedicated human-review capability) in the domain review command, not only in UI or MCP registration. Replace the agent tool with a non-authoritative review recommendation/proposal if AI review is desired. Render browser-only artifact submission/review controls in the Live Room, and add a test showing a host room-agent is denied while the host browser can approve and expose the artifact.

### CR-03 [BLOCKER]: The UI advertises a legal change-request transition that always fails

**Files:** `src/components/live-room.tsx:351-357`, `src/lib/collab-store.ts:160-163`, `src/lib/collab-store.ts:511-514`  
**Issue:** For a submitted task, the server returns `in_progress` in `allowedActions`, but the transition contract requires a non-empty change-request note. `transitionRoomTask` supplies a reason only for `cancelled` and `rejected`, so clicking the rendered “request changes” action always reaches `INVALID_INPUT`. This makes one of the eight canonical workflow edges unreachable from the primary UI. The same UI also substitutes a fixed generic sentence for terminal decisions instead of collecting the actual reason shown later on the task card.

**Fix:** Before `submitted -> in_progress`, collect a required change-request note and include it in the PATCH. Collect an explicit reason for reject/cancel as well. Keep the action pending only for the affected task and add UI-level tests that exercise change request, resubmission, rejection, and cancellation through the rendered controls rather than direct API calls.

### CR-04 [BLOCKER]: Artifact state can change without a corresponding append-only audit event

**Files:** `src/lib/collab-store.ts:665-675`, `src/lib/audit-store.ts:53-68`  
**Issue:** `reviewArtifact` updates the artifact on every call, but its audit request ID is deterministic from only artifact ID and decision. `appendAuditEvent` uses `INSERT OR IGNORE` and treats any matching `(room, action, outcome, requestId)` as replay without comparing payloads or preventing the mutation. An `approved -> rejected -> approved` sequence therefore commits the final approval while the second approval produces no new audit sequence; the newest ledger event still says rejected. Repeating the same decision also changes `reviewed_at` despite the MCP tool claiming idempotency.

**Fix:** Give artifact reviews an expected version and caller-supplied command ID, settle the command before mutating, and return the prior receipt for an exact replay. Every distinct accepted review transition must append a unique causal event in the same transaction. At minimum, reject incompatible reuse after comparing a stored fingerprint; do not derive idempotency identity solely from the desired decision. Add approve/reject/approve and concurrent replay tests that compare artifact state with ledger order.

## Warnings

### WR-01 [WARNING]: Audit pagination disappears on the next polling tick

**File:** `src/components/audit-panel.tsx:32-48`  
**Issue:** Loading with a cursor appends older events, but the one-second interval immediately calls `load()` without a cursor, replacing the entire array with the newest page and replacing the older cursor. A host can click “load more,” but those rows disappear within one second, making historical audit inspection effectively unusable.

**Fix:** Keep the loaded historical window and merge a refreshed head page by event ID/sequence, or separate head polling from cursor pagination. Preserve the oldest `nextCursor` until the user explicitly resets the history view. Add a test that advances fake time after loading page two and asserts both pages remain visible and deduplicated.

### WR-02 [WARNING]: Post and room projections diverge after a live mutation

**Files:** `src/components/post-detail.tsx:14-64`, `src/components/office.tsx:11-30`  
**Issue:** `PostDetail` renders the server-loaded `post.projection` in the post header, progress tab, and artifact tab. `Office` updates only its own local projection when Live Room polling observes task/artifact changes. After a transition, the simultaneously visible post panel remains stale until a full navigation/reload while the office shows the new value, violating the single canonical cross-surface presentation.

**Fix:** Hoist the live projection into `PostDetail` and update it from `LiveRoom`, or trigger a server-component refresh after accepted mutations. Pass the current value to every projection consumer. Add a test that opens the page first, performs a room mutation, and then compares post, office, progress, and artifact projection payloads without reloading.

### WR-03 [WARNING]: Cancelled tasks keep their owner visually “working” forever

**File:** `src/components/live-room.tsx:158-163`  
**Issue:** The fallback work-state projection excludes `approved` and `rejected` tasks but omits the canonical terminal state `cancelled`. When an otherwise idle member owns a cancelled task, every snapshot maps that member back to `working`, producing a false server-observed presence state.

**Fix:** Derive activity from an explicit active-state set (for example `queued`, `in_progress`, and `submitted`, according to the intended display semantics) or reuse the canonical terminal-state definition. Add cancellation coverage that asserts the member is no longer shown as working.

### WR-04 [WARNING]: A mention-driven call moves the player while an editable field has focus

**File:** `src/components/pixel-office-game.tsx:288-304`  
**Issue:** The editable-focus guard returns only when `targetSource !== "call"`. If a call target exists, the mole continues auto-moving while chat/input/select/contenteditable focus is active. This contradicts the locked interaction rule that all movement pauses during editable focus and resumes after blur, and can shift the game while the user is composing text.

**Fix:** Pause movement unconditionally while `typing()` is true, retaining the call target so it can resume after blur. Add a test that seeds a call, focuses chat, verifies position stays fixed, then blurs and verifies movement resumes.

### WR-05 [WARNING]: Reduced-motion changes do not stop Phaser movement or existing tweens

**File:** `src/components/pixel-office-game.tsx:124-130`, `src/components/pixel-office-game.tsx:183-191`, `src/components/pixel-office-game.tsx:288-306`  
**Issue:** The media-query listener updates a ref and label only. It does not kill tweens already running, and `animate` returns early when the moving flag is unchanged, so a tween started before the preference change continues indefinitely. Pointer/call/keyboard target movement also continues in reduced-motion mode; only idle roaming is disabled. The UI contract requires both decorative and functional stepped animation to stop.

**Fix:** Route preference changes into the scene, kill/reset every mole tween immediately, and either snap functional targets to their final state or suppress animated traversal while reduced motion is active. Cover both initial `reduce` and a runtime media-query toggle.

### WR-06 [WARNING]: Mention assignment can leave partial work and duplicate it on retry

**File:** `src/components/live-room.tsx:396-412`  
**Issue:** A mention command first persists chat and then creates target tasks in parallel without command IDs. If one task request fails, the chat and any successful tasks remain committed while the UI reports only a generic failure. Retrying the unchanged draft creates another chat message and duplicate tasks because the server generates fresh idempotency identities.

**Fix:** Give the overall command a stable client operation ID and each target a deterministic derived command ID. Prefer a server-side bulk command that commits the chat/task set atomically; otherwise use settled results, refresh immediately, and report exactly which assignments succeeded so retry targets only failures. Add a partial-failure/retry test.

---

_Reviewed: 2026-07-20T11:07:20Z_  
_Reviewer: the agent (gsd-code-reviewer)_  
_Depth: standard_
