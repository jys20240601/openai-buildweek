import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

type RoomSession = {
  code: string;
  token: string;
  userId: string;
  name: string;
  agentLabel: string;
};

type UiFixture = {
  baseURL: string;
  hostContext: BrowserContext;
  memberContext: BrowserContext;
  host: Page;
  member: Page;
  slug: string;
  code: string;
  hostName: string;
  memberName: string;
  hostSession: RoomSession;
  memberSession: RoomSession;
};

const authorization = (token: string) => ({ Authorization: `Bearer ${token}` });

async function login(client: APIRequestContext, loginName: string, displayName: string) {
  const response = await client.post("/api/auth/test-login", { data: { login: loginName, displayName } });
  expect(response).toBeOK();
}

async function storedSession(page: Page, slug: string): Promise<RoomSession> {
  await page.waitForFunction(
    (value) => {
      const stored = JSON.parse(localStorage.getItem(`opencollab:live-room:${value}`) || "{}") as Partial<RoomSession>;
      return /^[A-Z0-9]{6}$/.test(stored.code || "") && Boolean(stored.token);
    },
    slug,
  );
  return page.evaluate((value) => JSON.parse(localStorage.getItem(`opencollab:live-room:${value}`) || "{}") as RoomSession, slug);
}

async function acceptWorkspaceConsent(page: Page) {
  const dialog = page.locator(".workspace-consent-dialog");
  const opened = await dialog.waitFor({ state: "visible", timeout: 10_000 }).then(() => true, () => false);
  if (!opened) await page.locator("button.consent-review").click();
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await dialog.locator(".workspace-label input").fill("Phase 1 regression workspace");
    await dialog.locator(".consent-check input").check();
    const submit = dialog.locator("button.consent-primary");
    await expect(submit).toBeEnabled();
    await submit.click();
    const closed = await dialog.waitFor({ state: "detached", timeout: 10_000 }).then(() => true, () => false);
    if (closed) return;
    const retry = dialog.locator(".consent-error button");
    if (await retry.isVisible()) await retry.click();
  }
  await expect(dialog).toHaveCount(0);
}

async function createPost(client: APIRequestContext, suffix: string) {
  const response = await client.post("/api/posts", {
    data: {
      title: `라이브 거버넌스 ${suffix}`,
      goal: "권한과 작업 상태를 서버 기준으로 관리한다.",
      currentResult: "작업실이 준비되었다.",
      stuckPoint: "브라우저 권한 상태를 검증해야 한다.",
      neededHelp: "독립 참여자와 AI가 필요하다.",
      doneWhen: "안전한 작업실 흐름이 보인다.",
      license: "MIT",
    },
  });
  expect(response).toBeOK();
  return String((await response.json()).post.slug);
}

async function uiFixture(browser: Browser, baseURL: string, label: string): Promise<UiFixture> {
  const suffix = `${label}-${Date.now().toString(36)}`;
  const hostName = `방장-${suffix}`;
  const memberName = `굴착-${suffix}`;
  const hostContext = await browser.newContext({ baseURL });
  const memberContext = await browser.newContext({ baseURL });
  await login(hostContext.request, `host-${suffix}`.slice(0, 39), hostName);
  await login(memberContext.request, `member-${suffix}`.slice(0, 39), memberName);
  const slug = await createPost(hostContext.request, suffix);
  const host = await hostContext.newPage();
  const member = await memberContext.newPage();
  const path = `/posts/${slug}#live-room`;

  await host.goto(path);
  await host.getByRole("button", { name: "협업 참여" }).click();
  await expect(host.getByTestId("live-room")).toContainText(hostName, { timeout: 10_000 });
  const hostSession = await storedSession(host, slug);
  await acceptWorkspaceConsent(host);

  await member.goto(path);
  await member.getByRole("button", { name: "협업 참여" }).click();
  await expect(member.getByTestId("live-room")).toHaveAttribute("data-membership", "pending");
  const pendingSession = await storedSession(member, slug);

  return {
    baseURL,
    hostContext,
    memberContext,
    host,
    member,
    slug,
    code: hostSession.code,
    hostName,
    memberName,
    hostSession,
    memberSession: pendingSession,
  };
}

async function closeFixture(fixture: Pick<UiFixture, "hostContext" | "memberContext">) {
  await Promise.all([fixture.hostContext.close(), fixture.memberContext.close()]);
}

