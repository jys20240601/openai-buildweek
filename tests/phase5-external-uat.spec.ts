import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  expect,
  test,
  type APIResponse,
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo,
} from "@playwright/test";

test.setTimeout(180_000);
test.describe.configure({ mode: "serial" });

const validatorPath = path.resolve("scripts", "phase5-external-uat.mjs");
const templatePath = path.resolve("01. docs", "phase5-external-uat-template.md");
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

type Actor = {
  context: BrowserContext;
  memberId: string;
  userId: string;
  token: string;
  displayName: string;
};

type Resident = {
  token: string;
  credentialId: string;
};

type TaskView = {
  id: string;
  version: number;
};

type RunView = {
  id: string;
  version: number;
  fenceGeneration: number;
  state: string;
};

type ArtifactView = {
  id: string;
  version: number;
  revisionNumber: number;
  sha256: string;
};

type CandidateEvidence = {
  manifestSha256: string;
  frozenManifestSha256: string | null;
  releaseId: string;
  sourceCommit: string;
  buildId: string;
  schemaVersion: number;
  versions: {
    app: string;
    connector: string;
    node: string;
    codex: string;
    modelPolicy: string;
    schema: string;
    rubric: string;
  };
};

type ValidatorProof = {
  candidate: CandidateEvidence;
  manifestPath: string;
  digestPath: string;
  candidateManifestPath?: string;
  candidateDigestPath?: string;
  tracePath?: string;
  footagePaths?: Array<{ fileAlias: string; path: string }>;
};

type RoomFixture = {
  slug: string;
  code: string;
  host: Actor;
  producer: Actor;
  reviewer: Actor;
  contexts: BrowserContext[];
};

type Evidence = ReturnType<typeof externalEvidence>;

async function json<T>(response: APIResponse) {
  return response.json() as Promise<T>;
}

async function login(context: BrowserContext, alias: string, displayName: string) {
  const loginName = `${alias}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`.slice(0, 39);
  const response = await context.request.post("/api/auth/test-login", {
    data: { login: loginName, displayName },
  });
  expect(response, `login ${displayName}`).toBeOK();
  return (await json<{ user: { id: string } }>(response)).user;
}

async function addRoomSession(context: BrowserContext, slug: string, actor: Omit<Actor, "context">, code: string) {
  await context.addInitScript(({ key, session }) => {
    localStorage.setItem(key, JSON.stringify(session));
  }, {
    key: `opencollab:live-room:${slug}`,
    session: {
      code,
      token: actor.token,
      userId: actor.userId,
      name: actor.displayName,
      agentLabel: "Codex",
    },
  });
}

async function dismissConsent(page: Page) {
  const dialog = page.locator(".workspace-consent-dialog");
  await dialog.waitFor({ state: "visible", timeout: 5_000 }).catch(() => {});
  if (await dialog.isVisible()) {
    await dialog.getByRole("button", { name: "연결하지 않고 돌아가기" }).first().click();
    await expect(dialog).toBeHidden();
  }
}

