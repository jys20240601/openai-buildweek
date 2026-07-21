import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";

type RoomFixture = {
  clients: APIRequestContext[];
  host: APIRequestContext;
  member: APIRequestContext;
  publicApi: APIRequestContext;
  slug: string;
  code: string;
  hostId: string;
  memberId: string;
  hostToken: string;
  memberToken: string;
};

const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3107";
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function client() {
  return playwrightRequest.newContext({ baseURL });
}

async function login(api: APIRequestContext, loginName: string, displayName: string) {
  const response = await api.post("/api/auth/test-login", { data: { login: loginName, displayName } });
  expect(response).toBeOK();
}

async function fixture(label: string): Promise<RoomFixture> {
  const suffix = `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const host = await client(), member = await client(), publicApi = await client();
  await login(host, `host-${suffix}`.slice(0, 39), "Public Result Host");
  const post = await host.post("/api/posts", { data: {
    title: `Public dossier ${suffix}`,
    goal: "Explain one exact published outcome.",
    currentResult: "Private collaboration exists.",
    stuckPoint: "Public proof must not leak protected state.",
    neededHelp: "Verify exact publication and provenance.",
    doneWhen: "Both Results surfaces show the same safe dossier.",
    license: "MIT",
  } });
  expect(post.status()).toBe(201);
  const slug = String((await post.json()).post.slug);
  const hostJoin = await host.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
  expect(hostJoin).toBeOK();
  const hostSession = await hostJoin.json();
  await login(member, `member-${suffix}`.slice(0, 39), "Producer <img src=x onerror=alert(1)>");
  const memberJoin = await member.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
  expect(memberJoin).toBeOK();
  const memberSession = await memberJoin.json();
  const code = String(hostSession.room.code), hostToken = String(hostSession.token), memberToken = String(memberSession.token);
  expect(await host.post(`/api/rooms/${code}/requests/${memberSession.member.id}/review`, {
    headers: auth(hostToken), data: { decision: "approved", commandId: `approve-${suffix}` },
  })).toBeOK();
  return {
    clients: [host, member, publicApi], host, member, publicApi, slug, code,
    hostId: String(hostSession.member.id), memberId: String(memberSession.member.id), hostToken, memberToken,
  };
}

async function joinApproved(room: RoomFixture, label: string, displayName: string) {
  const api = await client(), suffix = `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  room.clients.push(api);
  await login(api, suffix.slice(0, 39), displayName);
  const joined = await api.post(`/api/posts/${room.slug}/room/join`, { data: { agentLabel: "Codex" } });
  expect(joined).toBeOK();
  const payload = await joined.json(), id = String(payload.member.id), token = String(payload.token);
  expect(await room.host.post(`/api/rooms/${room.code}/requests/${id}/review`, {
    headers: auth(room.hostToken), data: { decision: "approved", commandId: `approve-${suffix}` },
  })).toBeOK();
  return { api, id, token };
}

async function createTask(room: RoomFixture, title = "Public proof task") {
  const response = await room.host.post(`/api/rooms/${room.code}/tasks`, { headers: auth(room.hostToken), data: {
    ownerMemberId: room.memberId, title, acceptanceCriteria: "The exact published revision is independently reviewed.",
    commandId: `task-${randomUUID()}`,
  } });
  expect(response.status()).toBe(201);
  return String((await response.json()).task.id);
}

async function submit(room: RoomFixture, taskId: string | undefined, fileName: string, content: string, previousArtifactId?: string) {
  const response = await room.member.post(`/api/rooms/${room.code}/artifacts`, { headers: auth(room.memberToken), data: {
    taskId, previousArtifactId, fileName, mediaType: "text/markdown", encoding: "utf8", content,
    idempotencyKey: `artifact-${randomUUID()}`,
  } });
  expect(response.status()).toBe(201);
  return (await response.json()).artifact as { id: string; sha256: string; revisionNumber: number; version: number };
}

async function reviewAs(room: RoomFixture, api: APIRequestContext, token: string, artifact: { id: string; version: number }, evidenceNote: string, decision: "approved" | "revision_requested" | "dissent" = "approved", evidenceRefs: Array<{ type: "artifact" | "message" | "task"; id: string }> = []) {
  const response = await api.post(`/api/rooms/${room.code}/artifacts/${artifact.id}/review`, { headers: auth(token), data: {
    decision, evidenceNote, evidenceRefs, expectedVersion: artifact.version, commandId: `review-${randomUUID()}`,
  } });
  expect(response).toBeOK();
}

async function review(room: RoomFixture, artifact: { id: string; version: number }, evidenceNote: string) {
  await reviewAs(room, room.host, room.hostToken, artifact, evidenceNote);
}

async function decide(room: RoomFixture, artifact: { id: string; version: number }, decision: "publish" | "reject" | "request_revision", expectedDecisionVersion: number, note: string, limitations?: string) {
  const response = await room.host.post(`/api/rooms/${room.code}/artifacts/${artifact.id}/publication`, { headers: auth(room.hostToken), data: {
    decision, note, limitations, expectedArtifactVersion: artifact.version, expectedDecisionVersion, commandId: `publication-${randomUUID()}`,
  } });
  expect(response).toBeOK();
}

