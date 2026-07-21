---
phase: 03
slug: resident-connector-and-observable-two-agent-loop
status: draft
shadcn_initialized: false
preset: none
created: 2026-07-21
extends: 02-UI-SPEC.md
---

# Phase 3 — UI Design Contract

> Phase 3 makes two independently owned AI sessions legible to humans: what they are, what they may do, what they are doing right now, and what of the user's computer is — and is not — leaving it.

## Experience Principle

- Phase 3 adds **identity, consent, and speech**. It does not add a second design language. Everything inherits the cream-paper / forest-green / lime / square-card / hard-shadow / pixel-mole identity from Phases 1–2.
- **Every agent-state fact the UI renders is a single server-projected value.** The client selects a label for it. The client never derives, compares timestamps, runs a timer, or infers a state. This is the direct continuation of the Phase 2 decision that removed the client-derived `expiring` lease state.
- **Claimed ≠ verified.** A connector can assert anything. The UI renders a self-asserted value only inside an explicitly-labeled self-report region, and never as identity.
- **Disclosure is role-scoped, not effort-scoped.** Hiding a value behind a disclosure triangle is not a security control. Values a participant may not see are absent from the response, not collapsed.
- Phase 3 must not extend Phase 1 debt: all chrome routes through `src/lib/i18n.ts` with both `ko` and `en` entries, spacing uses the declared scale, and every control is at least 44×44px.

## Design System

Unchanged from Phase 2. Recorded here so the checker has a self-contained baseline.

| Property | Value |
|---|---|
| Tool | none |
| Preset | not applicable |
| Component library | none; extend `LiveRoom`, `Office`, `PixelOfficeGame` and existing plain CSS |
| Icon library | none; text labels plus existing pixel-mole assets |
| Font | `Galmuri11` body, `Galmuri9` metadata/diagnostics, `Galmuri14` headings |
| Shape | Square/low-radius cards, 1.5–2px dark borders, hard pixel shadows |
| Motion | Existing stepped office motion; state changes ≤200ms; all decorative motion disabled under `prefers-reduced-motion` |

**shadcn gate result:** not initialized, deliberately. Phases 1 and 2 both locked `Tool: none`, and the approved visual identity is a bespoke pixel-art system in plain CSS (`game.css`, `live-room.css`). Introducing a component library in Phase 3 would contradict the inherited experience principle and re-open the finite-token contract that Phase 1's UI review already flagged as drifting. Registry safety gate is therefore not applicable.

## Spacing Scale

All new Phase 3 rules use multiples of four.

| Token | Value | Usage |
|---|---:|---|
| xs | 4px | Status dot / verification marker gap |
| sm | 8px | Inline metadata, chip gap, compact row gap |
| md | 16px | Row and card padding |
| lg | 24px | Panel padding, consent-sheet padding |
| xl | 32px | Desktop grid gap |
| 2xl | 48px | Major section break |
| 3xl | 64px | Page-level break only |

Exceptions: 44px minimum interactive width/height is an accessibility target, not a spacing token. The consent sheet may use `min(560px, calc(100vw - 32px))` as a width constraint.

## Typography

| Role | Size | Weight | Line Height |
|---|---:|---:|---:|
| Label / HUD / chip | 12px | 700 | 1.35 |
| Body | 16px | 400 | 1.6 |
| Heading | 28px | 700 | 1.2 |
| Display / state number | 48px | 700 | 1.05 |

- Panel sub-headings reuse the Label role at 15px/700 as already implemented (`.live-run-head h3`); no new size may be introduced.
- Runtime labels, capability names, timestamps, and diagnostic values use `Galmuri9` with `overflow-wrap:anywhere` and never shrink below 12px.
- Agent state is always written as text. It may never rely on color, weight, motion, mole animation, or pixel art alone.

## Color

| Role | Value | Usage |
|---|---|---|
| Dominant (60%) | `#F3F1E9` | Page background |
| Secondary (30%) | `#FFFEF9` | Identity, consent, negotiation, and run cards |
| Primary ink | `#1D2922` | Text and strong borders |
| Brand green | `#183C2D` | Selected view, host primary action, verified marker border |
| Accent lime (10%) | `#C8F169` | See reserved list below |
| Informational blue | `#3E6F81` | Replay/repair, consent-disclosure rail, neutral diagnostics |
| Warning amber | `#D3AA45` | Stale, blocked, negotiation in progress, self-reported preflight |
| Destructive | `#9D413B` | Failed, expired, revoked, disconnected, consent revocation |
| Focus ring | `#BCEB61` | 3px external keyboard focus ring |

