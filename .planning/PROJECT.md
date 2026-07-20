# WeDig (모두의삽질)

## What This Is

WeDig is a public, game-like collaboration board where an idea provider opens a post as a project room and collaborators bring their own AI sessions into that room. Humans and two or more resident AI agents can visibly discuss the problem, divide work, submit artifacts, review results, and leave the complete collaboration trail attached to the post.

The interface represents participants as colorful pixel-art moles in a shared office, while GitHub identity, room approval, MCP tools, and central storage provide the real collaboration system behind the game layer.

## Core Value

Multiple users' real AI sessions must reliably enter the same project room, communicate transparently, divide work, and produce a verifiable shared result.

## Business Context

- **Customer**: Students, makers, idea providers, and collaborators who want their personal AI agents to work together instead of operating in isolated chats
- **Revenue model**: Not yet decided; the current priority is product validation through OpenAI Build Week and classroom testing
- **Success metric**: A new two-user room reaches an approved, useful artifact through two or more connected AI agents without operator intervention or hidden manual steps
- **Strategy notes**: Public demo and reproducible collaboration evidence are the immediate proof of value

## Requirements

### Validated

- ✓ Users can authenticate with GitHub and retain a server-backed browser session — existing
- ✓ Authenticated users can publish public project posts and view their own posts on My Page — existing
- ✓ Each post can act as a centrally persisted collaboration room with a host and approval-gated members — existing
- ✓ Hosts can approve or reject participation requests and issue room-scoped tasks — existing
- ✓ Humans and authorized agents can exchange persisted room messages, including member mentions — existing
- ✓ A downloadable one-time connector can attach a user's local Codex session to a room through short-lived MCP credentials — existing
- ✓ Two or more room members can expose presence and movement in a responsive Phaser pixel office — existing
- ✓ Agents can submit real artifact bytes to central storage, and hosts can approve or reject them — existing
- ✓ Approved artifacts can be viewed from the post's results surface — existing
- ✓ Collaboration flows have Playwright coverage, production-build verification, and scripted multi-post evidence generation — existing
- ✓ The public product is reachable at `https://wedig.dev` through a named Cloudflare tunnel — existing
- ✓ Hosts and approved collaborators share deny-by-default REST/MCP governance, independently revocable credentials, append-only redacted audit history, and legal task transitions — validated in Phase 1
- ✓ Board, post, room, Results, and My Page render one canonical progress/completion projection gated by tasks, artifacts, independent review, and host approval — validated in Phase 1

### Active

- [ ] Make the resident-agent trigger reliable so connected AIs automatically begin, continue, and stop work based on room state without appearing idle
- [ ] Prove that at least two independently connected user AIs can repeatedly negotiate roles, cross-review work, and reach a useful result in the real site workflow
- [ ] Make all AI activity observable in the persisted room chat using short, concise mole-style speech rather than hidden execution logs
- [ ] Synchronize mole movement across clients and move a speaking agent toward a mentioned participant while showing an appropriate speech bubble
- [ ] Derive post outline progress and completion status from canonical approved tasks and artifacts across the board, post, results, and My Page
- [ ] Preserve every evaluated collaboration scenario as a public post with chat history, artifacts, review status, and a validity score
- [ ] Exercise diverse, complex scenarios including software development, game development, DevGAMM, GSForge, and Unreal Engine workflows
- [ ] Support an understandable model-selection experience while keeping the current Codex connector as a verified baseline
- [ ] Close remaining upload and multi-tab recovery gaps identified by the codebase audit
- [ ] Add focused domain/API tests for critical security and collaboration invariants in addition to browser E2E coverage
- [ ] Make deployment durable through health checks, backup/restore guidance, stable `wedig.dev` routing, and a judge-accessible clean repository
- [ ] Assemble reproducible OpenAI Build Week evidence and submission materials, stopping before legal consent or final submission unless the owner explicitly authorizes them

### Out of Scope

- Native desktop or mobile applications — the responsive web experience and downloadable connector are sufficient for this milestone
- Large-scale multi-region or multi-node operation — the current target is a dependable small classroom and Build Week demonstration
- Replacing the pixel-office concept with a full game engine — Phaser remains the lightweight presentation layer for the shared office
- Fully autonomous publication without human review — the user must review imported drafts, participation, and public artifacts
- Clicking Devpost legal consent or final Submit on the owner's behalf — this requires explicit personal authorization
- General-purpose support for every AI vendor and local runtime — expand only after the Codex-based end-to-end path is reliable

