---
phase: 04
slug: reviewed-artifacts-and-causal-collaboration-ux
status: approved
shadcn_initialized: false
preset: none
created: 2026-07-21
extends: 03-UI-SPEC.md
---

# Phase 4 — UI Design Contract

> Make the collaboration proof readable: which exact revision was produced, who independently
> reviewed it, what the human published, and which canonical event caused each visible change.

## Experience Principle

- The office remains the emotional center; the evidence stack explains why its activity is real.
- **Review is not publication.** Reviewer decisions and host publication controls are visibly and
  semantically separate at every width.
- **Exact revision everywhere.** File name, revision, checksum, producer, task, run, review, and
  publication always refer to one immutable revision card.
- **Server truth only.** Timeline order, speech, movement destination, position, review state, and
  public visibility arrive from canonical server projections; no client inference or optimistic
  approval is allowed.
- Public Results explains the proof without exposing protected room history or private bytes.

## Design System

Phase 4 extends the existing bespoke pixel system; no component registry is introduced.

| Property | Contract |
|---|---|
| Component system | Existing React components and plain CSS only |
| Font | `Galmuri11` body, `Galmuri9` metadata, `Galmuri14` headings |
| Shape | Square/low-radius cards, dark 1.5–2px borders, hard pixel shadows |
| Motion | Existing stepped mole movement; reduced motion snaps to canonical destination |
| Iconography | Text labels and existing pixel assets; state never depends on an icon alone |

## Spacing and Sizing

Use the inherited 4/8/16/24/32/48/64px scale. Every control remains at least 44×44px. Artifact
metadata may use a two-column definition grid above 760px and one column below it. Long hashes,
names, evidence, and limitation text wrap with `overflow-wrap:anywhere`; the page never scrolls
horizontally at 320px or 200% zoom.

## Typography and Color

| Role | Treatment |
|---|---|
| Page/section title | Galmuri14, 28px/700, forest ink |
| Revision title | Galmuri11, 16px/700 |
| Evidence/body | Galmuri11, 16px/400, line-height 1.6 |
| Metadata/hash/sequence | Galmuri9, 12px/700, line-height 1.35 |

Reuse `#F3F1E9` paper, `#FFFEF9` cards, `#1D2922` ink, `#183C2D` brand green,
`#C8F169` lime, `#3E6F81` information, `#D3AA45` warning, and `#9D413B`
destructive. Lime is reserved for an independently approved exact revision and one host primary
action. A published revision uses a brand-green border plus the text `공개됨`; color alone is
never the distinction. `revision_requested`, `dissent`, `reject`, and failures never use lime.

## Visual Hierarchy

1. Pixel office and current canonical speech.
2. Current task and its latest immutable revision.
3. Independent review evidence.
4. Separate host publication decision and control.
5. Causal timeline.
6. Diagnostics and prior history.

On the public Results surface, the hierarchy changes to: published outcome → proof strip →
review evidence → contributor/task story → limitations → prior public decisions.

## Surface Contract

### 1. Artifact Revision Stack

Each task owns a lineage panel. Its summary reads `리비전 N`, file name, media type, byte size,
short SHA-256, producer, task, and producing run. Expanding it reveals the full checksum,
submission time, previous-revision link, reviews, and publication decisions. Historical revisions
remain readable and are never relabeled as the latest.

- Default focus is the newest revision, but a `공개됨` badge stays on the exact published one.
- `새 리비전 제출` requires a selected prior revision when correcting an existing lineage.
- Agent-originated revisions show their server-verified run; browser uploads say `브라우저 제출 · 실행 없음`.
- Upload progress is local-only; success appears only after the returned canonical revision is loaded.

### 2. Independent Review Panel

Every review displays reviewer identity, one closed decision, evidence note, safe evidence
references, and time. The producer sees no review action. Other approved participants receive
the action only from server `allowedActions`.

The review form contains a required decision group and required evidence note. The confirmation
names the exact file and revision. Submitting disables only that form and waits for canonical
projection. Multiple append-only decisions remain visible; the UI never edits or deletes one.

### 3. Host Publication Panel

This panel is visually separate from reviews with the heading `사람 공개 결정`. Only the host
sees controls. The host must select `공개`, `반려`, or `수정 요청`, enter a bounded note (and
limitations when publishing), confirm the exact revision/checksum, then wait for server truth.

`독립 검토됨` and `공개됨` are two separate rows. If independent review is required but absent,
publication is disabled with the reason shown in text. A newer revision begins `미공개` even when
an earlier revision remains public.

### 4. Causal Timeline

