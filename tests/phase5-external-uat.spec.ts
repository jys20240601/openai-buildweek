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

function candidateManifest() {
  const manifestPath = path.resolve(process.env.WEDIG_RELEASE_MANIFEST_PATH || "release/wedig-release.json");
  const readinessPath = path.resolve(process.env.WEDIG_READINESS_PATH || ".data/wedig-readiness.json");
  expect([manifestPath, `${manifestPath}.sha256`, readinessPath].every((entry) => !existsSync(entry)),
    "isolated rehearsal release files must start absent").toBe(true);
  const releaseId = "release-rehearsal-isolated";
  const observedAt = new Date().toISOString();
  const source = `${JSON.stringify({
    schemaVersion: 1,
    releaseId,
    frozen: true,
    createdAt: observedAt,
    frozenAt: observedAt,
    sourceCommit: "1111111111111111111111111111111111111111",
    buildId: "build-rehearsal-isolated",
    versions: {
      app: "1.0.0-rehearsal",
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
  }, null, 2)}\n`;
  const readiness = `${JSON.stringify({
    schemaVersion: 1,
    releaseId,
    observedAt,
    checks: Object.fromEntries([
      "application",
      "database",
      "artifactStorage",
      "connectorCompatibility",
      "publicOrigin",
    ].map((key) => [key, { state: "ready" }])),
  }, null, 2)}\n`;
  const manifestDirectory = path.dirname(manifestPath);
  const readinessDirectory = path.dirname(readinessPath);
  const manifestDirectoryExisted = existsSync(manifestDirectory);
  const readinessDirectoryExisted = existsSync(readinessDirectory);
  mkdirSync(manifestDirectory, { recursive: true });
  mkdirSync(readinessDirectory, { recursive: true });
  writeFileSync(manifestPath, source, "utf8");
  writeFileSync(`${manifestPath}.sha256`, `${createHash("sha256").update(source).digest("hex")}\n`, "utf8");
  writeFileSync(readinessPath, readiness, "utf8");
  return {
    releaseId,
    cleanup: () => {
      rmSync(manifestPath, { force: true });
      rmSync(`${manifestPath}.sha256`, { force: true });
      rmSync(readinessPath, { force: true });
      if (!manifestDirectoryExisted) try { rmdirSync(manifestDirectory); } catch {}
      if (!readinessDirectoryExisted && readinessDirectory !== manifestDirectory) try { rmdirSync(readinessDirectory); } catch {}
    },
  };
}

function externalEvidence() {
  const startedAt = "2026-07-21T10:00:00.000Z";
  const endedAt = "2026-07-21T10:12:00.000Z";
  return {
    schemaVersion: 1,
    executionMode: "external" as "external" | "automated-rehearsal",
    candidate: {
      releaseId: "release-candidate-01",
      sourceCommit: "1111111111111111111111111111111111111111",
      buildId: "build-candidate-01",
      schemaVersion: 14,
      versions: {
        app: "1.0.0-candidate",
        connector: "1.0.0",
        node: "22.23.1",
        codex: "0.144.6",
        modelPolicy: "codex-room-policy-v1",
        rubric: "buildweek-evidence-v1",
      },
    },
    timing: {
      startedAt,
      endedAt,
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
      releaseId: "release-candidate-01",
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
      exportPassed: true,
      correlationComplete: true,
    },
    footage: {
      references: [{
        fileAlias: "recording-01",
        timestamps: [{ label: "journey", startSeconds: 0, endSeconds: 720 }],
      }],
    },
    limitations: {
      rehearsalOnly: false,
      physicalMachineProofPending: false,
      githubOAuthProofPending: false,
    },
  };
}