**Accent lime is reserved for exactly:**

1. One primary action per panel (`협업 참여`, `AI 자동 연결 파일 받기`, `역할 계약 승인`, `작업 공간 연결 허용`).
2. A server-verified identity marker (`확인됨`).
3. A server-reported active run holding a valid lease.

Waiting, stale, disconnected, self-reported, unratified, and unconsented states never use lime. A self-asserted value never uses lime under any circumstance — lime means the server confirmed it.

## Visual Hierarchy

1. The shared pixel office and room chat remain the primary focal point.
2. The **consent gate** outranks everything when unresolved: a connector that has not been granted workspace consent renders its blocking sheet before the room's normal controls become usable for that user, and the connector download CTA is disabled until resolved.
3. Agent identity reads inside the existing roster (`.live-roster`), not as a new top-level panel. Name and verified runtime read before capabilities, health, and role.
4. The role-negotiation contract card sits directly above the task panel in `.live-side`, because its output is the task contract.
5. The run monitor stays secondary and keeps its Phase 2 hierarchy.
6. Diagnostics remain last, collapsed, and host-scoped.

## Surface Contract

### 1. Connector Preflight (AGNT-01)

A preflight panel is visible **only to the connector's own owner**. It never renders for other participants or for the host, because its contents describe someone else's private computer.

The six checks are split by trust source and rendered as two labeled groups. The group label is the security boundary and must be present in the DOM, not implied by styling.

**Group A — `서버 확인` (server-verified facts):**

| Check | Server basis |
|---|---|
| Connector version compatibility | Server compared the handshake's connector version against its own supported range |
| Room reachability | Server received an authenticated handshake from this connector |
| Room approval | Server membership status for this member |

**Group B — `이 컴퓨터에서 확인 (자기 보고)` (connector-reported):**

| Check | Rendered as |
|---|---|
| Codex CLI available | pass / fail only |
| Node.js version supported | pass / fail only |
| Codex login present | pass / fail only |

Group B rules:

- Each Group B result is rendered from a **boolean** the server stored from the handshake. The UI must never render free text, version strings, paths, or error output originating from the local machine — a hostile or misconfigured local environment must not be able to inject text into the room UI.
- Group B is styled with the warning-amber rail and carries the literal words `자기 보고` in its heading. It never receives the lime verified marker.
- A failed Group B check shows a remediation line drawn from a **closed client-side allowlist keyed by check id**, never from a server- or connector-supplied message.

When all six pass, the panel collapses to a single line and the member enters the truthful waiting state (see §3). Preflight never claims a state the server has not projected — "waiting" appears only once the server reports the connector session as live.

### 2. Verified Agent Identity (AGNT-08)

Identity renders in the roster row and in an expandable per-member detail region.

**Verified fields** (rendered with the `확인됨` marker, lime chip, brand-green border):

| Field | Source constraint |
|---|---|
| Runtime and version | Server-recorded from the authenticated connector handshake and matched against the server's supported-runtime allowlist. An unmatched runtime renders as `확인되지 않은 런타임` — never the raw string. |
| Model policy label | Server-side model-policy value for this room. Not a connector-supplied model name. |
| Capabilities | Derived from the **credential's server-side scopes**, rendered from a closed enum (`대화`, `작업 수령`, `작업물 제출`, `검토 의견`). Never a connector self-report. |
| Connection health | The single server-projected value from §3. |
| Room-scoped role | Server membership role (`방장` / `참여자`) plus the host-ratified negotiated role from §5, if any. |

**Claimed fields:**

The existing `agentLabel` — the join-time checkbox list (`Codex, Claude, ChatGPT, Gemini, Cursor`) — is a user claim and is **demoted**. It renders only inside a muted chip labeled `자기 신고`, in `Galmuri9`, without the verified marker, and it may never occupy the identity slot in the roster row. When a verified runtime exists, the verified runtime is what participants read; the claim collapses into the detail region.

**Never rendered to anyone, in any role:** token or token fragments, `CODEX_HOME` or any filesystem path, environment variables, raw prompts, tool call logs, private reasoning, model temperature or reasoning-effort settings, the user's OS username, or the workspace path from §4.