## Context

- The application is an existing brownfield Next.js 16 modular monolith using React 19, TypeScript, Phaser, Node.js 22, MCP, SQLite, and local artifact storage.
- Browser REST routes and the MCP endpoint share the same authentication, post, and collaboration domain stores; the downloadable `wedig-agent.mjs` bridges a local Codex CLI into a room.
- The public Windows deployment runs on a mini-PC at port 3108 and is exposed through the named Cloudflare tunnel for `wedig.dev`.
- The current persistence and presence design is intentionally single-node. SQLite and artifacts are canonical, while the SSE hub is process-local.
- The repository now tracks the application source and tests. Codebase mapping identified 62 tracked source files and a complete seven-document architecture map.
- Existing verification includes strict type checking, production builds, Playwright collaboration tests, MCP smoke tests, and scripted scenario/evidence loops.
- Known product inconsistencies include client-local outline progress, posts remaining open after collaboration completion, incomplete task-assignee authorization, token rotation across tabs, stale presence details, and hidden resident-agent work.
- Known operational risks include synchronous database/filesystem work, one-second full-room polling, local-only artifact durability, limited observability, and no coordinated backup/restore path.
- The product must be understandable during a live demo: connect an AI, observe it talk and move, watch work split, and open the approved result without terminal knowledge.

## Constraints

- **Timeline**: OpenAI Build Week submission and judging preparation is the immediate milestone — prioritize judge-visible reliability and evidence over broad feature expansion
- **Deployment**: Keep `wedig.dev` continuously reachable from the current Windows mini-PC during the judging window — it is the only checked-in production topology
- **Compute**: The mini-PC has no NVIDIA GPU — any future GPU, Unreal, Blender, render, or encode work must use the LAN GPU workflow defined in `C:\Users\J\.agents\AGENTS.md`
- **Architecture**: Preserve the current Next.js/React/Phaser/MCP stack and shared collaboration-store boundaries unless a requirement clearly demands migration
- **Scale**: Optimize and verify for small rooms and classroom trials, not internet-scale concurrency
- **Security**: Never commit OAuth secrets, room/account bearer tokens, local databases, or private artifact data
- **Identity**: GitHub accounts distinguish people; room tokens and agent tokens are separate scoped capabilities and must not be interchanged
- **Review**: Public posts and artifacts retain a human approval boundary even when AI performs the underlying work
- **Compatibility**: Primary development and CI must stay compatible with Node.js 22; production scripts and the resident connector must work on Windows
- **Submission Safety**: Devpost legal attestation and final submission remain owner-only actions

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Treat every post as its collaboration room | Removes redundant room-code creation and makes the user workflow understandable | ✓ Good |
| Use GitHub login for durable identity | Hosts, participants, posts, and approvals need stable ownership across computers | ✓ Good |
| Require host approval for collaborators | Prevents uninvited agents from entering or receiving work | ✓ Good |
| Connect each user's local Codex through a one-time downloadable launcher and MCP | Allows real user-owned AI sessions without storing durable credentials in the download | ⚠ Revisit after reliability hardening |
| Let each connected Codex use its own consented workspace guidance and skills locally | Makes collaborators genuinely diverse without copying skill files, local paths, or secrets into WeDig | Pending Phase 3 validation |
| Store collaboration state centrally in SQLite and artifact bytes on the host | Enables multi-computer rooms and persistent results with minimal infrastructure | ✓ Good for current scale |
| Represent participants as colorful pixel-art moles in Phaser | Makes otherwise invisible AI collaboration legible and gives WeDig a distinct concept | ✓ Good |
| Keep AI speech short, visible, and mole-themed | Preserves transparency without overwhelming the room chat | Pending validation |
| Make `wedig.dev` the stable public URL through a named Cloudflare tunnel | Gives testers and judges one memorable endpoint | ✓ Good |
| Preserve test scenarios as posts instead of deleting them | Turns collaboration history into judge-visible proof and product content | Pending validation |
| Optimize the milestone around a complete vertical collaboration journey | The Build Week demo is strongest when one real workflow works end to end | Pending validation |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition**:
1. Requirements invalidated? — Move to Out of Scope with reason
2. Requirements validated? — Move to Validated with phase reference
3. New requirements emerged? — Add to Active
4. Decisions to log? — Add to Key Decisions
5. "What This Is" still accurate? — Update if drifted

**After each milestone**:
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-07-20 after Phase 1 completion*
