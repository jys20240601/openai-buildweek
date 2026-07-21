import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

type Json = Record<string, unknown>;

function digest(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

function relative(root: string, file: string) {
  return path.relative(root, file).replaceAll(path.sep, "/");
}

function recordDigest(record: Json) {
  const digestable = { ...record };
  delete digestable.recordDigest;
  return digest(`${JSON.stringify(digestable)}\n`);
}

export function createPhase6Fixture({
  root,
  outputRoot,
  templatePath,
  scenariosPath,
  rubricPath,
}: {
  root: string;
  outputRoot: string;
  templatePath: string;
  scenariosPath: string;
  rubricPath: string;
}) {
  mkdirSync(outputRoot, { recursive: true });
  const evidenceRoot = path.join(outputRoot, "evidence");
  mkdirSync(evidenceRoot, { recursive: true });

  const releaseBytes = Buffer.from(`${JSON.stringify({
    schemaVersion: "wedig.release-manifest.v1",
    releaseId: "release-phase5-001",
    sourceCommit: "1".repeat(40),
    evidenceCommit: "2".repeat(40),
  }, null, 2)}\n`);
  const releasePath = path.join(evidenceRoot, "release.json");
  writeFileSync(releasePath, releaseBytes);
  const releaseSha256 = digest(releaseBytes);

  const draftBytes = readFileSync(scenariosPath);
  const rubricBytes = readFileSync(rubricPath);
  const draft = JSON.parse(draftBytes.toString("utf8")) as Json;
  const binding = {
    state: "issued",
    issuedAt: "2026-07-22T01:00:00.000Z",
    releaseId: "release-phase5-001",
    sourceCommit: "1".repeat(40),
    evidenceCommit: "2".repeat(40),
    manifestSha256: releaseSha256,
    frozenAt: "2026-07-22T00:00:00.000Z",
    versions: {
      app: "1.0.0",
      connector: "1.0.0",
      node: "22.16.0",
      codex: "0.144.6",
      modelPolicy: "codex-room-policy-v1",
      schema: "14",
      rubric: "buildweek-evidence-v1",
    },
  };
  const issued = structuredClone(draft);
  issued.schemaVersion = "wedig.phase6.scenarios-issued.v1";
  issued.status = "issued";
  issued.draftSha256 = digest(draftBytes);
  issued.binding = binding;
  const issuedPath = path.join(outputRoot, "fixture-issued.json");
  const issuedBytes = Buffer.from(`${JSON.stringify(issued, null, 2)}\n`);
  writeFileSync(issuedPath, issuedBytes);
  const issuedSha256 = digest(issuedBytes);

  function fileEvidence(ref: string, kind: string, revision: number | null, file: string) {
    const bytes = readFileSync(file);
    return {
      ref,
      kind,
      sha256: digest(bytes),
      byteSize: bytes.byteLength,
      revision,
      source: { type: "local", path: relative(root, file) },
    };
  }

  function bytesEvidence(ref: string, kind: string, revision: number | null, fileName: string, bytes: Buffer | string) {
    const file = path.join(evidenceRoot, fileName);
    writeFileSync(file, bytes);
    return fileEvidence(ref, kind, revision, file);
  }

  function dossier() {
    const value = JSON.parse(
      readFileSync(templatePath, "utf8")
        .replaceAll("__SCENARIO_SHA256__", digest(draftBytes))
        .replaceAll("__RUBRIC_SHA256__", digest(rubricBytes)),
    ) as Json;
    value.issuedContractSha256 = issuedSha256;
    value.claimStatus = "approved";
    value.versionBinding = structuredClone(binding);
    value.injections = { seededDefect: null, permission: null, forgery: null, recovery: null };

    const terminal = value.terminalOutcome as Json;
    terminal.stopCondition = "published";
    terminal.humanDecisionRef = "publication:publication-001";

    const attempts = value.attempts as Json;
    const record = (attempts.records as Json[])[0];
    record.sequence = 1;
    record.stopCondition = "published";
    record.previousDigest = "0".repeat(64);
    record.taskAlias = "task-001";
    record.runAlias = "run-001";
    record.recordDigest = recordDigest(record);
    attempts.registeredDenominator = 1;
    attempts.blocked = 0;
    attempts.interrupted = 0;
    attempts.rejected = 0;
    attempts.ledgerEvidenceRef = "ledger:TYP-SW-WEDIG";

    const artifactBytes = Buffer.from("# Fixture artifact\n\nReviewed Phase 6 fixture output.\n");
    const artifact = value.artifact as Json;
    artifact.sha256 = digest(artifactBytes);
    artifact.byteSize = artifactBytes.byteLength;

    const publicationBytes = Buffer.from(`${JSON.stringify({
      decision: "publish",
      humanPersonAlias: "person-host-001",
      artifactAlias: "artifact-001",
      revision: 1,
      eventRef: "event:terminal-001",
    })}\n`);
    const ledgerBytes = Buffer.from(`${JSON.stringify({
      schemaVersion: "wedig.phase6.attempt-ledger.v1",
      scenarioId: "TYP-SW-WEDIG",
      issuedContractSha256: issuedSha256,
      registeredDenominator: 1,
      records: attempts.records,
      headDigest: record.recordDigest,
    })}\n`);
    attempts.ledgerSha256 = digest(ledgerBytes);

    const baselineMetric = Buffer.from(`${JSON.stringify({
      matchedPairId: "PAIR-SOFTWARE-01",
      armId: "BASE-SW-MANUAL",
      metric: "manualElapsedMedianMs",
      unit: "milliseconds",
      value: 1200,
      attemptDenominator: 1,
    })}\n`);
    const wedigMetric = Buffer.from(`${JSON.stringify({
      matchedPairId: "PAIR-SOFTWARE-01",
      scenarioId: "TYP-SW-WEDIG",
      metric: "wedigElapsedMedianMs",
      unit: "milliseconds",
      value: 600,
      attemptDenominator: 1,
    })}\n`);

    value.evidenceIndex = [
      fileEvidence("scenario:TYP-SW-WEDIG", "scenario", 1, scenariosPath),
      fileEvidence("rubric:buildweek-evidence-v1", "rubric", 1, rubricPath),
      fileEvidence("release:release-phase5-001", "release", 1, releasePath),
      bytesEvidence("event:terminal-001", "event", 42, "terminal-event.json", `${JSON.stringify({
        eventType: "artifact.publication_decided", sequence: 42, artifactAlias: "artifact-001", revision: 1,
        sha256: artifact.sha256, publicationRef: "publication:publication-001", ledgerSha256: attempts.ledgerSha256,
      })}\n`),
      bytesEvidence("task:task-001", "task", 1, "task.json", `${JSON.stringify({ taskAlias: "task-001", runAlias: "run-001", attemptId: "attempt-001" })}\n`),
      bytesEvidence("artifact:artifact-001:r1", "artifact", 1, "artifact.md", artifactBytes),
      bytesEvidence("review:review-001", "review", 1, "review.json", `${JSON.stringify({
        reviewerPersonAlias: "person-reviewer-001", artifactAlias: "artifact-001", revision: 1, decision: "approved",
        seededDefectDetected: null, publicationBlockedBeforeFix: null,
      })}\n`),
      bytesEvidence("publication:publication-001", "publication", 1, "publication.json", publicationBytes),
      bytesEvidence("ledger:TYP-SW-WEDIG", "attempt-ledger", 1, "attempt-ledger.json", ledgerBytes),
      bytesEvidence("metric:baseline-sw", "baseline-metric", 1, "baseline-metric.json", baselineMetric),
      bytesEvidence("metric:wedig-sw", "wedig-metric", 1, "wedig-metric.json", wedigMetric),
    ];
    return value;
  }

  function syncAttemptLedger(value: Json) {
    const attempts = value.attempts as Json;
    let previousDigest = "0".repeat(64);
    for (const [index, record] of (attempts.records as Json[]).entries()) {
      record.sequence = index + 1;
      record.previousDigest = previousDigest;
      record.recordDigest = recordDigest(record);
      previousDigest = record.recordDigest as string;
    }
    const ledgerBytes = Buffer.from(`${JSON.stringify({
      schemaVersion: "wedig.phase6.attempt-ledger.v1",
      scenarioId: value.scenarioId,
      issuedContractSha256: value.issuedContractSha256,
      registeredDenominator: attempts.registeredDenominator,
      records: attempts.records,
      headDigest: previousDigest,
    })}\n`);
    const evidence = (value.evidenceIndex as Json[]).find((entry) => entry.ref === attempts.ledgerEvidenceRef);
    if (!evidence) throw new Error("missing fixture ledger evidence");
    const source = evidence.source as Json;
    const file = path.resolve(root, source.path as string);
    writeFileSync(file, ledgerBytes);
    evidence.sha256 = digest(ledgerBytes);
    evidence.byteSize = ledgerBytes.byteLength;
    attempts.ledgerSha256 = evidence.sha256;
  }

  function syncTerminalEvidence(value: Json) {
    const terminal = value.terminalOutcome as Json;
    const attempts = value.attempts as Json;
    const artifact = value.artifact as Json;
    const evidence = (value.evidenceIndex as Json[]).find((entry) => entry.ref === terminal.eventRef);
    if (!evidence) throw new Error("missing fixture terminal evidence");
    const source = evidence.source as Json;
    const bytes = Buffer.from(`${JSON.stringify({
      eventType: terminal.eventType,
      sequence: terminal.eventSequence,
      artifactAlias: artifact.artifactAlias,
      revision: artifact.revision,
      sha256: artifact.sha256,
      publicationRef: terminal.humanDecisionRef,
      ledgerSha256: attempts.ledgerSha256,
    })}\n`);
    writeFileSync(path.resolve(root, source.path as string), bytes);
    evidence.sha256 = digest(bytes);
    evidence.byteSize = bytes.byteLength;
  }

  return { dossier, syncAttemptLedger, syncTerminalEvidence, issued, issuedPath, issuedSha256, releaseSha256 };
}