async function mcpCall(client: APIRequestContext, token: string, name: string, args: Record<string, unknown>) {
  return client.post("/api/mcp", {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
    },
    data: { jsonrpc: "2.0", id: Date.now(), method: "tools/call", params: { name, arguments: args } },
  });
}

async function mcpTools(client: APIRequestContext, token: string) {
  return client.post("/api/mcp", {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
    },
    data: { jsonrpc: "2.0", id: Date.now(), method: "tools/list", params: {} },
  });
}

test("membership, protected state, legal task actions, stale recovery, and focused chat stay server-owned", async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  const fixture = await uiFixture(browser, String(testInfo.project.use.baseURL), "governance");
  const { host, member, hostSession, memberSession, code, memberName } = fixture;
  const protectedCanary = `보호된 작업 ${Date.now()}`;

  try {
    const protectedMessage = await host.context().request.post(`/api/rooms/${code}/messages`, {
      headers: authorization(hostSession.token),
      data: { body: protectedCanary, commandId: "protected-canary" },
    });
    expect(protectedMessage).toBeOK();

    await expect(member.getByRole("heading", { name: "호스트 승인 대기 중" })).toBeVisible();
    await expect(member.getByRole("button", { name: "요청 취소" })).toBeVisible();
    await expect(member.getByTestId("live-room")).not.toContainText(protectedCanary);
    await expect(member.getByTestId("live-room").getByRole("button")).toHaveCount(1);

    const request = host.getByTestId("join-requests").filter({ hasText: memberName });
    await expect(request).toBeVisible({ timeout: 10_000 });
    await request.getByRole("button", { name: "승인" }).click();
    await expect(member.getByTestId("live-room")).toContainText(protectedCanary, { timeout: 10_000 });
    await acceptWorkspaceConsent(member);
    const approvedSession = await storedSession(member, fixture.slug);

    await host.getByLabel("작업 담당자").selectOption({ label: memberName });
    await host.getByLabel("작업 제목").fill("근거 지도 만들기");
    await host.getByLabel("완료 기준").fill("세 가지 검증 근거와 남은 위험을 적는다.");
    await host.getByRole("button", { name: "작업 만들기" }).click();

    const taskCard = member.getByTestId("task-card").filter({ hasText: "근거 지도 만들기" });
    await expect(taskCard).toBeVisible({ timeout: 10_000 });
    await expect(taskCard).toContainText(memberName);
    await expect(taskCard).toContainText("세 가지 검증 근거와 남은 위험을 적는다.");
    await expect(taskCard).toContainText("의존 작업 없음");
    await expect(taskCard).toContainText("queued");
    await expect(taskCard).toContainText("버전 1");
    await expect(taskCard.getByRole("button", { name: "작업 시작" })).toBeVisible();
    await expect(taskCard.getByRole("button", { name: "작업 승인" })).toHaveCount(0);

    const draft = "WASD tunnel 한글 입력";
    const chat = member.getByLabel("공용 채팅");
    await chat.focus();
    const game = member.getByTestId("pixel-office-game");
    const beforeTyping = await game.getAttribute("data-player-x");
    await chat.pressSequentially(draft, { delay: 18 });
    await member.keyboard.down("d");
    await member.waitForTimeout(260);
    await member.keyboard.up("d");
    expect(await chat.inputValue()).toBe(`${draft}d`);
    expect(await game.getAttribute("data-player-x")).toBe(beforeTyping);

    let staleReturned = false;
    await member.route(`**/api/rooms/${code}/tasks/*`, async (route) => {
      if (route.request().method() === "PATCH" && !staleReturned) {
        staleReturned = true;
        await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "Task version is stale", errorCode: "STALE_VERSION" }) });
        return;
      }
      await route.continue();
    });
    await taskCard.getByRole("button", { name: "작업 시작" }).click();
    await expect(member.getByRole("status").filter({ hasText: "다른 참여자가 먼저 변경했습니다. 최신 상태를 불러왔어요." })).toBeVisible();
    expect(await chat.inputValue()).toBe(`${draft}d`);
    await member.unroute(`**/api/rooms/${code}/tasks/*`);
    await taskCard.getByRole("button", { name: "작업 시작" }).click();
    await expect(taskCard).toContainText("in_progress", { timeout: 10_000 });
    await expect(taskCard).toContainText("버전 2");

    await game.focus();
    const beforeMove = Number(await game.getAttribute("data-player-x"));
    await member.keyboard.down("d");
    await member.waitForTimeout(320);
    await member.keyboard.up("d");
    await expect.poll(async () => Number(await game.getAttribute("data-player-x"))).toBeGreaterThan(beforeMove);

    await host.getByTestId("member-row").filter({ hasText: memberName }).getByRole("button", { name: "내보내기" }).click();
    await host.getByRole("button", { name: "참여자 내보내기 확인" }).click();
    await expect(member.getByTestId("live-room")).toHaveAttribute("data-membership", "denied", { timeout: 10_000 });
    await expect(member.getByTestId("live-room")).not.toContainText(protectedCanary);
    await expect(member.getByTestId("live-room")).not.toContainText("근거 지도 만들기");
    expect(await member.context().request.get(`/api/rooms/${code}`, { headers: authorization(approvedSession.token) }).then((response) => response.status())).toBe(401);
    expect(memberSession.token).toMatch(/^oc_/);
  } finally {
    await closeFixture(fixture);
  }
});