async function grantConsent(page: Page) {
  const dialog = page.locator(".workspace-consent-dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("작업 공간 이름").fill("rehearsal-workspace");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "작업 공간 연결 허용" }).click();
  await expect(dialog).toBeHidden();
}

async function join(
  context: BrowserContext,
  slug: string,
  alias: string,
  displayName: string,
  host?: Actor,
  code?: string,
) {
  const user = await login(context, alias, displayName);
  const response = await context.request.post(`/api/posts/${slug}/room/join`, {
    data: { agentLabel: "Codex" },
  });
  expect(response, `request room access ${displayName}`).toBeOK();
  const body = await json<{ room: { code: string }; member: { id: string }; token: string }>(response);
  const actor = {
    context,
    memberId: body.member.id,
    userId: user.id,
    token: body.token,
    displayName,
  } satisfies Actor;
  if (host) {
    const approved = await host.context.request.post(`/api/rooms/${code}/requests/${actor.memberId}/review`, {
      headers: bearer(host.token),
      data: { decision: "approved", commandId: `approve-${alias}-${randomUUID()}` },
    });
    expect(approved, `approve ${displayName}`).toBeOK();
  }
  await addRoomSession(context, slug, actor, body.room.code);
  return { actor, code: body.room.code };
}

async function fixture(browser: Browser): Promise<RoomFixture> {
  const contexts = await Promise.all([
    browser.newContext(),
    browser.newContext(),
    browser.newContext(),
  ]);
  const [hostContext, producerContext, reviewerContext] = contexts;
  const hostUser = await login(hostContext, "account-01", "UAT Host");
  const post = await hostContext.request.post("/api/posts", {
    data: {
      title: `Phase 5 governed rehearsal ${Date.now().toString(36)}`,
      goal: "Rehearse a governed external onboarding journey.",
      currentResult: "The candidate route is available.",
      stuckPoint: "Manual external evidence is still pending.",
      neededHelp: "Produce, independently review, and publish one exact revision.",
      doneWhen: "A clean public browser downloads the exact published bytes.",
      license: "MIT",
    },
  });
  expect(post).toBeOK();
  const slug = String((await json<{ post: { slug: string } }>(post)).post.slug);
  const joined = await hostContext.request.post(`/api/posts/${slug}/room/join`, {
    data: { agentLabel: "Human host" },
  });
  expect(joined).toBeOK();
  const hostBody = await json<{ room: { code: string }; member: { id: string }; token: string }>(joined);
  const host = {
    context: hostContext,
    memberId: hostBody.member.id,
    userId: hostUser.id,
    token: hostBody.token,
    displayName: "UAT Host",
  } satisfies Actor;
  await addRoomSession(hostContext, slug, host, hostBody.room.code);
  const producer = (await join(
    producerContext,
    slug,
    "account-02",
    "UAT Producer",
    host,
    hostBody.room.code,
  )).actor;
  const reviewer = (await join(
    reviewerContext,
    slug,
    "account-03",
    "UAT Reviewer",
    host,
    hostBody.room.code,
  )).actor;
  return { slug, code: hostBody.room.code, host, producer, reviewer, contexts };
}

async function issueResident(room: RoomFixture, actor: Actor, label: string): Promise<Resident> {
  const issued = await actor.context.request.post(`/api/rooms/${room.code}/agent-token`, {
    headers: bearer(actor.token),
    data: { commandId: `resident-${label}-${randomUUID()}` },
  });
  expect(issued.status(), `issue ${label} connector capability`).toBe(201);
  const resident = await json<Resident>(issued);
  const report = await actor.context.request.post(`/api/rooms/${room.code}/connector`, {
    headers: bearer(resident.token),
    data: {
      connectorVersion: "1.0.0",
      runtimeName: "codex",
      runtimeVersion: "0.144.6",
      codexAvailable: true,
      nodeSupported: true,
      loginPresent: true,
      commandId: `preflight-${label}-${randomUUID()}`,
    },
  });
  expect(report.status(), `${label} connector preflight`).toBe(201);
  expect(await json<Record<string, unknown>>(report)).toMatchObject({
    session: { runtimeVerified: true },
  });
  return resident;
}

async function createTask(room: RoomFixture, owner: Actor, title: string) {
  const response = await room.host.context.request.post(`/api/rooms/${room.code}/tasks`, {
    headers: bearer(room.host.token),
    data: {
      ownerMemberId: owner.memberId,
      title,
      acceptanceCriteria: "Submit one immutable exact-checksum Markdown revision.",
      commandId: `task-${randomUUID()}`,
    },
  });
  expect(response.status()).toBe(201);
  return (await json<{ task: TaskView }>(response)).task;
}

async function claimRun(room: RoomFixture, actor: Actor, resident: Resident, task: TaskView) {
  const listed = await actor.context.request.get(`/api/rooms/${room.code}/runs`, {
    headers: bearer(resident.token),
  });
  expect(listed).toBeOK();
  const wakeup = (await json<{
    wakeups: Array<{ id: string; taskId: string | null; expectedVersion: number; expectedFence: number }>;
  }>(listed)).wakeups.find((item) => item.taskId === task.id);
  expect(wakeup, `wakeup for ${task.id}`).toBeTruthy();
  const claimed = await actor.context.request.post(`/api/rooms/${room.code}/runs`, {
    headers: bearer(resident.token),
    data: {
      wakeupId: wakeup!.id,
      expectedVersion: wakeup!.expectedVersion,
      expectedFence: wakeup!.expectedFence,
      commandId: `claim-${randomUUID()}`,
    },
  });
  expect(claimed.status()).toBe(201);
  const claim = await json<{ token: string; run: RunView }>(claimed);
  const started = await actor.context.request.patch(`/api/rooms/${room.code}/runs/${claim.run.id}`, {
    headers: bearer(claim.token),
    data: {
      action: "transition",
      toState: "running",
      expectedVersion: claim.run.version,
      expectedFence: claim.run.fenceGeneration,
      toolActions: 0,
      commandId: `start-${randomUUID()}`,
    },
  });
  expect(started).toBeOK();
  return { token: claim.token, run: (await json<{ run: RunView }>(started)).run };
}

async function finishRun(room: RoomFixture, actor: Actor, claim: { token: string; run: RunView }) {
  const response = await actor.context.request.patch(`/api/rooms/${room.code}/runs/${claim.run.id}`, {
    headers: bearer(claim.token),
    data: {
      action: "transition",
      toState: "done",
      expectedVersion: claim.run.version,
      expectedFence: claim.run.fenceGeneration,
      toolActions: 0,
      commandId: `finish-${randomUUID()}`,
    },
  });
  expect(response).toBeOK();
  return (await json<{ run: RunView }>(response)).run;
}

function releaseManifest(releaseId: string, buildId: string, appVersion: string, frozen = true, frozenAt?: string) {
  const observedAt = new Date().toISOString();
  return {
    schemaVersion: 1,
    releaseId,
    frozen,
    createdAt: observedAt,
    frozenAt: frozen ? (frozenAt ?? observedAt) : null,
    sourceCommit: "1111111111111111111111111111111111111111",
    buildId,
    versions: {
      app: appVersion,
      connector: "1.0.0",
      node: "22.23.1",
      codex: "0.144.6",
      modelPolicy: "codex-room-policy-v1",
      schema: "14",
      rubric: "buildweek-evidence-v1",
    },
    compatibility: {
      node: ">=22.16.0 <25.0.0",
      codex: ">=0.144.0 <1.0.0",
      connector: ">=1.0.0 <2.0.0",
    },
  };
}

function writeCandidate(manifestPath: string, digestPath: string, manifest: ReturnType<typeof releaseManifest>) {
  const source = `${JSON.stringify(manifest, null, 2)}\n`;
  const manifestSha256 = createHash("sha256").update(source).digest("hex");
  mkdirSync(path.dirname(manifestPath), { recursive: true });
  mkdirSync(path.dirname(digestPath), { recursive: true });
  writeFileSync(manifestPath, source, "utf8");
  writeFileSync(digestPath, `${manifestSha256}\n`, "utf8");
  return {
    manifestSha256,
    frozenManifestSha256: manifest.frozen ? manifestSha256 : null,
    releaseId: manifest.releaseId,
    sourceCommit: manifest.sourceCommit,
    buildId: manifest.buildId,
    schemaVersion: Number(manifest.versions.schema),
    versions: { ...manifest.versions },
  } satisfies CandidateEvidence;
}

function exportedTrace(checksum = "a".repeat(64)) {
  const times = Array.from({ length: 7 }, (_, index) => `2026-07-21T10:0${index}:00.000Z`);
  return {
    schemaVersion: "wedig.phase5.trace.v1",
    window: {
      publicationSequence: 7,
      firstSequence: 1,
      lastSequence: 7,
      firstTimestamp: times[0],
      lastTimestamp: times[6],
    },
    actors: [
      { alias: "actor-001", role: "host" },
      { alias: "actor-002", role: "member" },
      { alias: "actor-003", role: "member" },
    ],
    requests: [
      { alias: "request-001", timestamp: times[0] },
      { alias: "request-002", timestamp: times[5] },
      { alias: "request-003", timestamp: times[6] },
    ],
    receipts: [
      { alias: "receipt-001", capability: "task.create", firstSequence: 1, lastSequence: 1, timestamp: times[0] },
      { alias: "receipt-002", capability: "run.claim", firstSequence: 2, lastSequence: 2, timestamp: times[1] },
      { alias: "receipt-003", capability: "run.transition", firstSequence: 3, lastSequence: 3, timestamp: times[2] },
      { alias: "receipt-004", capability: "artifact.submit", firstSequence: 4, lastSequence: 5, timestamp: times[3] },
      { alias: "receipt-005", capability: "artifact.review", firstSequence: 6, lastSequence: 6, timestamp: times[5] },
      { alias: "receipt-006", capability: "artifact.publish", firstSequence: 7, lastSequence: 7, timestamp: times[6] },
    ],
    correlations: [
      { alias: "correlation-001" },
      { alias: "correlation-002" },
      { alias: "correlation-003" },
    ],
    audits: [
      { alias: "audit-001", request: "request-001", actor: "actor-001", action: "task.create", targetType: "task", target: "task-001", outcome: "accepted", sequence: 1, timestamp: times[0] },
      { alias: "audit-002", request: "request-002", actor: "actor-003", action: "artifact.review", targetType: "artifact", target: "artifact-001", outcome: "accepted", sequence: 6, timestamp: times[5] },
      { alias: "audit-003", request: "request-003", actor: "actor-001", action: "artifact.publish", targetType: "artifact", target: "artifact-001", outcome: "accepted", sequence: 7, timestamp: times[6] },
    ],
    events: [
      { alias: "event-001", type: "task.created", sequence: 1, timestamp: times[0], actor: "actor-001", targetType: "task", target: "task-001", cause: null, correlation: "correlation-001", receipt: "receipt-001", audit: "audit-001" },
      { alias: "event-002", type: "agent.run.claimed", sequence: 2, timestamp: times[1], actor: "actor-002", targetType: "agent-run", target: "run-001", cause: "event-001", correlation: "correlation-002", receipt: "receipt-002", audit: null },
      { alias: "event-003", type: "agent.run.transitioned", sequence: 3, timestamp: times[2], actor: "actor-002", targetType: "agent-run", target: "run-001", cause: "event-001", correlation: "correlation-002", receipt: "receipt-003", audit: null },
      { alias: "event-004", type: "artifact.submitted", sequence: 4, timestamp: times[3], actor: "actor-002", targetType: "artifact", target: "artifact-001", cause: null, correlation: "correlation-003", receipt: "receipt-004", audit: null },
      { alias: "event-005", type: "artifact.revision_submitted", sequence: 5, timestamp: times[4], actor: "actor-002", targetType: "artifact", target: "artifact-001", cause: "event-004", correlation: "correlation-003", receipt: "receipt-004", audit: null },
      { alias: "event-006", type: "artifact.review_recorded", sequence: 6, timestamp: times[5], actor: "actor-003", targetType: "artifact", target: "artifact-001", cause: null, correlation: "correlation-003", receipt: "receipt-005", audit: "audit-002" },
      { alias: "event-007", type: "artifact.publication_decided", sequence: 7, timestamp: times[6], actor: "actor-001", targetType: "artifact", target: "artifact-001", cause: null, correlation: "correlation-003", receipt: "receipt-006", audit: "audit-003" },
    ],
    runs: [{ alias: "run-001", actor: "actor-002", task: "task-001", trigger: "event-001", cause: "event-001", state: "done", version: 2, timestamp: times[1], outcomeTimestamp: times[2] }],
    tasks: [{ alias: "task-001", assignee: "actor-002", creator: "actor-001", receipt: "receipt-001", state: "done", version: 2, timestamp: times[2] }],
    lineages: [{ alias: "lineage-001" }],
    artifacts: [{ alias: "artifact-001", producer: "actor-002", task: "task-001", run: "run-001", lineage: "lineage-001", receipt: "receipt-004", revision: 1, version: 1, state: "pending_review", checksum, timestamp: times[4] }],
    reviews: [{ alias: "review-001", artifact: "artifact-001", reviewer: "actor-003", producer: "actor-002", receipt: "receipt-005", decision: "approved", version: 1, sequence: 6, timestamp: times[5] }],
    publications: [{ alias: "publication-001", artifact: "artifact-001", host: "actor-001", receipt: "receipt-006", decision: "publish", version: 1, sequence: 7, timestamp: times[6] }],
    outcome: { state: "published", artifact: "artifact-001", publication: "publication-001", checksum, sequence: 7, timestamp: times[6] },
  };
}

function ebmlSize(value: number) {
  for (let width = 1; width <= 4; width += 1) {
    if (value >= (2 ** (7 * width)) - 1) continue;
    const bytes = Buffer.alloc(width);
    let remaining = value;
    for (let index = width - 1; index >= 0; index -= 1) {
      bytes[index] = remaining & 0xff;
      remaining = Math.floor(remaining / 256);
    }
    bytes[0] |= 1 << (8 - width);
    return bytes;
  }
  throw new Error("Fixture EBML payload is too large");
}

function ebmlElement(id: string, payload: Buffer) {
  return Buffer.concat([Buffer.from(id, "hex"), ebmlSize(payload.length), payload]);
}

function webmFixture(durationSeconds = 720) {
  const duration = Buffer.alloc(8);
  duration.writeDoubleBE(durationSeconds * 1_000, 0);
  const header = ebmlElement("1a45dfa3", Buffer.concat([
    ebmlElement("4286", Buffer.from([1])),
    ebmlElement("42f7", Buffer.from([1])),
    ebmlElement("42f2", Buffer.from([4])),
    ebmlElement("42f3", Buffer.from([8])),
    ebmlElement("4282", Buffer.from("webm", "ascii")),
    ebmlElement("4287", Buffer.from([4])),
    ebmlElement("4285", Buffer.from([2])),
  ]));
  const info = ebmlElement("1549a966", Buffer.concat([
    ebmlElement("2ad7b1", Buffer.from([0x0f, 0x42, 0x40])),
    ebmlElement("4489", duration),
  ]));
  const tracks = ebmlElement("1654ae6b", ebmlElement("ae", Buffer.concat([
    ebmlElement("d7", Buffer.from([1])),
    ebmlElement("73c5", Buffer.from([1])),
    ebmlElement("83", Buffer.from([1])),
    ebmlElement("86", Buffer.from("V_VP9", "ascii")),
  ])));
  const cluster = ebmlElement("1f43b675", Buffer.concat([
    ebmlElement("e7", Buffer.from([0])),
    ebmlElement("a3", Buffer.from([0x81, 0, 0, 0x80, 0])),
  ]));
  return Buffer.concat([header, ebmlElement("18538067", Buffer.concat([info, tracks, cluster]))]);
}

function fakeWebmFixture() {
  return Buffer.concat([
    Buffer.from("1a45dfa39f4286810142f7810142f2810442f381084282847765626d42878102428581021853806701ffffffffffffff", "hex"),
    Buffer.alloc(96, 0x2a),
  ]);
}

function mp4Box(type: string, payload: Buffer) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(payload.length + header.length, 0);
  header.write(type, 4, 4, "ascii");
  return Buffer.concat([header, payload]);
}

