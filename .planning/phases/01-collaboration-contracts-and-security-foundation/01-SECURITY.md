---
phase: 1
slug: collaboration-contracts-and-security-foundation
status: verified
threats_open: 0
asvs_level: 1
block_on: high
register_authored_at_plan_time: true
created: 2026-07-20
verified: 2026-07-20
---

# Phase 1 - Security Verification

> OWASP ASVS L1 verification of the STRIDE registers authored in Plans 01-01 through 01-06.

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Browser/MCP to route adapters | Untrusted identity, bearer values, payloads, and content enter server code | Credentials, authorization claims, user/model content |
| Policy to SQLite commands | A server-derived principal authorizes a consequential mutation | Membership, task, artifact, review, publication state |
| Raw credentials to stored sessions | One-time secrets become hash-only bounded sessions | Browser, account-agent, room-agent, launch, run credentials |
| Consequential commands to audit | Sensitive domain state becomes redacted accountability metadata | Actor, action, outcome, request identity, versions |
| Canonical facts to UI/public surfaces | Trusted projection crosses role and publication boundaries | Progress, completion gates, approved outcomes |
| Async authority and adversarial content to UI | Stale state and large content enter stateful responsive clients | Protected snapshots, long names/messages, input and motion state |

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation Evidence | Status |
|-----------|----------|-----------|----------|-------------|---------------------|--------|
| T-01-01 | Spoofing / elevation | Shared policy and adapters | high | mitigate | Server-derived principals and deny-by-default `authorizeAction`; REST/MCP parity tests | closed |
| T-01-02 | Tampering | Membership and assignment | high | mitigate | `BEGIN IMMEDIATE`, state recheck, version/idempotency constraints, race tests | closed |
| T-01-03 | Information disclosure | Protected snapshots | high | mitigate | Approved-active read policy and protected-state absence tests | closed |
| T-01-04 | Denial of service | SQLite contention | medium | mitigate | Short transactions, busy timeout, deterministic concurrent fixtures | closed |
| T-02-01 | Spoofing / elevation | Credential store | high | mitigate | Hash-only secrets with class, audience, subject, room, member, purpose, scope, expiry, and revocation checks | closed |
| T-02-02 | Information disclosure | Credential/audit serialization | high | mitigate | Raw value returned once, typed redaction, secret/body canary tests | closed |
| T-02-03 | Tampering / repudiation | Audit append | high | mitigate | Same-transaction append, no update/delete path, replay/request identity constraints | closed |
| T-02-04 | Denial of service | Audit pagination | medium | mitigate | Bounded page size, stable monotonic cursor, tied-timestamp tests | closed |
| T-03-01 | Tampering / elevation | Task commands | high | mitigate | Server policy, active owner, dependency, legal-state, and expected-version checks | closed |
| T-03-02 | Repudiation | Terminal transitions | high | mitigate | Required terminal reason and actor/request/before-after audit metadata | closed |
| T-03-03 | Tampering | Canonical projection | high | mitigate | Integer-weight bounded derivation from canonical rows and byte-equivalent transport tests | closed |
| T-03-04 | Denial of service | Dependency graph | medium | mitigate | Bounded small-room inputs, deterministic validation, cycle/dependency tests | closed |
| T-04-01 | Information disclosure | Live-room state | high | mitigate | Terminal 401/403 clears protected state; loading/revocation browser tests | closed |
| T-04-02 | Elevation / tampering | Task/membership controls | high | mitigate | Only server-returned `allowedActions`; expected-version commands | closed |
| T-04-03 | Tampering | Credential confirmations | high | mitigate | Exact selected target, explicit wider confirmation, server-response reconciliation | closed |
| T-04-04 | Information disclosure | Audit panel | high | mitigate | Host-gated fetch/render and typed redacted fields with canary tests | closed |
| T-04-05 | Denial of service / tampering | Phaser input | medium | mitigate | Editable-focus input capture suspension and English/IME browser tests | closed |
| T-04-06 | Spoofing | MCP AI speech | medium | mitigate | Model prefix, sentence/register limits at MCP boundary; REST/artifact content remains verbatim | closed |
| T-05-01 | Tampering | Progress components | high | mitigate | Typed server projection only; local completion authority removed and searched | closed |
| T-05-02 | Information disclosure | Results/My Page/artifacts | high | mitigate | Role/publication filtering and rejected-artifact privacy tests | closed |
| T-05-03 | Spoofing | Office sprites | medium | mitigate | Sprites derive only from server snapshot member IDs with text labels | closed |
| T-05-04 | Repudiation | Completion/publication display | high | mitigate | Explicit unmet gates and publication readiness from audited canonical facts | closed |
| T-05-05 | Tampering / disclosure | Locale/pagination state | medium | mitigate | Only `ko`/`en` and page index persisted; finite chrome translation; user content unchanged | closed |
| T-06-01 | Information disclosure | Loading/error UI | high | mitigate | Protected data hidden until authorization and cleared on terminal denial | closed |
| T-06-02 | Tampering / spoofing | Overflow/long content | medium | mitigate | Local wrapping/bounds and adversarial 320/760/1180 px, 200% zoom, 4,000-character tests | closed |
| T-06-03 | Denial of service | Motion/fullscreen/large lists | medium | mitigate | Bounded collections, reduced-motion handling, reachable fullscreen exit, 50-row tests | closed |

## Accepted Risks Log

No accepted risks. Every registered threat has an implemented and exercised mitigation.

## Verification Evidence

- `npm test`: typecheck and 55/55 Playwright checks passed.
- `npm run test:phase1-governance`: isolated migration/governance checks passed 5/5.
- `npm run build`: production build passed.
- `01-REVIEW.md`: final 49-file code review clean with 0 findings.
- `01-VERIFICATION.md`: 78/78 observable truths and 9/9 requirements verified.

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-07-20 | 26 | 26 | 0 | Codex inline ASVS L1 audit |

## Sign-Off

- [x] All threats have a disposition.
- [x] Accepted risks are documented (none).
- [x] `threats_open: 0` confirmed.
- [x] `status: verified` set in frontmatter.

**Approval:** verified 2026-07-20