test("public API selects one latest effective published revision per lineage and authorizes exact bytes", async () => {
  const room = await fixture("lineage");
  try {
    const taskId = await createTask(room);
    const first = await submit(room, taskId, "first-proof.md", "published predecessor bytes");
    const dissenter = await joinApproved(room, "dissent", "Dissent Reviewer"), lateReviewer = await joinApproved(room, "late", "Late Reviewer");
    await reviewAs(room, room.host, room.hostToken, first, "Independent reproduction passed.", "approved", [{ type: "task", id: taskId }]);
    await reviewAs(room, dissenter.api, dissenter.token, first, "Documented dissent remains visible.", "dissent");
    await decide(room, first, "publish", 0, "Human selected the reproduced revision.", "Small-room validation only.");
    const second = await submit(room, taskId, "second-private.md", "unpublished successor bytes", first.id);

    const firstList = await room.publicApi.get(`/api/posts/${room.slug}/artifacts`);
    expect(firstList).toBeOK();
    const firstPayload = await firstList.json();
    expect(firstPayload.scope).toBe("public");
    expect(firstPayload.artifacts).toHaveLength(1);
    expect(firstPayload.artifacts[0]).toMatchObject({ id: first.id, outcome: "published", revisionNumber: 1, sha256: first.sha256 });
    expect(firstPayload.artifacts[0].independentReviews).toEqual(expect.arrayContaining([expect.objectContaining({ decision: "dissent", evidence: "Documented dissent remains visible." })]));
    const serialized = JSON.stringify(firstPayload);
    for (const forbidden of ["evidenceRefs", "reviewerMemberId", "hostMemberId", "roomId", "lineageId", "previousArtifactId", "producingRunId", "commandId", "eventSequence", "credentialId", taskId, room.hostId, room.memberId, dissenter.id, room.hostToken, room.memberToken]) expect(serialized).not.toContain(forbidden);
    const widened = await room.publicApi.get(`/api/posts/${room.slug}/artifacts`, { headers: auth(room.hostToken) });
    expect(await widened.json()).toEqual(firstPayload);
    const firstFile = await room.publicApi.get(`/api/posts/${room.slug}/artifacts/${first.id}`);
    expect(firstFile).toBeOK(); expect(await firstFile.text()).toBe("published predecessor bytes");
    expect((await room.publicApi.get(`/api/posts/${room.slug}/artifacts/${second.id}`, { headers: auth(room.memberToken) })).status()).toBe(404);

    await reviewAs(room, lateReviewer.api, lateReviewer.token, first, "LATE-REVIEW-MUST-NOT-APPEAR");
    const afterLateReview = await room.publicApi.get(`/api/posts/${room.slug}/artifacts`).then((response) => response.json());
    expect(JSON.stringify(afterLateReview)).not.toContain("LATE-REVIEW-MUST-NOT-APPEAR");

    await review(room, second, "Independent successor review passed.");
    await decide(room, second, "publish", 0, "Human promoted revision two.", "Requires Node.js 22.");
    const promoted = await room.publicApi.get(`/api/posts/${room.slug}/artifacts`).then((response) => response.json());
    expect(promoted.artifacts).toHaveLength(1);
    expect(promoted.artifacts[0]).toMatchObject({ id: second.id, revisionNumber: 2 });
    expect(promoted.artifacts[0].priorDecisions).toEqual(expect.arrayContaining([expect.objectContaining({ revisionNumber: 1, decision: "publish" })]));
    expect(await room.publicApi.get(`/api/posts/${room.slug}/artifacts/${first.id}`)).toBeOK();

    await decide(room, second, "request_revision", 1, "Revision two is no longer public.");
    const rolledBack = await room.publicApi.get(`/api/posts/${room.slug}/artifacts`).then((response) => response.json());
    expect(rolledBack.artifacts).toHaveLength(1);
    expect(rolledBack.artifacts[0].id).toBe(first.id);
    expect((await room.publicApi.get(`/api/posts/${room.slug}/artifacts/${second.id}`)).status()).toBe(404);
  } finally {
    await Promise.all(room.clients.map((api) => api.dispose()));
  }
});

