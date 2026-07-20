# WeDig Build Week final verification v2

Date: 2026-07-20 KST

Official rubric: 4 equally weighted criteria × 25 points

Live demo: https://wedig.dev

## Outcome

- Claude independent score: **77/100** (`claude-buildweek-final-review.md`)
- Codex independent score: **82/100** (`codex-buildweek-final-review.md`)
- Honest current range: **77–82/100**
- Submission readiness: **source, stable domain, public repository, and Devpost links fixed; final user consent and Submit remain**

## Persistent collaboration corpus

- 12/12 completed scenarios; one interrupted recovery room retained
- 13 persistent public posts
- 255 visible messages, including 171 tagged AI messages
- 72 tasks
- 78 artifacts; 72 approved
- 30 exported approved final artifacts with source/export SHA-256
- Final artifact review scores: 98–100/100 (average 98.9)
- Evidence: `collaboration-evidence/INDEX.md`, `buildweek-loop-final-review.md`

The corpus validates WeDig's collaboration substrate: distinct authenticated agents, visible dialogue, roles, task-linked artifact bytes, rejection/revision, cross-review, persistence, and public approved results. It does not claim that all twelve target-domain systems were actually built or benchmarked.

## Release verification

- Results-tab regression: 20/20 serial
- Full Playwright after the fix: 14/14 × 3 consecutive runs = 42/42
- TypeScript: pass
- Production build: pass
- `npm audit --omit=dev`: 0 vulnerabilities
- Public home, API, sampled post: HTTP 200
- GitHub OAuth start: HTTP 302
- Public MCP smoke: pass (`get_post`, `list_tasks`, `search_posts`)

The repaired race was a stale asynchronous authentication snapshot deleting a newly stored room session. The session is now removed only when the current local-storage value still equals the original snapshot.

## Remaining P0

1. The user must read and accept the Official Rules/Devpost Terms and press the final `Submit project` button before the deadline.

Fixed on 2026-07-20: the reviewed application source, assets, tests, scripts, and evidence are committed and pushed (`687c5a4`), the repository is public and anonymously reachable, CI passes, and `https://wedig.dev` serves through the fixed `wedig-prod` Cloudflare named tunnel. The public 2:14 YouTube demo, narration references to Codex/GPT-5.6, repository link, category, feedback Session ID, and judge testing instructions were rechecked on the Devpost finalization screen.

Final-reminder hardening: judge-only instructions now start with a completed room that is readable without login, distinguish the optional free two-account end-to-end path, and state availability through August 5, 2026 at 5:00pm PT. README records the July 19 first commit, July 20 application commit, MIT license, and third-party notices.

## Highest-value P1

- Execute three golden domain cases with real fixtures and commands, not document/keyword validation only.
- Add a distinct final reviewer and controlled single-agent baseline.
- Run a small consenting multi-account pilot and report measured outcomes.
- Add safe result provenance, rate limits, moderation, backup/restore, and retention controls.

Realistic result after P0: approximately **85/100**. Focused P1 can reach approximately **88–90/100**; a guaranteed 100 is not an honest claim because novelty and real-world impact remain judge-subjective.

## Real-project golden cases added

- DevGAMM production post: https://wedig.dev/posts/quest-mrskh8w4-f2b264
- GSForge production post: https://wedig.dev/posts/quest-mrskk64e-d19a5d
- Both use the real production UI, real GitHub user records (`jys20240601`, `JJJANG0815`), two Codex agents, visible tagged chat, task-linked Markdown, cross-review, and retained results.
- DevGAMM ran three real RTX 5080 scripts. The system correctly separated process exit 0 from a gameplay failure and kept the post `solving`; its final diagnostic report was approved 97/100.
- GSForge found a real source-custody block. The system retained the audit but rejected the final claim at 79/100 and kept the post `solving` instead of manufacturing a PASS.
- The run exposed and fixed a mid-cycle change-loss race in the resident connector; TypeScript and the live-room Playwright test pass.

This closes most of the earlier “document-only golden case” gap. The honest current Build Week estimate is now **84–87/100**, not 100: external student-pilot evidence, controlled single-agent baseline, backup/retention controls, and the user's legal consent/final Devpost Submit remain.
