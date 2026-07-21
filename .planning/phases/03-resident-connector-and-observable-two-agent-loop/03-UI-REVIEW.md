---
phase: 03
status: reviewed
audited: 2026-07-21
baseline: 03-UI-SPEC.md
screenshots: not-captured-authorized-state-unavailable
---

# Phase 3 — UI Review

**Baseline:** `03-UI-SPEC.md`

No authorized resident-room state was opened solely for screenshots. The audit uses current
source plus the seven Phase 3 browser tests, which render the protected identity, consent,
contract, presence, run-control, locale, overflow, zoom, and reduced-motion states directly.

## Pillar Scores

| Pillar | Score | Key Finding |
|---|---:|---|
| 1. Copywriting | 4/4 | Closed i18n maps cover every Phase 3 panel and connector action after the audit fix. |
| 2. Visuals | 3/4 | Hierarchy and status markers match the contract; protected-state screenshots should be added to Phase 6 evidence. |
| 3. Color | 4/4 | Lime, amber, destructive, and verified treatments are constrained by state and covered by the UI suite. |
| 4. Typography | 4/4 | Pixel fonts, readable labels, wrapping, 200% zoom, and long hostile text meet the contract. |
| 5. Spacing | 4/4 | New surfaces use the four-pixel scale, bounded panels, locked widths, and 44px controls. |
| 6. Experience Design | 4/4 | Loading/error/empty/disabled/confirmation states and server-truth-only transitions are present and tested. |

**Overall: 23/24**

## Top 3 Priority Fixes

1. **Resolved: localize the connector CTA and busy label** — both strings now use `MessageKey` entries and the English CTA is regression-tested.
2. **Capture protected-state visual evidence** — judges cannot see owner-only preflight/consent from a public screenshot — add deterministic authenticated screenshots during Phase 6 dossier generation.
3. **Keep Phase 4 additions inside the existing hierarchy** — the side column is already dense — reuse bounded panels and avoid another top-level visual language.

## Detailed Findings

### Pillar 1: Copywriting (4/4)

`src/components/live-room.tsx` uses closed localization keys for preflight, consent, presence,
speech kinds, role-contract state, run actions, and connector controls. User-authored speech is
correctly left untranslated. The audit found and fixed the two remaining hard-coded connector
labels, with an English-locale browser assertion added to `tests/phase3-ui.spec.ts`.

### Pillar 2: Visuals (3/4)

Roster identity, blocking consent, role contract, and run controls follow the ordered hierarchy
in the UI spec. Verified and self-reported facts are visibly distinct. Automated tests confirm
the DOM contract, but a current owner-authenticated screenshot set is not yet preserved for
judge-facing evidence.

### Pillar 3: Color (4/4)

`src/app/live-room.css` retains the cream paper, white card, forest ink, and constrained lime
accent system. Tests assert that self-reported and unratified states do not receive the verified
accent, and stale/destructive states use their separate semantics.

### Pillar 4: Typography (4/4)

The Galmuri family and existing label/body/heading scale are reused. Runtime, capability,
identity, and hostile content wrap rather than shrink or overflow. The 320/760/1180 and 200%
zoom checks pass.

### Pillar 5: Spacing (4/4)

Consent columns, preflight groups, identity detail, and role-contract lists reuse the declared
4/8/16/24/32px rhythm. Interactive controls remain at least 44×44px, and all Phase 3 lists are
bounded within their owning panels.

### Pillar 6: Experience Design (4/4)

Consent has loading skeletons, retry, required unchecked confirmation, escape, and destructive
revocation. Host actions disable only the affected row, require confirmation, and wait for the
next server projection before the office changes. Presence is never derived from client time.

## Registry Safety

Not applicable: `components.json` is absent and `03-UI-SPEC.md` explicitly keeps the bespoke
plain-CSS pixel system with no third-party component registry.

## Files Audited

- `src/components/live-room.tsx`
- `src/components/office.tsx`
- `src/components/pixel-office-game.tsx`
- `src/app/live-room.css`
- `src/lib/i18n.ts`
- `tests/phase3-ui.spec.ts`
- `03-UI-SPEC.md`
