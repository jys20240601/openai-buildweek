---
phase: 05
slug: durable-deployment-onboarding-and-release-freeze
status: approved
shadcn_initialized: false
preset: none
created: 2026-07-21
reviewed_at: 2026-07-21T11:32:00Z
---

# Phase 05 — UI Design Contract

> Visual and interaction contract for the judge-visible release version and readiness surface. This phase extends the existing Results visual system; it does not redesign the product.

## Surface Boundary

- Add one read-only release panel inside `PostArtifacts`, immediately after its public header and introductory paragraph and before loading/error/empty messages and `.public-result-list`.
- Reuse the single existing compact `ProjectionPanel` already rendered at the top of `PostArtifacts`; the release panel must not render, wrap, or imply a second projection panel.
- The panel identifies the exact frozen release that produced the displayed evidence and summarizes only safe readiness facts. It does not expose host controls, internal paths, credentials, database names, tunnel identifiers, logs, prompts, or private reasoning.
- Reuse the existing square, bordered quest-card language from `result-head`, `projection-panel`, and `public-result-dossier`: paper grid background, light cards, dark green borders, compact pixel labels, and no decorative redesign.
- The primary view contains a release state, observed time, release ID, and a definition list for app, connector, Node, Codex, model policy, schema, and rubric versions. A compact readiness list contains application, database, artifact storage, connector compatibility, and public-origin checks.
- “Frozen” and “Ready” are server-derived claims. Missing, stale, partial, or failed data must never be promoted to those states by client defaults.

## Design System

| Property | Value |
|----------|-------|
| Tool | none; plain CSS in the existing Next.js/React stack |
| Preset | not applicable |
| Component library | none |
| Icon library | none; use text labels and the existing dot/badge vocabulary |
| Font | Galmuri14 for display headings, Galmuri11 for body, Galmuri9 or `ui-monospace` for evidence labels and identifiers |
| Existing patterns | `result-head`, `projection-panel`, `public-result-dossier`, `public-proof-grid`, `artifact-status`, `live-error` |

No shadcn initialization, Tailwind, CSS-in-JS, new component library, or icon package is permitted.

## Spacing Scale

Declared values:

| Token | Value | Usage |
|-------|-------|-------|
| xs | 4px | Inline label and status-detail gap |
| sm | 8px | Compact controls and definition-row gap |
| md | 16px | Card content gap and mobile padding |
| lg | 24px | Desktop card padding and section separation |
| xl | 32px | Major Results-region separation |
| 2xl | 48px | Minimum width and height for refresh/copy controls; page-level section separation when space permits |
| 3xl | 64px | Reserved maximum page rhythm; not used inside the panel |

Exceptions: none. Do not introduce intermediate spacing values.

## Typography

Exactly four sizes and two weights are allowed on this surface:

| Role | Size | Weight | Line Height |
|------|------|--------|-------------|
| Evidence label / caption | 12px | 400 | 1.5 |
| Body / status detail | 14px | 400 | 1.6 |
| Section heading | 20px | 700 | 1.4 |
| Release state / display value | 28px | 700 | 1.3 |

- Long release IDs, build IDs, model-policy labels, and rubric versions use the caption size and wrap anywhere without reducing the type size.
- Uppercase is limited to short evidence labels. Korean body copy and status explanations remain sentence case.

## Color

| Role | Value | Usage |
|------|-------|-------|
| Dominant (60%) | `#F3F1E9` | Page background and quiet readiness rows |
| Secondary (30%) | `#FFFEF9` | Release panel, version list, and status surfaces |
| Accent (10%) | `#C8F169` | Current frozen-release badge, all-checks-ready marker, and the safe refresh CTA only |
| Primary ink / border | `#183C2D` | Text, strong borders, and focus framing |
| Body ink | `#1D2922` | Long-form copy |
| Muted | `#667169` | Timestamps and secondary metadata |
| Informational | `#3E6F81` | Verified version/evidence row rule |
| Warning marker | `#D3AA45` | Borders and status markers for partial, unknown, or stale readiness; never warning text |
| Destructive | `#9D413B` | Failed readiness and operator-only destructive confirmation only |

Accent is reserved for the exact current frozen-release badge, the aggregate ready marker, and “상태 다시 확인 / Check readiness again.” It is not used for every link, every version row, loading, stale, partial, unknown, or failed states. Status always includes text and is never communicated by color alone.

State foreground/background pairs are fixed:

| State | Foreground | Background | Border / marker |
|-------|------------|------------|-----------------|
| Ready | `#183C2D` | `#C8F169` | `#769637` |
| Partial / Stale / Unknown / Not frozen | `#5C4A1E` | `#FFF8DE` | `#D3AA45` |
| Unavailable / Failed | `#762B25` | `#FFE5DF` | `#9D413B` |
| Loading / Informational | `#1D2922` | `#F3F1E9` | `#3E6F81` |