test("rendered task controls collect real reasons for change request, rejection, and cancellation", async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  const fixture = await uiFixture(browser, String(testInfo.project.use.baseURL), "task-reasons");
  const { host, member, memberName } = fixture;
  try {
    const request = host.getByTestId("join-requests").filter({ hasText: memberName });
    await request.getByRole("button", { name: "승인" }).click();
    await expect(member.getByTestId("live-room")).toHaveAttribute("data-membership", "active", { timeout: 10_000 });
    await acceptWorkspaceConsent(member);

    await host.getByLabel("작업 담당자").selectOption({ label: memberName });
    await host.getByLabel("작업 제목").fill("전환 사유 검증");
    await host.getByLabel("완료 기준").fill("사람이 실제 사유를 기록한다.");
    await host.getByRole("button", { name: "작업 만들기" }).click();
    const memberTask = member.getByTestId("task-card").filter({ hasText: "전환 사유 검증" });
    await expect(memberTask).toBeVisible({ timeout: 10_000 });
    await memberTask.getByRole("button", { name: "작업 시작" }).click();
    await expect(memberTask).toContainText("in_progress", { timeout: 10_000 });

    const memberArtifacts = member.getByTestId("artifact-panel");
    await memberArtifacts.getByLabel("연결 작업").selectOption({ label: "전환 사유 검증" });
    await memberArtifacts.getByLabel("텍스트 작업물").fill("검토 가능한 근거");
    await memberArtifacts.getByRole("button", { name: "작업물 제출" }).click();
    await expect(memberArtifacts.getByTestId("artifact-row")).toHaveCount(1, { timeout: 10_000 });
    await memberTask.getByRole("button", { name: "검토 요청" }).click();

    const hostTask = host.getByTestId("task-card").filter({ hasText: "전환 사유 검증" });
    await expect(hostTask).toContainText("submitted", { timeout: 10_000 });
    await hostTask.getByLabel("전환 사유 검증 전환 사유").fill("검증 근거를 한 항목 더 보강해 줘");
    await hostTask.getByRole("button", { name: "수정 요청" }).click();
    await expect(hostTask).toContainText("in_progress", { timeout: 10_000 });
    await expect(memberTask).toContainText("in_progress", { timeout: 10_000 });
    await memberTask.getByRole("button", { name: "검토 요청" }).click();
    await expect(hostTask).toContainText("submitted", { timeout: 10_000 });
    await hostTask.getByLabel("전환 사유 검증 전환 사유").fill("완료 기준을 충족하지 못함");
    await hostTask.getByRole("button", { name: "작업 반려" }).click();
    await expect(hostTask).toContainText("종료 사유: 완료 기준을 충족하지 못함", { timeout: 10_000 });

    await host.getByLabel("작업 담당자").selectOption({ label: memberName });
    await host.getByLabel("작업 제목").fill("취소 사유 검증");
    await host.getByLabel("완료 기준").fill("취소 사유를 보존한다.");
    await host.getByRole("button", { name: "작업 만들기" }).click();
    const cancelledTask = host.getByTestId("task-card").filter({ hasText: "취소 사유 검증" });
    await expect(cancelledTask).toBeVisible({ timeout: 10_000 });
    await cancelledTask.getByLabel("취소 사유 검증 전환 사유").fill("중복 작업이라 종료함");
    await cancelledTask.getByRole("button", { name: "작업 취소" }).click();
    await expect(cancelledTask).toContainText("종료 사유: 중복 작업이라 종료함", { timeout: 10_000 });
    await expect(member.getByTestId("member-row").filter({ hasText: memberName })).not.toContainText("작업 중", { timeout: 10_000 });
  } finally {
    await closeFixture(fixture);
  }
});