function mp4Fixture(durationSeconds = 720) {
  const ftyp = mp4Box("ftyp", Buffer.from("isom\0\0\0\0isommp42", "binary"));
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(1_000, 12);
  mvhd.writeUInt32BE(Math.round(durationSeconds * 1_000), 16);
  mvhd.writeUInt32BE(0x00010000, 20);
  mvhd.writeUInt16BE(0x0100, 24);
  mvhd.writeUInt32BE(1, 96);
  const moov = mp4Box("moov", Buffer.concat([mp4Box("mvhd", mvhd), mp4Box("trak", Buffer.alloc(16))]));
  return Buffer.concat([ftyp, moov, mp4Box("mdat", Buffer.alloc(64, 0x2a))]);
}

function fakeMp4Fixture() {
  return Buffer.concat([
    Buffer.from("000000186674797069736f6d0000000069736f6d6d703432", "hex"),
    Buffer.from("000000306d646174", "hex"),
    Buffer.alloc(40, 0x2a),
  ]);
}

function candidateManifest(): ValidatorProof & { cleanup: () => void; readinessPath: string } {
  const manifestPath = path.resolve(process.env.WEDIG_RELEASE_MANIFEST_PATH || "release/wedig-release.json");
  const digestPath = `${manifestPath}.sha256`;
  const readinessPath = path.resolve(process.env.WEDIG_READINESS_PATH || ".data/wedig-readiness.json");
  expect([manifestPath, digestPath, readinessPath].every((entry) => !existsSync(entry)),
    "isolated rehearsal release files must start absent").toBe(true);
  const manifestDirectory = path.dirname(manifestPath);
  const readinessDirectory = path.dirname(readinessPath);
  const manifestDirectoryExisted = existsSync(manifestDirectory);
  const readinessDirectoryExisted = existsSync(readinessDirectory);
  const manifest = releaseManifest("release-rehearsal-isolated", "build-rehearsal-isolated", "1.0.0-rehearsal");
  const candidateManifestPath = `${manifestPath}.candidate`;
  const candidateDigestPath = `${candidateManifestPath}.sha256`;
  const preFreeze = writeCandidate(candidateManifestPath, candidateDigestPath, { ...manifest, frozen: false, frozenAt: null });
  const frozen = writeCandidate(manifestPath, digestPath, manifest);
  const candidate = { ...preFreeze, frozenManifestSha256: frozen.manifestSha256 };
  const readiness = `${JSON.stringify({
    schemaVersion: 1,
    releaseId: manifest.releaseId,
    observedAt: manifest.createdAt,
    checks: Object.fromEntries([
      "application",
      "database",
      "artifactStorage",
      "connectorCompatibility",
      "publicOrigin",
    ].map((key) => [key, { state: "ready" }])),
  }, null, 2)}\n`;
  mkdirSync(readinessDirectory, { recursive: true });
  writeFileSync(readinessPath, readiness, "utf8");
  return {
    candidate,
    manifestPath,
    digestPath,
    candidateManifestPath,
    candidateDigestPath,
    readinessPath,
    cleanup: () => {
      rmSync(manifestPath, { force: true });
      rmSync(digestPath, { force: true });
      rmSync(readinessPath, { force: true });
      rmSync(candidateManifestPath, { force: true });
      rmSync(candidateDigestPath, { force: true });
      if (!manifestDirectoryExisted) try { rmdirSync(manifestDirectory); } catch {}
      if (!readinessDirectoryExisted && readinessDirectory !== manifestDirectory) try { rmdirSync(readinessDirectory); } catch {}
    },
  };
}

