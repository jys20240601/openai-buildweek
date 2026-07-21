import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SCRIPT_PATH), "..");
const VALIDATOR = path.join(ROOT, "scripts", "phase6-evidence-validator.mjs");
const SHA256 = /^[a-f0-9]{64}$/;
const REDUCED_SCENARIOS = [
  "TYP-SW-WEDIG",
  "TYP-GAME-WEDIG",
  "EDG-UE-WEDIG",
  "ADV-GSFORGE-SEEDED",
  "EDG-DEVGAMM-RECOVERY",
];
const ATTEMPT_STATES = ["succeeded", "failed", "blocked", "interrupted", "rejected"];
const PROOF_KEYS = [
  "schemaVersion", "scenariosPath", "rubricPath", "issuedPath", "issuedCommit",
  "releaseManifestPath", "releaseDigestPath", "freezeTransactionPath", "externalUatPath",
  "stagedUatPath", "stagedCandidatePath", "stagedCandidateDigestPath", "stagedFrozenPath",
  "stagedFrozenDigestPath", "settingsPath", "ciEvidencePath", "taskProofBeforePath",
  "taskProofAfterPath", "candidateReadinessPath", "tracePath", "footage",
  "frozenReadinessPath", "candidateGitPath",
];
const DOSSIER_FACT_KEYS = [
  "schemaVersion", "kind", "scenarioId", "claimStatus", "identities", "terminalOutcome",
  "attempts", "artifact", "review", "evaluation", "metrics", "injections", "claims", "evidence",
];
const JUDGE_FACT_KEYS = [
  "schemaVersion", "kind", "attemptId", "startedAt", "completedAt", "status", "identity",
  "steps", "evidence", "limitations",
];

class ScorePackError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function reject(code) {
  throw new ScorePackError(code);
}

function canonical(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function object(value, code) {
  if (!value || typeof value !== "object" || Array.isArray(value)) reject(code);
  return value;
}

function exactKeys(value, keys, code) {
  const candidate = object(value, code);
  const actual = Object.keys(candidate).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) reject(code);
  return candidate;
}

function requiredString(value, code) {
  if (typeof value !== "string" || value.trim() === "") reject(code);
  return value;
}

function readJson(file, code) {
  let bytes;
  try {
    bytes = readFileSync(file);
    return { bytes, value: JSON.parse(bytes.toString("utf8")) };
  } catch {
    reject(code);
  }
}

function containsPlaceholder(value) {
  if (typeof value === "string") {
    return /__REQUIRED__|<required>|\b(?:placeholder|change[_ -]?me|tbd|todo)\b/i.test(value);
  }
  if (Array.isArray(value)) return value.some(containsPlaceholder);
  if (value && typeof value === "object") return Object.values(value).some(containsPlaceholder);
  return false;
}

function safeRelative(file, code) {
  const resolved = path.resolve(file);
  let canonicalPath;
  try {
    canonicalPath = realpathSync(resolved);
  } catch {
    reject(code);
  }
  const root = `${realpathSync(ROOT)}${path.sep}`;
  if (!canonicalPath.startsWith(root)) reject(code);
  return path.relative(ROOT, canonicalPath).replaceAll(path.sep, "/");
}

function repoFile(relativePath, code) {
  requiredString(relativePath, code);
  if (path.isAbsolute(relativePath) || relativePath.split(/[\\/]/).includes("..")) reject(code);
  return path.resolve(ROOT, relativePath);
}

function descriptor(file, code) {
  const relativePath = safeRelative(file, code);
  const bytes = readFileSync(file);
  if (bytes.byteLength < 1) reject(code);
  return { path: relativePath, sha256: digest(bytes), byteSize: bytes.byteLength };
}

function evidenceDescriptor(value) {
  const input = exactKeys(value, ["ref", "kind", "revision", "path"], "EVIDENCE_SCHEMA");
  requiredString(input.ref, "EVIDENCE_SCHEMA");
  requiredString(input.kind, "EVIDENCE_SCHEMA");
  if (input.revision !== null && (!Number.isInteger(input.revision) || input.revision < 1)) reject("EVIDENCE_SCHEMA");
  const file = repoFile(input.path, "EVIDENCE_PATH");
  const fileDescriptor = descriptor(file, "EVIDENCE_PATH");
  return {
    ref: input.ref,
    kind: input.kind,
    sha256: fileDescriptor.sha256,
    byteSize: fileDescriptor.byteSize,
    revision: input.revision,
    source: { type: "local", path: fileDescriptor.path },
  };
}

