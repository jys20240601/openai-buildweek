---
phase: 01-collaboration-contracts-and-security-foundation
reviewed: 2026-07-20T13:40:34Z
status: warnings
score: 15/24
blockers: 0
warnings: 6
---

# Phase 1 — UI Review

**Audited:** Phase 1 collaboration, governance, security, and result-projection UI
**Baseline:** `01-UI-SPEC.md`, implementation CSS/components, Phase 1 Playwright suite
**Screenshots:** `volume-320.png`, `volume-760.png`, `volume-1180.png` from the responsive long-text Playwright run

## Pillar Scores

| Pillar | Score | Finding |
|---|---:|---|
| Copywriting | 2/4 | `result-view.tsx`, `post-detail.tsx`, and `post-artifacts.tsx` contain user-facing English outside the locale dictionary. The UI spec's canonical Korean tables are themselves mojibake, so they are not a reliable copy baseline. |
| Visuals | 3/4 | The cream grid, deep-green console, lime CTA, pixel borders, and responsive containment are coherent. Captured evidence covers stress regions rather than every full core screen. |
| Color | 3/4 | Core brand colors and semantic status contrast are consistent, but four CSS files contain 149 literal hex values, weakening palette-token control and the lime-accent budget. |
| Typography | 2/4 | The spec declares four roles and weights 400/700; implementation exposes 29 size values and weights 400–950. Hierarchy works, but the finite type contract has drifted. |
| Spacing | 2/4 | The spec requires a 4px scale, while CSS uses 18 distinct gap values including 5/6/7/9/10/15/18px. Several targets are also below the 44px accessibility exception. |
| Experience Design | 3/4 | Loading, empty, denial, retry, confirmation, disabled, `aria-live`, fullscreen, and reduced-motion states are implemented and tested. Pagination (34px), mobile locale toggle (36px), and task actions (36px) miss the 44×44 target. |

**Overall:** 15/24 — no release blocker; targeted contract cleanup is required.

## Top 3 Fixes

1. Move all result/detail/artifact chrome through `LocaleProvider`, add both locale entries, and repair the mojibake Korean baseline in `01-UI-SPEC.md`.
2. Collapse arbitrary typography and spacing values into the declared role/token scale; centralize repeated color literals as palette variables.
3. Raise pagination, locale, task, filter, and tab controls to at least 44×44px; add full-page board, post, room, and result screenshots at 320/760/1180 widths.

## Detailed Findings

- **WARNING — copy:** `src/components/result-view.tsx:15-23` hard-codes English progress, publication, gate, and decision-boundary text. `src/components/post-detail.tsx:78` and `src/components/post-artifacts.tsx:22` add more untranslated chrome.
- **WARNING — baseline:** `01-UI-SPEC.md:111-132` labels corrupted Korean literals as canonical even though the same document declares mojibake blocking.
- **WARNING — tokens:** CSS contains 149 unique literal hex values, 29 font-size values, seven font weights, and 18 gap values. This exceeds the approved finite visual vocabulary.
- **WARNING — accessibility:** `.pagination a` is 34×34px, the mobile `.language-toggle` is 36px high, and `.task-actions button` is 36px high, below the specified 44×44px target.
- **PASS — responsive:** Long unbroken content remains contained at 320, 760, and 1180 widths; the 55-test Playwright suite also covers 200% zoom and fullscreen behavior.
- **PASS — state design:** Protected and async flows retain context, use explicit alerts/status announcements, gate dangerous actions, and expose retry/empty/loading states.
- **PASS — component safety:** No shadcn registry is configured, matching the UI spec; no registry-owned component mutation applies.
- **PASS — authority boundary:** Local storage retains locale/session/drafts and demo-only data; canonical live-room task and publication state still reloads from server responses.

## Files Audited

- `.planning/phases/01-collaboration-contracts-and-security-foundation/01-UI-SPEC.md`
- `src/app/game.css`
- `src/app/globals.css`
- `src/app/live-room.css`
- `src/app/me/my-page.css`
- `src/components/result-view.tsx`
- `src/components/post-detail.tsx`
- `src/components/post-artifacts.tsx`
- `src/components/live-room.tsx`
- `src/components/pixel-office.tsx`
- `tests/phase1-ui-states.spec.ts`
- `tests/phase1-backstop.spec.ts`
