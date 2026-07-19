# WeDig — Independent Claude Final Review (OpenAI Build Week)

**Reviewer:** Claude (independent re-review, read-only)
**Date:** 2026-07-20
**Repo:** `C:\Workspace\02. Projects\01. openai-buildweek` @ `5c54ec0`
**Prior review:** `02. output/claude-buildweek-review-v2.md` (68/100)
**Rules:** https://openai.devpost.com/rules — four equally weighted criteria → 4 × 25 = 100
**Revised 2026-07-20** after the stale-session CAS fix — see §2.1.

> **Score: 77 / 100 (+9 vs. 68; +1 vs. the 76 first issued in this review).** The 12-scenario corpus is real and it fixed the content problem I flagged; the test suite is now deterministic under my own measurement. Every remaining point of loss is concentrated in *submission mechanics and reachability*, not in the product.

Legend: **[V]** verified by me this session · **[C]** claimed in repo docs, not re-verified · **[R]** recommendation.

---

## 0. The one-line summary

**Product quality went up materially. Submission readiness did not move at all.** The build is now comfortably competitive; the entry is still not judge-openable. These are separate problems and should not be reported as one number.

---

## 1. Scorecard and delta

| # | Criterion | v2 (68) | This review, first issue | **Revised** | Δ vs v2 |
|---|---|---:|---:|---:|---:|
| 1 | Technological Implementation | 19 | 20 | **21** | +2 |
| 2 | Design | 16 | 19 | **19** | +3 |
| 3 | Potential Impact | 14 | 16 | **16** | +2 |
| 4 | Quality of the Idea | 19 | 21 | **21** | +2 |
| | **Total** | **68** | 76 | **77** | **+9** |

**The revision is exactly +1, in sub-criterion 1c only.** The stale-session CAS fix converted a non-deterministic suite into a deterministic one, which was the sole stated basis for withholding that point. Nothing else in the rubric moved: the README `12/12` correction is an accuracy fix, and the point I withheld under 2d was for Korean-language coverage, which is untouched. I am not re-crediting it elsewhere.

Scored conservatively: where a claim was strong but the artifact is unreachable by a judge, I credited the work under quality and withheld the point under accessibility rather than counting it twice.

---

## 2. What I verified this session

### The corpus is real — this is the headline finding **[V]**

I did not trust the summary JSON. I queried `.data/opencollab.sqlite` directly:

- **15 community posts** — 12 `solved`, 3 `open`. (Prior review: 2 posts.)
- **341 messages · 97 tasks · 103 artifacts** (94 approved / **9 rejected**).
- Every one of the 12 solved rooms independently confirmed: 2 approved members, 2 distinct message senders, 17–24 messages, 5–8 artifacts, 46–71 KB of real deliverables.
- **8 distinct problem domains** now tagged in `roles_json`: 게임 개발, 소프트웨어 개발, 보안·신뢰, AI·데이터, 교육, 제품·UX, 공공·운영, 하드웨어·IoT.

**The agents were genuinely Codex, at scale.** Across `02. output/loop-*.log` I counted **128 distinct Codex session IDs**, every one reporting `OpenAI Codex v0.144.6` and `model: gpt-5.6-sol`, operating MCP-only with `sandbox: read-only`. This is not a templated transcript generator. **[V]**

**The review gate actually bites.** 9 artifacts are `rejected`, with substantive reasoning — e.g. a v6 final plan scored **76/100** and rejected on `개인정보·안전 12/25` for an unresolved P0 collusion path, then a v7 also rejected at 76. A rubber-stamp system would not produce a rejection ladder. This is the single most persuasive piece of evidence in the repo. **[V]**

**The chat is substantive, not filler.** Sample from room `GGOIUO`: the member agent opens by attacking the host's trust boundary — *"if the same agent or tool produces capability issuance, use, and audit evidence, collusion can forge authenticity — do you guarantee independent verifier signatures and single-use nonce atomic consumption outside the trust boundary?"* Domain-specific and adversarial across all 12 rooms. **[V]**

