import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "..");
const evidencePath = path.resolve(root, "test-results", "phase4-backstop-evidence.json");
const attemptDirectory = path.resolve(root, "test-results", "phase4-real-use-attempts");
const requirementIds = ["WORK-03", "WORK-04", "WORK-05", "UX-01", "UX-02", "UX-03", "UX-04", "UX-05"];
const forbiddenPublicKeys = new Set([
  "roomid",
  "memberid",
  "reviewermemberid",
  "hostmemberid",
  "taskid",
  "runid",
  "credentialid",
  "evidencerefs",
  "commandid",
  "eventsequence",
  "lineageid",
  "previousartifactid",
  "producingrunid",
  "roomcode",
  "token",
  "tokenhash",
  "secret",
  "secrethash",
  "authorization",
  "messages",
  "joinrequests",
]);
const publicArtifactKeys = [
  "id", "outcome", "fileName", "mediaType", "byteSize", "sha256", "authorName", "createdAt", "revisionNumber",
  "previousRevisionNumber", "task", "run", "runAvailability", "independentReviews", "independentReviewAvailability",
  "publication", "limitations", "limitationsAvailability", "priorDecisions", "legacy",
];

function valueAfter(flag) {
  const direct = process.argv.slice(2).find((argument) => argument.startsWith(`${flag}=`));
  if (direct) return direct.slice(flag.length + 1);
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const publicSmoke = process.argv.includes("--public-smoke");
const format = valueAfter("--format") || "both";
const jsonOut = valueAfter("--json-out");
const markdownOut = valueAfter("--markdown-out");
const originValue = valueAfter("--origin") || process.env.WEDIG_ORIGIN || "https://wedig.dev";
const expectedSlug = valueAfter("--expected-slug");
const expectedArtifactId = valueAfter("--expected-artifact-id");
const expectedSha256 = valueAfter("--expected-sha256");
const expectedBuildIdArgument = valueAfter("--expected-build-id");
const expectedSchemaVersion = Number(valueAfter("--expected-schema") || 13);

function asRecord(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Invalid ${label}`);
  return value;
}

function string(value, label, max = 500) {
  if (typeof value !== "string" || !value || value.length > max) throw new Error(`Invalid ${label}`);
  return value;
}

function integer(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Invalid ${label}`);
  return value;
}

function boolean(value, label) {
  if (typeof value !== "boolean") throw new Error(`Invalid ${label}`);
  return value;
}

function nullableString(value, label, max = 500) {
  if (value === null) return null;
  return string(value, label, max);
}

function assertExactKeys(value, allowed, label) {
  const actual = Object.keys(value).sort(), expected = allowed.slice().sort();
  if (actual.join("|") !== expected.join("|")) throw new Error(`${label} has unexpected fields: ${actual.join(",")}`);
}

