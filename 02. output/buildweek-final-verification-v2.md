# WeDig Build Week final verification v2

Date: 2026-07-20 KST

Official rubric: 4 equally weighted criteria × 25 points

Live demo: https://field-completed-witness-scenario.trycloudflare.com

## Outcome

- Claude independent score: **77/100** (`claude-buildweek-final-review.md`)
- Codex independent score: **82/100** (`codex-buildweek-final-review.md`)
- Honest current range: **77–82/100**
- Submission readiness: **P0 fail until the reviewed source is committed, pushed, and judge-accessible**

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

1. Selectively stage the product source, assets, tests, scripts, package/config files, README, notices, and curated evidence; rerun staged secret/license checks.
2. Commit and push the candidate SHA. The current remote `main` still tracks only 15 files and contains no application source/tests.
3. Make the repository public or grant `testing@devpost.com` and `build-week-event@openai.com` access; verify from a clean account.
4. Replace the Quick Tunnel with stable hosting or a named fixed tunnel for the judging window.
5. Confirm the YouTube video is Public and complete the final Devpost Submit before the deadline.

## Highest-value P1

- Execute three golden domain cases with real fixtures and commands, not document/keyword validation only.
- Add a distinct final reviewer and controlled single-agent baseline.
- Run a small consenting multi-account pilot and report measured outcomes.
- Add safe result provenance, rate limits, moderation, backup/restore, and retention controls.

Realistic result after P0: approximately **85/100**. Focused P1 can reach approximately **88–90/100**; a guaranteed 100 is not an honest claim because novelty and real-world impact remain judge-subjective.