function externalProof(testInfo: TestInfo, frozenAt = "2026-07-21T10:16:00.000Z"): ValidatorProof {
  const directory = testInfo.outputPath(`external-proof-${randomUUID()}`);
  const manifestPath = path.join(directory, "candidate-release.json");
  const digestPath = `${manifestPath}.sha256`;
  const candidateManifestPath = path.join(directory, "candidate-release.unfrozen.json");
  const candidateDigestPath = `${candidateManifestPath}.sha256`;
  const baseManifest = releaseManifest("release-candidate-01", "build-candidate-01", "1.0.0-candidate", false);
  const preFreeze = writeCandidate(
    candidateManifestPath,
    candidateDigestPath,
    baseManifest,
  );
  const frozen = writeCandidate(
    manifestPath,
    digestPath,
    { ...baseManifest, frozen: true, frozenAt },
  );
  const candidate = { ...preFreeze, frozenManifestSha256: frozen.manifestSha256 };
  const tracePath = path.join(directory, "trace-proof.json");
  const footagePath = path.join(directory, "recording-proof.webm");
  writeFileSync(tracePath, `${JSON.stringify(exportedTrace(), null, 2)}\n`, "utf8");
  writeFileSync(footagePath, webmFixture());
  return {
    candidate,
    manifestPath,
    digestPath,
    candidateManifestPath,
    candidateDigestPath,
    tracePath,
    footagePaths: [{ fileAlias: "recording-01", path: footagePath }],
  };
}

function fileFact(filePath: string) {
  const bytes = readFileSync(filePath);
  return {
    sha256: createHash("sha256").update(bytes).digest("hex"),
    byteSize: bytes.byteLength,
  };
}

function externalEvidence(proof: ValidatorProof) {
  const startedAt = "2026-07-21T10:00:00.000Z";
  const endedAt = "2026-07-21T10:12:00.000Z";
  const traceFact = proof.tracePath ? fileFact(proof.tracePath) : undefined;
  const footageFact = proof.footagePaths?.[0] ? fileFact(proof.footagePaths[0].path) : undefined;
  return {
    schemaVersion: 1,
    executionMode: "external" as "external" | "automated-rehearsal",
    candidate: structuredClone(proof.candidate),
    timing: {
      startedAt,
      endedAt,
      rebootEndedAt: "2026-07-21T10:15:00.000Z" as string | null,
      elapsedMs: Date.parse(endedAt) - Date.parse(startedAt),
    },
    actors: {
      hostAccountAlias: "account-01",
      producerAccountAlias: "account-02",
      reviewerAccountAlias: "account-03",
      hostMachineAlias: "machine-01",
      producerMachineAlias: "machine-02",
      reviewerMachineAlias: "machine-03",
    },
    separation: {
      independentAccounts: true,
      independentMachines: true,
      cleanBrowserAndMachine: true,
      githubIdentityNeverSeenBefore: true,
      reviewerIsNotProducer: true,
      machineSeparationAttestation: "human-attested" as "human-attested" | "not-claimable",
      freshIdentityAttestation: "human-attested" as "human-attested" | "not-claimable",
    },
    journey: {
      requestOrInviteSubmitted: true,
      hostApproved: true,
      connectorDownloaded: true,
      connectorPreflightPassed: true,
      persistedCodexSpeechVisibleToHost: true,
      persistedCodexSpeechVisibleToProducer: true,
      taskAssigned: true,
      runCompleted: true,
      artifactSubmitted: true,
      exactRevisionReviewed: true,
      hostBrowserPublished: true,
      cleanPublicView: true,
      publicDownloadVerified: true,
    },
    result: {
      releaseId: proof.candidate.releaseId,
      artifactAlias: "artifact-01",
      artifactRevision: 1,
      artifactSha256: "a".repeat(64),
      publicDownloadSha256: "a".repeat(64),
    },
    attempts: {
      total: 1,
      failed: 0,
      retries: 0,
      blockedSteps: 0,
      humanInterventions: 0,
      terminalDebugging: false,
    },
    trace: {
      proofStatus: (traceFact ? "verified" : "pending") as "verified" | "pending",
      claimable: Boolean(traceFact),
      fileAlias: (traceFact ? "trace-01" : null) as string | null,
      sha256: (traceFact?.sha256 ?? null) as string | null,
      byteSize: (traceFact?.byteSize ?? null) as number | null,
      exportPassed: Boolean(traceFact),
      correlationComplete: Boolean(traceFact),
    },
    footage: {
      proofStatus: (footageFact ? "verified" : "pending") as "verified" | "pending",
      claimable: Boolean(footageFact),
      references: footageFact ? [{
        fileAlias: "recording-01",
        sha256: footageFact.sha256,
        byteSize: footageFact.byteSize,
        timestamps: [{ label: "journey", startSeconds: 0, endSeconds: 720 }],
      }] : [],
    },
    limitations: {
      rehearsalOnly: false,
      physicalMachineProofPending: false,
      githubOAuthProofPending: false,
    },
  };
}

function rehearsalEvidence(input: {
  candidate: CandidateEvidence;
  sha256: string;
  elapsedMs: number;
}) {
  const evidence = {
    ...externalEvidence({
      candidate: input.candidate,
      manifestPath: "not-used",
      digestPath: "not-used",
    }),
    executionMode: "automated-rehearsal" as "external" | "automated-rehearsal",
  };
  evidence.candidate = structuredClone(input.candidate);
  evidence.result.releaseId = input.candidate.releaseId;
  evidence.result.artifactSha256 = input.sha256;
  evidence.result.publicDownloadSha256 = input.sha256;
  evidence.timing.endedAt = new Date(Date.parse(evidence.timing.startedAt) + input.elapsedMs).toISOString();
  evidence.timing.elapsedMs = input.elapsedMs;
  evidence.timing.rebootEndedAt = null;
  evidence.separation.independentMachines = false;
  evidence.separation.cleanBrowserAndMachine = false;
  evidence.separation.githubIdentityNeverSeenBefore = false;
  evidence.separation.machineSeparationAttestation = "not-claimable";
  evidence.separation.freshIdentityAttestation = "not-claimable";
  evidence.limitations.rehearsalOnly = true;
  evidence.limitations.physicalMachineProofPending = true;
  evidence.limitations.githubOAuthProofPending = true;
  evidence.trace = {
    proofStatus: "pending",
    claimable: false,
    fileAlias: null,
    sha256: null,
    byteSize: null,
    exportPassed: false,
    correlationComplete: false,
  };
  evidence.footage = { proofStatus: "pending", claimable: false, references: [] };
  return evidence;
}

