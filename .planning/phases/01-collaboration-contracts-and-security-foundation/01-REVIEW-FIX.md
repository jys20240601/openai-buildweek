---
phase: 01-collaboration-contracts-and-security-foundation
fixed_at: 2026-07-20T12:35:43.849Z
review_path: .planning/phases/01-collaboration-contracts-and-security-foundation/01-REVIEW.md
iteration: 2
findings_in_scope: 3
fixed: 3
skipped: 0
status: all_fixed
---

# Phase 01: Code Review Fix Report

**Fixed at:** 2026-07-20T12:35:43.849Z  
**Source review:** `.planning/phases/01-collaboration-contracts-and-security-foundation/01-REVIEW.md`  
**Iteration:** 2

**Summary:**
- Findings in scope: 3
- Fixed: 3
- Skipped: 0

## Fixed Issues

### WR-01: Live projection synchronization stops outside the Office tab

**Files modified:** `src/components/post-detail.tsx`, `tests/phase1-cross-surface.spec.ts`  
**Commit:** `9e51bd5`  
**Status:** fixed: requires human verification  
**Applied fix:** Kept the Office-owned room projection subscription mounted independently of the selected detail tab. The regression now leaves Office for Progress before a peer/API mutation and verifies the post header, active Progress tab, and Artifacts projection update without reopening Office.

### WR-02: Ambiguous artifact submission retries create duplicate artifacts

**Files modified:** `src/components/live-room.tsx`, `tests/phase1-live-room-ui.spec.ts`  
**Commit:** `1c3e267`  
**Status:** fixed: requires human verification  
**Applied fix:** Retained one idempotency key and generated text filename for each normalized task/file/text operation until success, reconciled ambiguous failures with a room snapshot, and generated a new operation when normalized input changes. Lost-response coverage proves an unchanged retry reuses the same key and stores one artifact, while changed input receives a new key.

### WR-03: Room-agent credential REST denials surface as internal errors

**Files modified:** `src/app/api/rooms/[code]/credentials/route.ts`, `tests/phase1-credentials-audit.spec.ts`  
**Commit:** `8d30352`  
**Status:** fixed: requires human verification  
**Applied fix:** Required `credential.manage` in both credential REST route entry points so room-agent calls return the shared stable 403 response and append `authorization.denied` audit records before any list or mutation. Direct GET/DELETE coverage verifies both credentials remain active and no revocation event is recorded.

## Verification

- Focused tests for each finding passed individually: 1/1 for WR-01, 1/1 for WR-02, and 1/1 for WR-03.
- Combined iteration-two targeted Playwright regression set passed: 3/3.
- `npm run typecheck` passed.
- `npm run build` passed.

---

_Fixed: 2026-07-20T12:35:43.849Z_  
_Fixer: the agent (gsd-code-fixer; generic-agent workaround)_  
_Iteration: 2_