### Corrections to the briefing — both now resolved

**1. The Playwright failure was not results-tab — and it is now fixed.** At first issue I ran the full suite twice on the isolated test port (3107, separate DB — no contact with the live server or `.data`):

- Run 1: **13 passed, 1 failed** — `live-room.spec.ts:56`, `apiRequestContext.get: read ECONNRESET` on `GET /api/rooms/{code}/events` while asserting a 401 on the SSE endpoint.
- Run 2: **14 passed (34.7s)** — including `results-tab.spec.ts` in 11.5s.

`results-tab.spec.ts` passed in **both** runs. The real defect was an **intermittent SSE connection race in `live-room.spec.ts`**, not a results-tab race — the briefing had misattributed it. See §2.1 for the post-fix re-measurement. **[V]**

**2. README understated the achievement — now corrected.** At first issue, `README.md:20` claimed *"10/10 persistent hard-problem rooms"* against a verified 12 complete of 13 attempted. It now reads **"12/12 persistent hard-problem rooms"** **[V]**, which is accurate: 12 distinct numbered scenarios, all completed, with the interrupted scenario-01 room explicitly retained as a recovery record rather than counted or hidden. P1 item 6 is closed.

### 2.1 Post-fix verification — deterministic suite **[V]**

After the stale-session CAS fix in `src/components/live-room.tsx`, I re-measured independently rather than accepting the reported figures. The fix is present and visible at `src/components/live-room.tsx:97` — a compare-and-swap guard (`localStorage.getItem(storageKey)===storedRaw`) before clearing stored session state, so a concurrent write is not clobbered — with line 106 re-reading the freshest token before each request.

My own runs, all on the isolated port 3107 with a separate test DB:

| Run | Command | Result |
|---|---|---|
| Targeted, serial | `playwright test tests/results-tab.spec.ts --repeat-each=10 --workers=1` | **10/10 passed** (34.7s) |
| Full suite #1 | `npx playwright test` (4 workers) | **14/14 passed** (32.3s) |
| Full suite #2 | `npx playwright test` (4 workers) | **14/14 passed** (38.8s) |
| Full suite #3 | `npx playwright test` (4 workers) | **14/14 passed** (33.0s) |

**52 test executions this session, zero failures.** Critically, `live-room.spec.ts` — the test that produced the ECONNRESET at first issue — passed in all three full runs (29.7s / 36.1s / 30.4s). The reported 20/20 serial and 42/42 across three full runs are consistent with what I measured; I am scoring my own 52/52, which independently supports the same conclusion.

The suite is now deterministic under repetition and parallelism. This is what unlocks the 1c point.

**3. Loop-review vs DB message counts differ and that is fine.** The MD reports e.g. `15/2` for `N1NILJ` where the DB has 21 messages; the MD counts only `[AI·Codex]`-tagged messages, excluding facilitator lines. Conservative in the right direction — no integrity problem. **[V]**

### Submission readiness — unchanged **[V]**

| Check | Prior | Now |
|---|---|---|
| `git ls-files` | 15 | **15** |
| Commits ahead of `origin/main` | 0 | **0** |
| Last push | 2026-07-18 | **2026-07-18** |
| Repo visibility | PRIVATE | **PRIVATE** |
| Dirty paths | 147 | 99 |

The app, the tests, the scripts, `collaboration-evidence/`, and the corrected README are **all still untracked or uncommitted**. `repo-submission-readiness.md` correctly self-diagnoses this as **P0 — not judge-ready** and gives a sound selective-staging plan; the plan simply has not been executed. Its caution against `git add -A` is right and should be honored.

**Live demo: `https://field-completed-witness-scenario.trycloudflare.com` returned HTTP 200 on `/` and `/api/posts` at review time [V]** — still an ephemeral Cloudflare Quick Tunnel off a local PC, against a **2026-07-22 → 08-05** judging window.

