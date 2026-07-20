---
phase: 02
slug: durable-event-replay-and-trigger-engine
status: approved
shadcn_initialized: false
preset: none
created: 2026-07-20
reviewed_at: 2026-07-20
---

# Phase 2 — UI Design Contract

> Phase 2 makes durable replay and agent-run truth visible without turning WeDig's pixel office into an operations console.

## Experience Principle

- Preserve the existing cream-paper, forest-green, lime, square-card, hard-shadow, and pixel-mole identity.
- Server event/run/lease facts are authoritative. Animation, presence, or client timers never imply working state.
- Participants see plain-language connection/recovery state. Raw cursors, fence generations, receipts, and correlation IDs stay in host diagnostics and tests.
- New UI must not extend Phase 1 debt: all chrome uses locale keys, spacing uses the declared scale, and every control is at least 44×44px.

## Design System

| Property | Value |
|---|---|
| Tool | none |
| Preset | not applicable |
| Component library | none; extend `LiveRoom` and existing plain CSS |
| Icon library | none; text labels plus existing pixel-mole assets |
| Font | `Galmuri11` body, `Galmuri9` metadata, `Galmuri14` headings |
| Shape | Square/low-radius cards, 2px dark borders, hard pixel shadows |
| Motion | Existing stepped office motion; run-state changes ≤200ms and disabled under reduced motion |

## Spacing Scale

All new Phase 2 rules use multiples of four.

| Token | Value | Usage |
|---|---:|---|
| xs | 4px | Status dot and label gap |
| sm | 8px | Inline metadata and compact row gap |
| md | 16px | Row/card padding |
| lg | 24px | Panel padding and desktop sections |
| xl | 32px | Desktop grid gap |
| 2xl | 48px | Major section break |
| 3xl | 64px | Page-level break only |

Exceptions: 44px minimum interactive width/height is an accessibility target, not a spacing token.

## Typography

| Role | Size | Weight | Line Height |
|---|---:|---:|---:|
| Label / HUD | 12px | 700 | 1.35 |
| Body | 16px | 400 | 1.6 |
| Heading | 28px | 700 | 1.2 |
| Display / state number | 48px | 700 | 1.05 |

- Run IDs, timestamps, and diagnostic values use `Galmuri9`, `overflow-wrap:anywhere`, and never shrink below 12px.
- State is always written as text and may not rely on color, weight, motion, or pixel art alone.

## Color

| Role | Value | Usage |
|---|---|---|
| Dominant (60%) | `#F3F1E9` | Page background |
| Secondary (30%) | `#FFFEF9` | Run/replay cards and lists |
| Primary ink | `#1D2922` | Text and strong borders |
| Brand green | `#183C2D` | Selected view and primary host action |
| Accent lime (10%) | `#C8F169` | One primary action, connected state, active run |
| Informational blue | `#3E6F81` | Replay/repair and neutral diagnostics |
| Warning amber | `#D3AA45` | Lease expiring, blocked, retrying |
| Destructive | `#9D413B` | Failed, cancelled, expired, denied controls |
| Focus ring | `#BCEB61` | 3px external keyboard focus ring |

Accent lime is reserved for one primary action per panel, confirmed connection, and a server-active lease. Idle/offline never uses lime.

## Visual Hierarchy

1. The shared pixel office and chat remain the primary focal point.
2. The replay/repair banner is a narrow contextual strip above room content, with status text before its single recovery action.
3. The run monitor is secondary: member and task/cause read before state, lease health, time, and terminal reason; diagnostics remain collapsed.

## Surface Contract

### Participant Replay Status

- A compact banner above the room content shows `연결됨`, `다시 연결 중`, or `방 상태 복구 중` with the last successful sync time.
- Reconnecting preserves rendered canonical state and unsent input. Repairing disables protected mutations until the replacement snapshot is applied.
- Successful repair announces `최신 방 상태로 복구했어요.` through `aria-live="polite"`; raw cursor values are absent.
- Unauthorized/removed/revoked responses clear protected content exactly as in Phase 1 and do not retry forever.

### Run Monitor

- A host sees the bounded newest-first queue/history for every room member. A participant sees only their own run rows plus aggregate active/terminal counts; other members' diagnostics and reasons remain hidden.
- Each row contains member, task/cause, one of ten server states, lease health, last event time, and allowlisted terminal reason.
- State labels are localized as `대기`, `확보`, `작업 중`, `막힘`, `검토 중`, `완료`, `취소`, `실패`, `만료`, `오프라인`.
- Active rows may expose `AI 작업 중단` or `실행 다시 시도` only when returned by server `allowedActions`; both use explicit confirmation and expected version.
- An expandable `진단 정보` disclosure may show redacted run/event IDs, cursor, receipt, and fence generation to the host. It never shows tokens, prompts, chat bodies, private reasoning, raw tool output, or local paths.

### Pixel Office Truth

- A mole is `작업 중` only while the server reports an active `running` or `reviewing` run with a valid lease.
- `queued` and `claimed` use text/HUD state without work animation. `offline`, `expired`, and terminal states stop decorative working motion.
- Reconnect does not fabricate online/working state; the last canonical state remains visibly stale until replay or repair succeeds.

### Responsive Layout

