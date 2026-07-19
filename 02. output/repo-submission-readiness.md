# WeDig repository submission readiness

Checked: 2026-07-20 KST

Scope: repository hygiene only; no staging, commit, push, deletion, runtime data, server, or tunnel changes.

## Verdict

**P0 — not judge-ready yet.** `main` points to `5c54ec0` (`2026-07-19 chore: number project folders`), but Git tracks only **15 files**. The production application (`src/`, `public/`, `scripts/`, `tests/`, package/config files) is still untracked. The GitHub repository is **PRIVATE**.

Snapshot after the safe ignore update and before this report was written: **2 modified tracked files, 93 untracked paths**. Do not use `git add -A`; select source and evidence deliberately.

## Commands and observed status

| Command | Observed status |
|---|---|
| `git branch --show-current` | `main` |
| `git log -1 --format='%h %cs %s'` | `5c54ec0 2026-07-19 chore: number project folders` |
| `git ls-files \| Measure-Object` | 15 tracked files |
| `git status --porcelain=v1` | Snapshot: 2 modified tracked; 93 untracked after ignores, before this report |
| `gh repo view --json nameWithOwner,visibility,url,defaultBranchRef` | `jys20240601/openai-buildweek`, `PRIVATE`, default `main` |
| `git diff --check` | PASS; existing LF→CRLF warnings for README and submission log |
| `git check-ignore -v --no-index ...` | `.env*`, `.next-*`, `.data`, logs, SQLite, test output, and TS build info are ignored |
| Read-only regex scan of non-generated text files | No private-key header, GitHub/OpenAI key, bearer value, JWT, URL credential, or named-secret assignment detected |

The regex scan is a guardrail, not a guarantee. Review staged content again before commit, especially generated reports and downloaded HTML.

## Safe `.gitignore` update

Added only clear local/generated or credential-risk patterns:

- `.next-*/`
- `.env`, `.env.*`, with `!.env.example`
- `*.log`
- `*.sqlite`, `*.sqlite-shm`, `*.sqlite-wal`

Existing exclusions remain: `node_modules/`, `.next/`, `*.tsbuildinfo`, `.data/`, `playwright-report/`, `test-results/`.

## Track deliberately

- Product: `.gitignore`, `package.json`, `package-lock.json`, `next.config.ts`, `tsconfig.json`, `next-env.d.ts`, `playwright.config.ts`
- Runtime source/assets: `src/`, `public/`
- Reproducibility: `scripts/`, `tests/`
- Judge documentation: `README.md`, `THIRD_PARTY_NOTICES.md`, `remote-collab-runbook.md`, relevant `01. docs/`
- Selected evidence only: final rubric/review, final loop manifest/report, submission draft, and a small set of final screenshots from `02. output/`

## Keep out or review manually

- Already ignored: `.data/`, all `.next*` build trees, `node_modules/`, test reports, logs, SQLite files, `.env*`, TS build info
- Do not bulk-stage: `.design-import-20260720/`, `.design-office-import-20260720/`, `02. output/devpost-video/`, raw workflow artifacts, temporary HTML, and the many intermediate screenshots
- `03. prototype/`: track only if it remains part of the submitted product; otherwise leave out as obsolete prototype material

## Required next actions

1. Selectively stage the track list and only final evidence; rerun secret scan on the staged diff.
2. Build/test from a clean checkout of the candidate commit.
3. Commit and push the complete app.
4. Before submission, either make the repo public or grant the judge accounts required by the official rules access to the private repo.
5. Verify the judge can open the exact commit without the owner's GitHub session.