test("artifact retries reuse one operation key until the submitted input changes", async ({ browser }, testInfo) => {
  test.setTimeout(180_000);
  const fixture = await uiFixture(browser, String(testInfo.project.use.baseURL), "artifact-retry");
  const { host, member, code, memberName } = fixture;
  const keys: string[] = [];
  try {
    await host.getByTestId("join-requests").filter({ hasText: memberName }).getByRole("button", { name: "승인" }).click();
    await expect(member.getByTestId("live-room")).toHaveAttribute("data-membership", "active", { timeout: 10_000 });
    const session = await storedSession(member, fixture.slug);
    await acceptWorkspaceConsent(member);
    await member.route(`**/api/rooms/${code}/artifacts`, async (route) => {
      if (route.request().method() !== "POST") { await route.continue(); return; }
      const input = route.request().postDataJSON() as { idempotencyKey: string };
      keys.push(input.idempotencyKey);
      if (keys.length === 1 || keys.length === 3) {
        const committed = await route.fetch();
        expect(committed.status()).toBe(201);
        await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Response lost", errorCode: "REQUEST_FAILED" }) });
        return;
      }
      await route.continue();
    });

    const panel = member.getByTestId("artifact-panel");
    const text = panel.getByLabel("텍스트 작업물");
    const submit = panel.getByRole("button", { name: "작업물 제출" });
    await text.fill("ambiguous artifact");
    await submit.click();
    await expect(panel.getByTestId("artifact-row")).toHaveCount(1, { timeout: 30_000 });
    await submit.click();
    await expect.poll(() => keys.length).toBe(2);
    expect(keys[1]).toBe(keys[0]);
    await expect(submit).toBeEnabled({ timeout: 15_000 });
    await expect(text).toHaveValue("");

    await text.fill("committed before edit");
    await submit.click();
    await expect(panel.getByTestId("artifact-row")).toHaveCount(2, { timeout: 30_000 });
    await text.fill("changed after loss");
    await submit.click();
    await expect.poll(() => keys.length).toBe(4);
    expect(keys[3]).not.toBe(keys[2]);
    await expect(submit).toBeEnabled({ timeout: 15_000 });
    const stored = await member.context().request.get(`/api/rooms/${code}/artifacts`, { headers: authorization(session.token) });
    expect(stored).toBeOK();
    expect((await stored.json()).artifacts).toHaveLength(3);
  } finally {
    await closeFixture(fixture);
  }
});