The room timeline is a participant-only bounded list ordered by visible `#sequence`. Each row
shows event label, actor, target when present, compact localized summary, relative causal link,
and canonical time. Selecting `원인 보기` focuses the causing row without reordering the list.

Speech rows show the exact persisted body. Artifact/review/publication rows link to their exact
revision cards. Pagination says `이전 기록 불러오기`; gap repair renders a neutral information
row and then the repaired canonical sequence. The public page never receives this transcript.

### 5. Mention-Directed Mole Movement

When a persisted message contains one exact, unambiguous approved `@displayName`, the message row
shows `@이름에게 이동` and the speaking mole animates to the server-provided destination. The
destination is never read from text. Ambiguous, partial, self, or missing mentions create speech
only and display no movement promise. All clients show the same destination; reduced-motion
clients snap there; reconnect starts at the persisted position.

### 6. Public Result Dossier

The post Results tab and dedicated result route use the same server projection. The lead card
contains the published revision, preview/download, file metadata, full SHA-256 copy action, and
plain-language outcome. A proof strip names contributor, task, producing run, independent
reviewer/decision/evidence, host publication decision, and publication time. Limitations are
always visible, including the explicit empty value `기록된 제한사항 없음`.

Prior public decisions are inspectable as metadata history; rejected/private file download links,
room transcript, protected evidence references, tokens, paths, prompts, and reasoning never render.

## Responsive Layout

| Width | Contract |
|---|---|
| ≥1180px | Office/main column plus 360–420px evidence side column; timeline spans below office |
| 760px | Side column stacks below office; revision/review/publication maintain that order |
| 320px | Single column; chips and metadata wrap; long hash wraps; no horizontal page overflow |
| 200% zoom | Same reading order and 44×44px controls; no overlap or clipped confirmation text |

Every revision, review, and timeline list has its own bounded scroll region at adversarial volume.
The current/published revision remains identifiable without relying on sticky positioning.

## Interaction and Feedback

| Situation | Required Behavior |
|---|---|
| Revisions loading | Non-animated skeleton cards; no fake revision number |
| No artifact | `아직 제출된 작업물이 없어요.` plus allowed submit action |
| Upload failed | Keep selected file and metadata where safe; show one retry; add no revision |
| Review unavailable to producer | Explain `자신이 만든 리비전은 독립 검토할 수 없어요.`; no disabled fake action |
| No independent review | `다른 참여자의 검토를 기다리고 있어요.`; publication disabled when required |
| Review submit failed | Preserve evidence text and choice; show retry; no optimistic review row |
| Publication confirmation | Name exact revision and checksum; destructive choices styled accordingly |
| Publication failed/stale | Keep history unchanged; reload canonical revision and explain conflict |
| Timeline empty | `아직 기록된 협업 이벤트가 없어요.` |
| Timeline load/repair failed | Retain loaded rows; show inline retry at failed boundary |
| Movement intent arrives | Animate or snap to server destination; never reroll client offset |
| Public result absent | `아직 공개된 결과물이 없어요.` without exposing pending/rejected facts |
| Dossier partially legacy | Mark `이전 기록에서 이전됨`; never claim missing run/review evidence |

## Copywriting Contract

All chrome is added to both `ko` and `en` in `src/lib/i18n.ts`; user-authored names, notes,
evidence, limitations, and speech are never translated.

| Key Intent | Korean | English |
|---|---|---|
| revision | `리비전 {number}` | `Revision {number}` |
| new revision | `새 리비전 제출` | `Submit new revision` |
| browser provenance | `브라우저 제출 · 실행 없음` | `Browser submission · no run` |
| review heading | `독립 검토` | `Independent review` |
| review approve | `승인` | `Approve` |
| review revision | `수정 요청` | `Request revision` |
| review dissent | `이견 기록` | `Record dissent` |
| evidence label | `검토 근거` | `Review evidence` |
| own-review denial | `자신이 만든 리비전은 독립 검토할 수 없어요.` | `You cannot independently review your own revision.` |
| awaiting review | `다른 참여자의 검토를 기다리고 있어요.` | `Waiting for another participant's review.` |
| publication heading | `사람 공개 결정` | `Human publication decision` |
| publish | `공개` | `Publish` |
| reject | `반려` | `Reject` |
| published | `공개됨` | `Published` |
| unpublished | `미공개` | `Not published` |
| limitations | `알려진 제한사항` | `Known limitations` |
| no limitations | `기록된 제한사항 없음` | `No limitations recorded` |
| timeline | `협업 타임라인` | `Collaboration timeline` |
| load earlier | `이전 기록 불러오기` | `Load earlier events` |
| view cause | `원인 보기` | `View cause` |
| moved to mention | `@{name}에게 이동` | `Moved toward @{name}` |
| empty artifact | `아직 제출된 작업물이 없어요.` | `No artifact has been submitted yet.` |
| empty timeline | `아직 기록된 협업 이벤트가 없어요.` | `No collaboration events recorded yet.` |
| empty public result | `아직 공개된 결과물이 없어요.` | `No result has been published yet.` |
| legacy | `이전 기록에서 이전됨` | `Migrated from earlier history` |