const negativeCases: Array<{ name: string; mutate: (evidence: Evidence) => void }> = [
  { name: "reused identity", mutate: (evidence) => {
    evidence.actors.reviewerAccountAlias = evidence.actors.producerAccountAlias;
    evidence.separation.independentAccounts = false;
  } },
  { name: "same machine flag", mutate: (evidence) => {
    evidence.actors.reviewerMachineAlias = evidence.actors.producerMachineAlias;
    evidence.separation.independentMachines = false;
  } },
  { name: "terminal debugging", mutate: (evidence) => { evidence.attempts.terminalDebugging = true; } },
  { name: "self-review", mutate: (evidence) => {
    evidence.actors.reviewerAccountAlias = evidence.actors.producerAccountAlias;
    evidence.separation.reviewerIsNotProducer = false;
  } },
  { name: "release mismatch", mutate: (evidence) => { evidence.result.releaseId = "release-mismatch-01"; } },
  { name: "manifest digest fact mismatch", mutate: (evidence) => { evidence.candidate.manifestSha256 = "b".repeat(64); } },
  { name: "frozen manifest digest fact mismatch", mutate: (evidence) => { evidence.candidate.frozenManifestSha256 = "b".repeat(64); } },
  { name: "manifest release mismatch", mutate: (evidence) => {
    evidence.candidate.releaseId = "release-mismatch-01";
    evidence.result.releaseId = "release-mismatch-01";
  } },
  { name: "manifest source mismatch", mutate: (evidence) => { evidence.candidate.sourceCommit = "2".repeat(40); } },
  { name: "manifest build mismatch", mutate: (evidence) => { evidence.candidate.buildId = "build-mismatch-01"; } },
  { name: "manifest app mismatch", mutate: (evidence) => { evidence.candidate.versions.app = "1.0.0-mismatch"; } },
  { name: "manifest connector mismatch", mutate: (evidence) => { evidence.candidate.versions.connector = "1.0.1"; } },
  { name: "manifest schema mismatch", mutate: (evidence) => {
    evidence.candidate.schemaVersion = 15;
    evidence.candidate.versions.schema = "15";
  } },
  { name: "manifest rubric mismatch", mutate: (evidence) => { evidence.candidate.versions.rubric = "rubric-mismatch-v1"; } },
  { name: "checksum mismatch", mutate: (evidence) => { evidence.result.publicDownloadSha256 = "b".repeat(64); } },
  { name: "missing failure denominator", mutate: (evidence) => {
    delete (evidence.attempts as Partial<Evidence["attempts"]>).total;
  } },
  { name: "missing intervention count", mutate: (evidence) => {
    delete (evidence.attempts as Partial<Evidence["attempts"]>).humanInterventions;
  } },
  { name: "missing footage reference", mutate: (evidence) => { evidence.footage.references = []; } },
  { name: "secret canary", mutate: (evidence) => { evidence.candidate.buildId = `oc_${"x".repeat(43)}`; } },
  { name: "device canary", mutate: (evidence) => { evidence.actors.reviewerMachineAlias = "device-fingerprint-123"; } },
  { name: "extra key", mutate: (evidence) => {
    (evidence as Evidence & { terminalLog?: string }).terminalLog = "private terminal body";
  } },
];

function validator(
  testInfo: TestInfo,
  evidence: Evidence,
  proof: ValidatorProof,
  mode: "validate" | "validate-candidate" | "validate-rehearsal" = "validate",
  format: "json" | "markdown" = "json",
  transform: (value: string) => string = (value) => value,
) {
  const input = testInfo.outputPath(`${mode}-${randomUUID()}.${format === "json" ? "json" : "md"}`);
  const content = transform(format === "json"
    ? `${JSON.stringify(evidence)}\n`
    : readFileSync(templatePath, "utf8").replace(/```json\s+[\s\S]*?\s+```/, `\`\`\`json\n${JSON.stringify(evidence, null, 2)}\n\`\`\``));
  writeFileSync(input, content, "utf8");
  const args = [
    validatorPath,
    mode,
    "--input",
    input,
    "--manifest",
    mode === "validate-candidate" ? proof.candidateManifestPath! : proof.manifestPath,
    "--manifest-sha256",
    mode === "validate-candidate" ? proof.candidateDigestPath! : proof.digestPath,
  ];
  if (mode !== "validate-candidate") args.push(
    "--candidate-manifest", proof.candidateManifestPath!,
    "--candidate-manifest-sha256", proof.candidateDigestPath!,
  );
  if (proof.tracePath) args.push("--trace-file", proof.tracePath);
  for (const footage of proof.footagePaths || []) args.push("--footage-file", `${footage.fileAlias}=${footage.path}`);
  return spawnSync(process.execPath, args, {
    cwd: path.resolve("."),
    encoding: "utf8",
    maxBuffer: 2 * 1024 * 1024,
  });
}