function forbiddenEvidence(value) {
  const serialized = JSON.stringify(value);
  const patterns = [
    /\b(?:oc_|oca_|ocl_|ocr_|ocw_|ocx_|oas_|ocu_|ora_|oal_)[A-Za-z0-9_-]*/,
    /\bAuthorization\b|\bBearer\s+/i,
    /opencollab_session|token_hash|secret_hash|room[_-]?token|agent[_-]?token|launch[_-]?code/i,
    /(?:^|[\s"'(])[A-Za-z]:[\\/]|\/(?:Users|home)\//,
    /OPENCOLLAB_(?:DB_PATH|ARTIFACT_DIR)/,
    /ROOM_ONLY_SPEECH_CANARY_742/,
  ];
  return patterns.find((pattern) => pattern.test(serialized));
}

function assertRedacted(value) {
  const matched = forbiddenEvidence(value);
  if (matched) throw new Error(`Redacted evidence rejected by ${matched}`);
}

function requirementResults(value) {
  const input = asRecord(value, "requirements"), output = {};
  for (const id of requirementIds) output[id] = boolean(input[id], `requirements.${id}`);
  if (Object.keys(input).sort().join("|") !== requirementIds.slice().sort().join("|")) throw new Error("Unexpected requirement evidence field");
  return output;
}

function allowlistBackstop(rawValue) {
  const raw = asRecord(rawValue, "backstop evidence");
  const attempt = asRecord(raw.attempt, "attempt"), identities = asRecord(raw.identities, "identities");
  const artifact = asRecord(raw.artifact, "artifact"), review = asRecord(raw.review, "review");
  const publication = asRecord(raw.publication, "publication"), events = asRecord(raw.events, "events");
  const reconnect = asRecord(raw.reconnect, "reconnect"), browser = asRecord(raw.browser, "browser"), publicResult = asRecord(raw.public, "public");
  const limitations = Array.isArray(raw.limitations) ? raw.limitations.map((item, index) => string(item, `limitations.${index}`, 500)) : [];
  const output = {
    schemaVersion: integer(raw.schemaVersion, "schemaVersion"),
    label: string(raw.label, "label", 80),
    recordedAt: string(raw.recordedAt, "recordedAt", 50),
    runtime: { node: process.version, platform: process.platform },
    attempt: {
      total: integer(attempt.total, "attempt.total"),
      passed: integer(attempt.passed, "attempt.passed"),
      failed: integer(attempt.failed, "attempt.failed"),
    },
    requirements: requirementResults(raw.requirements),
    identities: {
      participantCount: integer(identities.participantCount, "identities.participantCount"),
      distinctUsers: boolean(identities.distinctUsers, "identities.distinctUsers"),
      distinctMembers: boolean(identities.distinctMembers, "identities.distinctMembers"),
      distinctAgentCredentials: boolean(identities.distinctAgentCredentials, "identities.distinctAgentCredentials"),
      distinctRuns: boolean(identities.distinctRuns, "identities.distinctRuns"),
    },
    artifact: {
      publicArtifactId: string(artifact.publicArtifactId, "artifact.publicArtifactId", 200),
      revisionNumber: integer(artifact.revisionNumber, "artifact.revisionNumber"),
      sha256: string(artifact.sha256, "artifact.sha256", 64),
      byteSize: integer(artifact.byteSize, "artifact.byteSize"),
      producingRunLinked: boolean(artifact.producingRunLinked, "artifact.producingRunLinked"),
      unpublishedSuccessorHidden: boolean(artifact.unpublishedSuccessorHidden, "artifact.unpublishedSuccessorHidden"),
    },
    review: {
      decision: string(review.decision, "review.decision", 40),
      differentMember: boolean(review.differentMember, "review.differentMember"),
      independent: boolean(review.independent, "review.independent"),
      evidenceRefCount: integer(review.evidenceRefCount, "review.evidenceRefCount"),
    },
    publication: {
      decision: string(publication.decision, "publication.decision", 40),
      decisionVersion: integer(publication.decisionVersion, "publication.decisionVersion"),
      humanHostBoundary: boolean(publication.humanHostBoundary, "publication.humanHostBoundary"),
      limitationsRecorded: boolean(publication.limitationsRecorded, "publication.limitationsRecorded"),
    },
    events: {
      firstSequence: integer(events.firstSequence, "events.firstSequence"),
      lastSequence: integer(events.lastSequence, "events.lastSequence"),
      count: integer(events.count, "events.count"),
      contiguous: boolean(events.contiguous, "events.contiguous"),
      movementCauseLinked: boolean(events.movementCauseLinked, "events.movementCauseLinked"),
    },
    reconnect: {
      disconnectedCursor: integer(reconnect.disconnectedCursor, "reconnect.disconnectedCursor"),
      cursor: integer(reconnect.cursor, "reconnect.cursor"),
      cursorAdvanced: boolean(reconnect.cursorAdvanced, "reconnect.cursorAdvanced"),
      cursorEqual: boolean(reconnect.cursorEqual, "reconnect.cursorEqual"),
      recoveredDisconnectedEvent: boolean(reconnect.recoveredDisconnectedEvent, "reconnect.recoveredDisconnectedEvent"),
      positionEqual: boolean(reconnect.positionEqual, "reconnect.positionEqual"),
      stateEqual: boolean(reconnect.stateEqual, "reconnect.stateEqual"),
    },
    browser: {
      participantPages: integer(browser.participantPages, "browser.participantPages"),
      sharedSpeechVisible: boolean(browser.sharedSpeechVisible, "browser.sharedSpeechVisible"),
      sharedOfficePosition: boolean(browser.sharedOfficePosition, "browser.sharedOfficePosition"),
      completedTaskVisible: boolean(browser.completedTaskVisible, "browser.completedTaskVisible"),
      completedRunVisible: boolean(browser.completedRunVisible, "browser.completedRunVisible"),
      reducedMotionApplied: boolean(browser.reducedMotionApplied, "browser.reducedMotionApplied"),
    },
    public: {
      resultUrl: string(publicResult.resultUrl, "public.resultUrl", 500),
      listStatus: integer(publicResult.listStatus, "public.listStatus"),
      downloadStatus: integer(publicResult.downloadStatus, "public.downloadStatus"),
      dossierCount: integer(publicResult.dossierCount, "public.dossierCount"),
      safeProjection: boolean(publicResult.safeProjection, "public.safeProjection"),
    },
    limitations,
  };
  if (!/^[a-f0-9]{64}$/.test(output.artifact.sha256)) throw new Error("Invalid artifact.sha256");
  assertRedacted(output);
  return output;
}

function nestedKeys(value, keys = []) {
  if (Array.isArray(value)) {
    for (const item of value) nestedKeys(item, keys);
    return keys;
  }
  if (!value || typeof value !== "object") return keys;
  for (const [key, item] of Object.entries(value)) {
    keys.push(key);
    nestedKeys(item, keys);
  }
  return keys;
}

function normalizedOrigin(value) {
  const parsed = new URL(value);
  if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password || parsed.pathname !== "/") throw new Error("--origin must be an HTTP(S) origin without credentials or a path");
  return parsed.origin;
}

function assertSameOriginFinal(response, origin, label) {
  const finalUrl = new URL(response.url);
  if (finalUrl.origin !== origin) throw new Error(`${label} redirected outside the expected origin`);
}

function expectedBuildId() {
  if (expectedBuildIdArgument) return string(expectedBuildIdArgument, "expected build id", 200);
  const buildIdPath = path.resolve(root, process.env.NEXT_DIST_DIR || ".next-prod", "BUILD_ID");
  if (!existsSync(buildIdPath)) throw new Error("Public smoke requires --expected-build-id or a local production BUILD_ID");
  return string(readFileSync(buildIdPath, "utf8").trim(), "local production build id", 200);
}

function readAttempts(kind) {
  const target = path.resolve(attemptDirectory, `${kind}.json`);
  if (!existsSync(target)) return { target, total: 0, passed: 0, failed: 0 };
  try {
    const value = asRecord(JSON.parse(readFileSync(target, "utf8")), "attempt history");
    return { target, total: integer(value.total, "attempt history total"), passed: integer(value.passed, "attempt history passed"), failed: integer(value.failed, "attempt history failed") };
  } catch {
    throw new Error("Invalid phase4 real-use attempt history");
  }
}

function recordAttempt(kind, passed) {
  const attempts = readAttempts(kind);
  const next = {
    total: attempts.total + 1,
    passed: attempts.passed + (passed ? 1 : 0),
    failed: attempts.failed + (passed ? 0 : 1),
  };
  mkdirSync(attemptDirectory, { recursive: true });
  writeFileSync(attempts.target, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  return next;
}

async function readOnlyFetch(url) {
  return fetch(url, {
    method: "GET",
    redirect: "follow",
    headers: { Accept: "application/json, text/html;q=0.9" },
    signal: AbortSignal.timeout(20_000),
  });
}

function validatePublicDossier(value, label) {
  const artifact = asRecord(value, label);
  assertExactKeys(artifact, publicArtifactKeys, label);
  if (artifact.outcome !== "published") throw new Error(`${label} is not published`);
  string(artifact.id, `${label}.id`, 200);
  string(artifact.fileName, `${label}.fileName`, 500);
  string(artifact.mediaType, `${label}.mediaType`, 200);
  integer(artifact.byteSize, `${label}.byteSize`);
  const sha256 = string(artifact.sha256, `${label}.sha256`, 64);
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error(`Invalid ${label}.sha256`);
  string(artifact.authorName, `${label}.authorName`, 500);
  string(artifact.createdAt, `${label}.createdAt`, 50);
  if (integer(artifact.revisionNumber, `${label}.revisionNumber`) < 1) throw new Error(`Invalid ${label}.revisionNumber`);
  if (artifact.previousRevisionNumber !== null && integer(artifact.previousRevisionNumber, `${label}.previousRevisionNumber`) < 1) throw new Error(`Invalid ${label}.previousRevisionNumber`);
  if (artifact.task !== null) {
    const task = asRecord(artifact.task, `${label}.task`);
    assertExactKeys(task, ["title", "acceptanceCriteria"], `${label}.task`);
    string(task.title, `${label}.task.title`, 1000);
    string(task.acceptanceCriteria, `${label}.task.acceptanceCriteria`, 4000);
  }
  if (artifact.run !== null) {
    const run = asRecord(artifact.run, `${label}.run`);
    assertExactKeys(run, ["runtime", "modelPolicyLabel", "terminalStatus"], `${label}.run`);
    string(run.modelPolicyLabel, `${label}.run.modelPolicyLabel`, 500);
    if (run.terminalStatus !== null && !["done", "cancelled", "failed", "expired", "offline"].includes(run.terminalStatus)) throw new Error(`Invalid ${label}.run.terminalStatus`);
    if (run.runtime !== null) {
      const runtime = asRecord(run.runtime, `${label}.run.runtime`);
      assertExactKeys(runtime, ["name", "version"], `${label}.run.runtime`);
      string(runtime.name, `${label}.run.runtime.name`, 500);
      string(runtime.version, `${label}.run.runtime.version`, 500);
    }
  }
  if (!Array.isArray(artifact.independentReviews)) throw new Error(`Invalid ${label}.independentReviews`);
  for (const [index, reviewValue] of artifact.independentReviews.entries()) {
    const review = asRecord(reviewValue, `${label}.independentReviews.${index}`);
    assertExactKeys(review, ["reviewerName", "decision", "evidence", "createdAt"], `${label}.independentReviews.${index}`);
    string(review.reviewerName, `${label}.independentReviews.${index}.reviewerName`, 500);
    if (!["approved", "revision_requested", "dissent"].includes(review.decision)) throw new Error(`Invalid ${label}.independentReviews.${index}.decision`);
    string(review.evidence, `${label}.independentReviews.${index}.evidence`, 4000);
    string(review.createdAt, `${label}.independentReviews.${index}.createdAt`, 50);
  }
  if (!["recorded", "none_recorded", "legacy_unproven"].includes(artifact.independentReviewAvailability)) throw new Error(`Invalid ${label}.independentReviewAvailability`);
  const publication = asRecord(artifact.publication, `${label}.publication`);
  assertExactKeys(publication, ["hostName", "note", "createdAt", "decisionVersion", "provenanceAvailability"], `${label}.publication`);
  nullableString(publication.hostName, `${label}.publication.hostName`, 500);
  nullableString(publication.note, `${label}.publication.note`, 4000);
  nullableString(publication.createdAt, `${label}.publication.createdAt`, 50);
  if (integer(publication.decisionVersion, `${label}.publication.decisionVersion`) < 1) throw new Error(`Invalid ${label}.publication.decisionVersion`);
  if (!["recorded", "legacy_unavailable"].includes(publication.provenanceAvailability)) throw new Error(`Invalid ${label}.publication.provenanceAvailability`);
  nullableString(artifact.limitations, `${label}.limitations`, 4000);
  if (!["recorded", "none_recorded", "legacy_unavailable"].includes(artifact.limitationsAvailability)) throw new Error(`Invalid ${label}.limitationsAvailability`);
  if (!Array.isArray(artifact.priorDecisions)) throw new Error(`Invalid ${label}.priorDecisions`);
  for (const [index, decisionValue] of artifact.priorDecisions.entries()) {
    const decision = asRecord(decisionValue, `${label}.priorDecisions.${index}`);
    assertExactKeys(decision, ["revisionNumber", "decisionVersion", "decision", "hostName", "createdAt", "effective", "legacy"], `${label}.priorDecisions.${index}`);
    if (integer(decision.revisionNumber, `${label}.priorDecisions.${index}.revisionNumber`) < 1) throw new Error(`Invalid ${label}.priorDecisions.${index}.revisionNumber`);
    if (integer(decision.decisionVersion, `${label}.priorDecisions.${index}.decisionVersion`) < 1) throw new Error(`Invalid ${label}.priorDecisions.${index}.decisionVersion`);
    if (!["publish", "reject", "request_revision"].includes(decision.decision)) throw new Error(`Invalid ${label}.priorDecisions.${index}.decision`);
    nullableString(decision.hostName, `${label}.priorDecisions.${index}.hostName`, 500);
    nullableString(decision.createdAt, `${label}.priorDecisions.${index}.createdAt`, 50);
    boolean(decision.effective, `${label}.priorDecisions.${index}.effective`);
    boolean(decision.legacy, `${label}.priorDecisions.${index}.legacy`);
  }
  boolean(artifact.legacy, `${label}.legacy`);
  return artifact;
}

async function inspectPublicResult(origin, slug, artifact) {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  try {
    if ((await context.cookies()).length !== 0) throw new Error("Public browser context unexpectedly has cookies");
    const page = await context.newPage();
    const resultUrl = `${origin}/posts/${encodeURIComponent(slug)}/result`;
    const response = await page.goto(resultUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
    if (!response?.ok()) throw new Error(`Public Results route failed (${response?.status() || 0})`);
    const final = new URL(page.url());
    if (final.origin !== origin || final.pathname !== `/posts/${slug}/result`) throw new Error("Public Results route redirected unexpectedly");
    const dossiers = page.locator('[data-testid="public-artifact-dossier"]');
    const dossier = dossiers.filter({ hasText: String(artifact.fileName) });
    await dossier.waitFor({ state: "visible", timeout: 30_000 });
    if (await dossier.count() !== 1) throw new Error("Expected public dossier was not rendered exactly once");
    const textContent = await dossier.innerText();
    const expectedText = [artifact.fileName, artifact.sha256, artifact.authorName, `r${artifact.revisionNumber}`];
    if (artifact.task) expectedText.push(artifact.task.title, artifact.task.acceptanceCriteria);
    if (artifact.run) {
      expectedText.push(artifact.run.modelPolicyLabel);
      if (artifact.run.runtime) expectedText.push(artifact.run.runtime.name, artifact.run.runtime.version);
    }
    for (const review of artifact.independentReviews) expectedText.push(review.reviewerName, review.evidence);
    if (artifact.publication.hostName) expectedText.push(artifact.publication.hostName);
    if (artifact.publication.note) expectedText.push(artifact.publication.note);
    if (artifact.limitations) expectedText.push(artifact.limitations);
    for (const value of expectedText) if (!textContent.includes(String(value))) throw new Error("Public Results dossier omitted an expected safe field");
    if (await dossier.locator("script").count() !== 0) throw new Error("Public Results dossier rendered executable script content");
    if ((await page.content()).includes("ROOM_ONLY_SPEECH_CANARY_742")) throw new Error("Public Results page exposed private room content");
    if ((await context.cookies()).length !== 0) throw new Error("Public Results smoke unexpectedly acquired authentication cookies");
    return { resultUrl, resultStatus: response.status(), dossierCount: await dossiers.count(), verifiedFieldCount: expectedText.length };
  } finally {
    await context.close();
    await browser.close();
  }
}

async function productionSmoke() {
  if (!expectedSlug || !expectedArtifactId || !expectedSha256) throw new Error("Public smoke requires --expected-slug, --expected-artifact-id, and --expected-sha256");
  if (!/^[a-f0-9]{64}$/.test(expectedSha256)) throw new Error("Invalid --expected-sha256");
  if (!Number.isSafeInteger(expectedSchemaVersion) || expectedSchemaVersion < 1) throw new Error("Invalid --expected-schema");
  const origin = normalizedOrigin(originValue), expectedBuild = expectedBuildId();
  const healthResponse = await readOnlyFetch(`${origin}/api/health`);
  assertSameOriginFinal(healthResponse, origin, "Public health");
  if (!healthResponse.ok) throw new Error(`Public health smoke failed (${healthResponse.status})`);
  const healthPayload = asRecord(await healthResponse.json(), "health response");
  assertExactKeys(healthPayload, ["service", "schemaVersion", "buildId"], "health response");
  if (healthPayload.service !== "wedig" || healthPayload.schemaVersion !== expectedSchemaVersion || healthPayload.buildId !== expectedBuild) throw new Error("Public listener does not match the expected WeDig build and schema");

  const home = await readOnlyFetch(`${origin}/`);
  assertSameOriginFinal(home, origin, "Public home");
  const homeText = await home.text(), brandPresent = homeText.includes("WeDig");
  if (!home.ok || !brandPresent) throw new Error(`Public home smoke failed (${home.status})`);
  const postsResponse = await readOnlyFetch(`${origin}/api/posts`);
  assertSameOriginFinal(postsResponse, origin, "Public posts");
  if (!postsResponse.ok) throw new Error(`Public posts smoke failed (${postsResponse.status})`);
  const postsPayload = asRecord(await postsResponse.json(), "posts response");
  if (!Array.isArray(postsPayload.posts)) throw new Error("Public posts response has no posts array");
  if (!postsPayload.posts.some((value) => asRecord(value, "post").slug === expectedSlug)) throw new Error("Expected curated public post was not listed");

  const listResponse = await readOnlyFetch(`${origin}/api/posts/${encodeURIComponent(expectedSlug)}/artifacts`);
  assertSameOriginFinal(listResponse, origin, "Public artifact list");
  if (!listResponse.ok) throw new Error(`Public artifact list failed (${listResponse.status})`);
  const payload = asRecord(await listResponse.json(), "public artifact response");
  assertExactKeys(payload, ["scope", "artifacts"], "public artifact response");
  if (payload.scope !== "public" || !Array.isArray(payload.artifacts) || payload.artifacts.length === 0) throw new Error("Expected public dossier was unavailable");
  const dossiers = payload.artifacts.map((value, index) => validatePublicDossier(value, `public artifact ${index}`));
  const artifact = dossiers.find((value) => value.id === expectedArtifactId);
  if (!artifact) throw new Error("Expected curated public artifact was not listed");
  if (artifact.sha256 !== expectedSha256) throw new Error("Expected curated public artifact checksum changed");
  const leakedKeys = nestedKeys(payload).filter((key) => forbiddenPublicKeys.has(key.toLowerCase()));
  if (leakedKeys.length) throw new Error(`Public dossier exposed forbidden keys: ${[...new Set(leakedKeys)].join(",")}`);
  assertRedacted(payload);

  const download = await readOnlyFetch(`${origin}/api/posts/${encodeURIComponent(expectedSlug)}/artifacts/${encodeURIComponent(expectedArtifactId)}?download=1`);
  assertSameOriginFinal(download, origin, "Public artifact download");
  if (!download.ok) throw new Error(`Public artifact download failed (${download.status})`);
  const bytes = Buffer.from(await download.arrayBuffer()), digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== expectedSha256) throw new Error("Public artifact download checksum mismatch");
  const browserResult = await inspectPublicResult(origin, expectedSlug, artifact);
  const output = {
    schemaVersion: 1,
    label: "phase4-production-public-smoke",
    recordedAt: new Date().toISOString(),
    runtime: { node: process.version, platform: process.platform },
    attempt: { total: 1, passed: 1, failed: 0 },
    origin,
    health: {
      service: "wedig",
      schemaVersion: healthPayload.schemaVersion,
      buildId: healthPayload.buildId,
      homeStatus: home.status,
      brandPresent,
      postsStatus: postsResponse.status,
      resultStatus: browserResult.resultStatus,
    },
    dossier: {
      resultUrl: browserResult.resultUrl,
      listStatus: listResponse.status,
      count: payload.artifacts.length,
      publicArtifactId: artifact.id,
      outcome: "published",
      revisionNumber: artifact.revisionNumber,
      sha256: artifact.sha256,
      forbiddenKeyCount: leakedKeys.length,
      authorPresent: Boolean(artifact.authorName),
      taskPresent: Boolean(artifact.task),
      runPresent: Boolean(artifact.run),
      independentReviewCount: artifact.independentReviews.length,
      publicationProvenance: artifact.publication.provenanceAvailability,
      limitationsAvailability: artifact.limitationsAvailability,
      legacy: artifact.legacy,
      verifiedFieldCount: browserResult.verifiedFieldCount,
    },
    download: { status: download.status, byteSize: bytes.length, checksumMatches: digest === expectedSha256 },
    limitations: [
      "This production check uses a fixed public post, artifact, checksum, build, and schema. It does not authenticate, mutate room state, or perform owner-only legal actions.",
    ],
  };
  assertRedacted(output);
  return output;
}

function runHeldOutScenario() {
  if (existsSync(evidencePath)) rmSync(evidencePath, { force: true });
  const runner = path.resolve(root, "scripts", "phase4-artifact-fixtures.cjs");
  const result = spawnSync(process.execPath, [runner, "test", "backstop"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env },
  });
  if (result.status !== 0) throw new Error(`Phase 4 held-out scenario failed with exit ${result.status ?? 1}`);
  if (!existsSync(evidencePath)) throw new Error("Phase 4 held-out scenario did not emit redacted evidence");
  return allowlistBackstop(JSON.parse(readFileSync(evidencePath, "utf8")));
}

function markdown(evidence) {
  const lines = [
    `# ${evidence.label}`,
    "",
    `- Recorded: ${evidence.recordedAt}`,
    `- Runtime: ${evidence.runtime.node} on ${evidence.runtime.platform}`,
    `- Attempts: ${evidence.attempt.passed}/${evidence.attempt.total} passed (${evidence.attempt.failed} failed)`,
  ];
  if (evidence.requirements) {
    lines.push("", "## Requirement assertions", "");
    for (const id of requirementIds) lines.push(`- ${id}: ${evidence.requirements[id] ? "PASS" : "FAIL"}`);
    lines.push(
      "",
      "## Collaboration facts",
      "",
      `- Independent identities/runs: ${evidence.identities.distinctUsers && evidence.identities.distinctAgentCredentials && evidence.identities.distinctRuns ? "PASS" : "FAIL"}`,
      `- Published revision: r${evidence.artifact.revisionNumber}, SHA-256 ${evidence.artifact.sha256}, ${evidence.artifact.byteSize} bytes`,
      `- Independent review: ${evidence.review.decision}, evidence refs ${evidence.review.evidenceRefCount}`,
      `- Human publication boundary: ${evidence.publication.humanHostBoundary ? "PASS" : "FAIL"}`,
      `- Events: ${evidence.events.firstSequence}-${evidence.events.lastSequence} (${evidence.events.count}, contiguous ${evidence.events.contiguous})`,
      `- Browser projections: ${evidence.browser.participantPages} participants, speech ${evidence.browser.sharedSpeechVisible}, office ${evidence.browser.sharedOfficePosition}, reduced motion ${evidence.browser.reducedMotionApplied}`,
      `- Reconnect: cursor ${evidence.reconnect.disconnectedCursor}->${evidence.reconnect.cursor}, recovered event ${evidence.reconnect.recoveredDisconnectedEvent}, position/state ${evidence.reconnect.positionEqual}/${evidence.reconnect.stateEqual}`,
      `- Public result: ${evidence.public.resultUrl}`,
      `- Public list/download: HTTP ${evidence.public.listStatus}/${evidence.public.downloadStatus}`,
    );
  } else {
    lines.push(
      "",
      "## Read-only public smoke",
      "",
      `- Origin: ${evidence.origin}`,
      `- Expected service/schema/build: ${evidence.health.service}/${evidence.health.schemaVersion}/${evidence.health.buildId}`,
      `- Home/posts/result: HTTP ${evidence.health.homeStatus}/${evidence.health.postsStatus}/${evidence.health.resultStatus}`,
      `- Published dossier: ${evidence.dossier.count}, r${evidence.dossier.revisionNumber}, SHA-256 ${evidence.dossier.sha256}`,
      `- Rendered safe fields: ${evidence.dossier.verifiedFieldCount}; legacy ${evidence.dossier.legacy}; review count ${evidence.dossier.independentReviewCount}`,
      `- Download: HTTP ${evidence.download.status}, ${evidence.download.byteSize} bytes, checksum ${evidence.download.checksumMatches ? "PASS" : "FAIL"}`,
      `- Forbidden public keys: ${evidence.dossier.forbiddenKeyCount}`,
      `- Public result: ${evidence.dossier.resultUrl}`,
    );
  }
  lines.push("", "## Known limitations", "");
  for (const limitation of evidence.limitations) lines.push(`- ${limitation}`);
  return `${lines.join("\n")}\n`;
}

function writeOptional(target, content) {
  if (!target) return;
  const resolved = path.resolve(target);
  mkdirSync(path.dirname(resolved), { recursive: true });
  writeFileSync(resolved, content, "utf8");
}

const attemptKind = publicSmoke ? "production-smoke" : "held-out";
let attemptStarted = false, attemptRecorded = false;
try {
  if (!["json", "markdown", "both"].includes(format)) throw new Error("--format must be json, markdown, or both");
  attemptStarted = true;
  const evidence = publicSmoke ? await productionSmoke() : runHeldOutScenario();
  evidence.attempt = recordAttempt(attemptKind, true);
  attemptRecorded = true;
  const json = `${JSON.stringify(evidence, null, 2)}\n`, md = markdown(evidence);
  assertRedacted({ evidence, markdown: md });
  writeOptional(jsonOut, json);
  writeOptional(markdownOut, md);
  if (format === "json" || format === "both") process.stdout.write(json);
  if (format === "both") process.stdout.write("---\n");
  if (format === "markdown" || format === "both") process.stdout.write(md);
} catch (error) {
  if (attemptStarted && !attemptRecorded) {
    try { recordAttempt(attemptKind, false); } catch {}
  }
  process.stderr.write(`${error instanceof Error ? error.message : "Phase 4 real-use failed"}\n`);
  process.exitCode = 1;
}
