---
phase: 01-collaboration-contracts-and-security-foundation
fixed_at: 2026-07-20T12:00:07.359Z
review_path: .planning/phases/01-collaboration-contracts-and-security-foundation/01-REVIEW.md
iteration: 1
findings_in_scope: 10
fixed: 10
skipped: 0
status: all_fixed
---

# Phase 01: Code Review Fix Report

**Fixed at:** 2026-07-20T12:00:07.359Z  
**Source review:** `.planning/phases/01-collaboration-contracts-and-security-foundation/01-REVIEW.md`  
**Iteration:** 1

**Summary:**
- Findings in scope: 10
- Fixed: 10
- Skipped: 0

## Fixed Issues

### CR-01: Agent credentials could manage browser and sibling credentials

**Files modified:** `src/lib/collab-policy.ts`, `src/lib/collab-store.ts`, `src/lib/auth-store.ts`, `src/app/api/auth/credentials/route.ts`, `src/app/api/mcp/route.ts`, `tests/phase1-credentials-audit.spec.ts`  
**Commit:** `1731031`  
**Status:** fixed: requires human verification  
**Applied fix:** Added a browser-only `credential.manage` capability, enforced it at account and room boundaries, and removed credential-management tools from agent MCP surfaces. Negative room-agent and account-agent coverage proves credentials cannot be listed or revoked across sessions.

### CR-02: Resident AI bypassed the human artifact publication boundary

**Files modified:** `src/lib/collab-policy.ts`, `src/app/api/mcp/route.ts`, `public/wedig-agent.mjs`, `src/components/live-room.tsx`, `tests/phase1-live-room-ui.spec.ts`, `tests/live-room.spec.ts`  
**Commits:** `f1c6c59`, `ab63554`  
**Status:** fixed: requires human verification  
**Applied fix:** Restricted `artifact.review` to browser principals, removed the MCP review tool, changed the resident prompt to recommendations only, and rendered browser submission plus explicit human-host review controls. Tests prove a host room-agent is denied while the host browser can approve and publish.

### CR-03: Rendered task transitions omitted required human reasons

**Files modified:** `src/components/live-room.tsx`, `tests/phase1-live-room-ui.spec.ts`  
**Commit:** `fe56ec4`  
**Status:** fixed: requires human verification  
**Applied fix:** Added per-task reason inputs and context-aware action labels, then sent the entered reason for change requests, rejection, and cancellation. A rendered-control test covers change request, resubmission, rejection, and cancellation end to end.

### CR-04: Artifact mutation and append-only audit order could diverge

**Files modified:** `src/lib/db.ts`, `src/lib/collab-store.ts`, `src/app/api/rooms/[code]/artifacts/[artifactId]/review/route.ts`, `src/components/live-room.tsx`, artifact-review call sites under `tests/`  
**Commit:** `c8c14e0`  
**Status:** fixed: requires human verification  
**Applied fix:** Added artifact versions and persisted review-command receipts keyed by caller command ID and fingerprint. Review settlement now occurs before mutation in one transaction; exact replay returns the original receipt, incompatible reuse conflicts, and each accepted transition appends a uniquely causal audit event. Approve/reject/approve and concurrent replay tests compare final state with ledger order.

### WR-01: Audit polling discarded the loaded history window

**Files modified:** `src/components/audit-panel.tsx`, `tests/phase1-ui-states.spec.ts`  
**Commits:** `3dc9aa9`, `d6f3481`  
**Status:** fixed: requires human verification  
**Applied fix:** Merged refreshed head events by ID and sequence, preserved the oldest cursor, and let an explicit history request supersede an in-flight head poll without disabling pagination on every tick. Fake-time coverage retains both pages and deduplicates refreshed events.

### WR-02: Post and room projections diverged after live mutation

**Files modified:** `src/components/post-detail.tsx`, `src/components/office.tsx`, `tests/phase1-cross-surface.spec.ts`  
**Commit:** `22662ac`  
**Status:** fixed: requires human verification  
**Applied fix:** Hoisted the current collaboration projection into `PostDetail` and propagated room snapshots back from `Office` to the post header, progress tab, and artifact tab. Cross-surface coverage verifies all visible projections update without reload.

### WR-03: Cancelled task owners remained visually working

**Files modified:** `src/components/live-room.tsx`, `tests/phase1-live-room-ui.spec.ts`  
**Commit:** `742dede`  
**Status:** fixed: requires human verification  
**Applied fix:** Replaced the negative terminal-state filter with the explicit active-state set `queued`, `in_progress`, and `submitted`. Cancellation coverage confirms the assigned member is no longer shown as working.

### WR-04: Mention calls moved the player during editable focus

**Files modified:** `src/components/pixel-office-game.tsx`, `tests/phase1-live-room-ui.spec.ts`  
**Commit:** `15b060a`  
**Status:** fixed: requires human verification  
**Applied fix:** Made editable focus pause every controlled movement source while retaining the call target. The browser test seeds a call, verifies a fixed position while chat is focused, then verifies movement resumes after blur.

### WR-05: Runtime reduced-motion changes left Phaser motion active

**Files modified:** `src/components/pixel-office-game.tsx`, `tests/phase1-live-room-ui.spec.ts`  
**Commit:** `7817922`  
**Status:** fixed: requires human verification  
**Applied fix:** Added a live reduced-motion bridge into the Phaser scene, killed and reset every mole tween immediately, snapped functional destinations, and suppressed subsequent traversal while reduction is active. Initial-reduce and runtime-toggle tests pass.

### WR-06: Mention assignment could partially persist and duplicate on retry

**Files modified:** `src/lib/db.ts`, `src/lib/collab-store.ts`, `src/app/api/rooms/[code]/mention-assignments/route.ts`, `src/components/live-room.tsx`, `tests/phase1-credentials-audit.spec.ts`, `tests/phase1-live-room-ui.spec.ts`  
**Commits:** `d77e80d`, `d7d0661`  
**Status:** fixed: requires human verification  
**Applied fix:** Added an atomic server-side mention-assignment command with a stable operation ID, deterministic per-target task identity, stored fingerprint/receipt, and one transaction for chat plus tasks. Mixed-target failure rolls back fully; a lost-response retry reuses the operation and produces one message and one task.

## Verification

- `npm run build` — passed.
- `npm run typecheck` — passed after the build, sequentially to avoid `.next/types` regeneration races.
- Related Playwright regression set — 41/43 passed together; the two timing-sensitive cases were stabilized and rerun together, 2/2 passed, covering all 43 related tests.
- Focused tests were run for every finding before its commit.
- Supplemental aggregate stabilization commit: `4fedac7`.

---

_Fixed: 2026-07-20T12:00:07.359Z_  
_Fixer: the agent (gsd-code-fixer; generic-agent workaround)_  
_Iteration: 1_