test("loading, retryable, revoked, credential, and host audit panels fail closed without leaking protected bodies", async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  const fixture = await uiFixture(browser, String(testInfo.project.use.baseURL), "security-ui");
  const { host, member, code, hostSession, memberName } = fixture;
  const messageCanary = `chat-secret-${Date.now()}`;
  const artifactCanary = `artifact-secret-${Date.now()}`;
  let loadingNavigation: Promise<unknown> | undefined;
  let releaseRoom: (() => void) | undefined;

  try {
    const request = host.getByTestId("join-requests").filter({ hasText: memberName });
    await expect(request).toBeVisible({ timeout: 10_000 });
    await request.getByRole("button", { name: "승인" }).click();
    await expect(member.getByTestId("live-room")).toContainText(memberName, { timeout: 10_000 });
    await acceptWorkspaceConsent(member);

    await host.context().request.post(`/api/rooms/${code}/messages`, {
      headers: authorization(hostSession.token),
      data: { body: messageCanary, commandId: "security-message" },
    });
    await host.context().request.post(`/api/rooms/${code}/artifacts`, {
      headers: authorization(hostSession.token),
      data: { fileName: "audit-canary.txt", mediaType: "text/plain", encoding: "utf8", content: artifactCanary, idempotencyKey: `audit-${Date.now()}` },
    });
    await Promise.all([
      host.context().request.post(`/api/rooms/${code}/agent-launch`, { headers: authorization(hostSession.token), data: { commandId: "security-launch-one" } }),
      host.context().request.post(`/api/rooms/${code}/agent-launch`, { headers: authorization(hostSession.token), data: { commandId: "security-launch-two" } }),
    ]);

    const roomGate = new Promise<void>((resolve) => { releaseRoom = resolve; });
    let roomRequested = false;
    await host.route(`**/api/rooms/${code}`, async (route) => {
      roomRequested = true;
      await roomGate;
      await route.continue();
    });
    loadingNavigation = host.reload({ waitUntil: "domcontentloaded" });
    await expect.poll(() => roomRequested, { timeout: 30_000 }).toBe(true);
    await expect(host.getByTestId("live-room")).toHaveAttribute("data-membership", "loading", { timeout: 30_000 });
    await expect(host.getByText("작업실 상태를 확인하는 중…")).toBeVisible({ timeout: 30_000 });
    await expect(host.getByTestId("live-skeleton")).toHaveCount(3, { timeout: 30_000 });
    await expect(host.getByTestId("live-room")).not.toContainText(messageCanary);
    releaseRoom?.();
    await loadingNavigation;
    loadingNavigation = undefined;
    await host.unroute(`**/api/rooms/${code}`);
    await expect(host.getByTestId("live-room")).toContainText(messageCanary, { timeout: 10_000 });

    await host.getByRole("heading", { name: "연결 관리" }).scrollIntoViewIfNeeded();
    const credentialRows = host.getByTestId("credential-row");
    await expect(credentialRows).toHaveCount(4, { timeout: 10_000 });
    const credentialsResponse = await host.context().request.get(`/api/rooms/${code}/credentials`, { headers: authorization(hostSession.token) });
    expect(credentialsResponse).toBeOK();
    const credentials = (await credentialsResponse.json()).credentials as Array<{ id: string; credentialClass: string; current: boolean }>;
    for (const credential of credentials) await expect(host.getByTestId("credential-panel")).not.toContainText(credential.id);

    const launchRows = credentialRows.filter({ hasText: "launch" });
    await expect(launchRows).toHaveCount(2);
    await launchRows.first().getByRole("button", { name: "이 연결 해제" }).click();
    const oneDialog = host.getByRole("dialog", { name: "이 연결 해제" });
    await expect(oneDialog).toContainText("이 연결 해제: 선택한 세션만 즉시 종료합니다. 다른 연결은 유지됩니다.");
    await oneDialog.getByRole("button", { name: "선택한 연결 해제" }).click();
    await expect(launchRows.filter({ hasText: "해제됨" })).toHaveCount(1);
    await expect(credentialRows.filter({ hasText: "활성" })).toHaveCount(3);

    await host.getByRole("button", { name: "모든 연결 해제" }).click();
    const allDialog = host.getByRole("dialog", { name: "모든 연결 해제" });
    await expect(allDialog).toContainText("모든 연결 해제: 이 범위의 모든 세션을 종료합니다. 계속할까요?");
    await allDialog.getByRole("button", { name: "취소" }).click();

    const audit = host.getByTestId("audit-panel");
    await expect(audit).toBeVisible();
    await expect(audit).toContainText("credential.revoked", { timeout: 10_000 });
    await expect(audit).toContainText("request");
    await expect(audit).not.toContainText(messageCanary);
    await expect(audit).not.toContainText(artifactCanary);
    await expect(audit).not.toContainText(hostSession.token);

    const memberAuditRequests: string[] = [];
    member.on("request", (requestEvent) => { if (requestEvent.url().includes(`/api/rooms/${code}/audit`)) memberAuditRequests.push(requestEvent.url()); });
    await member.reload();
    await expect(member.getByTestId("live-room")).toContainText(memberName, { timeout: 10_000 });
    await expect(member.getByTestId("audit-panel")).toHaveCount(0);
    expect(memberAuditRequests).toEqual([]);

    const retryDraft = "연결이 돌아오면 보낼 내용";
    await host.getByLabel("공용 채팅").fill(retryDraft);
    await host.route(`**/api/rooms/${code}`, async (route) => {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
    });
    await expect(host.getByRole("alert").filter({ hasText: "연결이 불안정합니다. 입력 내용은 보관했어요. 다시 시도해 주세요." })).toBeVisible({ timeout: 20_000 });
    expect(await host.getByLabel("공용 채팅").inputValue()).toBe(retryDraft);
    const retryButton = host.getByRole("button", { name: "다시 시도" });
    await expect(retryButton).toBeVisible();
    await host.unroute(`**/api/rooms/${code}`);
    await retryButton.click();
    await expect(host.getByRole("alert").filter({ hasText: "연결이 불안정합니다. 입력 내용은 보관했어요. 다시 시도해 주세요." })).toHaveCount(0, { timeout: 10_000 });
    expect(await host.getByLabel("공용 채팅").inputValue()).toBe(retryDraft);

    const activeSession = await storedSession(host, fixture.slug);
    const activeCredentialsResponse = await host.context().request.get(`/api/rooms/${code}/credentials`, { headers: authorization(activeSession.token) });
    expect(activeCredentialsResponse).toBeOK();
    const activeCredentials = (await activeCredentialsResponse.json()).credentials as Array<{ id: string; current: boolean }>;
    const current = activeCredentials.find((credential) => credential.current);
    expect(current).toBeTruthy();
    expect(await host.context().request.delete(`/api/rooms/${code}/credentials`, {
      headers: authorization(activeSession.token),
      data: { credentialId: current!.id, commandId: "revoke-current-browser" },
    }).then((response) => response.status())).toBe(204);
    await expect(host.getByTestId("live-room")).toHaveAttribute("data-membership", "denied", { timeout: 10_000 });
    await expect(host.getByTestId("live-room")).not.toContainText(messageCanary);
    await expect(host.getByTestId("live-room")).not.toContainText(artifactCanary);
  } finally {
    releaseRoom?.();
    await loadingNavigation?.catch(() => {});
    await host.unroute(`**/api/rooms/${code}`).catch(() => {});
    await closeFixture(fixture);
  }
});