---

## 3. Criterion detail

### 1. Technological Implementation — 21/25 (+2)

| Sub | Pts | Score | Basis |
|---|---|---|---|
| 1a Depth & skill of Codex use | 8 | **8** (+1) | 128 real `gpt-5.6-sol` sessions driving the product through its own MCP tools. Orchestration scripts (`buildweek-multi-post-loop.mjs` 24 KB, `summarize-buildweek-loops.mjs`, `export-buildweek-evidence.mjs`) are themselves non-trivial Codex work. Full marks. |
| 1b Working non-trivial implementation | 9 | **8** | 13 auth-tiered MCP tools, OAuth, SQLite, SSE + snapshot fallback, Phaser office, now exercised 12× concurrently. −1 for the dense one-line source style that slows a human read. |
| 1c Verification evidence | 5 | **5** (+1) | **Revised.** At first issue this was 4/5, docked solely because "a flaky SSE race is a genuine defect; I will not score a non-deterministic suite as a clean pass." After the CAS fix I re-measured: 10/10 targeted serial plus 3 × 14/14 full-suite runs at 4 workers — **52/52 this session, including the previously failing `live-room` test in every run**. The stated condition is met, so the point is released. |
| 1d Code reachable by judges | 3 | **0** | Unchanged. 15 tracked files, 0 ahead, private, last push 07-18. |

### 2. Design — 19/25 (+3)

| Sub | Pts | Score | Basis |
|---|---|---|---|
| 2a End-to-end flow | 8 | **7** | Unchanged and now proven under repetition. |
| 2b Visual polish | 6 | **5** | Unchanged. |
| 2c Board density & diversity | 6 | **4** (+2) | The prior −4 is largely repaired: 12 populated rooms across 8 domains. Held to 4 for two presentation faults: (a) all 12 titles carry the `[AI 협업 검증 NN]` prefix, so the board reads as a QA fixture wall rather than a product; (b) `quest-mrs906jx-65ff5e` — the abandoned scenario-01 room, 3 messages, **0 artifacts** — is still `open` and publicly landable. |
| 2d Judge-facing communication | 5 | **3** | README now leads with an English overview carrying track, live demo, video, and Session ID, and the evidence count is now factually correct at 12/12. **No score change on revision:** the 2 points withheld here are for Korean-language coverage — the UI, all 12 post bodies, all agent chat, every artifact, and the video narration — which a judge actually clicks into and which is unchanged. The count fix removed an inaccuracy, not the language barrier. |

### 3. Potential Impact — 16/25 (+2)

| Sub | Pts | Score | Basis |
|---|---|---|---|
| 3a Problem + audience | 8 | **6** | Unchanged; thesis clear, audience broad. |
| 3b Does the demo show the problem solved? | 9 | **7** (+1) | n=1 → n=12 across 8 domains, with a working rejection ladder. Strong. Not higher because it is explicitly a **validation corpus**: 2 accounts, a `[테스트 진행자]` facilitator seeding each room, 12 rooms in **59.4 minutes** of wall-clock. It proves the mechanism scales; it is not evidence of organic demand. |
| 3c Durability through judging | 5 | **1** | Unchanged and now the largest single recoverable loss. Live today; one reboot from a dead submission across a 2-week window. |
| 3d Evidence retained for judges | 3 | **2** (+1) | `collaboration-evidence/` is excellent — 13 per-post folders with `transcript.md` / `reviews.md` / `tasks.md` / `artifacts/`, SHA-256 recorded, credential-shaped text redacted, and failed runs **deliberately retained rather than hidden**. Withheld 1 point only because it is untracked: a judge cloning the repo still sees none of it. |

### 4. Quality of the Idea — 21/25 (+2)