test("post Results tab and dedicated result route render the same inert judge-readable dossier", async ({ browser }) => {
  const room = await fixture("surfaces");
  const publicContext = await browser.newContext({ baseURL });
  try {
    const taskId = await createTask(room, "Judge-visible provenance task");
    const artifact = await submit(room, taskId, "proof-<img src=x onerror=alert(1)>.md", "safe public bytes");
    await review(room, artifact, "Evidence <img src=x onerror=alert(2)> reproduced independently.");
    await decide(room, artifact, "publish", 0, "Human publication note <b>stays text</b>.", `Known limitation: ${"long-unbroken-content".repeat(36)}`);
    const page = await publicContext.newPage();
    await page.goto(`/posts/${room.slug}`);
    await page.locator('[data-tab="artifacts"]').click();
    const tabDossier = page.getByTestId("public-artifact-dossier");
    await expect(tabDossier).toContainText(artifact.sha256);
    await expect(tabDossier).toContainText("Judge-visible provenance task");
    await expect(tabDossier).toContainText("Evidence <img src=x onerror=alert(2)> reproduced independently.");
    await expect(tabDossier.locator("script,img")).toHaveCount(0);
    const tabText = await tabDossier.innerText();
    await page.goto(`/posts/${room.slug}/result`);
    const routeDossier = page.getByTestId("public-artifact-dossier");
    await expect(routeDossier).toBeVisible();
    expect(await routeDossier.innerText()).toBe(tabText);
    for (const width of [320, 760, 1180]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    }
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.route(`**/api/posts/${room.slug}/artifacts`, (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Retryable public results failure" }) }));
    await page.getByRole("button", { name: "새로고침" }).click();
    await expect(page.locator(".public-results .live-error")).toContainText("Retryable public results failure");
    await expect(routeDossier).toBeVisible();
  } finally {
    await publicContext.close();
    await Promise.all(room.clients.map((api) => api.dispose()));
  }
});

test("bounded many public dossiers stay identifiable at responsive widths and text zoom", async ({ browser }) => {
  const room = await fixture("many"), publicContext = await browser.newContext({ baseURL, viewport: { width: 1180, height: 900 } });
  try {
    for (let index = 1; index <= 8; index += 1) {
      const artifact = await submit(room, undefined, `public-result-${index}-${"wrap".repeat(18)}.md`, `public bytes ${index}`);
      await review(room, artifact, `Independent verification ${index}.`);
      await decide(room, artifact, "publish", 0, `Human decision ${index}.`, `Known limitation ${index}: ${"bounded".repeat(20)}`);
    }
    const page = await publicContext.newPage();
    await page.goto(`/posts/${room.slug}/result`);
    await expect(page.getByTestId("public-artifact-dossier")).toHaveCount(8);
    for (const width of [320, 760, 1180]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    }
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  } finally {
    await publicContext.close();
    await Promise.all(room.clients.map((api) => api.dispose()));
  }
});

test("legacy publication gaps are explicit and never upgraded into independent provenance", async ({ browser }) => {
  const room = await fixture("legacy");
  const publicContext = await browser.newContext({ baseURL });
  try {
    const taskId = await createTask(room, "Legacy migration task"), artifact = await submit(room, taskId, "legacy.md", "legacy bytes");
    const database = new DatabaseSync(String(process.env.OPENCOLLAB_DB_PATH));
    try {
      database.exec("PRAGMA busy_timeout=5000");
      const roomRow = database.prepare("SELECT id FROM rooms WHERE code=?").get(room.code) as { id: string } | undefined;
      if (!roomRow) throw new Error("Missing legacy fixture room");
      database.prepare(`INSERT INTO artifact_publication_decisions(
        id,room_id,artifact_id,host_member_id,artifact_version,decision_version,decision,note,limitations,
        command_id,command_fingerprint,source,event_sequence,created_at) VALUES(?,?,?,?,?,1,'publish',?,NULL,?,?, 'legacy',NULL,?)`)
        .run(randomUUID(), roomRow.id, artifact.id, room.hostId, artifact.version,
          "Migrated publication record.", `legacy-${randomUUID()}`, `legacy-${randomUUID()}`, new Date().toISOString());
      database.prepare("UPDATE artifacts SET command_receipt_id=NULL WHERE id=?").run(artifact.id);
    } finally { database.close(); }
    const payload = await room.publicApi.get(`/api/posts/${room.slug}/artifacts`).then((response) => response.json());
    expect(payload.artifacts[0]).toMatchObject({ legacy: true, run: null, independentReviews: [], limitations: null });

    const page = await publicContext.newPage();
    await page.goto(`/posts/${room.slug}/result`);
    const dossier = page.getByTestId("public-artifact-dossier");
    await expect(dossier).toContainText("이전 기록에서 이전됨");
    await expect(dossier).toContainText("이전 기록이라 실행 정보 없음");
    await expect(dossier).toContainText("이전 기록에서는 독립 검토 여부를 증명할 수 없음");
    await expect(dossier).toContainText("이전 기록이라 결정자·근거·시각을 증명할 수 없음");
    await expect(dossier).toContainText("이전 기록이라 제한사항 기록 여부를 확인할 수 없음");
  } finally {
    await publicContext.close();
    await Promise.all(room.clients.map((api) => api.dispose()));
  }
});

test("empty and narrow public Results states remain honest and usable", async ({ browser }) => {
  const room = await fixture("empty");
  const publicContext = await browser.newContext({ baseURL, viewport: { width: 320, height: 900 } });
  try {
    const page = await publicContext.newPage();
    await page.goto(`/posts/${room.slug}/result`);
    await expect(page.getByTestId("public-results-empty")).toHaveText("아직 공개된 결과물이 없어요.");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.getByTestId("locale-toggle").click();
    await expect(page.getByTestId("public-results-empty")).toHaveText("No result has been published yet.");
  } finally {
    await publicContext.close();
    await Promise.all(room.clients.map((api) => api.dispose()));
  }
});
