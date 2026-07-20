# Phase 1: Collaboration Contracts and Security Foundation - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md; this log preserves the alternatives considered.

**Date:** 2026-07-20
**Phase:** 1-Collaboration Contracts and Security Foundation
**Mode:** `--auto`; the user explicitly authorized continuous progress without approval prompts
**Areas discussed:** Authorization and untrusted input, Credential lifecycle, Task and completion state, Audit visibility

---

## Authorization and Untrusted Input

| Question | Options considered | Selected |
|----------|--------------------|----------|
| Source of equivalent REST/MCP permission decisions | Shared policy matrix; separate REST/MCP checks; route-specific checks | Shared deny-by-default policy matrix |
| Whether room content can alter authority | Data-only typed commands; trust host messages; model-directed policy | Treat every content source as untrusted data |

**Selection:** Recommended shared policy and typed-command boundary.
**Notes:** Existing REST and MCP routes already converge on collaboration-store functions, making one policy seam the smallest reliable change.

---

## Credential Lifecycle

| Question | Options considered | Selected |
|----------|--------------------|----------|
| Multiple devices and tabs | Independent expiring sessions; rotate one shared token; reuse a non-expiring token | Independent expiring sessions |
| Revocation breadth and timing | Immediate scoped revocation; revoke everything; wait for expiry | Immediate scoped revocation |

**Selection:** Multiple hashed session records with independent expiry and revocation.
**Notes:** This directly prevents a rejoin in one tab from invalidating another and keeps browser, account-agent, room-agent, launch, and run capabilities separate.

---

## Task and Completion State

| Question | Options considered | Selected |
|----------|--------------------|----------|
| Owner of workflow truth | Server-derived state machine; client callbacks; host manual toggle | Server-derived state machine |
| Completion condition | All canonical gates; all tasks submitted; host toggles complete | All canonical approval gates |
| Cross-page progress | One canonical projection; page-specific calculations; browser-local state | One canonical projection |

**Selection:** Explicit legal server transitions and derived completion/progress.
**Notes:** Later artifact/review phases can populate the already-defined gates without changing what completion means.

---

## Audit Visibility

| Question | Options considered | Selected |
|----------|--------------------|----------|
| Audit scope | Structured consequential events; every request/message; errors only | Structured consequential events |
| Audience | Host audit plus redacted public dossier; public full audit; operator logs only | Host audit plus later redacted public dossier |

**Selection:** Append-only room-scoped security/business decisions with correlation fields and no secrets.
**Notes:** Chat remains the human collaboration record; audit events prove authority and transitions without exposing chain-of-thought or credentials.

## the agent's Discretion

- Exact schema/module names, migration numbering, TTL values, error codes, audit pagination, and interface placement.
- Transaction/optimistic-version mechanics and test-fixture structure within the decisions above.

## Deferred Ideas

- Phase 2: durable wakeups, replay, leases, and run-scoped credentials.
- Phase 3: automatic Codex cycles and visible mole-style lifecycle messages.
- Phase 4: artifact revision review and causal collaboration UI.
- Phase 5: durable production storage, recovery, and onboarding.
- Phase 6: repeated evaluation and judge-facing evidence.