test("RED phase5 UAT requires missing validator implementation", async ({ browser }, testInfo) => {
  const started = Date.now();
  testInfo.annotations.push({
    type: "limitation",
    description: "Automated rehearsal only: physical-machine and real GitHub OAuth freshness remain pending for Plan 05-07.",
  });
  const room = await fixture(browser);
  const publicContext = await browser.newContext();
  let cleanupCandidate = () => {};
  try {
    expect(room.producer.userId).not.toBe(room.reviewer.userId);
    expect(room.producer.memberId).not.toBe(room.reviewer.memberId);

    const producerResident = await issueResident(room, room.producer, "producer");
    const reviewerResident = await issueResident(room, room.reviewer, "reviewer");
    expect(producerResident.credentialId).not.toBe(reviewerResident.credentialId);

    const [hostPage, producerPage] = await Promise.all([
      room.host.context.newPage(),
      room.producer.context.newPage(),
    ]);
    await Promise.all([
      hostPage.goto(`/posts/${room.slug}`),
      producerPage.goto(`/posts/${room.slug}`),
    ]);
    await grantConsent(producerPage);
    const [connectorDownload] = await Promise.all([
      producerPage.waitForEvent("download"),
      producerPage.getByRole("button", { name: "AI 자동 연결 파일 받기" }).click(),
    ]);
    expect(connectorDownload.suggestedFilename()).toBe("WeDig-AI-connect.cmd");

    const producerTask = await createTask(room, room.producer, "Produce the exact rehearsal revision");
    const reviewerTask = await createTask(room, room.reviewer, "Review the exact rehearsal revision");
    const producerRun = await claimRun(room, room.producer, producerResident, producerTask);
    const reviewerRun = await claimRun(room, room.reviewer, reviewerResident, reviewerTask);

    const speechBody = "[AI·Codex] Rehearsal connector preflight passed; the exact revision is ready for independent review.";
    const speechResponse = await room.reviewer.context.request.post(`/api/rooms/${room.code}/messages`, {
      headers: bearer(reviewerResident.token),
      data: {
        body: speechBody,
        speechKind: "review",
        runId: reviewerRun.run.id,
        commandId: `speech-${randomUUID()}`,
      },
    });
    expect(speechResponse.status()).toBe(201);

    await expect(hostPage.getByTestId("speech-body").filter({ hasText: speechBody })).toHaveCount(1);
    await expect(producerPage.getByTestId("speech-body").filter({ hasText: speechBody })).toHaveCount(1);

    const artifactText = "# Phase 5 rehearsal\n\nExact governed journey bytes.";
    const candidate = candidateManifest();
    cleanupCandidate = candidate.cleanup;
    await expect.poll(async () => {
      const response = await room.host.context.request.get(`/api/release?slug=${room.slug}`);
      if (!response.ok()) return null;
      return (await json<{ releaseId: string | null }>(response)).releaseId;
    }, { message: "running server recognizes the isolated candidate release" }).toBe(candidate.candidate.releaseId);
    const submitted = await room.producer.context.request.post(`/api/rooms/${room.code}/artifacts`, {
      headers: bearer(producerResident.token),
      data: {
        taskId: producerTask.id,
        producingRunId: producerRun.run.id,
        fileName: "phase5-rehearsal.md",
        mediaType: "text/markdown",
        encoding: "utf8",
        content: artifactText,
        idempotencyKey: `artifact-${randomUUID()}`,
      },
    });
    expect(submitted.status()).toBe(201);
    const artifact = (await json<{ artifact: ArtifactView }>(submitted)).artifact;
    expect(artifact.sha256).toBe(createHash("sha256").update(artifactText).digest("hex"));

    const selfReview = await room.producer.context.request.post(`/api/rooms/${room.code}/artifacts/${artifact.id}/review`, {
      headers: bearer(producerResident.token),
      data: {
        decision: "approved",
        evidenceNote: "Self review must remain forbidden.",
        evidenceRefs: [{ type: "artifact", id: artifact.id }],
        expectedVersion: artifact.version,
        commandId: `self-review-${randomUUID()}`,
      },
    });
    expect(selfReview.status()).toBe(403);
    const reviewed = await room.reviewer.context.request.post(`/api/rooms/${room.code}/artifacts/${artifact.id}/review`, {
      headers: bearer(reviewerResident.token),
      data: {
        decision: "approved",
        evidenceNote: "Independent reviewer reproduced the exact SHA-256.",
        evidenceRefs: [{ type: "task", id: producerTask.id }, { type: "artifact", id: artifact.id }],
        expectedVersion: artifact.version,
        commandId: `review-${randomUUID()}`,
      },
    });
    expect(reviewed).toBeOK();
    expect((await finishRun(room, room.producer, producerRun)).state).toBe("done");
    expect((await finishRun(room, room.reviewer, reviewerRun)).state).toBe("done");

    await hostPage.reload();
    await dismissConsent(hostPage);
    const row = hostPage.getByTestId("artifact-row").filter({ hasText: "phase5-rehearsal.md" });
    await expect(row).toBeVisible();
    await row.getByLabel("게시 결정 근거").fill("The host browser selected the independently reviewed exact revision.");
    await row.getByLabel("한계와 주의사항").fill("Automated rehearsal only; external machine and GitHub OAuth proof remain pending.");
    await row.getByRole("button", { name: "공개", exact: true }).click();
    const confirmation = hostPage.getByRole("dialog", { name: "정확한 리비전 게시 확인" });
    await expect(confirmation).toContainText("phase5-rehearsal.md");
    await confirmation.getByRole("button", { name: "공개", exact: true }).click();
    await expect(row.getByTestId("artifact-publication-region")).toContainText("공개됨");

    await expect.poll(async () => {
      const response = await publicContext.request.get(`/api/release?slug=${room.slug}`);
      if (!response.ok()) return null;
      return json<Record<string, unknown>>(response);
    }, { message: "published revision is bound to the exact candidate release" }).toMatchObject({
      state: "ready",
      releaseId: candidate.candidate.releaseId,
    });

    expect(await publicContext.request.get("/api/auth/me").then((response) => response.status())).toBe(401);
    const publicList = await publicContext.request.get(`/api/posts/${room.slug}/artifacts`);
    expect(publicList).toBeOK();
    const publicArtifact = (await json<{ artifacts: Array<{ id: string; sha256: string; revisionNumber: number }> }>(publicList))
      .artifacts.find((item) => item.id === artifact.id);
    expect(publicArtifact).toMatchObject({
      sha256: artifact.sha256,
      revisionNumber: artifact.revisionNumber,
    });
    const download = await publicContext.request.get(`/api/posts/${room.slug}/artifacts/${artifact.id}?download=1`);
    expect(download).toBeOK();
    const downloaded = Buffer.from(await download.body());
    expect(downloaded.toString("utf8")).toBe(artifactText);
    expect(createHash("sha256").update(downloaded).digest("hex")).toBe(artifact.sha256);

    expect(existsSync(validatorPath), "PHASE5_RED_UAT_EXPECTED: strict validator is intentionally absent").toBe(true);
    expect(existsSync(templatePath), "external UAT capture template must accompany the validator").toBe(true);
    const templateJson = readFileSync(templatePath, "utf8").match(/```json\s+([\s\S]*?)\s+```/);
    expect(templateJson, "external UAT template must contain one parseable evidence block").not.toBeNull();
    expect(JSON.parse(templateJson![1])).toMatchObject({
      candidate: { frozenManifestSha256: expect.stringMatching(/^[a-f0-9]{64}$/) },
      timing: { rebootEndedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) },
    });
    const evidence = rehearsalEvidence({
      candidate: candidate.candidate,
      sha256: artifact.sha256,
      elapsedMs: Math.max(1_000, Date.now() - started),
    });
    const result = validator(testInfo, evidence, candidate, "validate-rehearsal");
    expect(result.status, result.stderr || result.stdout).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      valid: true,
      executionMode: "automated-rehearsal",
      externalProofPending: true,
      trustBoundary: {
        machineAndFreshAccountFacts: "pending-not-claimable",
        traceAndFootageProof: "pending-not-claimable",
      },
    });
  } finally {
    cleanupCandidate();
    await Promise.allSettled([
      publicContext.close(),
      ...room.contexts.map((context) => context.close()),
    ]);
  }
});