`#D3AA45` is never used as foreground text. Warning copy uses `#5C4A1E` on `#FFF8DE`, or primary ink `#183C2D` on a light surface.

## Layout and Component Contract

### Release panel

- Mount the panel in `PostArtifacts` immediately after `<header>…</header>` and the public-results intro `<p>`, before its asynchronous messages and `.public-result-list`. Do not add another `ProjectionPanel` before, inside, or after it.
- Use a semantic `section` with a visible heading and a compact eyebrow label, followed by an aggregate status block.
- The aggregate state vocabulary is fixed to `Ready`, `Partial`, `Stale`, `Unavailable`, and `Not frozen`. “Ready” requires a frozen release manifest, all required readiness checks passing, and all required version values present for that exact release.
- Show the exact release ID and an `observedAt` timestamp with a semantic `time` element. Do not manufacture a timestamp in the browser.
- The safe refresh button requests a new snapshot without navigating or mutating production state. During the request it stays disabled and its label becomes the loading copy in the current locale.

### Version definition list

- Render app, connector, Node, Codex, model policy, schema, and rubric as a semantic definition list in that fixed order.
- Values come from one release-manifest response. Do not combine a current health response with a stale or unrelated manifest.
- A missing value renders `확인되지 않음 / Not verified`; it never disappears and never becomes an empty string, zero, or “latest.”
- Build/release identifiers are selectable text. A copy control may be provided only when it copies the visible value and announces success without changing the evidence.
- Refresh and optional copy controls have a minimum width and height of the `2xl` token (`48px`).

### Readiness list

- Render application, database, artifact storage, connector compatibility, and public origin in that fixed order.
- Each row contains a human label, explicit state text, and a concise safe explanation. Internal hostnames, paths, process IDs, secrets, stack traces, or raw exception text are prohibited.
- The overall state cannot be more optimistic than the least-ready required row. Unknown, stale, skipped, or omitted required rows prevent the ready state.
- If more checks are added later, the list wraps/flows vertically; it must not become a horizontally scrolling table.

## Copywriting Contract

Every user-visible string must be present in both locale dictionaries. Do not concatenate translated fragments around version values.

| Element | Korean | English |
|---------|--------|---------|
| Eyebrow | 릴리스 증거 | Release evidence |
| Heading | 이 결과를 만든 배포 버전 | Deployment version behind this result |
| Ready state | 릴리스 고정 · 공개 준비 완료 | Release frozen · Publicly ready |
| Partial state | 일부 준비 상태를 확인하지 못했습니다 | Some readiness checks are not verified |
| Stale state | 마지막 확인이 오래되었습니다 | The latest readiness snapshot is stale |
| Unavailable state | 릴리스 상태를 불러오지 못했습니다 | Release status could not be loaded |
| Not-frozen state | 증거 기준 릴리스가 아직 고정되지 않았습니다 | The evidence release is not frozen yet |
| Primary CTA | 상태 다시 확인 | Check readiness again |
| Loading CTA | 확인 중… | Checking… |
| Loading status | 릴리스와 준비 상태를 확인하고 있습니다. | Checking the release and readiness status. |
| Empty state heading | 고정된 릴리스 정보가 없습니다 | No frozen release information |
| Empty state body | 이 결과의 증거 기준 버전이 고정된 뒤 다시 확인해 주세요. | Check again after the evidence version for this result is frozen. |
| Error state | 릴리스 상태를 확인하지 못했습니다. 잠시 후 다시 확인해 주세요. | We could not verify release status. Try again shortly. |
| Stale recovery | 최신 상태를 다시 확인하면 준비 여부를 갱신할 수 있습니다. | Check again to refresh public readiness. |
| Missing value | 확인되지 않음 | Not verified |
| Release identifier label | 릴리스 ID | Release ID |
| Observed time label | 마지막 확인 | Last checked |
| Version-list heading | 증거 버전 | Evidence versions |
| Readiness-list heading | 공개 준비 상태 | Public readiness |
| Copy success | 릴리스 ID를 복사했습니다. | Release ID copied. |
| Destructive confirmation title | 릴리스 고정 해제 | Unfreeze release |
| Destructive confirmation body | 이 버전은 더 이상 심사 증거의 고정 기준으로 표시되지 않습니다. 계속하려면 릴리스 ID를 확인하고 고정 해제를 선택하세요. | This version will no longer be shown as the frozen baseline for judging evidence. Confirm the release ID, then choose Unfreeze release to continue. |
| Destructive confirm CTA | 릴리스 고정 해제 | Unfreeze release |
| Destructive cancel CTA | 취소 | Cancel |