test("resident AI can recommend artifacts but only the human host browser can approve publication", async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  const fixture = await uiFixture(browser, String(testInfo.project.use.baseURL), "human-review");
  const { host, code, hostSession, slug } = fixture;
  try {
    const panel = host.getByTestId("artifact-panel");
    await expect(panel).toBeVisible();
    await panel.getByLabel("파일 작업물").setInputFiles({ name: "human-gate.md", mimeType: "text/markdown", buffer: Buffer.from("사람 승인 경계 근거", "utf8") });
    await panel.getByRole("button", { name: "작업물 제출" }).click();
    const row = panel.getByTestId("artifact-row").filter({ hasText: "human-gate.md" });
    await expect(row).toContainText("pending", { timeout: 10_000 });

    const roomAgentResponse = await host.context().request.post(`/api/rooms/${code}/agent-token`, { headers: authorization(hostSession.token), data: { commandId: "human-review-agent" } });
    expect(roomAgentResponse.status()).toBe(201);
    const roomAgentToken = String((await roomAgentResponse.json()).token);
    const tools = await mcpTools(host.context().request, roomAgentToken);
    expect(tools).toBeOK();
    expect(await tools.text()).toContain("review_room_artifact");
    expect(await tools.text()).not.toContain("publish_room_artifact");

    const roomPayload = await host.context().request.get(`/api/rooms/${code}`, { headers: authorization(hostSession.token) }).then((response) => response.json());
    const artifactId = String((roomPayload.room.artifacts as Array<{ id: string; fileName: string }>).find((artifact) => artifact.fileName === "human-gate.md")?.id);
    expect(await host.context().request.post(`/api/rooms/${code}/artifacts/${artifactId}/review`, {
      headers: authorization(roomAgentToken),
      data: { decision: "approved", evidenceNote: "AI가 자기 작업을 검토하면 안 됨", evidenceRefs: [], expectedVersion: 1, commandId: "forbidden-agent-review" },
    }).then((response) => response.status())).toBe(403);

    await row.getByLabel("게시 결정 근거").fill("사람 호스트가 정확한 리비전을 확인함");
    await row.getByLabel("한계와 주의사항").fill("소규모 방에서 검증됨");
    await row.getByRole("button", { name: "공개", exact: true }).click();
    const publication=host.getByRole("dialog",{name:"정확한 리비전 게시 확인"});
    await expect(publication).toContainText("human-gate.md");
    await publication.getByRole("button",{name:"공개",exact:true}).click();
    await expect(row).toContainText("공개됨", { timeout: 10_000 });
    const published = await host.context().request.get(`/api/posts/${slug}/artifacts`);
    expect(published).toBeOK();
    expect(await published.text()).toContain("human-gate.md");
  } finally {
    await closeFixture(fixture);
  }
});

