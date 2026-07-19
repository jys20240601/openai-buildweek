# WeDig — Codex independent Build Week final review

**Reviewed:** 2026-07-20 KST

**Scope:** official rules, current worktree/repository state, README, the 12/12 collaboration corpus and exports, and read-only public smoke checks.

**Mutation boundary:** no application, runtime data, database, server, or tunnel was changed; the test/build suite was not rerun.

## Final verdict

**Product score: 82/100, up 7 points from the 75/100 in `codex-buildweek-review-v2.md`.**

**Submission readiness: FAIL / P0 — not judge-ready.**

The new corpus proves that WeDig can repeatedly coordinate two separately authenticated Codex agents through real persisted posts, visible dialogue, assigned tasks, stored artifact bytes, cross-review, rejection/revision, approval, and public retrieval. That materially improves the evidence for the product’s core claim.

It does not yet prove that the 12 domain solutions work in their target systems. The corpus runner’s machine gate checks collaboration facts and document properties—two AI authors, message/artifact counts, author/reviewer separation on a role artifact, final approval, parsed score, required-term presence, and minimum bytes. At least the netcode final artifact correctly discloses that no engine build/logs were supplied and every product test remains “미실행”; the 98–100 scores are agent/host review scores, not independent external benchmark results.

The product can compete if made reproducible. Today, however, the configured repository is private and the application is still outside the committed repository: `main` points to `5c54ec0`, Git tracks 15 files, `src/` tracks 0 files, and `tests/` tracks 0 files. This fails the repository/testing requirement until a complete candidate commit is pushed and made accessible to judges.

## Official judging basis

