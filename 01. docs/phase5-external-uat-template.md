# Phase 5 External UAT Evidence

> Redacted aliases and release facts only. Edit only the JSON block; never add identities, device details, credentials, paths, terminal output, prompts, private reasoning, or raw footage.

## Ordered operator checklist

1. Select the exact strict candidate manifest and its detached SHA-256 file; copy only the matching release, build, schema, version, and digest facts into the JSON.
2. Start the timer and record separate account/machine aliases. Machine separation and never-seen GitHub identity are human attestations that this validator labels but cannot automate.
3. Complete request or invite, host approval, connector download, and connector preflight.
4. Confirm persisted Codex speech is visible in both independent participant sessions.
5. Complete the assigned task/run and submit the exact artifact revision.
6. Have a different account review that exact revision; publish only from the host browser.
7. Use a clean unauthenticated browser to view and download the published bytes; verify SHA-256.
8. Stop the timer and record every attempt, failure, retry, blocked step, and intervention. For external validation, supply the actual trace and footage files whose aliases, byte sizes, SHA-256 values, and timestamps appear below.

`validate-candidate` requires the unfrozen candidate through `--manifest` and `--manifest-sha256`. Final `validate` requires the frozen manifest through those arguments plus the original unfrozen candidate through `--candidate-manifest` and `--candidate-manifest-sha256`. Both external commands also require `--trace-file` and one `--footage-file alias=path` per footage reference. The validator hashes those files; file paths are never emitted.

The trace file must be the alias-only `wedig.phase5.trace.v1` JSON exported by `phase5-trace-export`. Its event window must fall within the recorded UAT window with at most 60 seconds of clock skew. Actor roles are limited to `host` and `member`. Allowed receipt capabilities are `task.create`, `task.write`, `run.claim`, `run.rekey`, `run.transition`, `agent.run.claim`, `agent.run.renew`, `agent.run.transition`, `agent.run.release`, `agent.run.cancel`, `agent.run.retry`, `artifact.submit`, `artifact.write`, `artifact.review`, and `artifact.publish`. Review and publication rows must bind the same actor, artifact, receipt, event, audit, timestamp, and decision chain, and the final checksum must match this evidence.

Each footage path must end in `.webm` or `.mp4` and contain parseable duration metadata plus a media track/block (WebM) or track/media-data boxes (MP4), not renamed text, JSON, or marker-only bytes. Parsed duration must be at least one second, and every declared timestamp must fit inside it with at most 0.5 seconds of container-rounding tolerance.

`validate-rehearsal` accepts only the frozen and unfrozen manifest inputs. Machine/fresh-GitHub, trace, and footage proof must remain explicitly pending and not claimable; rehearsal never closes OPS-05.

## Evidence JSON

```json
{
  "schemaVersion": 1,
  "executionMode": "external",
  "candidate": {
    "manifestSha256": "0000000000000000000000000000000000000000000000000000000000000000",
    "frozenManifestSha256": "1111111111111111111111111111111111111111111111111111111111111111",
    "releaseId": "release-candidate-01",
    "sourceCommit": "0000000000000000000000000000000000000000",
    "buildId": "build-candidate-01",
    "schemaVersion": 14,
    "versions": {
      "app": "1.0.0-candidate",
      "connector": "1.0.0",
      "node": "22.23.1",
      "codex": "0.144.6",
      "modelPolicy": "codex-room-policy-v1",
      "schema": "14",
      "rubric": "buildweek-evidence-v1"
    }
  },
  "timing": {
    "startedAt": "2026-07-21T10:00:00.000Z",
    "endedAt": "2026-07-21T10:01:00.000Z",
    "rebootEndedAt": "2026-07-21T10:15:00.000Z",
    "elapsedMs": 60000
  },
  "actors": {
    "hostAccountAlias": "account-01",
    "producerAccountAlias": "account-02",
    "reviewerAccountAlias": "account-03",
    "hostMachineAlias": "machine-01",
    "producerMachineAlias": "machine-02",
    "reviewerMachineAlias": "machine-03"
  },
  "separation": {
    "independentAccounts": false,
    "independentMachines": false,
    "cleanBrowserAndMachine": false,
    "githubIdentityNeverSeenBefore": false,
    "reviewerIsNotProducer": false,
    "machineSeparationAttestation": "human-attested",
    "freshIdentityAttestation": "human-attested"
  },
  "journey": {
    "requestOrInviteSubmitted": false,
    "hostApproved": false,
    "connectorDownloaded": false,
    "connectorPreflightPassed": false,
    "persistedCodexSpeechVisibleToHost": false,
    "persistedCodexSpeechVisibleToProducer": false,
    "taskAssigned": false,
    "runCompleted": false,
    "artifactSubmitted": false,
    "exactRevisionReviewed": false,
    "hostBrowserPublished": false,
    "cleanPublicView": false,
    "publicDownloadVerified": false
  },
  "result": {
    "releaseId": "release-candidate-01",
    "artifactAlias": "artifact-01",
    "artifactRevision": 1,
    "artifactSha256": "0000000000000000000000000000000000000000000000000000000000000000",
    "publicDownloadSha256": "0000000000000000000000000000000000000000000000000000000000000000"
  },
  "attempts": {
    "total": 1,
    "failed": 0,
    "retries": 0,
    "blockedSteps": 0,
    "humanInterventions": 0,
    "terminalDebugging": false
  },
  "trace": {
    "proofStatus": "pending",
    "claimable": false,
    "fileAlias": null,
    "sha256": null,
    "byteSize": null,
    "exportPassed": false,
    "correlationComplete": false
  },
  "footage": {
    "proofStatus": "pending",
    "claimable": false,
    "references": []
  },
  "limitations": {
    "rehearsalOnly": false,
    "physicalMachineProofPending": false,
    "githubOAuthProofPending": false
  }
}
```
