---
phase: 01
slug: collaboration-contracts-and-security-foundation
status: approved
shadcn_initialized: false
preset: none
created: 2026-07-20
---

# Phase 01 — UI Design Contract

> Phase 1 makes authority, canonical task state, credential revocation, and audit outcomes visible without turning WeDig's playful pixel office into an admin dashboard.

## Experience Principle

- Keep the existing cream-paper, forest-green, lime, and pixel-mole identity. Security state appears as compact game HUD feedback and plain-language cards.
- A surface may request an action, but only the returned server projection decides membership, progress, completion, and legal task state.
- Show the user what happened and the next safe action. Never render raw credentials, hashes, stack traces, model reasoning, or private audit payloads.
- Every protected mutation has one visible pending state and one stable success or denial result. Repeated clicks are disabled while pending.

## Design System

| Property | Value |
|----------|-------|
| Tool | none |
| Preset | not applicable |
| Component library | none; extend the existing project components and CSS |
| Icon library | none; use existing pixel-mole assets plus text labels, never emoji alone for meaning |
| Font | Inter / system sans for UI; `ui-monospace` for state codes, timestamps, percentages, and audit metadata |
| Shape | Existing square/low-radius cards, 1px borders, hard pixel shadows; no glassmorphism |
| Motion | Existing stepped pixel movement only; state feedback ≤700ms and disabled under `prefers-reduced-motion` |

## Spacing Scale

All new or modified Phase 1 surfaces use these multiples of four.

| Token | Value | Usage |
|-------|-------|-------|
| xs | 4px | Status dots, icon-to-label gap |
| sm | 8px | Compact controls, inline metadata |
| md | 16px | Card internals, field groups |
| lg | 24px | Panels and desktop sections |
| xl | 32px | Major grid gaps |
| 2xl | 48px | Page section separation |
| 3xl | 64px | Hero separation on wide screens only |

Exceptions: 44px minimum interactive height is an accessibility target, not a spacing token.

## Typography

| Role | Size | Weight | Line Height |
|------|------|--------|-------------|
| Label / HUD | 12px | 700 | 1.35 |
| Body | 16px | 400 | 1.6 |
| Heading | 28px | 700 | 1.2 |
| Display / state number | 48px | 700 | 1.05 |

- Korean copy must wrap by word and remain readable at 200% zoom. IDs and request codes use `overflow-wrap:anywhere`.
- Do not communicate membership, task, or credential state through weight, color, or pixel art alone; pair it with explicit text.

## Color

| Role | Value | Usage |
|------|-------|-------|
| Dominant (60%) | `#F3F1E9` | Page background and breathing space |
| Secondary (30%) | `#FFFEF9` | Cards, forms, audit rows, canonical projection panels |
| Primary ink | `#1D2922` | Text and strong borders |
| Brand green | `#183C2D` | Navigation, selected tabs, primary actions, approved state |
| Accent lime (10%) | `#C8F169` | Current canonical progress, one primary CTA, connected-agent emphasis |
| Informational blue | `#3E6F81` | Pending, version, and neutral system information |
| Warning amber | `#D3AA45` | Expiring credentials, unmet completion gates, stale state |
| Destructive | `#9D413B` | Reject, remove, revoke, and denied/error status only |
| Focus ring | `#BCEB61` | 3px external keyboard focus ring with dark offset |

Accent lime is reserved for the single primary action in a region, canonical progress fill, active office agent, and successful connection confirmation. Destructive red never represents ordinary inactivity.

## Surface Contract

### Membership and Assignment

- Pending requests appear to the host in a counted card with collaborator name, selected AI labels, request time, and separate `승인` / `거절` actions.
- Non-host pending users see only `호스트 승인 대기 중`, automatic status refresh, and `요청 취소`; protected room data is not rendered behind the gate.
- Removed, rejected, expired, or revoked users immediately leave protected content and see a denial card with a safe return path.
- Assignee controls list approved active members only. If the selected member becomes invalid, submission fails without optimistic UI mutation and the list refreshes.

### Task State and Canonical Progress

- Task cards show owner, acceptance criteria, dependencies, canonical state, version, and terminal reason where applicable.
- Legal action buttons are derived from the returned transition affordances. Disabled transitions remain absent rather than inviting a guaranteed error.
- Board, post, office, Results, and My Page render the same percentage and completion label from one projection response. They never calculate or persist progress in `localStorage`.
- The progress panel names unmet gates (`필수 작업`, `작업물`, `독립 검토`, `호스트 게시 승인`) so 100% task progress cannot visually imply publication readiness.
- On a stale version conflict, retain the user's draft, reload canonical state, and show `다른 참여자가 먼저 변경했습니다. 최신 상태를 불러왔어요.`

