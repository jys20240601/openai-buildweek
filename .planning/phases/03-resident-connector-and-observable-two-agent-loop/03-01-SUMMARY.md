---
phase: 03-resident-connector-and-observable-two-agent-loop
plan: "01"
subsystem: test-harness
tags: [codex-cli, jsonl, fixtures, playwright, ci-isolation]
requires: []
provides:
  - fake-codex-cli
  - codex-event-fixture-corpus
  - phase3-suite-harness
  - phase3-named-gates
affects:
  - .gitignore
  - package.json
tech-stack:
  added: []
  patterns:
    - "WEDIG_CODEX_EXECUTABLE indirection selects a replay CLI instead of a real binary"
    - "Per-suite isolated SQLite database, artifact dir, output dir, and argv log under test-results/"
    - "Fixture replay splits a JSON line across two writes so readline is the only correct consumer"
key-files:
  created:
    - tests/fixtures/codex-events/success.jsonl
    - tests/fixtures/codex-events/mcp-denied.jsonl
    - tests/fixtures/codex-events/auth-401.jsonl
    - tests/fixtures/codex-events/mcp-startup-failure.jsonl
    - tests/fixtures/codex-events/sandbox-declined.jsonl
    - tests/fixtures/codex-events/skills-leak.jsonl
    - tests/fixtures/codex-events/resume.jsonl
    - tests/fixtures/codex-events/unknown-vocabulary.jsonl
    - tests/fixtures/codex-events/README.md
    - scripts/phase3-fake-codex.mjs
    - scripts/phase3-connector-fixtures.cjs
    - tests/phase3-connector.spec.ts
  modified:
    - package.json
    - .gitignore
decisions:
  - "The fake CLI resolves its doctor `current executable` to its own path, so a connector that spawns what doctor reports reaches the replay CLI with no extra indirection"
  - "Fixture-count assertion is a lower bound (>= 8), not equality, so plan 03-10 can add a ninth fixture without breaking this wave-1 gate"
  - "unknown-vocabulary.jsonl is labelled shape-inferred rather than observed, because item.updated and turn.failed were extracted from the codex.exe binary and never seen live (Assumption A6)"
metrics:
  duration: ~45m
  completed: 2026-07-21
status: complete
---

# Phase 3 Plan 01: Codex Replay Harness Summary

A deterministic fake Codex CLI, eight recorded JSONL event fixtures, and seven per-suite isolated test gates that let every later Phase 3 plan prove its work on Ubuntu CI with no Codex CLI and no Codex credentials.

## What Was Built

**The fixture corpus** (`tests/fixtures/codex-events/`) transcribes the `codex-cli 0.144.6` observations from `03-RESEARCH.md` into eight replayable streams. The event types, item types, status values, and literal error strings are the recorded ones; only `server`/`tool` fields are retargeted from the probe's throwaway server to `wedig_room`. `README.md` maps every fixture to its Evidence ID and states its fidelity.

The three paths CI can never reproduce live are genuinely represented, not merely named:

- **Credential expiry** — `auth-401.jsonl` carries five bare `error` events with the exact `Reconnecting... N/5 (unexpected status 401 Unauthorized ...)` text, the shape the connector must fail fast on rather than treat as a transport retry.
- **`turn.failed`** — `unknown-vocabulary.jsonl` carries it alongside `item.updated`, a `reasoning_summary` item, a `web_search` item, and a deliberately fabricated `codex.future_event`, so reducer tolerance is provable.
- **Resume** — `resume.jsonl` reuses the exact `thread_id` that `success.jsonl` starts, so a resume test that continues the wrong thread fails.

`mcp-startup-failure.jsonl` is intentionally empty: a `required=true` MCP server that fails to start writes nothing to stdout, and a stdout-only parser would read that as success.

**The fake CLI** (`scripts/phase3-fake-codex.mjs`, `node:` built-ins only) is built to punish the same mistakes the real CLI punishes, not to make tests easy:

| Behavior | Reproduction |
|---|---|
| `exec resume` argv rejection | `--sandbox`, `-C`, `--cd`, `--add-dir`, `--color` each exit 2 with an `unexpected argument` message and zero stdout |
| Unclosed-stdin hang | `exec` awaits stdin to end before emitting anything; an open pipe blocks forever |
| Split-line JSONL chunking | One JSON object is split at an interior offset across two writes separated by a real 25 ms delay, so a per-chunk parser sees two invalid fragments |
| stderr-only startup failure | `WEDIG_FAKE_CODEX_STDERR` plus `WEDIG_FAKE_CODEX_EXIT` produce a non-zero exit with silent stdout |

