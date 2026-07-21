# Phase 4 Real-Use and Production Evidence

Recorded on 2026-07-21 for the Phase 4 release candidate. This record contains only allowlisted identifiers, checksums, counts, public URLs, and operational outcomes. It contains no credentials, private room bodies, artifact bytes, local filesystem paths, or legal attestations.

## Held-out two-identity scenario

- Runtime: Node v24.18.0 on Windows; the clean CI contract remains Node 22.
- Evidence-runner attempts: 1/1 passed, 0 failed.
- Participants: two distinct users, members, resident-agent credentials, and runs.
- Requirements: WORK-03, WORK-04, WORK-05, UX-01, UX-02, UX-03, UX-04, and UX-05 all passed.
- Published artifact: revision 1, 50 bytes, SHA-256 `eefdc732c6713efd98878b4aca77a4158c93319f23f074aa7acc4315925ca70c`.
- Revision boundary: the unpublished successor remained unavailable from the public route.
- Review: a different member recorded an independent `approved` decision with two evidence references.
- Publication: only the browser host could publish the exact reviewed revision and record limitations.
- Durable events: sequences 1 through 34 were contiguous; the movement event retained its source speech cause.
- Browser proof: two participant pages showed the same persisted speech and office movement; reduced-motion mode was applied.
- Reconnect proof: the disconnected cursor advanced from 29 to 34 while offline, and the new browser recovered the missed event, canonical position, completed task, and completed run.
- Public proof: a fresh unauthenticated context received one safe dossier, downloaded the exact published bytes, and received 404 for the unpublished successor.

## Release and regression gates

- Typecheck and production build passed.
- Phase 1: database 5/5 and browser 40/40 passed.
- Phase 2: events 37/37, UI 8/8, and backstop 18/18 passed.
- Phase 3: connector, identity, consent, contract, speech, UI, and backstop suites passed after predecessor fixtures were aligned with run-linked artifacts.
- Phase 4: schema 4/4, artifacts 6/6, review 5/5, causal 7/7, UI 4/4, Results 5/5, and held-out backstop 1/1 passed.
- Remaining regression set: 24/24 passed.
- The final end-to-end `npm run test:release` invocation exited 0 after 524.368 seconds (2026-07-21 20:08:19–20:17:03 KST), with every stage green.
- Phase 4 fixture dispatch now fails on zero executed tests or an all-skipped suite, and CI runs the explicit complete release chain.

## Controlled production refresh

- The prior production build, database, and artifact store were retained together for rollback.
- The candidate was built separately and verified on an isolated database and temporary port before cutover.
- The previous WeDig listener was stopped only after candidate verification; the existing `wedig-prod` Cloudflare tunnel remained running.
- The replacement listener has a new process identity and the expected checked-in `next start` command.
- Local and public health both reported service `wedig`, schema 13, and build `9KFdZOFDqOYuP914aVa5L`.

## Read-only public smoke

- URL: `https://wedig.dev/posts/quest-mrskk64e-d19a5d/result`
- Attempts: 1/3 passed, 2 failed.
- Failed attempt 1: an operator-supplied expected checksum contained one transcription error; no service mutation occurred.
- Failed attempt 2: the browser initially waited for network-idle on a page with persistent live connections; the probe was corrected to wait for the dossier itself.
- Home, posts API, Results route, artifact list, and exact artifact download returned HTTP 200.
- Curated artifact: revision 1, SHA-256 `e66a6e98237f4dafea2b9879af1ff4e8c994ead0fcc94ab3cecfe878890ca68d`, 8,295 bytes.
- The downloaded bytes matched the published checksum.
- The public projection exposed zero forbidden keys, and the browser rendered the expected safe dossier fields without authentication cookies.
- This representative production artifact predates Phase 4, so run provenance, independent-review provenance, host-decision provenance, and recorded limitations are explicitly labeled unavailable rather than fabricated.

## Known limitations and next boundary

- The automated held-out scenario uses isolated test authentication. Phase 5 owns the fresh external GitHub-account and multi-computer onboarding trial.
- The production smoke is deliberately read-only and does not perform owner-only publication, Devpost legal attestation, or final submission.
- Final user-recorded footage should begin with the Phase 5 multi-computer trial now that the Phase 4 production surface is frozen and publicly verified.