The [OpenAI Build Week Official Rules](https://openai.devpost.com/rules) use a stage-one viability/required-tool pass, followed by four **equally weighted** criteria:

- Technological Implementation — 25
- Design — 25
- Potential Impact — 25
- Quality of the Idea — 25

The rules also require a working, consistently runnable project; a public YouTube demo under three minutes with audio explaining Codex and GPT-5.6 use; a public licensed repository or a private repository shared with `testing@devpost.com` and `build-week-event@openai.com`; README collaboration evidence; a `/feedback` Codex Session ID; and free judge access through the judging period. These are submission gates, not bonus points. See [Project and Submission Requirements](https://openai.devpost.com/rules).

## Current read-only evidence

### Verified strengths

| Evidence | Current observation |
| --- | --- |
| Live application | Home, `/api/posts`, sampled corpus post, `wedig-agent.mjs`, and public approved artifact returned HTTP 200 |
| Live corpus persistence | The public API still contains all 13 corpus posts: 12 `solved`, one intentionally retained `open` recovery run |
| Public MCP | Smoke passed with `get_post`, `list_tasks`, and `search_posts` |
| Artifact integrity | All 30 exported artifact files matched their metadata SHA-256; the sampled netcode artifact’s live HTTP `Digest` exactly matched the local export |
| Post-fix browser stability | Coordinator-supplied evidence reports stale-session CAS protection, results-tab 20/20 serial, and three full four-worker suites at 14/14 each (42/42 total); TypeScript also passed |
| Video | Public YouTube URL returned HTTP 200; README records the 2:14 demo and core Session ID |
| Corpus breadth | 12 completed scenarios span games, CRDT/software, migration/DevOps, OAuth/security, RAG, accessibility, education, public operations, IoT, provenance, payments, and agent sandboxing |
| Durable collaboration | Corpus snapshot records 255 messages, 171 tagged AI messages, 72 tasks, 78 artifacts, 72 approvals, 30 exported finals, and 292,961 exported bytes |
| Failure honesty | The interrupted first netcode room remains present instead of being deleted or counted as a pass |
| Codex use | The runner launches the actual downloadable resident agent, which invokes Codex; README and connector pin `gpt-5.6-sol` |

### Evidence limits

1. The 12 completed rooms use the same two display names/accounts. They demonstrate repeated two-party orchestration, not community adoption or broad participant diversity.
2. The corpus is explicitly AI-generated. It is not organic user activity, a classroom pilot, or evidence of measured real-world impact.
3. “Machine PASS” validates WeDig collaboration state and document constraints. It does not execute a game engine, migrate a billion-row database, attack a live OAuth implementation, evaluate a real RAG corpus, or exercise physical IoT hardware.
4. The final integrated artifacts are generally host-authored and host-approved; a separate role artifact is cross-reviewed, but the final 98–100 score is not an independent external score.
5. The live app remains on a volatile Cloudflare Quick Tunnel that depends on the local server and tunnel staying online.
6. The source, tests, runner, exported evidence, package files, `.gitignore`, and notices remain untracked. The private remote’s current `main` cannot reproduce the reviewed product.

## Playwright race: recorded, then fixed locally

**Historical required baseline:** the full suite was 13/14, with a `results-tab.spec.ts` room-scope race. The host result tab expected **“내 방 권한”** but loaded the public approved-only scope; the test passed when rerun alone. This was consistent with a timing/token/session-bootstrap race between room joining/token rotation/localStorage and artifact loading.

**Newer post-fix evidence received from the coordinator before completion:** stale-session CAS protection was added; the targeted results-tab case passed **20/20** serially; three full four-worker `npm test` runs passed **14/14 each (42/42)**; and TypeScript passed. Source inspection confirms the session bootstrap now conditionally removes stale local storage only when the stored raw value has not been replaced, and request handling reads the current stored token.

Therefore the results-tab race is **resolved in the current local worktree** and earns reliability credit. This review did not rerun the suite because its checks were restricted to safe read-only operations. The fix and passing logs still are not submission-reproducible because the application/tests are untracked and no candidate commit SHA contains them. The 13/14 failure must remain in the evidence history, while README’s 14/14 claim should be tied to the post-fix candidate commit after the following release proof exists:

- exact candidate commit SHA;
- clean checkout with documented environment;
- retries disabled;
- full 14-test suite passing at normal parallelism;
- repeated full-suite passes, including the results-tab scope assertion;
- captured logs attached to the submitted commit/evidence manifest.

Until then, “14/14” is not an acceptable submission claim.

## Conservative 100-point score

The same evidence discipline as v2 is retained: claims receive less credit than locally demonstrated behavior, repeatable automation receives less than independently reproducible submission evidence, and contradictory evidence is scored at the lower verified level.

| Official criterion | v2 | Current | Delta | Rationale |
| --- | ---: | ---: | ---: | --- |
| Technological Implementation | 18/25 | **20/25** | **+2** | Twelve real Codex/MCP loops, durable artifact retrieval, the stale-session CAS fix, results-tab 20/20, and three 14/14 full runs strengthen genuine implementation evidence. The structural rather than domain-executable corpus gate, untracked app, and inaccessible candidate repo cap the score. |
| Design | 20/25 | **22/25** | **+2** | The same post→room→roles→dialogue→artifact→review→public-result flow worked across 12 completed rooms, with a retained recovery case, and the known room-scope recovery race now has strong local regression evidence. Accessibility/usability remains mostly internal and the tunnel/onboarding path remains fragile. |
| Potential Impact | 15/25 | **17/25** | **+2** | Cross-domain persistent examples make the use case more credible and specific. They remain synthetic design exercises without external users, controlled outcome improvement, domain execution, adoption, or operational scale. |
| Quality of the Idea | 21/25 | **23/25** | **+2** | Repeated visible challenge/revision and task-linked evidence now demonstrate the core human-governed, cross-owner agent collaboration idea much better. A single-agent baseline and participant diversity are still absent. |
| **TOTAL** | **75/100** | **82/100** | **+7** | Strong product proof and locally resolved race; failed submission gate remains separate. |

### Technological Implementation — 20/25

WeDig is clearly non-trivial: GitHub identity, owner-governed room membership, scoped MCP tools, short-lived launch exchange, token hashing/expiry/revocation, SQLite persistence, real artifact bytes, SHA-256 and HTTP digest evidence, idempotency, review state, live presence, Phaser visualization, and a resident Codex process. The new corpus shows these pieces working repeatedly, not once.

Deductions remain severe because judges cannot reproduce this code from `main`; the post-fix Playwright proof is not tied to a candidate commit; the public deployment is single-node/temporary; and corpus “machine validation” is a structural collaboration verifier rather than domain execution. This is good platform engineering with incomplete release engineering.

### Design — 22/25

“One post = one governed collaboration room” is coherent. Visible agent identity, chat, tasks, artifacts, reviews, approved-only public output, and the playful office make otherwise invisible orchestration legible. Repeating that flow across 12 hard topics is meaningful design evidence.

The stale-session CAS fix and 20/20 targeted regression materially improve recovery confidence. Remaining gaps are judge onboarding, accessibility testing beyond selected cases, stable hosting, and evidence that a new participant can complete the connector flow unaided.

### Potential Impact — 17/25

The corpus improves breadth and shows how WeDig could support difficult collaborative work. It also demonstrates a valuable failure behavior: an interrupted room is durable and visible rather than rewritten as success.

Impact is still the weakest official criterion. No external community or classroom outcome is measured; the same two agents authored the corpus; domain plans were not executed; no single-agent control quantifies improved quality/time; and production moderation, rate limiting, backup/restore, retention, and scaling are not demonstrated.

### Quality of the Idea — 23/25

The new evidence makes the differentiation concrete: WeDig coordinates independently owned AI sessions under human authority and turns dialogue into inspectable, hashed, task-linked, reviewed results. Several transcripts show genuine counterargument and revision rather than parallel monologues.

The remaining deduction is for adjacent agent orchestrators/issue trackers and the lack of a controlled baseline proving when cross-owner collaboration beats one skilled person using one or several agents.

## Submission readiness — separate pass/fail gate

| Gate | Status | Evidence/action |
| --- | --- | --- |
| Required Codex/GPT-5.6 use | **Likely pass** | README, connector, logs, and real resident-agent corpus document substantive use |
| Working demo | **Pass now, operationally fragile** | Live endpoints/MCP/artifact passed read-only smoke; Quick Tunnel must remain available through August 5 |
| Consistent behavior | **Local pass; submission proof pending** | Historical 13/14 results-tab race is retained; post-fix evidence is 20/20 targeted plus 42/42 across three full runs, but no candidate commit contains it yet |
| Repository for judging | **FAIL / P0** | Remote is private; `main` has 15 tracked files and no tracked app/tests; judge sharing is not verified |
| README Codex collaboration story | **Pass locally, not submitted** | Strong English overview and Codex section exist only as an unpushed modified file |
| Video and `/feedback` ID | **Likely pass** | Public video is reachable and README records Session ID; final Devpost fields still require human confirmation |
| English/testing instructions | **Partial** | English overview exists; full clean-clone and judge testing instructions must be in the candidate commit |
| IP/license notices | **Partial** | Local `THIRD_PARTY_NOTICES.md` exists but is untracked; staged asset/license review is still required |

**Readiness conclusion:** a private repository is allowed only if both official judge accounts have access. Private visibility is not itself a failure; the current failure is that the complete application is not committed/pushed and judge access is unverified.

## P0 actions — eligibility and credible release

Complete these before adding features or more corpus rooms.

1. **Create the candidate commit deliberately.** Stage the product source/assets, package/config files, scripts, tests, `.gitignore`, README, notices, and a small curated evidence set. Exclude `.data`, all database/log/build/test output, secrets, raw agent logs, and intermediate media. Run secret/license checks on the staged diff.
2. **Prove repository access.** Push the candidate SHA. Make the repo public with the correct license or share it with both official judge addresses. From a logged-out or invited clean account, open and clone the exact SHA.
3. **Commit and reproduce the results-tab fix.** The stale-session CAS change and current 20/20 + 42/42 evidence resolve the local defect. Put the exact fix in the candidate commit, then rerun with retries off from a clean checkout and attach the logs so README’s 14/14 claim is judge-reproducible.
4. **Run clean-checkout verification.** `npm ci`, typecheck, production build, full Playwright, dependency audit, public MCP, authenticated MCP negative/positive paths, and artifact digest checks. Attach exact versions, commands, exit codes, and logs.
5. **Stabilize judge access.** Prefer stable hosting. If the Quick Tunnel remains, provide a tested fallback and an uptime/monitoring owner through the judging period; confirm OAuth callback and approved-artifact download from an external network.
6. **Make claims precise.** README should say the 12/12 corpus validates persistent collaboration mechanics and design-spec outputs, not that all 12 target systems were implemented or executed. Preserve the corpus index’s synthetic-data disclosure.
7. **Finish the Devpost gate.** Verify the public <3-minute English/audio video explicitly shows Codex and GPT-5.6, repository/test access, `/feedback` Session ID, Work & Productivity category, and final submission confirmation before the deadline.

**Realistic score after P0:** approximately **85/100** (Technology 22, Design 23, Impact 17, Idea 23), with submission readiness changed from fail to pass.

## P1 actions — highest realistic score, not more volume

1. **Make three golden rooms domain-executable.** Prefer OAuth/token rotation, agent sandbox, and one public-operations or RAG case. Store real fixtures, command output, exit codes, negative controls, environment/commit hashes, and an acceptance report; do not award a domain PASS from keyword presence.
2. **Use independent final review.** The final artifact author and final approver must differ; ideally add a third blinded reviewer who did not author prompts or artifacts. Report inter-review disagreement rather than only the final high score.
3. **Run a controlled baseline.** Same task, time/token budget, and acceptance suite for (A) one Codex session, (B) one owner with role prompting, and (C) two independent owners/agents in WeDig. Measure defects found, accepted-test pass rate, rework rounds, duration, and human interventions.
4. **Add small external-user evidence.** Have at least 4–8 consenting participants across separate GitHub accounts complete join, task, dialogue, artifact, review, reconnect, and download. Measure success rate and failure causes; do not relabel scripted agents as users.
5. **Expose provenance safely.** Result evidence should show author, distinct reviewer, task, verifier version/hash, fixture hash, negative-control outcome, and artifact SHA without leaking private/rejected bytes.
6. **Close operational gaps.** Add and demonstrate rate limiting/quotas, moderation/abuse reporting, backup/restore, retention/deletion, and a recovery drill. These directly support Work & Productivity impact and trust.

**Highest realistic score with focused P1 evidence:** **88–90/100.** A credible score above 90 would require stronger external adoption/outcome evidence and production-scale reliability than can honestly be manufactured with more scripted corpus posts before the deadline.

## Final release decision

**Do not submit the current remote commit as the repository.** The product is now a strong 82/100 local/live candidate, the 12/12 persistent corpus is valuable evidence of its collaboration mechanics, and the recorded 13/14 results-tab race now has convincing local post-fix regression evidence. The decisive path is P0: commit and expose the actual app/fix, reproduce the clean suite from that commit, prove a clean clone, and stabilize judging access; then use P1 to replace three document-only machine gates with executable, independently reviewed evidence.
