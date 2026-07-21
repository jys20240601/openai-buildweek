import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "..");
const evidencePath = path.resolve(root, "test-results", "phase4-backstop-evidence.json");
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
]);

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

function forbiddenEvidence(value) {
  const serialized = JSON.stringify(value);
  const patterns = [
    /\b(?:ocr|ora|oas|oal)_[A-Za-z0-9_-]+/,
    /\bAuthorization\b|\bBearer\s+/i,
    /opencollab_session|token_hash|secret_hash/i,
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
  const reconnect = asRecord(raw.reconnect, "reconnect"), publicResult = asRecord(raw.public, "public");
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
      cursor: integer(reconnect.cursor, "reconnect.cursor"),
      cursorEqual: boolean(reconnect.cursorEqual, "reconnect.cursorEqual"),
      positionEqual: boolean(reconnect.positionEqual, "reconnect.positionEqual"),
      stateEqual: boolean(reconnect.stateEqual, "reconnect.stateEqual"),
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

async function readOnlyFetch(url) {
  return fetch(url, {
    method: "GET",
    redirect: "follow",
    headers: { Accept: "application/json, text/html;q=0.9" },
    signal: AbortSignal.timeout(20_000),
  });
}

async function productionSmoke() {
  const origin = normalizedOrigin(originValue), home = await readOnlyFetch(`${origin}/`);
  const homeText = await home.text(), brandPresent = /WeDig|모두의삽질/i.test(homeText);
  if (!home.ok || !brandPresent) throw new Error(`Public home smoke failed (${home.status})`);
  const postsResponse = await readOnlyFetch(`${origin}/api/posts`);
  if (!postsResponse.ok) throw new Error(`Public posts smoke failed (${postsResponse.status})`);
  const postsPayload = asRecord(await postsResponse.json(), "posts response");
  if (!Array.isArray(postsPayload.posts)) throw new Error("Public posts response has no posts array");

  let selected;
  for (const postValue of postsPayload.posts.slice(0, 100)) {
    const post = asRecord(postValue, "post"), slug = typeof post.slug === "string" ? post.slug : "";
    if (!slug) continue;
    const response = await readOnlyFetch(`${origin}/api/posts/${encodeURIComponent(slug)}/artifacts`);
    if (!response.ok) continue;
    const payload = asRecord(await response.json(), "public artifact response");
    if (payload.scope !== "public" || !Array.isArray(payload.artifacts) || payload.artifacts.length === 0) continue;
    selected = { slug, payload, listStatus: response.status };
    break;
  }
  if (!selected) throw new Error("No published public dossier was available for the read-only smoke");

  const leakedKeys = nestedKeys(selected.payload).filter((key) => forbiddenPublicKeys.has(key.toLowerCase()));
  if (leakedKeys.length) throw new Error(`Public dossier exposed forbidden keys: ${[...new Set(leakedKeys)].join(",")}`);
  const first = asRecord(selected.payload.artifacts[0], "public artifact"), artifactId = string(first.id, "public artifact id", 200);
  const sha256 = string(first.sha256, "public artifact sha256", 64), revisionNumber = integer(first.revisionNumber, "public artifact revisionNumber");
  if (first.outcome !== "published" || !/^[a-f0-9]{64}$/.test(sha256) || revisionNumber < 1) throw new Error("Public dossier schema is not Phase 4 ready");
  const download = await readOnlyFetch(`${origin}/api/posts/${encodeURIComponent(selected.slug)}/artifacts/${encodeURIComponent(artifactId)}?download=1`);
  if (!download.ok) throw new Error(`Public artifact download failed (${download.status})`);
  const bytes = Buffer.from(await download.arrayBuffer()), digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== sha256) throw new Error("Public artifact download checksum mismatch");
  const resultUrl = `${origin}/posts/${encodeURIComponent(selected.slug)}/result`, result = await readOnlyFetch(resultUrl);
  if (!result.ok) throw new Error(`Public Results route failed (${result.status})`);
  const output = {
    schemaVersion: 1,
    label: "phase4-production-public-smoke",
    recordedAt: new Date().toISOString(),
    runtime: { node: process.version, platform: process.platform },
    attempt: { total: 1, passed: 1, failed: 0 },
    origin,
    health: { homeStatus: home.status, brandPresent, postsStatus: postsResponse.status, resultStatus: result.status },
    dossier: {
      resultUrl,
      listStatus: selected.listStatus,
      count: selected.payload.artifacts.length,
      publicArtifactId: artifactId,
      outcome: "published",
      revisionNumber,
      sha256,
      forbiddenKeyCount: leakedKeys.length,
    },
    download: { status: download.status, byteSize: bytes.length, checksumMatches: digest === sha256 },
    limitations: [
      "This production check is intentionally read-only and does not authenticate, mutate room state, or perform owner-only legal actions.",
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
      `- Reconnect cursor/position/state: ${evidence.reconnect.cursorEqual}/${evidence.reconnect.positionEqual}/${evidence.reconnect.stateEqual}`,
      `- Public result: ${evidence.public.resultUrl}`,
      `- Public list/download: HTTP ${evidence.public.listStatus}/${evidence.public.downloadStatus}`,
    );
  } else {
    lines.push(
      "",
      "## Read-only public smoke",
      "",
      `- Origin: ${evidence.origin}`,
      `- Home/posts/result: HTTP ${evidence.health.homeStatus}/${evidence.health.postsStatus}/${evidence.health.resultStatus}`,
      `- Published dossier: ${evidence.dossier.count}, r${evidence.dossier.revisionNumber}, SHA-256 ${evidence.dossier.sha256}`,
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

try {
  if (!["json", "markdown", "both"].includes(format)) throw new Error("--format must be json, markdown, or both");
  const evidence = publicSmoke ? await productionSmoke() : runHeldOutScenario();
  const json = `${JSON.stringify(evidence, null, 2)}\n`, md = markdown(evidence);
  assertRedacted({ evidence, markdown: md });
  writeOptional(jsonOut, json);
  writeOptional(markdownOut, md);
  if (format === "json" || format === "both") process.stdout.write(json);
  if (format === "both") process.stdout.write("---\n");
  if (format === "markdown" || format === "both") process.stdout.write(md);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : "Phase 4 real-use failed"}\n`);
  process.exitCode = 1;
}