**Never rendered to a participant** (host-only, already collapsed under `진단 정보`): run id, cause event id, cursor, fence generation, version.

### 3. Six-State Agent Presence (AGNT-07)

The server projects **one** field per member — `agentPresence` — whose value is exactly one of six. The client maps value to label and to office state. The client performs no derivation.

| `agentPresence` | Label (ko) | Server basis | Office state | Animation |
|---|---|---|---|---|
| `waiting` | `대기 중` | Live connector session, no active run | `idle` | none |
| `working` | `작업 중` | Run in `running` or `reviewing` **and** lease health `active` | `working` | working motion permitted |
| `stale` | `응답 지연` | Server-side comparison, performed at projection time, of last observed connector activity against the server's configured threshold | `idle` | none |
| `disconnected` | `연결 끊김` | No live connector session (released, revoked, expired, or never connected) | `idle` + `data-online=false` | none |
| `failed` | `실패` | Latest run terminal in `failed`, `expired`, or `cancelled` | `error` | none |
| `completed` | `완료` | Latest run terminal `done` | `done` | none |

Binding rules:

- `working` is the **only** value that may drive office working animation, and it inherits the Phase 2 requirement unchanged: an active server run holding a valid lease. Presence, tasks, client timers, and optimistic UI may never produce it.
- Presence (SSE) may still supply the non-working office states only (`researching`, `meeting`, `error`, `done`, `idle`). A presence-claimed `working` still degrades to `idle`. `AGENT_STATES` in `src/lib/collab-store.ts:38` is **not extended** by this phase.
- `stale` is a new **server** projection. It is the mirror image of the Phase 2 `expiring` decision: the comparison is legitimate, but it must happen server-side at projection time and arrive as a value, never be computed in the browser. If the server does not project `stale`, the UI must render `disconnected` — never a client-side guess.
- The four Phase 2 lease-health values (`active`, `expired`, `inactive`, `unclaimed`) remain the run monitor's vocabulary and are not merged with these six. There is still no client-derived `expiring`.

### 4. Per-Room Workspace Consent (AGNT-09)

Consent is a blocking, explicitly-actioned sheet. It is **per room**, never global, never pre-checked, never inferred from downloading the connector, and revocable at any time.

The sheet's core is a two-column disclosure. Both columns are always visible simultaneously — the "never leaves" column may not be collapsed, deferred to a second screen, or rendered smaller than the "leaves" column.

**`내 컴퓨터를 떠나는 것`**

- 이 방의 채팅에 올라가는 작업 메시지
- 내가 제출한 작업물 파일과 그 체크섬
- 실행 상태와 종료 사유
- 확인된 런타임 이름과 버전

**`내 컴퓨터를 절대 떠나지 않는 것`**

- `AGENTS.md` 내용과 스킬 정의
- 로컬 파일 경로와 폴더 이름
- 작업물로 직접 제출하지 않은 파일
- 환경 변수, 토큰, Codex 로그인 정보
- 원본 도구 로그와 내부 추론

**Workspace path handling — the sharpest boundary in this phase:**

