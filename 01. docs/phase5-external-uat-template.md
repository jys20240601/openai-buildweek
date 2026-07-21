# Phase 5 External UAT Evidence

> Redacted aliases and release facts only. Edit only the JSON block; never add identities, device details, credentials, paths, terminal output, prompts, private reasoning, or raw footage.

## Ordered operator checklist

1. Record the exact candidate release, source commit, build, schema, and version facts.
2. Start the timer and confirm separate account/machine aliases plus the two fresh-user booleans.
3. Complete request or invite, host approval, connector download, and connector preflight.
4. Confirm persisted Codex speech is visible in both independent participant sessions.
5. Complete the assigned task/run and submit the exact artifact revision.
6. Have a different account review that exact revision; publish only from the host browser.
7. Use a clean unauthenticated browser to view and download the published bytes; verify SHA-256.
8. Stop the timer and record every attempt, failure, retry, blocked step, intervention, trace result, and recording alias/timestamp.

`validate-rehearsal` is reserved for isolated browser automation and requires the machine/fresh-GitHub facts to stay false with all three limitation flags true; it never closes OPS-05.

## Evidence JSON

```json
{
  "schemaVersion": 1,
  "executionMode": "external",
  "candidate": {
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
      "rubric": "buildweek-evidence-v1"
    }
  },
  "timing": {
    "startedAt": "2026-07-21T10:00:00.000Z",
    "endedAt": "2026-07-21T10:01:00.000Z",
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
    "reviewerIsNotProducer": false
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
    "exportPassed": false,
    "correlationComplete": false
  },
  "footage": {
    "references": [
      {
        "fileAlias": "recording-01",
        "timestamps": [
          {
            "label": "journey",
            "startSeconds": 0,
            "endSeconds": 60
          }
        ]
      }
    ]
  },
  "limitations": {
    "rehearsalOnly": false,
    "physicalMachineProofPending": false,
    "githubOAuthProofPending": false
  }
}
```