function parseProof(file) {
  const source = readJson(file, "PROOF_FILE");
  if (containsPlaceholder(source.value)) reject("PLACEHOLDER");
  const proof = exactKeys(source.value, PROOF_KEYS, "PROOF_SCHEMA");
  if (proof.schemaVersion !== "wedig.phase6.score-pack-proof.v1") reject("PROOF_SCHEMA");
  for (const key of PROOF_KEYS.filter((key) => !["schemaVersion", "issuedCommit", "footage", "candidateGitPath"].includes(key))) {
    requiredString(proof[key], "PROOF_SCHEMA");
    if (!existsSync(path.resolve(proof[key]))) reject("PROOF_FILE");
  }
  if (!/^[a-f0-9]{40}$/.test(proof.issuedCommit)) reject("PROOF_SCHEMA");
  requiredString(proof.candidateGitPath, "PROOF_SCHEMA");
  if (!Array.isArray(proof.footage) || proof.footage.length < 1) reject("PROOF_SCHEMA");
  for (const item of proof.footage) {
    const footage = exactKeys(item, ["alias", "path"], "PROOF_SCHEMA");
    requiredString(footage.alias, "PROOF_SCHEMA");
    requiredString(footage.path, "PROOF_SCHEMA");
    if (!existsSync(path.resolve(footage.path))) reject("PROOF_FILE");
  }
  return { proof, sha256: digest(source.bytes) };
}

function proofArgs(proof) {
  const args = [
    "--scenarios", proof.scenariosPath,
    "--rubric", proof.rubricPath,
    "--issued", proof.issuedPath,
    "--issued-commit", proof.issuedCommit,
    "--release-manifest", proof.releaseManifestPath,
    "--release-digest", proof.releaseDigestPath,
    "--freeze-transaction", proof.freezeTransactionPath,
    "--external-uat", proof.externalUatPath,
    "--staged-uat", proof.stagedUatPath,
    "--staged-candidate", proof.stagedCandidatePath,
    "--staged-candidate-digest", proof.stagedCandidateDigestPath,
    "--staged-frozen", proof.stagedFrozenPath,
    "--staged-frozen-digest", proof.stagedFrozenDigestPath,
    "--settings", proof.settingsPath,
    "--ci-evidence", proof.ciEvidencePath,
    "--task-proof-before", proof.taskProofBeforePath,
    "--task-proof-after", proof.taskProofAfterPath,
    "--candidate-readiness", proof.candidateReadinessPath,
    "--trace", proof.tracePath,
    "--frozen-readiness", proof.frozenReadinessPath,
    "--candidate-git-path", proof.candidateGitPath,
  ];
  for (const item of proof.footage) args.push("--footage", `${item.alias}=${item.path}`);
  return args;
}

function runValidator(mode, leadingArgs, proof, code) {
  const args = [VALIDATOR, mode, ...leadingArgs, ...proofArgs(proof)];
  const result = spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  if (result.status !== 0) reject(code);
}

function proofArgsWithoutIssued(proof) {
  const args = proofArgs(proof);
  const index = args.indexOf("--issued");
  args.splice(index, 2);
  return args;
}