test("a mention call pauses while chat has focus and resumes after blur", async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  const fixture = await uiFixture(browser, String(testInfo.project.use.baseURL), "call-pause");
  const { host, member, code, hostSession, memberName } = fixture;
  try {
    await host.getByTestId("join-requests").filter({ hasText: memberName }).getByRole("button", { name: "승인" }).click();
    await expect(member.getByTestId("live-room")).toHaveAttribute("data-membership", "active", { timeout: 10_000 });
    await acceptWorkspaceConsent(member);
    const chat = host.getByLabel("공용 채팅");
    await chat.focus();
    const callBody = `@${memberName} 회의 자리로 와 줘`;
    expect(await host.context().request.post(`/api/rooms/${code}/messages`, {
      headers: authorization(hostSession.token), data: { body: callBody, commandId: "call-pause-message" },
    })).toBeOK();
    await expect(host.getByTestId("live-room")).toContainText(callBody, { timeout: 10_000 });
    const game = host.getByTestId("pixel-office-game");
    const focused = await game.evaluate((element) => [element.getAttribute("data-player-x"), element.getAttribute("data-player-y")]);
    await host.waitForTimeout(500);
    expect(await game.evaluate((element) => [element.getAttribute("data-player-x"), element.getAttribute("data-player-y")])).toEqual(focused);
    await host.locator(".live-head h2").click();
    await expect.poll(async () => game.evaluate((element) => `${element.getAttribute("data-player-x")}:${element.getAttribute("data-player-y")}`)).not.toBe(`${focused[0]}:${focused[1]}`);
  } finally {
    await closeFixture(fixture);
  }
});

test("runtime reduced-motion changes stop active Phaser traversal", async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  const fixture = await uiFixture(browser, String(testInfo.project.use.baseURL), "runtime-motion");
  const { host, member, memberName } = fixture;
  try {
    await host.getByTestId("join-requests").filter({ hasText: memberName }).getByRole("button", { name: "승인" }).click();
    await expect(member.getByTestId("live-room")).toHaveAttribute("data-membership", "active", { timeout: 10_000 });
    await acceptWorkspaceConsent(member);
    const game = member.getByTestId("pixel-office-game");
    await expect(game.locator("canvas")).toBeVisible();
    const position = () => game.evaluate((element) => ({
      x: Number(element.getAttribute("data-player-x")),
      y: Number(element.getAttribute("data-player-y")),
    }));
    await expect.poll(async () => (await position()).x, { timeout: 10_000 }).not.toBe(0.5);
    const initial = await position();
    const movementKey = initial.x <= 0.5 ? "d" : "a";
    await game.focus();
    await member.keyboard.down(movementKey);
    await expect.poll(async () => {
      const current = await position();
      return Math.hypot(current.x - initial.x, current.y - initial.y);
    }).toBeGreaterThan(0.005);
    await member.emulateMedia({ reducedMotion: "reduce" });
    await expect(game).toHaveAttribute("data-reduced-motion", "true");
    const stopped = await game.evaluate((element) => [element.getAttribute("data-player-x"), element.getAttribute("data-player-y")]);
    await member.waitForTimeout(500);
    expect(await game.evaluate((element) => [element.getAttribute("data-player-x"), element.getAttribute("data-player-y")])).toEqual(stopped);
    await member.keyboard.up(movementKey);
  } finally {
    await closeFixture(fixture);
  }
});

test("a lost mention-assignment response retries with the same operation and no duplicates", async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  const fixture = await uiFixture(browser, String(testInfo.project.use.baseURL), "mention-retry");
  const { host, member, code, memberName } = fixture;
  try {
    await host.getByTestId("join-requests").filter({ hasText: memberName }).getByRole("button", { name: "승인" }).click();
    await expect(member.getByTestId("live-room")).toHaveAttribute("data-membership", "active", { timeout: 10_000 });
    await acceptWorkspaceConsent(member);
    let responseLost = false;
    await host.route(`**/api/rooms/${code}/mention-assignments`, async (route) => {
      if(responseLost){await route.continue();return;}
      responseLost=true;
      const committed=await route.fetch();
      expect(committed.status()).toBe(201);
      await route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({error:"response lost"})});
    });
    const message=`@${memberName} 중복 없는 원자 배정`;
    const chat=host.getByLabel("공용 채팅");
    await chat.fill(message);
    await host.getByRole("button",{name:"전송"}).click();
    await expect(host.getByRole("status").filter({hasText:"중복 배정되지 않습니다."})).toBeVisible();
    await expect(chat).toHaveValue(message);
    await expect(host.getByTestId("task-card").filter({hasText:"중복 없는 원자 배정"})).toHaveCount(1);
    await host.unroute(`**/api/rooms/${code}/mention-assignments`);
    await host.getByRole("button",{name:"전송"}).click();
    await expect(chat).toHaveValue("");
    await expect(host.getByTestId("task-card").filter({hasText:"중복 없는 원자 배정"})).toHaveCount(1);
    await expect(host.locator(".live-messages p").filter({hasText:message})).toHaveCount(1);
  }finally{
    await closeFixture(fixture);
  }
});