### Credentials and Revocation

- A `연결 관리` panel groups browser, account AI, room AI, launch, and future run sessions. Each row shows device/label, capability class, scope summary, created/last-used/expiry time, and status.
- Raw token values are never displayed after their one-time issuance flow. Lists expose redacted identifiers only.
- `이 연결 해제` revokes one session. A wider `모든 연결 해제` is visually separated, destructive, and requires explicit confirmation naming the scope.
- After success, the revoked row becomes `해제됨` immediately from the server response; other sessions remain active and visibly unchanged.

### Host Audit

- A host-only `활동 기록` panel uses newest-first paginated rows with action, actor, credential class, target, outcome, server timestamp, and request ID.
- Expandable details show redacted before/after state and version. Chat bodies, artifacts, model/tool output, secrets, hashes, and chain-of-thought are never shown.
- Filters may narrow by action and outcome but never modify or delete entries. There is no edit/delete affordance.
- Non-hosts receive neither the audit tab nor audit rows. A direct unauthorized request resolves to the standard denial state.

## Interaction and Feedback

| Situation | Required behavior |
|-----------|-------------------|
| Loading initial protected data | Preserve page shell; show three non-animated skeleton rows and `작업실 상태를 확인하는 중…` |
| Protected mutation pending | Disable only the affected action group, retain context, label button `처리 중…` |
| Success | Replace the affected row/projection with server response; announce concise confirmation through `aria-live="polite"` |
| Policy denial | No optimistic mutation; show `이 작업을 수행할 권한이 없습니다.` plus `최신 권한 확인` or safe navigation |
| Credential expired/revoked | Stop retry loops, clear protected data, show which connection ended without exposing its token |
| Network/retryable error | Keep draft/input, show `연결이 불안정합니다. 다시 시도해 주세요.` and one retry button |
| Empty collection | Render the contracted empty card, not an empty frame or fabricated sample data |
| Concurrent/stale update | Reload canonical row, preserve unsent text, show the stale-state message above |

## Copywriting Contract

Use short, direct Korean with a light mole-game tone only in non-critical success copy. Security, destructive, and error copy stays literal.
All Korean literals in this table are canonical UTF-8 text. Mojibake is a blocking implementation defect, not acceptable alternate copy.

| Element | Copy |
|---------|------|
| Primary CTA | `참여 승인` / `작업 만들기` / `변경 저장` according to the action |
| Pending membership heading | `호스트 승인 대기 중` |
| Empty task heading | `아직 배정된 작업이 없어요` |
| Empty task body | `호스트가 작업을 만들면 이곳에 바로 나타납니다.` |
| Empty audit heading | `아직 기록된 중요 활동이 없어요` |
| Empty credential heading | `연결된 AI 세션이 없어요` |
| Generic policy error | `이 작업을 수행할 권한이 없습니다. 멤버십과 연결 상태를 확인해 주세요.` |
| Retryable error | `연결이 불안정합니다. 입력 내용은 보관했어요. 다시 시도해 주세요.` |
| Stale state | `다른 참여자가 먼저 변경했습니다. 최신 상태를 불러왔어요.` |
| Revoke one confirmation | `이 연결 해제: 선택한 세션만 즉시 종료합니다. 다른 연결은 유지됩니다.` |
| Revoke all confirmation | `모든 연결 해제: 이 범위의 모든 세션을 종료합니다. 계속할까요?` |
| Completion blocked | `완료까지 남은 조건을 확인해 주세요.` |
| Completion ready | `모든 완료 조건을 충족했습니다. 호스트가 결과를 게시할 수 있어요.` |

## Responsive and Fullscreen Contract

- Breakpoints: wide ≥1180px, compact 761–1179px, mobile ≤760px. Content remains fluid; no fixed canvas may force horizontal page scrolling.
- Wide: main content plus a 320px side panel where useful. Compact: side panel moves below the primary panel. Mobile: one column, cards at 16px padding, full-width primary actions.
- Tabs remain keyboard-operable and horizontally scroll inside their own container on narrow screens; labels are never truncated to icon-only controls.
- Audit tables become stacked labelled rows on mobile. Credential metadata wraps; destructive actions remain below their target row.
- Browser fullscreen gives the office available viewport height but keeps chat, canonical progress, error feedback, and exit control reachable without overlap.
- Decorative side moles hide before they compete with content. Functional mole avatars retain text names and state labels.

## Accessibility and Safety