- At ≥1180px, the host monitor may form a right column beside the office with a 360–480px width.
- At 760px, it stacks beneath the office; row metadata wraps into two lines without horizontal page overflow.
- At 320px and 200% zoom, rows become one column, diagnostic values wrap anywhere, and actions wrap below content while preserving 44×44px targets.
- Run history owns its vertical scroll region so 50 rows and 4,000-character safe terminal text cannot displace room controls.

## Interaction and Feedback

| Situation | Required behavior |
|---|---|
| Initial durable replay | Preserve room shell; show three non-animated skeleton rows and `방 변경 기록을 불러오는 중…` |
| Reconnect | Keep canonical content and unsent input; show `다시 연결 중이에요. 입력 내용은 보관했어요.` |
| Repair required | Disable mutations; show `변경 기록이 이어지지 않아 최신 방 상태를 복구하고 있어요.` |
| Repair complete | Replace derived state from snapshot, resume deltas, announce `최신 방 상태로 복구했어요.` |
| Empty run queue | Show `아직 시작된 에이전트 작업이 없어요.` and no fabricated sample rows |
| Run mutation pending | Disable only that row's action group; keep row and context visible |
| Stale fence/version | Reload row and show `다른 연결이 먼저 작업 상태를 바꿨어요. 최신 상태를 불러왔어요.` |
| Lease expiring | Amber label `연결 확인 중`; do not claim failure before server expiry |
| Terminal state | Keep immutable state/reason/time visible; no celebratory animation for failed/cancelled/expired |
| Unauthorized diagnostics | Return the standard denial state; render no hidden/empty diagnostics shell |

## Copywriting Contract

All Korean literals below are canonical UTF-8. English locale keys must be added in the same change; user-authored content is never translated.

| Element | Korean copy |
|---|---|
| Panel heading | `에이전트 실행` |
| Primary recovery CTA | `최신 상태로 복구` |
| Connection retry CTA | `연결 다시 시도` |
| Run retry CTA | `실행 다시 시도` |
| Run stop CTA | `AI 작업 중단` |
| Empty state heading | `아직 시작된 에이전트 작업이 없어요.` |
| Empty state body | `작업 배정이나 직접 호출이 생기면 여기에 표시돼요.` |
| Reconnect state | `다시 연결 중이에요. 입력 내용은 보관했어요.` |
| Repair state | `변경 기록이 이어지지 않아 최신 방 상태를 복구하고 있어요.` |
| Repair success | `최신 방 상태로 복구했어요.` |
| Load error | `실행 기록을 불러오지 못했어요. 다시 시도해 주세요.` |
| Stop confirmation | `이 에이전트 작업을 중지할까요? 진행 중인 연결은 더 이상 결과를 제출할 수 없어요.` |
| Stop confirmation action | `이 실행 중단` |
| Stop confirmation escape | `작업으로 돌아가기` |
| Retry confirmation | `이 작업을 새 실행으로 다시 대기열에 넣을까요?` |
| Diagnostics disclosure | `진단 정보` |

## UI Considerations

Applicable state considerations resolved: 21 element-category pairs aggregated below — 12 covered, 9 backstop, 0 unresolved.

| Category | Element(s) | Status | Resolution / Reason |
|---|---|---|---|
| empty | Run queue/history | covered | Empty monitor renders the documented empty heading/body and no fabricated rows. |
| loading | Replay banner, run monitor | covered | Initial load preserves the shell and renders three non-animated skeleton rows with documented copy. |
| error | Replay banner, run monitor | covered | Retryable errors preserve context and show one retry; authorization errors clear protected content. |
| populated | Run queue/history | covered | Typical rows show member, cause, state, lease health, last event, and terminal reason. |
| partial | Run rows, repair state | covered | Missing optional cause/reason is labeled unavailable; partial deltas trigger explicit snapshot repair. |
| zero-one-many | Run queue/history | covered | Zero uses empty copy; one and many retain the same bounded row hierarchy and count semantics. |
| overflow | Run queue/history, diagnostics | backstop | Playwright verifies 50 rows and 4,000-character safe text remain panel-scrolled without page overflow at 320/760/1180. |
| long-text | Run cause/reason/diagnostic values | backstop | Playwright verifies wrapping/reflow at 320/760/1180 and 200% zoom with 44×44px actions preserved. |

## Accessibility Contract

- All controls are native buttons/disclosures with visible focus and at least 44×44px target size.
- Connection and run transitions announce through `aria-live="polite"`; denial/failure uses `role="alert"` without repeated announcements.
- Queue semantics use a heading plus list/table labels that remain meaningful in one-column mobile layout.
- Reduced motion disables state-change animation and mole work motion; textual state still changes immediately.

## Registry Safety

| Registry | Blocks Used | Safety Gate |
|---|---|---|
| shadcn official | none | not applicable |
| third party | none | no registry code authorized |

## Checker Sign-Off

- [x] Dimension 1 Copywriting: PASS
- [x] Dimension 2 Visuals: PASS
- [x] Dimension 3 Color: PASS
- [x] Dimension 4 Typography: PASS
- [x] Dimension 5 Spacing: PASS
- [x] Dimension 6 Registry Safety: PASS

**Approval:** approved 2026-07-20
