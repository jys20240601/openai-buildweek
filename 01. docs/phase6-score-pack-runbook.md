# Phase 6 reduced score-pack runbook

This flow prepares five individual WeDig dossiers (three matched-pair runs, one seeded-defect run, and one recovery run) plus one standalone judge attempt. It does not represent the complete ten-WeDig/three-baseline Phase 6 aggregate.

## 1. Generate and commit the issued archive

Start from a clean worktree and a `wedig.phase6.score-pack-freeze-proof.v1` JSON that points to the complete frozen Phase 5 proof set. Choose an `issuedAt` at least two minutes in the future, after `frozenAt`, and no more than 24 hours ahead.

```powershell
npm run phase6:score-pack -- issue-draft --proof <freeze-proof.json> --issued-at <UTC-ISO-time> --output evaluation/issued
git add -- evaluation/issued/<sha256>.json evaluation/issued/current.json
git commit -m "chore(06): issue score-pack scenario contract"
```

The command never commits. Commit both generated files before `issuedAt`. If the commit lands after `issuedAt`, the existing `issued` validator rejects it. Do not start a baseline, WeDig, or judge observation before `issuedAt`.

## 2. Validate the commit and prepare operator templates

Create the full `wedig.phase6.score-pack-proof.v1` JSON by retaining the same frozen Phase 5 paths and adding:

- `issuedPath`: the digest-named archive path, not `current.json`
- `issuedCommit`: the exact commit containing both the archive and pointer

Then run:

```powershell
npm run phase6:score-pack -- prepare --proof <full-proof.json> --output evaluation/operator-packet
```

`prepare` invokes the existing `issued` validator, including its ancestor, commit-time, exact-byte, frozen-release, and Phase 5 proof gates. Only after it passes does the command emit the SHA-locked operator packet and observation templates.

Fill templates only with observed facts and repo-relative evidence paths. Assemble each file with:

```powershell
npm run phase6:score-pack -- assemble --packet evaluation/operator-packet/operator-packet.json --proof <full-proof.json> --facts <observed-facts.json> --output <dossier-or-judge.json>
```

The assembler computes descriptors and derived ledger/timing fields, then invokes the unchanged `dossier` or `judge-attempt` validator. After validation succeeds, it writes `<output>.receipt.json` and `<output>.receipt.json.sha256`. This detached receipt binds the exact output mode and ID to the output SHA-256, operator-packet SHA-256, proof SHA-256, and issued-contract SHA-256. It refuses placeholders and never invents identities, attestations, observations, outcomes, or limitations.

## 3. Seal the reduced pack

Create a `wedig.phase6.reduced-pack-input.v1` index containing the operator-packet SHA-256, exactly the five required unique dossier paths, and exactly one standalone judge-attempt path. Then run:

```powershell
npm run phase6:score-pack -- finalize --packet evaluation/operator-packet/operator-packet.json --proof <full-proof.json> --index <reduced-pack-index.json> --output evaluation/reduced-score-pack.json
```

`finalize` verifies every output digest plus every assembler receipt and receipt sidecar before recursively running the unchanged dossier and judge validators again. A missing, tampered, substituted, packet-mismatched, or completion-claiming input fails closed. Only the resulting SHA-locked manifest may represent reduced-pack completion, and its immutable scope remains `reduced-score-pack-not-final-10-plus-3`.