test("phase5 validator rejects every named evidence and privacy failure", async ({}, testInfo) => {
  expect(negativeCases.map((item) => item.name)).toEqual([
    "reused identity",
    "same machine flag",
    "terminal debugging",
    "self-review",
    "release mismatch",
    "manifest digest fact mismatch",
    "frozen manifest digest fact mismatch",
    "manifest release mismatch",
    "manifest source mismatch",
    "manifest build mismatch",
    "manifest app mismatch",
    "manifest connector mismatch",
    "manifest schema mismatch",
    "manifest rubric mismatch",
    "checksum mismatch",
    "missing failure denominator",
    "missing intervention count",
    "missing footage reference",
    "secret canary",
    "device canary",
    "extra key",
  ]);
  if (!existsSync(validatorPath)) return;
  const proof = externalProof(testInfo);
  for (const item of negativeCases) {
    const evidence = structuredClone(externalEvidence(proof));
    item.mutate(evidence);
    const result = validator(testInfo, evidence, proof);
    expect(result.status, `${item.name} unexpectedly passed`).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).not.toContain("oc_");
    expect(`${result.stdout}${result.stderr}`).not.toContain("private terminal body");
  }

  const decodedCanaries = [
    { name: "token value", decoded: `oc_${"u".repeat(43)}`, escaped: `\\u006f\\u0063_${"u".repeat(43)}` },
    { name: "Bearer value", decoded: "Bearer rehearsal-secret", escaped: "\\u0042earer rehearsal-secret" },
    { name: "path value", decoded: "C:\\Users\\J\\private", escaped: "\\u0043\\u003a\\u005cUsers\\u005cJ\\u005cprivate" },
    { name: "private identity value", decoded: "github_login_person", escaped: "\\u0067ithub_login_person" },
  ];
  for (const canary of decodedCanaries) {
    const escapedEvidence = externalEvidence(proof);
    escapedEvidence.candidate.buildId = canary.decoded;
    const escaped = validator(testInfo, escapedEvidence, proof, "validate", "json", (raw) =>
      raw.replace(JSON.stringify(canary.decoded), `"${canary.escaped}"`));
    expect(escaped.status, `${canary.name} unexpectedly passed`).not.toBe(0);
    expect(escaped.stderr).toContain("forbidden-private-material");
    expect(`${escaped.stdout}${escaped.stderr}`).not.toContain(canary.decoded);
  }
  const escapedKeyEvidence = externalEvidence(proof) as Evidence & { token?: string };
  escapedKeyEvidence.token = "safe-alias";
  const escapedKey = validator(testInfo, escapedKeyEvidence, proof, "validate", "json", (raw) =>
    raw.replace('"token"', '"\\u0074oken"'));
  expect(escapedKey.status, "decoded Unicode key unexpectedly passed").not.toBe(0);
  expect(escapedKey.stderr).toContain("forbidden-private-material");
});

test("phase5 validator rejects forged trace exports and fake media containers", async ({}, testInfo) => {
  if (!existsSync(validatorPath)) return;
  const proof = externalProof(testInfo);
  const validTrace = readFileSync(proof.tracePath!);
  const validFootage = readFileSync(proof.footagePaths![0].path);

  writeFileSync(proof.tracePath!, `${JSON.stringify({ export: "passed", correlation: "complete" })}\n`);
  const fakeTrace = validator(testInfo, externalEvidence(proof), proof);
  expect(fakeTrace.status, "self-asserted trace JSON unexpectedly passed").not.toBe(0);

  const brokenChain = exportedTrace();
  brokenChain.reviews[0].reviewer = brokenChain.reviews[0].producer;
  writeFileSync(proof.tracePath!, `${JSON.stringify(brokenChain, null, 2)}\n`);
  expect(validator(testInfo, externalEvidence(proof), proof).status,
    "self-review trace chain unexpectedly passed").not.toBe(0);

  const mismatchedArtifact = exportedTrace("b".repeat(64));
  writeFileSync(proof.tracePath!, `${JSON.stringify(mismatchedArtifact, null, 2)}\n`);
  expect(validator(testInfo, externalEvidence(proof), proof).status,
    "trace checksum unrelated to the release artifact unexpectedly passed").not.toBe(0);

  const privateTrace = exportedTrace();
  privateTrace.actors[1].role = `${testInfo.outputDir}\\private-identity`;
  writeFileSync(proof.tracePath!, `${JSON.stringify(privateTrace, null, 2)}\n`);
  const privateResult = validator(testInfo, externalEvidence(proof), proof);
  expect(privateResult.status, "trace containing a raw path unexpectedly passed").not.toBe(0);
  expect(`${privateResult.stdout}${privateResult.stderr}`).not.toContain(testInfo.outputDir);

  const backdatedTrace = JSON.parse(JSON.stringify(exportedTrace()).replaceAll("2026-07-21", "2020-07-21"));
  writeFileSync(proof.tracePath!, `${JSON.stringify(backdatedTrace, null, 2)}\n`);
  expect(validator(testInfo, externalEvidence(proof), proof).status,
    "trace outside the UAT clock-skew window unexpectedly passed").not.toBe(0);

  const orphanReviewReceipt = exportedTrace();
  orphanReviewReceipt.reviews[0].receipt = "receipt-001";
  writeFileSync(proof.tracePath!, `${JSON.stringify(orphanReviewReceipt, null, 2)}\n`);
  expect(validator(testInfo, externalEvidence(proof), proof).status,
    "review linked to another command receipt unexpectedly passed").not.toBe(0);

  const orphanPublicationReceipt = exportedTrace();
  orphanPublicationReceipt.publications[0].receipt = "receipt-001";
  writeFileSync(proof.tracePath!, `${JSON.stringify(orphanPublicationReceipt, null, 2)}\n`);
  expect(validator(testInfo, externalEvidence(proof), proof).status,
    "publication linked to another command receipt unexpectedly passed").not.toBe(0);

  for (const unsafeTrace of [
    Object.assign(exportedTrace(), { actors: exportedTrace().actors.map((actor, index) =>
      index === 1 ? { ...actor, role: "alice" } : actor) }),
    Object.assign(exportedTrace(), { receipts: exportedTrace().receipts.map((receipt, index) =>
      index === 0 ? { ...receipt, capability: "alice" } : receipt) }),
  ]) {
    writeFileSync(proof.tracePath!, `${JSON.stringify(unsafeTrace, null, 2)}\n`);
    const result = validator(testInfo, externalEvidence(proof), proof);
    expect(result.status, "non-enumerated trace role or capability unexpectedly passed").not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).not.toContain("alice");
  }

  writeFileSync(proof.tracePath!, validTrace);
  writeFileSync(proof.footagePaths![0].path, "plain text renamed to webm\n", "utf8");
  expect(validator(testInfo, externalEvidence(proof), proof).status,
    "plain text with a WebM extension unexpectedly passed").not.toBe(0);

  writeFileSync(proof.footagePaths![0].path, validFootage);
  const disguisedPath = testInfo.outputPath("recording-proof.txt");
  writeFileSync(disguisedPath, validFootage);
  const disguisedProof = {
    ...proof,
    footagePaths: [{ fileAlias: "recording-01", path: disguisedPath }],
  };
  expect(validator(testInfo, externalEvidence(disguisedProof), disguisedProof).status,
    "WebM bytes with an unsupported extension unexpectedly passed").not.toBe(0);

  writeFileSync(proof.footagePaths![0].path, fakeWebmFixture());
  expect(validator(testInfo, externalEvidence(proof), proof).status,
    "144-byte WebM marker fixture without duration unexpectedly passed").not.toBe(0);

  writeFileSync(proof.footagePaths![0].path, webmFixture(0.5));
  expect(validator(testInfo, externalEvidence(proof), proof).status,
    "sub-second WebM evidence unexpectedly passed").not.toBe(0);

  writeFileSync(proof.footagePaths![0].path, validFootage);
  const outOfDurationEvidence = externalEvidence(proof);
  outOfDurationEvidence.footage.references[0].timestamps[0].endSeconds = 900;
  expect(validator(testInfo, outOfDurationEvidence, proof).status,
    "timestamp beyond the parsed WebM duration unexpectedly passed").not.toBe(0);

  const mp4Path = testInfo.outputPath("recording-proof.mp4");
  writeFileSync(mp4Path, mp4Fixture());
  const mp4Proof = {
    ...proof,
    footagePaths: [{ fileAlias: "recording-01", path: mp4Path }],
  };
  const acceptedMp4 = validator(testInfo, externalEvidence(mp4Proof), mp4Proof);
  expect(acceptedMp4.status, acceptedMp4.stderr || acceptedMp4.stdout).toBe(0);
  expect(acceptedMp4.stdout).not.toContain(mp4Path);

  writeFileSync(mp4Path, fakeMp4Fixture());
  expect(validator(testInfo, externalEvidence(mp4Proof), mp4Proof).status,
    "MP4 marker fixture without movie duration unexpectedly passed").not.toBe(0);

  writeFileSync(mp4Path, mp4Fixture(30));
  const outOfMp4DurationEvidence = externalEvidence(mp4Proof);
  expect(validator(testInfo, outOfMp4DurationEvidence, mp4Proof).status,
    "timestamp beyond the parsed MP4 duration unexpectedly passed").not.toBe(0);
});