The destructive confirmation is an operator-only contract if an unfreeze control is implemented. The public Results panel exposes no destructive action, no unfreeze control, and no confirmation trigger.

Exact version-field labels:

| Field | Korean | English |
|-------|--------|---------|
| App | 앱 버전 | App version |
| Connector | 커넥터 버전 | Connector version |
| Node | Node.js 버전 | Node.js version |
| Codex | Codex CLI 버전 | Codex CLI version |
| Model policy | 모델 정책 버전 | Model policy version |
| Schema | 데이터베이스 스키마 버전 | Database schema version |
| Rubric | 평가표 버전 | Evaluation rubric version |

Exact readiness-row labels:

| Check | Korean | English |
|-------|--------|---------|
| Application | 애플리케이션 | Application |
| Database | 데이터베이스 | Database |
| Artifact storage | 산출물 저장소 | Artifact storage |
| Connector compatibility | 커넥터 호환성 | Connector compatibility |
| Public origin | 공개 주소 | Public origin |

Exact per-row state labels:

| State | Korean | English |
|-------|--------|---------|
| Ready | 정상 | Ready |
| Failed | 확인 실패 | Failed |
| Unknown | 확인되지 않음 | Unknown |
| Stale | 확인 정보 오래됨 | Stale |

Exact safe readiness explanations:

| Check | Outcome | Korean | English |
|-------|---------|--------|---------|
| Application | Success | 애플리케이션이 고정된 릴리스로 응답합니다. | The application responds as the frozen release. |
| Application | Failure | 애플리케이션 응답을 확인하지 못했습니다. | The application response could not be verified. |
| Application | Unknown | 애플리케이션 확인 정보가 없습니다. | No application check is available. |
| Database | Success | 데이터베이스 스키마가 릴리스 기준과 일치합니다. | The database schema matches the release baseline. |
| Database | Failure | 데이터베이스 스키마 일치를 확인하지 못했습니다. | The database schema match could not be verified. |
| Database | Unknown | 데이터베이스 확인 정보가 없습니다. | No database check is available. |
| Artifact storage | Success | 대표 산출물을 읽고 체크섬을 확인했습니다. | A representative artifact was read and its checksum verified. |
| Artifact storage | Failure | 대표 산출물 또는 체크섬을 확인하지 못했습니다. | The representative artifact or checksum could not be verified. |
| Artifact storage | Unknown | 산출물 저장소 확인 정보가 없습니다. | No artifact-storage check is available. |
| Connector compatibility | Success | 커넥터 버전이 이 릴리스와 호환됩니다. | The connector version is compatible with this release. |
| Connector compatibility | Failure | 커넥터 호환성을 확인하지 못했습니다. | Connector compatibility could not be verified. |
| Connector compatibility | Unknown | 커넥터 호환성 확인 정보가 없습니다. | No connector-compatibility check is available. |
| Public origin | Success | 공개 주소가 이 릴리스로 응답합니다. | The public origin responds as this release. |
| Public origin | Failure | 공개 주소의 릴리스 일치를 확인하지 못했습니다. | The public origin's release match could not be verified. |
| Public origin | Unknown | 공개 주소 확인 정보가 없습니다. | No public-origin check is available. |

## State and Interaction Contract

### Loading

- Preserve the panel footprint with quiet bordered rows; do not show invented version placeholders.
- Announce the loading status through a polite live region. The refresh control is disabled while one request is active.

### Ready / populated

- Show one accent badge only after the exact frozen manifest and every required readiness row pass.
- Display all seven version fields and all five readiness rows even when values are repetitive.
- The visible release ID must match the release identifier associated with the result evidence.

### Partial / unknown

- Keep all known values visible and mark every missing or unknown value explicitly.
- Use warning styling and explanation copy; do not collapse the panel or replace the detailed list with a generic warning.

### Error / unavailable

- Keep the heading and recovery action visible, use `role="alert"` for the failure message, and retain the last verified snapshot only when it remains visibly labeled with its original time and unavailable state.
- Never render raw server error text.

### Stale

- A server-classified stale snapshot cannot show the ready badge even if its old checks passed.
- Show the observed time, stale label, and refresh action together. The browser does not choose its own freshness threshold.

### Empty / not frozen

- Show the documented empty heading/body and the seven expected version labels with `Not verified` values; the absence must be judge-visible rather than hidden.
- Empty data never implies a passing readiness check.

### Destructive action

- No public control is destructive. Any future operator-only unfreeze control requires a modal dialog, visible release ID, focused title, explicit cancel action, and the exact confirmation copy above. Escape and cancel close without mutation; focus returns to the invoking control.

## Responsive Contract