It also appends every invocation's full argv, resolved subcommand, and cwd to `WEDIG_FAKE_CODEX_ARGV_LOG` before doing anything else — including before a run that hangs — so tests assert on the exact flags the connector built. `doctor --json` returns a schemaVersion 1 report keyed as recorded (`runtime.provenance`, `auth.credentials`, `updates.status`, `network.websocket_reachability`, `config.load`), with named checks flippable via `WEDIG_FAKE_CODEX_DOCTOR_FAIL`.

**The harness** (`scripts/phase3-connector-fixtures.cjs`) follows the phase2 shape: it reuses `prepareLegacyDatabase` and keeps the `assertTestPath` guard, which is applied to all four derived paths so no suite argument can reach `.data/`. Seven suites (`connector`, `identity`, `consent`, `contract`, `speech`, `ui`, `backstop`) each get their own database, artifact directory, output directory, `OPENCOLLAB_TEST_RUN_ID`, and argv log, plus `WEDIG_CODEX_EXECUTABLE` pointed at the fake CLI. A suite whose spec file does not exist yet exits 2 naming the missing path, so a later plan cannot silently pass by not writing its spec.

**The connector spec** (`tests/phase3-connector.spec.ts`) proves six contracts: harness environment wiring, fixture corpus parsing plus the three hard failure paths, argv capture, resume rejection across all four flags (and acceptance of the reduced set), split-line reassembly, and the unclosed-stdin hang. The split-line test asserts both that reassembly works *and* that a per-chunk parser throws — otherwise the test would still pass if the fake CLI stopped splitting.

## Verification

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run test:phase3-connector` | exit 0, 6 passed |
| `npm test` (full baseline) | exit 0, 81 passed / 43 skipped |
| `npm run build` | exit 0 (run inside the harness) |
| Missing-spec gate (`npm run test:phase3-identity`) | exit 2, names `tests/phase3-identity.spec.ts` |
| Unknown suite argument | rejected before any path is derived |

Baseline was 81 passed / 37 skipped. Passed is unchanged; skipped rose by exactly the 6 new connector tests, which skip outside their harness by design.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] `scripts/*` is gitignored behind an explicit allowlist**

- **Found during:** Task 2, at commit time
- **Issue:** `.gitignore:22` ignores `scripts/*` with a per-file allowlist. Both plan artifacts under `scripts/` were unstageable, so Tasks 2 and 3 could not be committed at all.
- **Fix:** Added `!scripts/phase3-connector-fixtures.cjs` and `!scripts/phase3-fake-codex.mjs` to the existing allowlist. No `git add -f`.
- **Files modified:** `.gitignore`
- **Commit:** ec260e1

Noted for a future cleanup, not fixed here (out of scope): `scripts/phase1-db-fixtures.cjs` is tracked but absent from the allowlist, so it would become unstageable if ever removed and re-added.

### Orchestrator-Directed Changes

**Fixture-count assertion relaxed to `>= 8`.** The plan's Task 2 verify command threw on `f.length !== 8`. Written as a lower bound instead, on explicit orchestrator instruction, so plan 03-10 can add a workspace-project-instruction fixture without breaking this wave-1 gate. Same protection, no landmine.

## Environment Notes

The first `npm run test:phase3-connector` attempt failed with `http://127.0.0.1:3107 is already used` — the concurrently running 03-02 agent held the Playwright web server port. `playwright.config.ts` hardcodes 3107 and is outside this plan's `files_modified`, so the run was retried after the port freed rather than reconfigured. This is a **concurrent-execution artifact only**; the seven Phase 3 gates run sequentially within one `npm run` and do not contend with each other.

## Intentional Non-Stubs

Six of the seven registered `test:phase3-*` scripts resolve to spec files that do not exist yet, and `test:phase3` currently chains only the connector suite. This is the plan's design, not an incomplete implementation: each unwritten suite exits 2 with the missing path named, and plan 03-13 finalizes the chain and the CI gate. No placeholder specs were created, because a passing empty spec is exactly the silent-green failure this harness exists to prevent.

## Follow-ups for Later Plans

- `WEDIG_CODEX_EXECUTABLE` resolves to a `.mjs`, so the connector's spawn helper (plan 03-02+) must invoke it through `process.execPath`. The fake CLI's `doctor` reports its own path as `current executable`, so a connector that spawns what doctor reports needs no special case beyond the `.mjs` handling.
- Fixture files are checked in with LF; Git normalizes to CRLF on Windows checkout. Consumers must tolerate a trailing `\r` (`readline` and `JSON.parse` both do). If a future consumer does byte-exact comparison, add a `.gitattributes` rule.
- `unknown-vocabulary.jsonl` payload shapes are inferred from binary token extraction. Per Open Question 2, no connector logic may branch on `turn.failed`'s inner fields until a real one is observed.

## Self-Check: PASSED

All 12 created files verified present on disk. All three commits (330f9f8, ec260e1, dcb7944) verified in git history.
