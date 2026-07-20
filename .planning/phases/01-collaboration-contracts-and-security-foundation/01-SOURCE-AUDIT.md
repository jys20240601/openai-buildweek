# Phase 01 Multi-Source Coverage Audit

**Audited:** 2026-07-20  
**Result:** All in-scope source items are planned; deferred Phase 2–6 items are excluded.

| Source | ID | Feature / constraint | Plan | Status | Notes |
|--------|----|----------------------|------|--------|-------|
| GOAL | — | Safe room governance through consistent authorization, legal workflow transitions, audit history, and canonical completion | 01-01..06 | COVERED | Domain contracts plus usable cross-surface UI. |
| REQ | GOV-01 | Approve/reject pending member; no protected access before approval | 01-01, 01-04 | COVERED | Policy/commands plus visible gate. |
| REQ | GOV-02 | Approved-member-only assignment; removal immediately loses authority | 01-01 | COVERED | Transactional remove-vs-assign proof. |
| REQ | GOV-03 | Independently expiring/revocable scoped credential classes | 01-02, 01-04 | COVERED | Generic session lifecycle and management UI. |
| REQ | GOV-04 | Same deny-by-default REST/MCP result | 01-01 | COVERED | One policy corpus and command seam. |
| REQ | GOV-05 | Untrusted content cannot grant/bypass authority | 01-01 | COVERED | Typed inputs, Unicode/adversarial coverage, prohibition. |
| REQ | GOV-06 | Host append-only consequential audit | 01-02, 01-04 | COVERED | Transactional redacted append plus host UI. |
| REQ | WORK-02 | Single-owner task, criteria, dependencies, legal transitions | 01-03, 01-04 | COVERED | Versioned state machine and returned actions. |
| REQ | WORK-06 | Identical canonical progress/completion on five surfaces | 01-03, 01-05, 01-06 | COVERED | One projection and cross-surface browser proof. |
| REQ | WORK-07 | Completion requires task/artifact/review/host-publication gates | 01-03, 01-05, 01-06 | COVERED | Explicit unmet gates; no automatic publication. |
| RESEARCH | DB | Central SQLite owner, numbered migrations, legacy/rerun fixtures | 01-01 | COVERED | Existing path and modular monolith retained. |
| RESEARCH | Policy | REST/MCP → shared policy → command → short transaction | 01-01 | COVERED | Shared action/principal contract. |
| RESEARCH | Credentials | Hashes and bounded metadata only; current-state recheck | 01-02 | COVERED | Multi-session/revocation race tests. |
| RESEARCH | Workflow | Explicit transition table, dependencies, optimistic version | 01-03 | COVERED | Complete matrix and concurrency tests. |
| RESEARCH | Projection | Integer weighted progress and explicit completion gates | 01-03 | COVERED | Deterministic boundary/precision contract. |
| RESEARCH | Validation | Focused domain/API, Playwright journeys, static/build gate | 01-01..06 | COVERED | Uses installed Playwright and Node 22; no package install. |
| RESEARCH | Scope | No ORM, queue, distributed coordinator, event outbox, R2, or new service | 01-01..06 | COVERED | Phase boundaries preserved. |
| CONTEXT | D-01 | One shared deny-by-default REST/MCP policy and command boundary | 01-01 | COVERED | Cited in Task 2. |
| CONTEXT | D-02 | All content/model/tool output is untrusted data | 01-01 | COVERED | Cited in Tasks 2–3 and prohibition. |
| CONTEXT | D-03 | Assignment requires current approved active member | 01-01 | COVERED | Cited in transactional checks. |
| CONTEXT | D-04 | Distinct credential capability classes | 01-02 | COVERED | Generic class metadata. |
| CONTEXT | D-05 | Multiple independently expiring sessions | 01-02 | COVERED | Multi-device/session tests. |
| CONTEXT | D-06 | Selected revoke takes effect next check; wider revoke explicit | 01-02 | COVERED | Separate commands and prohibition. |
| CONTEXT | D-07 | Persist hashes/non-secret metadata only | 01-02 | COVERED | Issuance/redaction contract. |
| CONTEXT | D-08 | Server owns legal task transitions | 01-03 | COVERED | Cited in Task 2. |
| CONTEXT | D-09 | Owner, criteria, dependencies, version, terminal reason | 01-03 | COVERED | Cited in Task 2. |
| CONTEXT | D-10 | All completion gates must pass | 01-03 | COVERED | Cited in Task 3 and prohibition. |
| CONTEXT | D-11 | Five surfaces consume one canonical projection | 01-03, 01-05, 01-06 | COVERED | Cited in projection and UI tasks. |
| CONTEXT | D-12 | Audit consequential decisions, not all chat/reasoning | 01-02 | COVERED | Cited in Task 3. |
| CONTEXT | D-13 | Required redacted causal audit metadata | 01-02 | COVERED | Cited in Task 3. |
| CONTEXT | D-14 | Host-only private audit; public dossier later | 01-02, 01-04 | COVERED | Host API/UI only. |

## Probe Equality

- Requirement edge probe: 44 applicable = 16 truths in 01-01 + 10 truths in 01-02 + 18 truths in 01-03; 0 silently dropped.
- UI consideration probe: 42 applicable = 30 covered + 12 backstop, lifted across live-room, cross-surface, and visual-state plans 01-04 through 01-06; 0 unresolved.
- Prohibition recall: four bespoke items = one in 01-01 + two in 01-02 + one in 01-03; all descriptor-less, flagged-unverified, 0 silently dropped.
- Generic OWASP/injection/path/security canon is referred to the Phase security audit and not duplicated as a bespoke prohibition.

## Excluded by Locked Phase Boundary

Durable wakeups/replay (Phase 2), automatic resident Codex execution and mole chat lifecycle (Phase 3), artifact revision/review causality (Phase 4), R2/deployment/onboarding (Phase 5), and preserved ten-scenario Build Week evaluation (Phase 6) are not Phase 1 gaps.