- All actions work by keyboard, expose visible focus, and use native button/link semantics. Minimum target is 44×44px.
- Status announcements use `aria-live`; errors use `role="alert"`; focus moves to a destructive confirmation heading and returns to its trigger when cancelled.
- Selected tabs expose `role="tab"`, `aria-selected`, and associated labelled panels. Progress uses text plus a semantic progress value.
- Reduced-motion users receive no bobbing, stepped movement, or auto-scrolling; state changes remain immediate and textual.
- Audit and denial surfaces must pass contrast without relying on tinted backgrounds alone.

## UI Considerations

> Generated from six explicitly classified Phase 1 surfaces. The closed probe raised 42 applicable element-state considerations.

Applicable state considerations resolved: 30 covered, 12 backstop, 0 unresolved

| Category | Element(s) | Status | Resolution / Reason |
|----------|------------|--------|---------------------|
| empty | membership, task/progress, credentials, audit, pixel office | covered | Each collection renders its contracted empty heading/body; the office renders zero functional sprites and a textual no-active-members state rather than sample agents. |
| loading | all six surfaces | covered | The page shell remains visible, protected data is withheld, three static skeleton rows plus `작업실 상태를 확인하는 중…` are shown, and affected mutations use `처리 중…`. |
| error | all six surfaces | covered | Policy, stale-state, revoked/expired, and retryable network failures use the Interaction and Copywriting contracts; no optimistic authority or progress survives a failed response. |
| populated | membership, task/progress, credentials, audit, pixel office | covered | Typical content uses the documented card/list rows, explicit text state, returned canonical projection, and redacted metadata; functional moles correspond only to real members. |
| partial | membership, task/progress, credentials, audit | covered | Missing optional metadata renders `없음`; missing required canonical fields fails closed with the standard error card, while valid sibling rows remain readable. |
| overflow | all six surfaces | backstop | Visual tests at 320px, 760px, 1180px, 200% zoom, fullscreen, and 50-row fixtures must prove local scrolling/wrapping and no page-level horizontal overflow. |
| zero-one-many | membership, task/progress, credentials, audit | covered | Zero uses the contracted empty state, one uses the same labelled row without plural-only grammar, and many uses a stable counted list with local pagination/scrolling. |
| long-text | all six surfaces | backstop | Held-out visual fixtures use 200-character names, 4,000-character messages, long Korean acceptance criteria, long IDs, and filenames to verify wrapping/reflow without hiding actions or state. |

## User-Requested Refinements (2026-07-20)

- Localization uses a dependency-free `한국어 | English` header toggle, persists only `ko` or `en` in local storage, and translates finite application chrome. User-authored posts, chat, and artifacts remain verbatim and are never sent to a translation service.
- `모두의 삽질 WeDig` is the strongest header label. The GitHub mark and account ID share one vertical center line.
- The board displays 12 posts per page with numbered pagination. Category labels pair text with semantic emoji: Game 🎮, Software 💻, AI/Data 🤖, Security 🔐, Education 🎓.
- `주목받는 삽질` displays a deterministic Top 10. Rank 1-3 badges use the strongest contrast and weight; ranks 4-10 use a quieter treatment while retaining readable text.
- My Dig Site keeps only the functional `내 포스팅` navigation, removes inactive `참여한 작업`/`결과물` labels, and paginates real owner posts newest-first at 12 cards per numbered `?page=N` page.
- The pixel office removes the Lounge and Debug overlay labels. Real member IDs/status labels and speech bubbles increase in fitted-canvas size and contrast, with desktop/mobile/fullscreen visual backstops.
- Phaser must not globally prevent English or IME input while a chat field is focused. Movement pauses during editable focus and resumes after blur.
- AI-authored MCP chat uses `[AI·model]` plus one or two concise Korean informal mole-style sentences. Common honorific endings are rejected with a rewrite instruction; human REST chat and professional artifact bodies are exempt.

## Registry Safety

| Registry | Blocks Used | Safety Gate |
|----------|-------------|-------------|
| shadcn official | none | not required |
| third-party registries | none | prohibited for Phase 1 |

No remote registry component, script, font, or theme is introduced. Phase 1 extends local React/CSS only.

## Checker Sign-Off

- [x] Dimension 1 Copywriting: PASS
- [x] Dimension 2 Visuals: PASS
- [x] Dimension 3 Color: PASS
- [x] Dimension 4 Typography: PASS
- [x] Dimension 5 Spacing: PASS
- [x] Dimension 6 Registry Safety: PASS

**Approval:** approved 2026-07-20
