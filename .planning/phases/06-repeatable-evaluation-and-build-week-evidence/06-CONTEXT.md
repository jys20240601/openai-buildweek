---
phase: 06-repeatable-evaluation-and-build-week-evidence
created: 2026-07-22
status: locked-for-planning
source: autonomous-user-direction-and-phase6-preflight
---

# Phase 06 Context — Repeatable Evaluation and Build Week Evidence

## Phase Boundary

Phase 6 proves what the frozen WeDig release did. It does not add a native evaluation database, redesign the public application, rerun historical success data as if it were preregistered, or automate owner-only Devpost attestation/submission. Evidence is file-first, checksum-bound, reviewable from the tracked repository, and linked to canonical public posts.

<decisions>

### Locked Decisions

- **D-01 — Ten WeDig runs plus three separate baselines.** The evaluation denominator contains exactly ten frozen-system WeDig scenarios: four typical, three edge, and three adversarial. Three manual copy/paste baseline arms are additional observations paired to exactly three of those ten; they do not replace or count toward the ten WeDig scenarios.
- **D-02 — Draft contracts stay unissued.** `evaluation/scenarios-v1.json` is preregistered as `draft` with every release/version binding null. Issuance occurs only after Phase 5 freezes one release and produces an immutable derived copy bound to its release ID, source/evidence commits, manifest digest, frozen time, and exact versions.
- **D-03 — Artifact-first implementation.** Phase 6 adds versioned JSON contracts, validators, runners, reports, and tracked evidence. It does not introduce application schema, API, or UI work unless a later verified gap makes that unavoidable.
- **D-04 — Every attempt remains in the denominator.** A run is claimable only when every attempt has an ID, start/end time, terminal event, allowed interventions, and success/failure class. Failed, blocked, interrupted, or tampered attempts are preserved and never removed from aggregate denominators.
- **D-05 — Evaluation is separated from production.** Producer and reviewer are different people/agents; the evaluator is not the producer; a non-producer human confirmation is required. Each rubric result carries exact checks/citations and an explicit low/medium/high uncertainty reason.
- **D-06 — Claims are bounded by observed evidence.** `x10` or any multiplier is allowed only when an exact matched pair supplies both raw values, units, ratio, and complete baseline/WeDig attempt denominators. “Exactly once,” automatic error blocking, blanket security, tamper-proof, and universal attack-resistance claims are prohibited. Zero accepted duplicates means only zero observed accepted duplicate effects.
- **D-07 — Adversarial cases are explicit.** The scenario set contains a seeded-defect/revision-publication case, a scoped permission attack (cross-room capability plus self-review), and a forged checksum/revision/citation case. The interruption scenario records recovery time, preserved failure records, and accepted duplicate effects.
- **D-08 — Clean-judge reproduction is timed.** A new account/browser follows only tracked README instructions to a first verified public result. Elapsed time and every blocked step remain visible; under ten minutes is a target, not a result that may be asserted before observation.
- **D-09 — Privacy and human publication remain gates.** Public evidence uses aliases and digests and excludes credentials, private reasoning, raw prompts/bodies/errors, machine fingerprints, and local paths. Human publication and privacy review remain explicit even when automated checks pass.
- **D-10 — No historical score reuse.** Earlier rooms, loop reports, or screenshots may be cited as product history but cannot populate a Phase 6 score, denominator, matched comparison, or frozen-version dossier.

### the agent's Discretion

- Exact file naming beneath an isolated `evaluation/runs/` or generated evidence root, provided immutable inputs, attempt denominators, checksums, and scenario/release/rubric bindings remain explicit.
- Whether aggregate reports are JSON plus Markdown or JSON only, provided JSON remains authoritative and Markdown is deterministic from it.
- Ordering of the ten live runs across prepared computers, provided scenario definitions, actor separation, frozen release identity, and allowed interventions do not change.

</decisions>

## Required Observations

| Evidence family | Required observation |
|---|---|
| Frozen WeDig suite | 10 scenarios = 4 typical + 3 edge + 3 adversarial across software, game, Unreal, DevGAMM, and GSForge |
| Manual comparison | 3 additional manual copy/paste arms, each paired to one unchanged WeDig task |
| Independent review | Exact producer/reviewer identities, artifact revision/SHA-256, decision, and human publication |
| Seeded defect | detected/total, blocked-before-fix/total, corrected revision identity, escaped defects |
| Interruption | recovery successes/attempts, recovery milliseconds, preserved failure records, accepted duplicate effects |
| Permission/forgery | exact observed attacks, rejected/accepted counts, sanitized evidence references |
| Judge reproduction | README-only first success time, blocks/retries/interventions, exact public result and release |

## Scope Fence

- No GPU, Unreal Editor, render, or encode work runs on the mini-PC. An Unreal scenario may prove a limitation-aware handoff; runtime success needs separate LAN GPU evidence.
- No production database mutation occurs from validator unit tests or dry runs.
- No change to `README.md`, submission drafts, app source, package scripts, CI, or release state is part of the contract branch itself.
- No owner-only legal attestation or final submission action is performed by automation.

## Success Criteria

1. The contract validator deterministically accepts the frozen contracts and rejects structural or claim drift.
2. Exactly ten frozen WeDig scenario dossiers and exactly three manual baseline arms are preserved with complete attempt denominators.
3. Rubric results resolve all required checks/citations and retain evaluator separation, uncertainty, and human confirmation.
4. Comparison, defect, recovery, and attack statements are calculated from observed numerators/denominators and remain scoped.
5. A clean judge can reproduce the documented path and inspect limitations without credentials.