- At the existing mobile breakpoint, the aggregate block, definition list, and readiness rows become one column; no release/version content is hidden.
- Long identifiers wrap within their own row. No horizontal page overflow, clipped checksum/release ID, or forced microtype is permitted.
- The refresh action becomes full width on narrow screens; refresh and optional copy controls remain at least `2xl` (`48px`) wide and high.
- Desktop may use two columns for the version definition list, but reading order remains the fixed semantic order in the DOM.
- The panel must remain usable at browser zoom and with long Korean/English strings without overlaying the artifact dossier below it.

## Accessibility Contract

- Use a semantic section heading, definition list for versions, and list for readiness checks.
- Status text accompanies every visual marker; informational, warning, and failed states meet text/background contrast and are not color-only.
- Loading and refresh success use a polite live region. Fetch failure uses an alert. Do not announce the entire panel on every refresh.
- The refresh and optional copy controls are keyboard reachable, at least `2xl` (`48px`) wide and high, and retain the existing high-contrast focus treatment.
- If an operator-only destructive dialog exists, it is modal, traps focus, supports Escape, places initial focus on the title or cancel path, and restores focus on close.
- Respect `prefers-reduced-motion`; this panel requires no animation. Loading is expressed through static structure and text.
- Locale switching preserves values and state, changes only chrome copy, and keeps the document language synchronized.

## UI Considerations

Applicable state considerations resolved: 14 covered, 3 backstop, 0 unresolved.

| Category | Element(s) | Status | Resolution / Reason |
|----------|------------|--------|---------------------|
| loading | Release panel and refresh control | covered | The panel preserves its structure, exposes no invented values, announces loading politely, and disables duplicate refreshes. |
| populated | Aggregate release state | covered | Ready appears only for one exact frozen release whose complete required check set passes. |
| partial | Aggregate state and version list | covered | Known values remain visible while each missing or unknown value is labeled and blocks Ready. |
| empty | Version definition list | covered | An absent manifest renders the documented empty copy plus all seven expected labels as Not verified. |
| error | Release panel | covered | A sanitized alert and retry action remain visible; raw exception text is never rendered. |
| stale | Aggregate state | covered | A server-classified stale snapshot shows its observed time and cannot retain the Ready badge. |
| zero-one-many | Readiness list | covered | Zero required checks cannot pass; the five required rows always render; future rows stack vertically. |
| long-text | Release/build/model/rubric values | covered | Values wrap anywhere inside their rows and never reduce the declared type size. |
| overflow | Release panel at narrow viewport | backstop | A held-out responsive visual test must prove no horizontal overflow with maximum-length bilingual values. |
| async-race | Repeated refresh | covered | One active refresh disables another, and only the latest accepted snapshot updates the panel. |
| data-relation | Result evidence and release manifest | covered | The visible release ID must match the release ID associated with the displayed result evidence. |
| status-truth | Aggregate and individual checks | covered | The aggregate state is no more optimistic than the least-ready required row. |
| accessibility | State markers | covered | Every marker includes explicit text and appropriate live-region behavior. |
| locale | Korean/English strings | backstop | A bilingual UI test must verify both locale dictionaries contain every panel key and values remain unchanged across switching. |
| destructive | Operator-only unfreeze | covered | It is absent publicly; if implemented for operators, it requires the specified modal confirmation and focus restoration. |
| privacy | Readiness explanations | covered | The allowlist excludes paths, process IDs, internal origins, credentials, logs, prompts, and private reasoning. |
| visual-regression | Integration with Results dossier | backstop | A desktop/mobile screenshot backstop must prove the panel preserves existing Results hierarchy and does not displace artifact evidence. |

## Verification Targets

- Public Results shows the exact safe manifest fields and readiness rows without authentication.
- Missing, partial, stale, and request-failure fixtures never render the accent ready badge.
- A manifest/result release-ID mismatch renders a non-ready integrity state rather than combining the records.
- Korean and English snapshots contain actionable copy for loading, empty, error, stale, and ready states.
- Mobile and long-value snapshots preserve every fact without horizontal overflow.
- Public markup contains no destructive control, internal path, private origin, credential, prompt, raw log, or private reasoning field.

## Registry Safety

| Registry | Blocks Used | Safety Gate |
|----------|-------------|-------------|
| shadcn official | none | not required |
| third-party registries | none | not required |

Registry safety: none. No registry components, generated blocks, or external UI dependencies are permitted for this phase.

## Checker Sign-Off

- [x] Dimension 1 Copywriting: PASS
- [x] Dimension 2 Visuals: PASS
- [x] Dimension 3 Color: PASS
- [x] Dimension 4 Typography: PASS
- [x] Dimension 5 Spacing: PASS
- [x] Dimension 6 Registry Safety: PASS

**Approval:** approved