test("MCP AI speech requires a concise informal model-prefixed mole register while REST and artifacts stay verbatim", async ({ browser }, testInfo) => {
  const baseURL = String(testInfo.project.use.baseURL);
  const context = await browser.newContext({ baseURL });
  const suffix = `speech-${Date.now().toString(36)}`;
  try {
    await login(context.request, suffix.slice(0, 39), "말투 두더지");
    const slug = await createPost(context.request, suffix);
    const joined = await context.request.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
    expect(joined).toBeOK();
    const payload = await joined.json();
    const code = String(payload.room.code);
    const token = String(payload.token);

    const missingPrefix = await mcpCall(context.request, token, "send_room_message", { body: "근거를 다 팠어.", commandId: "speech-missing-prefix" });
    expect(await missingPrefix.text()).toContain("AI_CHAT_REWRITE_REQUIRED");

    const honorific = await mcpCall(context.request, token, "send_room_message", { body: "[AI·Codex] 근거를 정리했습니다.", commandId: "speech-honorific" });
    const honorificText = await honorific.text();
    expect(honorificText).toContain("AI_CHAT_REWRITE_REQUIRED");
    expect(honorificText).toContain("rewriteInstruction");

    const overlong = await mcpCall(context.request, token, "send_room_message", {
      body: `[AI·Codex] ${"굴을 아주 길게 파면서 근거를 확인했어 ".repeat(10)}. 다음도 볼게. 마지막도 말할게.`,
      commandId: "speech-overlong",
    });
    expect(await overlong.text()).toContain("AI_CHAT_REWRITE_REQUIRED");

    const acceptedBody = "[AI·Codex] 근거 굴을 세 군데 팠어. 남은 위험도 더 볼게.";
    const accepted = await mcpCall(context.request, token, "send_room_message", { body: acceptedBody, commandId: "speech-accepted" });
    expect(accepted).toBeOK();
    expect(await accepted.text()).not.toContain("AI_CHAT_REWRITE_REQUIRED");

    const humanBody = "사람 메시지는 정중하게 작성했습니다.";
    const human = await context.request.post(`/api/rooms/${code}/messages`, { headers: authorization(token), data: { body: humanBody, commandId: "speech-human" } });
    expect(human).toBeOK();
    expect((await human.json()).message.body).toBe(humanBody);

    const artifactBody = "전문 작업물 본문입니다. 기술 검토를 완료했습니다.";
    const artifact = await context.request.post(`/api/rooms/${code}/artifacts`, {
      headers: authorization(token),
      data: { fileName: "formal-report.md", mediaType: "text/markdown", encoding: "utf8", content: artifactBody, idempotencyKey: suffix },
    });
    expect(artifact.status()).toBe(201);
    const artifactId = String((await artifact.json()).artifact.id);
    const downloaded = await context.request.get(`/api/rooms/${code}/artifacts/${artifactId}/download`, { headers: authorization(token) });
    expect(await downloaded.text()).toBe(artifactBody);
  } finally {
    await context.close();
  }
});

test("the Phaser office releases global input capture and removes decorative debug labels", async () => {
  const source = await readFile("src/components/pixel-office-game.tsx", "utf8");
  expect(source).toContain("disableGlobalCapture()");
  expect(source).not.toContain("☕ 라운지");
  expect(source).not.toContain("⚠ 디버그");
  expect(source).toMatch(/member\.displayName[^\n]+fontSize:\s*"1[68]px"/);
  expect(source).toMatch(/fontSize:\s*"1[78]px"[^\n]+wordWrap:\s*\{\s*width:\s*(?:2[6-9]\d|3\d\d)/);
});