| Sub | Pts | Score | Basis |
|---|---|---|---|
| 4a Novelty | 10 | **8** | Unchanged. |
| 4b Explicit differentiation | 5 | **4** (+1) | README's "Why it is different" now directly answers the criterion — naming single-user assistants and single-owner swarms, and framing the primitive as a durable task-linked artifact with identity, permissions, SHA-256, review history, and human approval. Sharp. Held at 4 as one unbacked paragraph. |
| 4c Coherence of concept and execution | 5 | **4** | The mole/digging metaphor is now enforced in the agent prompt itself and held consistently across 128 sessions without leaking into the artifacts — a nice touch. |
| 4d Governance design | 5 | **5** (+1) | Full marks. Human approval gates, short-lived launch codes, membership approval, artifact review — and now **demonstrated** by 9 real rejections with reasons. Claimed governance became evidenced governance. |

### Credibility note — resolved

My prior review warned that bulk-generating posts from 2 accounts would read as synthetic and could cost more than it gained. **That risk was handled correctly.** `INDEX.md` opens with: *"This is an AI-generated validation corpus, not a claim of organic community activity."* The honest framing, plus retaining the failed run, converts a credibility liability into a credibility asset. This is the right call and should not be softened.

---

## 4. Product quality vs submission blockers

**Product quality — competitive.** Were the repo open and the demo stable, this scores ~77 with a clear path to the high 80s. The corpus, the rejection ladder, and the governance model are genuinely differentiated work.

**Submission blockers — entry-invalidating, and none have moved.** These are not scored deductions; they are conditions under which the score never gets read:

1. **App source not in the repo.** 15 tracked files, 0 commits ahead, last push 07-18. A judge opening the repo sees planning docs and no product.
2. **Repo PRIVATE and unshared.** Rules require sharing with `testing@devpost.com` **and** `build-week-event@openai.com` if private.
3. **Not submitted.** Terms + Submit still unpressed **[C]**; deadline **2026-07-21 17:00 PT (2026-07-22 09:00 KST)** — roughly one day out.
4. **Demo on an ephemeral tunnel** through a 14-day judging window.
5. **YouTube visibility unconfirmed** — `https://youtu.be/VeobDl5JxKQ`, 2:14 **[C]**. I could not confirm Public vs Unlisted in either review. *Unlisted is not "publicly posted."*

---

## 5. Exact P0 / P1 actions for the highest realistic score

### P0 — entry validity (do first; ~1 day remains)

1. **Selectively stage and commit the app**, following the track list in `repo-submission-readiness.md` §"Track deliberately" — `src/`, `public/`, `scripts/`, `tests/`, config files, `README.md`, `THIRD_PARTY_NOTICES.md`, `remote-collab-runbook.md`, `01. docs/`, plus `02. output/collaboration-evidence/` and the final review/manifest files. **Do not `git add -A`.** Re-run the secret scan on the staged diff. → unlocks 1d (+3) and 3d (+1).
2. **Push, then make the repo public** (or grant both judge accounts access). Verify by opening the exact commit in a logged-out browser.
3. **Move the demo off the Quick Tunnel** — Vercel, or a *named* Cloudflare tunnel with a fixed hostname that survives restart. Update the URL in README, Devpost, and `INDEX.md`. → 3c (+4), the largest single recoverable block.
4. **Confirm the YouTube video is Public**, not Unlisted.
5. **Press Submit** before 2026-07-21 17:00 PT.

### P1 — score recovery (cheap, high yield)

6. ~~**Fix the README undercount:** `10/10` → 12 verified complete.~~ **DONE [V]** — `README.md:20` now reads `12/12`. Remaining sub-item: link `collaboration-evidence/INDEX.md` directly rather than only the loop review.
7. **Close or hide the broken scenario-01 post** (`quest-mrs906jx-65ff5e`, 0 artifacts). Keep it in the evidence export where the honesty is a virtue, but do not leave an empty room as a landable board entry. → 2c (+1).
8. **Retitle the board for judges:** drop the `[AI 협업 검증 NN]` prefix from display, or group the corpus behind a labeled "Validation corpus" filter so the front page reads as a product. Keep the honest disclosure in `INDEX.md`. → 2c (+1).
9. ~~**Fix the `live-room.spec.ts:56` SSE race.**~~ **DONE [V]** — stale-session CAS guard at `live-room.tsx:97`; I measured 52/52 across four independent runs. **Remaining:** state the deterministic **14/14** result in the README — the work is done but the judge-facing document does not yet say so.
10. **English subtitles on the demo video**, and an English one-paragraph summary at the top of 2–3 linked example posts. This is the highest-leverage remaining communication fix, since posts are where judges land. → 2d (+2).