function rehearsalEvidence(input: {
  releaseId: string;
  sha256: string;
  elapsedMs: number;
}) {
  const evidence = structuredClone(externalEvidence());
  evidence.executionMode = "automated-rehearsal";
  evidence.candidate.releaseId = input.releaseId;
  evidence.result.releaseId = input.releaseId;
  evidence.result.artifactSha256 = input.sha256;
  evidence.result.publicDownloadSha256 = input.sha256;
  evidence.timing.endedAt = new Date(Date.parse(evidence.timing.startedAt) + input.elapsedMs).toISOString();
  evidence.timing.elapsedMs = input.elapsedMs;
  evidence.separation.independentMachines = false;
  evidence.separation.cleanBrowserAndMachine = false;
  evidence.separation.githubIdentityNeverSeenBefore = false;
  evidence.limitations.rehearsalOnly = true;
  evidence.limitations.physicalMachineProofPending = true;
  evidence.limitations.githubOAuthProofPending = true;
  evidence.footage.references = [{
    fileAlias: "recording-automation-01",
    timestamps: [{ label: "automated-journey", startSeconds: 0, endSeconds: Math.max(1, Math.ceil(input.elapsedMs / 1_000)) }],
  }];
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
  mode: "validate" | "validate-rehearsal" = "validate",
  format: "json" | "markdown" = "json",
) {
  const input = testInfo.outputPath(`${mode}-${randomUUID()}.${format === "json" ? "json" : "md"}`);
  const content = format === "json"
    ? `${JSON.stringify(evidence)}\n`
    : readFileSync(templatePath, "utf8").replace(/```json\s+[\s\S]*?\s+```/, `\`\`\`json\n${JSON.stringify(evidence, null, 2)}\n\`\`\``);
  writeFileSync(input, content, "utf8");
  return spawnSync(process.execPath, [validatorPath, mode, "--input", input], {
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
    }, { message: "running server recognizes the isolated candidate release" }).toBe(candidate.releaseId);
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
      releaseId: candidate.releaseId,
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
    const evidence = rehearsalEvidence({
      releaseId: candidate.releaseId,
      sha256: artifact.sha256,
      elapsedMs: Math.max(1_000, Date.now() - started),
    });
    const result = validator(testInfo, evidence, "validate-rehearsal");
    expect(result.status, result.stderr || result.stdout).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      valid: true,
      executionMode: "automated-rehearsal",
      externalProofPending: true,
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
    "checksum mismatch",
    "missing failure denominator",
    "missing intervention count",
    "missing footage reference",
    "secret canary",
    "device canary",
    "extra key",
  ]);
  if (!existsSync(validatorPath)) return;
  for (const item of negativeCases) {
    const evidence = structuredClone(externalEvidence());
    item.mutate(evidence);
    const result = validator(testInfo, evidence);
    expect(result.status, `${item.name} unexpectedly passed`).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).not.toContain("oc_");
    expect(`${result.stdout}${result.stderr}`).not.toContain("private terminal body");
  }
});

test("phase5 evidence privacy contract distinguishes rehearsal from external proof", async ({}, testInfo) => {
  const external = externalEvidence();
  const rehearsal = rehearsalEvidence({ releaseId: "release-rehearsal-01", sha256: "c".repeat(64), elapsedMs: 60_000 });
  expect(external.separation.cleanBrowserAndMachine).toBe(true);
  expect(external.separation.githubIdentityNeverSeenBefore).toBe(true);
  expect(rehearsal.separation.cleanBrowserAndMachine).toBe(false);
  expect(rehearsal.separation.githubIdentityNeverSeenBefore).toBe(false);
  expect(rehearsal.limitations).toEqual({
    rehearsalOnly: true,
    physicalMachineProofPending: true,
    githubOAuthProofPending: true,
  });
  if (!existsSync(validatorPath)) return;
  const acceptedExternal = validator(testInfo, external);
  expect(acceptedExternal.status, acceptedExternal.stderr || acceptedExternal.stdout).toBe(0);
  const acceptedMarkdown = validator(testInfo, external, "validate", "markdown");
  expect(acceptedMarkdown.status, acceptedMarkdown.stderr || acceptedMarkdown.stdout).toBe(0);
  const acceptedRehearsal = validator(testInfo, rehearsal, "validate-rehearsal");
  expect(acceptedRehearsal.status, acceptedRehearsal.stderr || acceptedRehearsal.stdout).toBe(0);
  const overclaim = validator(testInfo, rehearsal);
  expect(overclaim.status).not.toBe(0);
});