test("phase5 evidence privacy contract distinguishes rehearsal from external proof", async ({}, testInfo) => {
  const proof = externalProof(testInfo);
  const rehearsalProof = {
    candidate: proof.candidate,
    manifestPath: proof.manifestPath,
    digestPath: proof.digestPath,
    candidateManifestPath: proof.candidateManifestPath,
    candidateDigestPath: proof.candidateDigestPath,
  };
  const external = externalEvidence(proof);
  const candidateStage = structuredClone(external);
  candidateStage.candidate.frozenManifestSha256 = null;
  const rehearsal = rehearsalEvidence({ candidate: proof.candidate, sha256: "c".repeat(64), elapsedMs: 60_000 });
  expect(external.separation.cleanBrowserAndMachine).toBe(true);
  expect(external.separation.githubIdentityNeverSeenBefore).toBe(true);
  expect(external.separation.machineSeparationAttestation).toBe("human-attested");
  expect(external.separation.freshIdentityAttestation).toBe("human-attested");
  expect(rehearsal.separation.cleanBrowserAndMachine).toBe(false);
  expect(rehearsal.separation.githubIdentityNeverSeenBefore).toBe(false);
  expect(rehearsal.separation.machineSeparationAttestation).toBe("not-claimable");
  expect(rehearsal.separation.freshIdentityAttestation).toBe("not-claimable");
  expect(rehearsal.trace).toMatchObject({ proofStatus: "pending", claimable: false, fileAlias: null, sha256: null, byteSize: null });
  expect(rehearsal.footage).toEqual({ proofStatus: "pending", claimable: false, references: [] });
  expect(rehearsal.limitations).toEqual({
    rehearsalOnly: true,
    physicalMachineProofPending: true,
    githubOAuthProofPending: true,
  });
  if (!existsSync(validatorPath)) return;
  const acceptedCandidate = validator(testInfo, candidateStage, proof, "validate-candidate");
  expect(acceptedCandidate.status, acceptedCandidate.stderr || acceptedCandidate.stdout).toBe(0);
  expect(JSON.parse(acceptedCandidate.stdout)).toMatchObject({
    validationStage: "candidate",
    candidate: {
      manifestSha256: proof.candidate.manifestSha256,
      frozenManifestSha256: null,
    },
  });
  expect(validator(testInfo, external, proof, "validate-candidate").status,
    "candidate validation accepted a post-freeze digest").not.toBe(0);
  const acceptedExternal = validator(testInfo, external, proof);
  expect(acceptedExternal.status, acceptedExternal.stderr || acceptedExternal.stdout).toBe(0);
  const accepted = JSON.parse(acceptedExternal.stdout);
  expect(accepted).toMatchObject({
    validationStage: "frozen",
    candidate: {
      manifestSha256: proof.candidate.manifestSha256,
      frozenManifestSha256: proof.candidate.frozenManifestSha256,
    },
    trustBoundary: {
      machineAndFreshAccountFacts: "human-attested-not-automated",
      traceAndFootageProof: "file-verified",
    },
  });
  expect(acceptedExternal.stdout).not.toContain(proof.manifestPath);
  expect(acceptedExternal.stdout).not.toContain(proof.tracePath!);
  expect(acceptedExternal.stdout).not.toContain(proof.footagePaths![0].path);
  const acceptedMarkdown = validator(testInfo, external, proof, "validate", "markdown");
  expect(acceptedMarkdown.status, acceptedMarkdown.stderr || acceptedMarkdown.stdout).toBe(0);
  const acceptedRehearsal = validator(testInfo, rehearsal, rehearsalProof, "validate-rehearsal");
  expect(acceptedRehearsal.status, acceptedRehearsal.stderr || acceptedRehearsal.stdout).toBe(0);
  expect(JSON.parse(acceptedRehearsal.stdout)).toMatchObject({
    externalProofPending: true,
    trustBoundary: {
      machineAndFreshAccountFacts: "pending-not-claimable",
      traceAndFootageProof: "pending-not-claimable",
    },
  });
  const overclaim = validator(testInfo, rehearsal, rehearsalProof);
  expect(overclaim.status).not.toBe(0);

  const nullFrozenDigest = structuredClone(external);
  nullFrozenDigest.candidate.frozenManifestSha256 = null;
  expect(validator(testInfo, nullFrozenDigest, proof).status,
    "final validation accepted a missing frozen digest").not.toBe(0);
  const earlyFreezeProof = externalProof(testInfo, "2026-07-21T10:14:59.999Z");
  const earlyFreezeEvidence = externalEvidence(earlyFreezeProof);
  expect(validator(testInfo, earlyFreezeEvidence, earlyFreezeProof).status,
    "final validation accepted frozenAt before reboot completion").not.toBe(0);

  const noFiles = validator(testInfo, external, rehearsalProof);
  expect(noFiles.status, "external evidence without concrete trace/footage unexpectedly passed").not.toBe(0);

  const traceDigestMismatch = structuredClone(external);
  traceDigestMismatch.trace.sha256 = "0".repeat(64);
  expect(validator(testInfo, traceDigestMismatch, proof).status, "trace digest mismatch unexpectedly passed").not.toBe(0);
  const traceSizeMismatch = structuredClone(external);
  traceSizeMismatch.trace.byteSize! += 1;
  expect(validator(testInfo, traceSizeMismatch, proof).status, "trace size mismatch unexpectedly passed").not.toBe(0);
  const footageDigestMismatch = structuredClone(external);
  footageDigestMismatch.footage.references[0].sha256 = "0".repeat(64);
  expect(validator(testInfo, footageDigestMismatch, proof).status, "footage digest mismatch unexpectedly passed").not.toBe(0);
  const footageSizeMismatch = structuredClone(external);
  footageSizeMismatch.footage.references[0].byteSize += 1;
  expect(validator(testInfo, footageSizeMismatch, proof).status, "footage size mismatch unexpectedly passed").not.toBe(0);

  const syntheticRehearsal = rehearsalEvidence({ candidate: proof.candidate, sha256: "c".repeat(64), elapsedMs: 60_000 });
  syntheticRehearsal.trace = structuredClone(external.trace);
  syntheticRehearsal.footage = structuredClone(external.footage);
  const synthetic = validator(testInfo, syntheticRehearsal, proof, "validate-rehearsal");
  expect(synthetic.status, "rehearsal synthesized trace/footage unexpectedly passed").not.toBe(0);

  const badDigestPath = testInfo.outputPath("candidate-release.bad.sha256");
  writeFileSync(badDigestPath, `${"0".repeat(64)}\n`, "utf8");
  const badDigest = validator(testInfo, external, { ...proof, digestPath: badDigestPath });
  expect(badDigest.status, "mismatched detached manifest digest unexpectedly passed").not.toBe(0);
});