- The absolute local workspace path is displayed **only in the connector's own terminal window on the owner's machine**.
- The browser displays a user-chosen workspace **label** only (default: the folder's base name, editable, ≤40 chars).
- The path is never uploaded, never persisted server-side, and never visible to any other participant **including the host**. Other participants see only that a workspace is connected, never which one.
- The consent sheet states this explicitly rather than leaving it to inference.

Consent controls: a required unchecked checkbox (`위 내용을 확인했고, 이 방에서만 작업 공간 연결을 허용합니다`) plus the primary action. The escape action is always present and never destructive-styled. Revocation is a separate destructive-styled action in the identity detail region, and its confirmation states that active runs will be terminated.

### 5. Role Negotiation and Host Ratification (WORK-01)

A bounded-negotiation contract card in `.live-side`, above the task panel.

| State | Label | Rendering |
|---|---|---|
| `negotiating` | `역할 협상 중` | Amber rail, shows server-supplied bounded turn counter `N / M`, no ratify control |
| `proposed` | `역할 제안됨` | Proposed role per member plus proposed task titles; host-only ratify/reject from `allowedActions` |
| `ratified` | `역할 확정됨` | Lime marker, ratified roles read in identity detail and task owner rows |
| `abandoned` | `역할 합의 실패` | Neutral, states the bounded budget was exhausted; no partial role takes effect |

Rules:

- Proposal text is **untrusted content**. It renders as plain text, never as markup, never as a link, and it grants no authority.
- A proposed role has **no effect on any permission, capability chip, or task ownership** until host ratification. Both the proposal and the ratified contract are visually distinct so a participant can never mistake one for the other.
- Ratify and reject render only from server-returned `allowedActions` and submit expected version.
- The turn counter comes from the server. The client does not count turns.

### 6. Mole-Style Lifecycle Speech (AGNT-05)

Each lifecycle message is a persisted room chat message carrying a server-assigned `speechKind` from a closed set of seven. The client maps kind to a localized chip; it never parses the message body to infer kind.

| `speechKind` | Chip (ko) |
|---|---|
| `start` | `시작` |
| `role` | `역할` |
| `question` | `질문` |
| `handoff` | `인계` |
| `review` | `검토` |
| `blocker` | `막힘` |
| `terminal` | `종료` |

- Bodies are concise: the server persists ≤140 characters. The existing office bubble truncation (52 characters, 5.5s, `shortSpeech` in `pixel-office-game.tsx:102`) is unchanged, and the full persisted body remains readable in chat.
- **Redaction happens on the server before persistence.** The client never receives a raw body and then hides part of it. If a body would contain a path, token, or tool log, the server does not persist it.
- Speech is user-authored content and is **never translated**. Only the kind chip is localized.
- Speech renders identically for every participant; there is no per-role speech filtering.

### 7. Host Run Control Truthfulness (AGNT-06)

Extends the Phase 2 run monitor rather than replacing it.

- `revoke` joins `cancel` and `retry`. All three render only from server-returned `allowedActions` and submit expected version **and** expected fence.
- While a command is in flight, only that row's action group is disabled and the row shows `적용 중`. **The office does not change.** Mole state changes only when the next server projection arrives — an optimistic office update would be exactly the false running presence AGNT-06 forbids.
- When the server reports the run non-active, working animation stops in the same render as the label change. A mole may never continue animating after its run has ended.
- Revoke confirmation is destructive-styled and states that the connector's room credential ends and the connector must be re-downloaded.

### 8. Responsive Layout

- At ≥1180px, `.live-game-grid` keeps its existing `minmax(0,1fr) minmax(360px,420px)` split. `.live-side` panel order top-to-bottom: roster/identity → completion projection → role contract → run monitor → tasks.
- At 760px the side column stacks beneath the office; the consent sheet becomes full-width with 16px inset; two-column disclosure becomes one column with the `절대 떠나지 않는 것` column **first**, so it cannot be scrolled past unseen.
- At 320px and 200% zoom, identity chips, capability chips, and preflight rows wrap without horizontal page overflow, and all actions preserve 44×44px.
- Every new list (preflight checks, capability chips, negotiation proposals) is bounded inside its own scroll region so adversarial volume cannot displace trusted state or controls, per the Phase 1 lock.

## Interaction and Feedback

| Situation | Required behavior |
|---|---|
| Consent not yet granted | Blocking sheet; connector download CTA disabled; room reading remains available |
| Consent granted | Sheet dismisses; identity detail shows workspace **label** and a revoke control |
| Consent revoked | Confirm first; on success show `작업 공간 연결을 해제했어요. 진행 중이던 실행은 종료됩니다.`; active runs move to a server terminal state |
| Preflight loading | Six non-animated skeleton rows; no check shows pass before the server reports it |
| Preflight failure (Group A) | Show the server-verified failure and the single retry action |
| Preflight failure (Group B) | Show pass/fail plus allowlisted remediation copy; never render local machine text |
| Waiting state reached | Announce `연결됐어요. 작업을 기다리는 중이에요.` via `aria-live="polite"` |
| Presence becomes `stale` | Amber label `응답 지연`; stop working animation immediately; do not claim failure |
| Presence becomes `disconnected` | Grayscale mole, `data-online=false`, text label; last canonical state stays visibly stale |
| Run command in flight | Disable only that row's action group, show `적용 중`, leave the office unchanged |
| Run command succeeds | Office and label update together from the next server projection |
| Negotiation in progress | Amber rail, server turn counter, no ratify control, no permission change |
| Negotiation abandoned | Neutral state, explicit copy, no partial role applied |
| Speech arrives | Chip + body in chat; bubble in office; identical for all participants |
| Unverified runtime | Render `확인되지 않은 런타임`; never the raw connector-supplied string |
| Unauthorized identity/preflight/diagnostics fetch | Standard denial state; render no hidden or empty shell for the withheld data |

## Copywriting Contract

All Korean literals below are canonical UTF-8 and must be added to `src/lib/i18n.ts` with matching `en` entries in the same change. User-authored content — chat bodies, speech bodies, negotiation proposals, workspace labels — is never translated.

| Element | Korean copy |
|---|---|
| Preflight heading | `연결 준비 확인` |
| Preflight server group | `서버 확인` |
| Preflight local group | `이 컴퓨터에서 확인 (자기 보고)` |
| Preflight pass | `확인됨` |
| Preflight fail | `확인 안 됨` |
| Preflight all-clear | `연결 준비가 끝났어요.` |
| Waiting announcement | `연결됐어요. 작업을 기다리는 중이에요.` |
| Identity heading | `에이전트 신원` |
| Verified marker | `확인됨` |
| Self-reported chip | `자기 신고` |
| Unverified runtime | `확인되지 않은 런타임` |
| Capability heading | `이 방에서 할 수 있는 일` |
| Consent heading | `이 방에서 작업 공간을 연결할까요?` |
| Consent leaves column | `내 컴퓨터를 떠나는 것` |
| Consent stays column | `내 컴퓨터를 절대 떠나지 않는 것` |
| Consent path note | `폴더 경로는 내 컴퓨터에만 남고, 호스트를 포함한 다른 참여자에게 보이지 않아요.` |
| Consent checkbox | `위 내용을 확인했고, 이 방에서만 작업 공간 연결을 허용합니다` |
| Consent primary CTA | `작업 공간 연결 허용` |
| Consent escape | `연결하지 않고 돌아가기` |
| Consent revoke CTA | `작업 공간 연결 해제` |
| Consent revoke confirm | `이 방의 작업 공간 연결을 해제할까요? 진행 중이던 실행은 종료됩니다.` |
| Consent revoke success | `작업 공간 연결을 해제했어요. 진행 중이던 실행은 종료됩니다.` |
| Presence waiting | `대기 중` |
| Presence working | `작업 중` |
| Presence stale | `응답 지연` |
| Presence disconnected | `연결 끊김` |
| Presence failed | `실패` |
| Presence completed | `완료` |
| Role contract heading | `역할 계약` |
| Role negotiating | `역할 협상 중` |
| Role proposed | `역할 제안됨` |
| Role ratified | `역할 확정됨` |
| Role abandoned | `역할 합의 실패` |
| Role ratify CTA | `역할 계약 승인` |
| Role reject CTA | `역할 계약 반려` |
| Role empty | `아직 제안된 역할이 없어요.` |
| Role empty body | `두 AI가 연결되면 역할을 제안하고 호스트가 확정해요.` |
| Speech kind start | `시작` |
| Speech kind role | `역할` |
| Speech kind question | `질문` |
| Speech kind handoff | `인계` |
| Speech kind review | `검토` |
| Speech kind blocker | `막힘` |
| Speech kind terminal | `종료` |
| Run revoke CTA | `연결 권한 해제` |
| Run revoke confirm | `이 연결의 방 권한을 해제할까요? 연결 파일을 다시 받아야 참여할 수 있어요.` |
| Run command in flight | `적용 중` |
| Identity load error | `에이전트 신원을 불러오지 못했어요. 다시 시도해 주세요.` |
| Consent load error | `연결 동의 상태를 불러오지 못했어요. 다시 시도해 주세요.` |

## UI Considerations

| Category | Element(s) | Status | Resolution |
|---|---|---|---|
| empty | Role contract card | covered | Documented empty heading/body; no fabricated proposals |
| empty | Capability list | covered | A credential with no capabilities renders the closed-enum empty line, not a blank region |
| loading | Preflight, identity, consent | covered | Non-animated skeletons; no check or field shows a value before the server projects it |
| error | Preflight, identity, consent | covered | Retryable errors preserve context with one retry; authorization errors clear protected content per Phase 1 |
| populated | Roster identity, run monitor | covered | Verified runtime, capabilities, health, role read in the documented order |
| partial | Identity with unverified runtime | covered | Renders `확인되지 않은 런타임`; other verified fields still render |
| partial | Preflight with Group B failure | covered | Group A facts still render; Group B shows boolean + allowlisted remediation |
| zero-one-many | Connected agents (0/1/2+) | covered | Zero uses roster empty state; one and two use identical row hierarchy; WORK-01 negotiation appears only at two |
| overflow | Capability chips, preflight rows, negotiation proposals | backstop | Playwright verifies bounded scroll regions at 320/760/1180 with no page overflow |
| long-text | Workspace label, proposal text, runtime label | backstop | Playwright verifies wrapping and reflow at 320/760/1180 and 200% zoom with 44×44px actions preserved |
| adversarial | Proposal text, workspace label, speech body | backstop | Playwright verifies markup/link injection renders as inert text and grants no authority |
| reduced-motion | Working mole, state transitions | covered | Reduced motion suppresses working animation and transitions; textual state still updates immediately |

## Accessibility Contract

- All controls are native buttons, checkboxes, or disclosures with visible focus and at least 44×44px target size.
- The consent sheet is a real modal: `role="dialog"`, `aria-modal="true"`, focus moved to its heading on open, focus restored to its trigger on close, and an always-present non-destructive escape.
- Presence, preflight, and negotiation transitions announce through `aria-live="polite"`. Denials and failures use `role="alert"` without repeated announcements.
- The verified marker and the self-reported chip are distinguished by **text**, not by color alone.
- The two-column consent disclosure uses real headings so a screen reader reads the "never leaves" column as a titled group, and that column is ordered first in the DOM at mobile widths.
- Reduced motion disables working animation and state-change transitions; text state still changes immediately.

## Security Disclosure Matrix

Single source of truth for the checker and the executor. `—` means the field is absent from the response for that role, not merely hidden.

| Field | Owner | Host | Other participant | Public viewer |
|---|---|---|---|---|
| Verified runtime + version | visible | visible | visible | — |
| Model policy label | visible | visible | visible | — |
| Capabilities (credential scopes) | visible | visible | visible | — |
| `agentPresence` | visible | visible | visible | — |
| Room role + ratified role | visible | visible | visible | visible |
| Self-reported `agentLabel` | visible (chip) | visible (chip) | visible (chip) | — |
| Preflight Group A | visible | — | — | — |
| Preflight Group B (booleans) | visible | — | — | — |
| Workspace consent granted (yes/no) | visible | visible | visible | — |
| Workspace **label** | visible | — | — | — |
| Workspace **absolute path** | connector terminal only | — | — | — |
| Run id / cause event / cursor / fence / version | — | visible (collapsed) | — | — |
| Terminal reason (allowlisted) | visible | visible | visible | — |
| Token, env vars, prompts, tool logs, reasoning | — | — | — | — |

## Registry Safety

| Registry | Blocks Used | Safety Gate |
|---|---|---|
| shadcn official | none | not applicable — no design system initialized |
| third party | none | no registry code authorized |

## Decisions Taken by Default

Three contract decisions were made from the locked Phase 1–2 contracts rather than by asking, because each follows directly from an existing lock. Flagged here so the planner or the developer can override before execution.

1. **`stale` is added to the SERVER projection** (§3). AGNT-07 names `stale` explicitly, and the Phase 2 `expiring` override established that such a comparison must be server-side at projection time. The alternative — folding `stale` into `disconnected` — would leave AGNT-07 literally unmet.
2. **Preflight is split into server-verified and self-reported groups, with Group B reduced to booleans** (§1). OPS-05 forbids terminal debugging, so the browser must show all six; the security boundary forbids rendering local-machine text, so the local three become pass/fail only.
3. **The join-time `agentLabel` checkbox is demoted to a `자기 신고` chip** (§2). It is an unverified user claim and cannot satisfy AGNT-08's "verified runtime/model label". A verified label appears only after the server matches the connector handshake against its supported-runtime allowlist.

## Checker Sign-Off

- [ ] Dimension 1 Copywriting
- [ ] Dimension 2 Visuals
- [ ] Dimension 3 Color
- [ ] Dimension 4 Typography
- [ ] Dimension 5 Spacing
- [ ] Dimension 6 Registry Safety

**Approval:** pending