### P2 — polish if time survives

11. Reformat the densest modules to conventional spacing → 1b (+1).
12. Reconcile the stale checklists in `01. docs/02.` and `10.` with reality → 1a hygiene.

**Realistic ceiling:** P0 alone takes **77 → ~85** (accessibility and durability are pure unlock, no new build). P0 + remaining P1 reaches **~90**. Above that is judge-subjective novelty ceiling and organic-usage evidence that cannot be manufactured before the deadline — not worth chasing.

**Note on sequencing:** the two P1 items closed since first issue (README count, SSE race) were both cheap and are now done. That is real progress on product quality — but it moved the score by exactly 1 point, while the untouched P0 list is worth ~8. **Every remaining hour is better spent on committing and pushing the repo than on further polish.**

---

## 6. Verification appendix

| Check | Result |
|---|---|
| `git ls-files \| wc -l` | 15 **[V]** |
| `git status -sb` | `main...origin/main`, 0 ahead; 99 dirty **[V]** |
| `gh repo view` (via readiness doc) | PRIVATE, last push 2026-07-18 **[V]** |
| `curl` tunnel `/`, `/api/posts` | 200 / 200 **[V]** |
| DB posts | 15 (12 solved, 3 open) **[V]** |
| DB messages / tasks / artifacts | 341 / 97 / 103 (94 approved, **9 rejected**) **[V]** |
| DB users | **2** (`jys20240601`, `JJJANG0815`) **[V]** |
| Solved rooms individually verified | 12/12, each 2 senders, 17–24 msgs, 5–8 artifacts **[V]** |
| Distinct Codex sessions in loop logs | **128**, all `gpt-5.6-sol`, Codex v0.144.6 **[V]** |
| Corpus wall-clock span | 2026-07-19T20:28:52Z → 21:28:17Z = **59.4 min** **[V]** |
| `npx playwright test` run 1 (pre-fix) | **13 passed, 1 failed** — `live-room.spec.ts:56` SSE ECONNRESET **[V]** |
| `npx playwright test` run 2 (pre-fix) | **14 passed (34.7s)** — flaky, not fixed-failing **[V]** |
| **Post-fix:** results-tab `--repeat-each=10 --workers=1` | **10/10 passed** (34.7s) **[V]** |
| **Post-fix:** full suite ×3, 4 workers | **14/14 · 14/14 · 14/14** (32.3s / 38.8s / 33.0s) **[V]** |
| **Post-fix:** `live-room.spec.ts` specifically | passed in **all 3** full runs (29.7s / 36.1s / 30.4s) **[V]** |
| Session total this review | **52/52 executions, zero failures** **[V]** |
| CAS fix location | `src/components/live-room.tsx:97` (compare-and-swap before clearing session), `:106` (freshest-token re-read) **[V]** |
| `README.md:20` evidence claim | now **`12/12`** — corrected from `10/10` **[V]** |
| Evidence export structure | 13 folders × transcript/reviews/tasks/artifacts, SHA-256, redaction policy **[V]** |
| Member `role` column | still binary: host 49 / member 41 **[V]** (functional role split appears in task assignment, not schema) |

No application code, data, server, or tunnel was modified. The Playwright runs used the isolated port 3107 with a separate test database under `test-results/` and `NEXT_DIST_DIR=.next-test`, touching neither `.data/` nor the live service.