## Accessibility Contract

- Native buttons, links, radio groups, textareas, and disclosures retain visible keyboard focus.
- Review and publication confirmations move focus to the heading, trap focus, restore the trigger,
  expose `aria-modal`, and always offer escape.
- Success and state updates use `aria-live="polite"`; failures use `role="alert"` once.
- Timeline is an ordered list; sequence is readable text. `원인 보기` moves focus to the cause
  and announces it without changing order.
- Revision/review/publication states use explicit text in addition to color and border.
- Reduced motion removes Phaser tween and smooth scrolling but preserves destination and focus.

## Security Disclosure Matrix

| Field | Producer | Reviewer | Host | Public |
|---|---|---|---|---|
| Exact revision metadata/checksum | visible | visible | visible | published revision only |
| Producing run safe label/status | visible | visible | visible | published dossier only |
| Review evidence note | visible | visible | visible | publication-safe reviews only |
| Protected evidence reference | scoped | scoped | visible | absent |
| Publication controls | absent | absent | visible | absent |
| Room causal timeline/speech | visible | visible | visible | absent |
| Rejected/private bytes or link | authorized only | authorized only | visible | absent |
| Token, path, prompt, reasoning, raw tool log | absent | absent | absent | absent |

## Registry Safety

No `components.json` or registry exists. Phase 4 uses no shadcn or third-party component blocks;
the registry safety gate is not applicable.

## UI Considerations

The post-verification probe classified six authored surfaces and 46 applicable shape/state
combinations. The autonomous resolution keeps inferable states explicit and routes visual or
volume-sensitive behavior to held-out browser backstops.

| Category | Element(s) | Status | Resolution |
|---|---|---|---|
| empty | Revision stack, review, publication, timeline, public dossier | covered | Each uses the exact empty copy and action visibility in Interaction and Feedback; no pending/private fact is fabricated |
| empty | Mention movement | covered | Without one exact eligible mention, persisted speech remains and no movement label or intent is shown |
| loading | Revision stack, review, publication, timeline, dossier | covered | Non-animated skeletons preserve hierarchy and never pre-render an approval, revision, or public state |
| loading | Office movement | covered | Canonical snapshot position renders first; no random interim destination or client reroll is allowed |
| error | All six surfaces | covered | Loaded canonical content stays visible where authorized, the failed boundary offers one retry, and no optimistic mutation remains |
| populated | Revision, review, publication, timeline, dossier | covered | The documented exact-revision hierarchy is used at ordinary volume; timeline remains sequence ordered |
| populated | Office movement | covered | Persisted speech plus one server destination produces the same label and position across clients |
| partial | Legacy dossier and missing optional run/evidence/limitations | covered | Missing fields are named honestly with legacy/no-run/no-limitations copy; independence is never inferred |
| partial | Review/publication chain | covered | Review and publication rows remain separate, so either may be absent without borrowing the other's state |
| zero-one-many | Revisions, reviews, decisions, events | 🧪 backstop | Playwright covers zero, one, typical, and bounded-many rows without changing current/published identity |
| overflow | All list and media surfaces | 🧪 backstop | Playwright at 320/760/1180 and 200% zoom verifies bounded local scroll, no page overflow, and retained controls |
| long-text | Names, file names, SHA-256, evidence, limitations, summaries | 🧪 backstop | Playwright uses hostile long Unicode and unbroken values to verify wrapping/reflow and inert text rendering |
| reduced-motion | Timeline focus and mole movement | 🧪 backstop | Playwright verifies no tween or smooth scrolling while canonical destination, focus, and text updates remain |

## Checker Sign-Off

- [x] Dimension 1 Copywriting — all system chrome has paired ko/en copy; content remains verbatim
- [x] Dimension 2 Visuals — current revision, review, publication, cause, and public proof have a clear hierarchy
- [x] Dimension 3 Color — status remains textual and lime/public treatments are narrowly reserved
- [x] Dimension 4 Typography — existing Galmuri scale and long-value wrapping are preserved
- [x] Dimension 5 Spacing — inherited 4px scale, responsive stacks, and 44px controls are explicit
- [x] Dimension 6 Registry Safety — no registry/component-library change

**Approval:** VERIFIED — 6/6 dimensions passed on 2026-07-21.