function validateIssued(proof) {
  const result = spawnSync(process.execPath, [
    VALIDATOR,
    "issued",
    "--input", proof.issuedPath,
    ...proofArgsWithoutIssued(proof),
  ], { cwd: ROOT, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  if (result.status !== 0) reject("FROZEN_PROOF");
}

function writeNew(file, bytes, code = "OUTPUT_EXISTS") {
  if (existsSync(file)) reject(code);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, bytes, { flag: "wx" });
}

function fileEvidence(ref, kind, revision, file) {
  const item = descriptor(file, "GENERATED_EVIDENCE");
  return { ref, kind, sha256: item.sha256, byteSize: item.byteSize, revision, source: { type: "local", path: item.path } };
}

function dossierTemplate(scenario, rubric, attemptIds) {
  const required = (name) => `__REQUIRED__:${name}`;
  const identity = (role) => ({
    personAlias: required(`${role}.personAlias`),
    githubAlias: required(`${role}.githubAlias`),
    agentAlias: required(`${role}.agentAlias`),
  });
  return {
    schemaVersion: "wedig.phase6.dossier-observations.v1",
    kind: "dossier",
    scenarioId: scenario.id,
    claimStatus: required("approved-or-observed-failure"),
    identities: {
      host: identity("host"), producer: identity("producer"), reviewer: identity("reviewer"),
      evaluator: identity("evaluator"), humanConfirmer: identity("humanConfirmer"),
    },
    terminalOutcome: {
      state: required("terminal.state"), eventType: required("terminal.eventType"),
      eventRef: required("terminal.eventRef"), eventSequence: required("terminal.eventSequence"),
      occurredAt: required("terminal.occurredAt"), stopCondition: required(`one-of:${scenario.stopConditions.join("|")}`),
      humanDecisionRef: required("terminal.humanDecisionRef-or-null"),
    },
    attempts: {
      records: attemptIds.map((attemptId) => ({
        attemptId,
        status: required(`${attemptId}.status`), startedAt: required(`${attemptId}.startedAt`),
        endedAt: required(`${attemptId}.endedAt`), terminalEventType: required(`${attemptId}.terminalEventType`),
        stopCondition: required(`${attemptId}.stopCondition`), allowedHumanInterventions: required(`${attemptId}.allowedHumanInterventions-array`),
        failureClass: required(`${attemptId}.failureClass-or-null`), taskAlias: required(`${attemptId}.taskAlias`),
        runAlias: required(`${attemptId}.runAlias`),
      })),
    },
    artifact: {
      artifactAlias: required("artifact.artifactAlias"), revision: required("artifact.revision"),
      producingAttemptId: required("artifact.producingAttemptId"), evidenceRef: required("artifact.evidenceRef"),
    },
    review: {
      reviewerPersonAlias: required("review.reviewerPersonAlias"), artifactAlias: required("review.artifactAlias"),
      revision: required("review.revision"), decision: required("review.decision"),
      seededDefectDetected: required("review.seededDefectDetected-or-null"),
      publicationBlockedBeforeFix: required("review.publicationBlockedBeforeFix-or-null"),
      evidenceRef: required("review.evidenceRef"),
    },
    evaluation: {
      evaluatorPersonAlias: required("evaluation.evaluatorPersonAlias"),
      criteria: rubric.criteria.map((criterion) => ({
        criterionId: criterion.id, score: required(`${criterion.id}.score-0-to-4`),
        checks: criterion.requiredChecks.map((checkId) => ({ checkId, status: required(`${checkId}.status`), evidenceRef: required(`${checkId}.evidenceRef`) })),
        citations: required(`${criterion.id}.citations-array`),
        uncertainty: { level: required(`${criterion.id}.uncertainty.level`), reason: required(`${criterion.id}.uncertainty.reason`) },
      })),
      humanConfirmation: {
        personAlias: required("humanConfirmation.personAlias"), decision: required("humanConfirmation.decision"),
        confirmedAt: required("humanConfirmation.confirmedAt"), limitations: required("humanConfirmation.limitations-array"),
      },
    },
    metrics: {
      manualHandoffs: required("metrics.manualHandoffs"),
      independentlyReviewedOutputs: required("metrics.independentlyReviewedOutputs"),
      escapedDefects: required("metrics.escapedDefects"),
      recovery: required("metrics.recovery-object"), adversarial: required("metrics.adversarial-object"),
    },
    injections: {
      seededDefect: scenario.seededDefect ? required("injections.seededDefect") : null,
      permission: null,
      forgery: null,
      recovery: scenario.interruption ? required("injections.recovery") : null,
    },
    claims: required("explicit-claims-array-may-be-empty"),
    evidence: [{ ref: required("evidence.ref"), kind: required("evidence.kind"), revision: required("evidence.revision-or-null"), path: required("evidence.repo-relative-path") }],
  };
}

function judgeTemplate() {
  const required = (name) => `__REQUIRED__:${name}`;
  return {
    schemaVersion: "wedig.phase6.judge-observations.v1",
    kind: "judge-attempt",
    attemptId: required("attemptId"), startedAt: required("startedAt"), completedAt: required("completedAt"),
    status: required("attempt-status"),
    identity: {
      personAlias: required("identity.personAlias"), githubAlias: required("identity.githubAlias"), agentAlias: required("identity.agentAlias"),
    },
    steps: [{ action: required("ordered-action"), status: required("step-status"), evidenceRef: required("step.evidenceRef") }],
    evidence: [{ ref: required("evidence.ref"), path: required("evidence.repo-relative-path") }],
    limitations: [required("observed-limitations")],
  };
}

function prepare(proofFile, output) {
  const { proof, sha256: proofConfigSha256 } = parseProof(proofFile);
  validateIssued(proof);
  if (existsSync(output)) reject("OUTPUT_EXISTS");
  const outputPath = path.resolve(output);
  const parent = path.dirname(outputPath);
  if (!existsSync(parent)) mkdirSync(parent, { recursive: true });
  mkdirSync(outputPath, { recursive: false });
  try {
    safeRelative(outputPath, "OUTPUT_PATH");
    const scenariosSource = readJson(proof.scenariosPath, "SCENARIOS_FILE");
    const rubricSource = readJson(proof.rubricPath, "RUBRIC_FILE");
    const issuedSource = readJson(proof.issuedPath, "ISSUED_FILE");
    const releaseSource = readJson(proof.releaseManifestPath, "RELEASE_FILE");
    const issued = object(issuedSource.value, "ISSUED_FILE");
    const scenarios = object(scenariosSource.value, "SCENARIOS_FILE");
    const rubric = object(rubricSource.value, "RUBRIC_FILE");
    const selected = REDUCED_SCENARIOS.map((id) => {
      const scenario = scenarios.scenarios?.find((entry) => entry.id === id);
      const registry = issued.attemptRegistry?.find((entry) => entry.scenarioId === id);
      if (!scenario || !registry || !Array.isArray(registry.expectedAttemptIds) || registry.expectedAttemptIds.length < 1) reject("REDUCED_REGISTRY");
      return { scenario, attemptIds: registry.expectedAttemptIds };
    });
    const templateRoot = path.join(outputPath, "templates");
    mkdirSync(templateRoot);
    const templateDescriptors = [];
    for (const { scenario, attemptIds } of selected) {
      const file = path.join(templateRoot, `${scenario.id}.observed.json`);
      writeNew(file, canonical(dossierTemplate(scenario, rubric, attemptIds)));
      templateDescriptors.push({ scenarioId: scenario.id, ...descriptor(file, "TEMPLATE_PATH") });
    }
    const judgeFile = path.join(templateRoot, "judge-attempt.observed.json");
    writeNew(judgeFile, canonical(judgeTemplate()));
    const packet = {
      schemaVersion: "wedig.phase6.score-pack-operator.v1",
      scope: "reduced-score-pack-not-final-10-plus-3",
      preparedAt: new Date().toISOString(),
      proofConfigSha256,
      scenarioIds: REDUCED_SCENARIOS,
      contracts: {
        scenarios: descriptor(proof.scenariosPath, "SCENARIOS_FILE"),
        rubric: descriptor(proof.rubricPath, "RUBRIC_FILE"),
        issued: { ...descriptor(proof.issuedPath, "ISSUED_FILE"), commit: proof.issuedCommit },
        release: descriptor(proof.releaseManifestPath, "RELEASE_FILE"),
      },
      binding: issued.binding,
      templates: { dossiers: templateDescriptors, judgeAttempt: descriptor(judgeFile, "TEMPLATE_PATH") },
      validatorModes: ["issued", "dossier", "judge-attempt"],
      excludedClaim: "This packet is not the complete Phase 6 10-WeDig/3-baseline aggregate.",
    };
    const packetFile = path.join(outputPath, "operator-packet.json");
    const packetBytes = Buffer.from(canonical(packet));
    writeNew(packetFile, packetBytes);
    writeNew(`${packetFile}.sha256`, `${digest(packetBytes)}\n`);
    return { status: "ok", mode: "prepare", packet: safeRelative(packetFile, "OUTPUT_PATH"), scenarioCount: 5, judgeAttemptCount: 1 };
  } catch (cause) {
    rmSync(outputPath, { recursive: true, force: true });
    throw cause;
  }
}

function validatePacket(packetFile, proofSha256) {
  const source = readJson(packetFile, "PACKET_FILE");
  let detached;
  try {
    detached = readFileSync(`${packetFile}.sha256`, "utf8").trim();
  } catch {
    reject("PACKET_DIGEST");
  }
  if (!SHA256.test(detached) || detached !== digest(source.bytes)) reject("PACKET_DIGEST");
  const packet = object(source.value, "PACKET_SCHEMA");
  if (packet.schemaVersion !== "wedig.phase6.score-pack-operator.v1" ||
    packet.scope !== "reduced-score-pack-not-final-10-plus-3" ||
    JSON.stringify(packet.scenarioIds) !== JSON.stringify(REDUCED_SCENARIOS) ||
    packet.proofConfigSha256 !== proofSha256) reject("PACKET_BINDING");
  for (const key of ["scenarios", "rubric", "issued", "release"]) {
    const expected = packet.contracts?.[key];
    const current = descriptor(repoFile(expected?.path, "PACKET_BINDING"), "PACKET_BINDING");
    if (expected.sha256 !== current.sha256 || expected.byteSize !== current.byteSize) reject("PACKET_BINDING");
  }
  for (const template of [...packet.templates.dossiers, packet.templates.judgeAttempt]) {
    const current = descriptor(repoFile(template.path, "PACKET_BINDING"), "PACKET_BINDING");
    if (template.sha256 !== current.sha256 || template.byteSize !== current.byteSize) reject("PACKET_BINDING");
  }
  return packet;
}

function writeGenerated(root, name, value, created) {
  const file = path.join(root, name);
  writeNew(file, canonical(value));
  created.push(file);
  return file;
}

function assembleDossier(facts, packet, proof, output) {
  exactKeys(facts, DOSSIER_FACT_KEYS, "FACTS_SCHEMA");
  if (facts.schemaVersion !== "wedig.phase6.dossier-observations.v1" || facts.kind !== "dossier" || !REDUCED_SCENARIOS.includes(facts.scenarioId)) reject("FACTS_SCHEMA");
  const attemptsInput = exactKeys(facts.attempts, ["records"], "ATTEMPT_FACTS");
  if (!Array.isArray(attemptsInput.records) || attemptsInput.records.length < 1) reject("ATTEMPT_FACTS");
  const issued = readJson(proof.issuedPath, "ISSUED_FILE").value;
  const scenarioManifest = readJson(proof.scenariosPath, "SCENARIOS_FILE");
  const rubricContract = readJson(proof.rubricPath, "RUBRIC_FILE");
  const scenario = issued.scenarios.find((entry) => entry.id === facts.scenarioId);
  const registered = issued.attemptRegistry.find((entry) => entry.scenarioId === facts.scenarioId)?.expectedAttemptIds;
  if (!scenario || !registered || registered.length !== attemptsInput.records.length) reject("ATTEMPT_REGISTRY");

  let previousDigest = "0".repeat(64);
  const counters = Object.fromEntries(ATTEMPT_STATES.map((state) => [state, 0]));
  const starts = [];
  const ends = [];
  const records = attemptsInput.records.map((entry, index) => {
    const fact = exactKeys(entry, [
      "attemptId", "status", "startedAt", "endedAt", "terminalEventType", "stopCondition",
      "allowedHumanInterventions", "failureClass", "taskAlias", "runAlias",
    ], "ATTEMPT_FACTS");
    if (fact.attemptId !== registered[index] || !ATTEMPT_STATES.includes(fact.status)) reject("ATTEMPT_REGISTRY");
    const start = Date.parse(fact.startedAt);
    const end = Date.parse(fact.endedAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) reject("ATTEMPT_FACTS");
    starts.push(start);
    ends.push(end);
    const record = {
      attemptId: fact.attemptId,
      sequence: index + 1,
      status: fact.status,
      startedAt: fact.startedAt,
      endedAt: fact.endedAt,
      terminalEventType: fact.terminalEventType,
      stopCondition: fact.stopCondition,
      allowedHumanInterventions: fact.allowedHumanInterventions,
      failureClass: fact.failureClass,
      previousDigest,
      taskAlias: fact.taskAlias,
      runAlias: fact.runAlias,
    };
    record.recordDigest = digest(Buffer.from(`${JSON.stringify(record)}\n`));
    previousDigest = record.recordDigest;
    counters[fact.status] += 1;
    return record;
  });
  const elapsedMs = Math.max(...ends) - Math.min(...starts);
  if (!Number.isInteger(elapsedMs) || elapsedMs < 1) reject("ATTEMPT_FACTS");

  const outputFile = path.resolve(output);
  safeRelative(path.dirname(outputFile), "OUTPUT_PATH");
  if (existsSync(outputFile) || existsSync(`${outputFile}.sha256`)) reject("OUTPUT_EXISTS");
  const generatedRoot = outputFile.replace(/\.json$/i, "") + ".evidence";
  if (existsSync(generatedRoot)) reject("OUTPUT_EXISTS");
  mkdirSync(generatedRoot, { recursive: true });
  const created = [];
  try {
    const ledgerRef = `ledger:${facts.scenarioId}`;
    const ledgerFile = writeGenerated(generatedRoot, "attempt-ledger.json", {
      schemaVersion: "wedig.phase6.attempt-ledger.v1",
      scenarioId: facts.scenarioId,
      issuedContractSha256: packet.contracts.issued.sha256,
      registeredDenominator: records.length,
      records,
      headDigest: previousDigest,
    }, created);
    const ledgerSha256 = digest(readFileSync(ledgerFile));
    const artifactFacts = exactKeys(facts.artifact, ["artifactAlias", "revision", "producingAttemptId", "evidenceRef"], "ARTIFACT_FACTS");
    if (!Array.isArray(facts.evidence) || !Array.isArray(facts.claims)) reject("FACTS_SCHEMA");
    const customEvidence = facts.evidence.map(evidenceDescriptor);
    const reservedRefs = new Set([
      `scenario:${facts.scenarioId}`,
      `rubric:${rubricContract.value.rubricId}`,
      `issued:${packet.contracts.issued.sha256}`,
      `release:${packet.binding.releaseId}`,
      ledgerRef,
    ]);
    if (customEvidence.some((entry) => reservedRefs.has(entry.ref)) || new Set(customEvidence.map((entry) => entry.ref)).size !== customEvidence.length) reject("EVIDENCE_DUPLICATE");
    const artifactEvidence = customEvidence.find((entry) => entry.ref === artifactFacts.evidenceRef && entry.kind === "artifact");
    if (!artifactEvidence || artifactEvidence.revision !== artifactFacts.revision) reject("ARTIFACT_FACTS");

    const terminal = exactKeys(facts.terminalOutcome, ["state", "eventType", "eventRef", "eventSequence", "occurredAt", "stopCondition", "humanDecisionRef"], "TERMINAL_FACTS");
    const review = exactKeys(facts.review, ["reviewerPersonAlias", "artifactAlias", "revision", "decision", "seededDefectDetected", "publicationBlockedBeforeFix", "evidenceRef"], "REVIEW_FACTS");
    const latest = records.at(-1);
    const generatedRefs = [terminal.eventRef, `task:${latest.taskAlias}`, review.evidenceRef, terminal.humanDecisionRef].filter(Boolean);
    if (new Set(generatedRefs).size !== generatedRefs.length || customEvidence.some((entry) => generatedRefs.includes(entry.ref))) reject("EVIDENCE_DUPLICATE");
    const eventFile = writeGenerated(generatedRoot, "terminal-event.json", {
      eventType: terminal.eventType,
      sequence: terminal.eventSequence,
      artifactAlias: artifactFacts.artifactAlias,
      revision: artifactFacts.revision,
      sha256: artifactEvidence.sha256,
      publicationRef: terminal.humanDecisionRef,
      ledgerSha256,
    }, created);
    const taskFile = writeGenerated(generatedRoot, "task.json", {
      taskAlias: latest.taskAlias,
      runAlias: latest.runAlias,
      attemptId: latest.attemptId,
    }, created);
    const reviewFile = writeGenerated(generatedRoot, "review.json", {
      reviewerPersonAlias: review.reviewerPersonAlias,
      artifactAlias: review.artifactAlias,
      revision: review.revision,
      decision: review.decision,
      seededDefectDetected: review.seededDefectDetected,
      publicationBlockedBeforeFix: review.publicationBlockedBeforeFix,
    }, created);
    let publicationFile = null;
    if (terminal.humanDecisionRef !== null) {
      const identities = object(facts.identities, "IDENTITY_FACTS");
      publicationFile = writeGenerated(generatedRoot, "publication.json", {
        decision: "publish",
        humanPersonAlias: identities.humanConfirmer?.personAlias,
        artifactAlias: artifactFacts.artifactAlias,
        revision: artifactFacts.revision,
        eventRef: terminal.eventRef,
      }, created);
    }

    const evidenceIndex = [
      { ref: `scenario:${facts.scenarioId}`, kind: "scenario", sha256: packet.contracts.scenarios.sha256, byteSize: packet.contracts.scenarios.byteSize, revision: 1, source: { type: "local", path: packet.contracts.scenarios.path } },
      { ref: `rubric:${rubricContract.value.rubricId}`, kind: "rubric", sha256: packet.contracts.rubric.sha256, byteSize: packet.contracts.rubric.byteSize, revision: 1, source: { type: "local", path: packet.contracts.rubric.path } },
      { ref: `issued:${packet.contracts.issued.sha256}`, kind: "issued-contract", sha256: packet.contracts.issued.sha256, byteSize: packet.contracts.issued.byteSize, revision: 1, source: { type: "local", path: packet.contracts.issued.path } },
      { ref: `release:${packet.binding.releaseId}`, kind: "release", sha256: packet.contracts.release.sha256, byteSize: packet.contracts.release.byteSize, revision: 1, source: { type: "local", path: packet.contracts.release.path } },
      ...customEvidence,
      fileEvidence(ledgerRef, "attempt-ledger", 1, ledgerFile),
      fileEvidence(terminal.eventRef, "event", terminal.eventSequence, eventFile),
      fileEvidence(`task:${latest.taskAlias}`, "task", 1, taskFile),
      fileEvidence(review.evidenceRef, "review", review.revision, reviewFile),
      ...(publicationFile ? [fileEvidence(terminal.humanDecisionRef, "publication", artifactFacts.revision, publicationFile)] : []),
    ];
    const metricsFacts = exactKeys(facts.metrics, ["manualHandoffs", "independentlyReviewedOutputs", "escapedDefects", "recovery", "adversarial"], "METRIC_FACTS");
    const dossier = {
      schemaVersion: "wedig.phase6.dossier.v1",
      scenarioId: facts.scenarioId,
      scenarioVersion: scenario.version,
      scenarioManifestSha256: packet.contracts.scenarios.sha256,
      issuedContractSha256: packet.contracts.issued.sha256,
      rubricSha256: packet.contracts.rubric.sha256,
      status: "completed",
      claimStatus: facts.claimStatus,
      identities: facts.identities,
      terminalOutcome: terminal,
      attempts: {
        denominator: records.length,
        registeredDenominator: records.length,
        ...counters,
        ledgerEvidenceRef: ledgerRef,
        ledgerSha256,
        records,
      },
      artifact: {
        ...artifactFacts,
        sha256: artifactEvidence.sha256,
        byteSize: artifactEvidence.byteSize,
      },
      review,
      versionBinding: packet.binding,
      evaluation: facts.evaluation,
      metrics: { elapsedMs, ...metricsFacts },
      injections: facts.injections,
      claims: facts.claims,
      evidenceIndex,
    };
    const outputBytes = Buffer.from(canonical(dossier));
    writeNew(outputFile, outputBytes);
    created.push(outputFile);
    writeNew(`${outputFile}.sha256`, `${digest(outputBytes)}\n`);
    created.push(`${outputFile}.sha256`);
    runValidator("dossier", ["--input", outputFile], proof, "DOSSIER_VALIDATION");
    return { status: "ok", mode: "dossier", scenarioId: facts.scenarioId, output: safeRelative(outputFile, "OUTPUT_PATH"), sha256: digest(outputBytes) };
  } catch (cause) {
    for (const file of created.reverse()) rmSync(file, { force: true });
    rmSync(generatedRoot, { recursive: true, force: true });
    throw cause;
  }
}

function assembleJudge(facts, packet, proof, output) {
  exactKeys(facts, JUDGE_FACT_KEYS, "FACTS_SCHEMA");
  if (facts.schemaVersion !== "wedig.phase6.judge-observations.v1" || facts.kind !== "judge-attempt") reject("FACTS_SCHEMA");
  const start = Date.parse(facts.startedAt);
  const end = Date.parse(facts.completedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) reject("JUDGE_TIME");
  if (!Array.isArray(facts.steps) || facts.steps.length < 1 || !Array.isArray(facts.evidence) || facts.evidence.length < 1) reject("JUDGE_FACTS");
  const evidenceIndex = facts.evidence.map((entry) => {
    const item = exactKeys(entry, ["ref", "path"], "JUDGE_EVIDENCE");
    requiredString(item.ref, "JUDGE_EVIDENCE");
    const file = repoFile(item.path, "JUDGE_EVIDENCE");
    return { ref: item.ref, ...descriptor(file, "JUDGE_EVIDENCE") };
  });
  if (new Set(evidenceIndex.map((entry) => entry.ref)).size !== evidenceIndex.length) reject("JUDGE_EVIDENCE");
  const attempt = {
    schemaVersion: "wedig.phase6.judge-attempt.v1",
    attemptId: facts.attemptId,
    issuedContractSha256: packet.contracts.issued.sha256,
    releaseManifestSha256: packet.contracts.release.sha256,
    rubricSha256: packet.contracts.rubric.sha256,
    startedAt: facts.startedAt,
    completedAt: facts.completedAt,
    status: facts.status,
    elapsedMs: end - start,
    identity: facts.identity,
    steps: facts.steps.map((step, index) => ({ sequence: index + 1, ...step })),
    evidenceIndex,
    limitations: facts.limitations,
  };
  const outputFile = path.resolve(output);
  safeRelative(path.dirname(outputFile), "OUTPUT_PATH");
  if (existsSync(outputFile) || existsSync(`${outputFile}.sha256`)) reject("OUTPUT_EXISTS");
  const bytes = Buffer.from(canonical(attempt));
  try {
    writeNew(outputFile, bytes);
    writeNew(`${outputFile}.sha256`, `${digest(bytes)}\n`);
    runValidator("judge-attempt", ["--input", outputFile, "--attempt-digest", `${outputFile}.sha256`], proof, "JUDGE_VALIDATION");
    return { status: "ok", mode: "judge-attempt", attemptId: facts.attemptId, output: safeRelative(outputFile, "OUTPUT_PATH"), sha256: digest(bytes) };
  } catch (cause) {
    rmSync(outputFile, { force: true });
    rmSync(`${outputFile}.sha256`, { force: true });
    throw cause;
  }
}

function assemble(packetFile, proofFile, factsFile, output) {
  const { proof, sha256: proofSha256 } = parseProof(proofFile);
  const packet = validatePacket(packetFile, proofSha256);
  validateIssued(proof);
  const facts = readJson(factsFile, "FACTS_FILE").value;
  if (containsPlaceholder(facts)) reject("PLACEHOLDER");
  const kind = object(facts, "FACTS_SCHEMA").kind;
  if (kind === "dossier") return assembleDossier(facts, packet, proof, output);
  if (kind === "judge-attempt") return assembleJudge(facts, packet, proof, output);
  reject("FACTS_SCHEMA");
}

function parseCli(argv) {
  const [mode, ...rest] = argv;
  if (!["prepare", "assemble"].includes(mode)) reject("USAGE");
  const options = {};
  for (let index = 0; index < rest.length; index += 2) {
    const flag = rest[index];
    const value = rest[index + 1];
    if (!flag?.startsWith("--") || value === undefined || options[flag]) reject("USAGE");
    options[flag] = value;
  }
  const expected = mode === "prepare" ? ["--proof", "--output"] : ["--packet", "--proof", "--facts", "--output"];
  if (Object.keys(options).length !== expected.length || expected.some((key) => !options[key])) reject("USAGE");
  return { mode, options };
}

try {
  const { mode, options } = parseCli(process.argv.slice(2));
  const result = mode === "prepare"
    ? prepare(options["--proof"], options["--output"])
    : assemble(options["--packet"], options["--proof"], options["--facts"], options["--output"]);
  process.stdout.write(`${JSON.stringify(result)}\n`);
} catch (cause) {
  const code = cause instanceof ScorePackError ? cause.code : "INTERNAL";
  process.stderr.write(`PHASE6_SCORE_PACK_INVALID:${code}\n`);
  process.exitCode = 1;
}
