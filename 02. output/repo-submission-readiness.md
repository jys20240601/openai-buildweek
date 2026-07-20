# WeDig repository submission readiness

Checked: 2026-07-20 KST

## Verdict

**Judge-ready; final user consent and Submit remain.** The full application is committed at `687c5a4`, pushed to `main`, and the repository is public. Anonymous GitHub access returns HTTP 200. The matching GitHub Actions run completed successfully.

## Verified release state

| Item | Result |
|---|---|
| Source repository | `https://github.com/jys20240601/openai-buildweek` · PUBLIC |
| Candidate commit | `687c5a4` |
| CI | TypeScript, production build, Playwright · PASS |
| Local E2E | 14/14 with 4 workers |
| Dependency audit | `npm audit --omit=dev` · 0 vulnerabilities |
| Secret-pattern scan | Private-key, GitHub/OpenAI token patterns · 0 real credentials |
| Public demo | `https://wedig.dev` · HTTP 200 |
| OAuth | GitHub redirect and `https://wedig.dev/api/auth/github/callback` verified |
| Public MCP | `get_post`, `list_tasks`, `search_posts` · PASS |

## Devpost final-reminder audit

- [x] Video is public, 2:14, under three minutes, and the YouTube link responds.
- [x] Voiceover explicitly explains the product, Codex, and the pinned GPT-5.6 connector.
- [x] `/feedback` Codex Session ID is entered.
- [x] Repository is public, so separate private-repository invitations are unnecessary.
- [x] README contains setup, test commands, and separate Codex/GPT-5.6 usage evidence.
- [x] Web and Windows connector installation/testing paths are in the judge-only field.
- [x] Submitter type is Individual; there are no unaccepted teammate invitations.
- [x] Category is Work & Productivity.
- [ ] The project remains DRAFT until the user accepts the rules and presses `Submit project`.

## Devpost corrections applied

- Replaced the expired Quick Tunnel demo link with `https://wedig.dev`.
- Added the public GitHub repository as a second project link.
- Replaced the judge-only Quick Tunnel instructions with the fixed domain, public source link, GitHub two-account workflow, and Windows connector path.
- Saved through the finalization screen without checking the legal-consent box or pressing Submit.

## Operational caution

`wedig.dev` is served by the mini-PC. The `WeDig Production` scheduled task starts the app and named tunnel at Windows logon, but the machine must remain powered, online, and logged in during judging. A managed host plus off-machine backup is the remaining reliability upgrade.

## Official-rules cautions

- Deadline: July 21, 2026 at 5:00pm PT. After that, submission materials cannot be substantively changed.
- Test access must remain free and available through August 5, 2026 at 5:00pm PT.
- The public repository includes an MIT license and third-party notices.
- README now records the July 19 first commit and July 20 application commit, clearly placing the submitted implementation inside the Build Week period.
- Submitted material is in English. The project description was manually proofread against implemented behavior and measured evidence; it is not an unedited AI-generated description.
- Remaining user-only action: read the Official Rules and Devpost Terms, accept them, and press `Submit project`.
