import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

type Session = { code: string; token: string; userId: string; name: string; agentLabel: string };
type Fixture = { slug: string; session: Session; room: Record<string, unknown> };

const postInput = (title: string, category = "소프트웨어 개발") => ({
  title,
  goal: "모든 상태를 키보드와 작은 화면에서 안전하게 확인한다.",
  currentResult: "실제 작업실과 정식 서버 projection을 사용한다.",
  stuckPoint: "긴 콘텐츠와 비동기 상태가 레이아웃을 압박한다.",
  neededHelp: "상태, 접근성, 반응형 backstop이 필요하다.",
  doneWhen: "신뢰 상태와 작업이 모든 화면에서 읽힌다.",
  license: "MIT",
  category,
  difficulty: "어려움",
});

async function hostRoom(page: Page, label: string): Promise<Fixture> {
  const suffix = `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`.toLowerCase();
  const displayName = `호스트-${suffix}`;
  const login = await page.request.post("/api/auth/test-login", { data: { login: `ui-${suffix}`.slice(0, 39), displayName } });
  expect(login).toBeOK();
  const user = (await login.json()).user as { id: string; displayName: string };
  const created = await page.request.post("/api/posts", { data: postInput(`UI 상태 ${suffix}`) });
  expect(created.status()).toBe(201);
  const slug = String((await created.json()).post.slug);
  const joined = await page.request.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
  expect(joined.status()).toBe(201);
  const payload = await joined.json();
  const session = { code: String(payload.room.code), token: String(payload.token), userId: user.id, name: user.displayName, agentLabel: "Codex" };
  await page.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: `opencollab:live-room:${slug}`, value: session });
  return { slug, session, room: payload.room as Record<string, unknown> };
}

function task(index: number, ownerMemberId: string, long = false) {
  return {
    id: `${"task-id-".repeat(long ? 28 : 1)}${index}`,
    ownerMemberId: index === 1 ? "missing-member" : ownerMemberId,
    assignedMemberId: index === 1 ? "missing-member" : ownerMemberId,
    title: `${long ? "아주 긴 작업 이름 ".repeat(14) : "검증 작업"} ${index}`,
    acceptanceCriteria: long ? `긴 한국어 완료 기준 ${"증거가 화면 밖으로 밀리지 않고 안전하게 줄바꿈되어야 합니다. ".repeat(70)}`.slice(0, 4000) : "정식 완료 기준을 충족한다.",
    body: "",
    dependencyIds: [],
    requiredWeight: 1,
    status: "queued",
    version: 1,
    terminalReason: null,
    allowedActions: ["in_progress"],
  };
}

function credential(index: number) {
  return {
    id: `${"credential-identifier-".repeat(8)}${index}`,
    credentialClass: index % 2 ? "room-agent" : "browser",
    audience: "room",
    purpose: index === 0 ? "" : `long-purpose-${"굴착-".repeat(30)}${index}`,
    scopes: index === 0 ? [] : ["room.read", "room.write"],
    label: null,
    createdAt: "2026-07-20T00:00:00.000Z",
    expiresAt: "2099-07-20T00:00:00.000Z",
    lastUsedAt: null,
    revokedAt: null,
    consumedAt: null,
    current: false,
  };
}

function auditEvent(index: number) {
  return {
    id: `audit-${index}`,
    sequence: index + 1,
    actorMemberId: `${"actor-id-".repeat(28)}${index}`,
    credentialClass: "room-agent",
    capability: "task.write",
    targetType: "task",
    targetId: `${"target-id-".repeat(28)}${index}`,
    action: "task.transitioned",
    before: { version: index },
    after: { version: index + 1 },
    outcome: "success",
    requestId: `${"request-id-".repeat(28)}${index}`,
    createdAt: `2026-07-20T00:00:${String(index % 60).padStart(2, "0")}.000Z`,
  };
}

async function routeState(page: Page, fixture: Fixture, state: {
  tasks?: ReturnType<typeof task>[];
  messages?: Array<Record<string, unknown>>;
  credentials?: ReturnType<typeof credential>[];
  events?: ReturnType<typeof auditEvent>[];
}) {
  const member = (fixture.room.members as Array<Record<string, unknown>>)[0];
  const room = {
    ...fixture.room,
    me: member,
    members: [member],
    tasks: state.tasks ?? [],
    messages: state.messages ?? [],
    artifacts: [],
  };
  await page.route(`**/api/rooms/${fixture.session.code}`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ room }) });
  });
  await page.route(`**/api/rooms/${fixture.session.code}/credentials`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ credentials: state.credentials ?? [] }) });
  });
  await page.route(`**/api/rooms/${fixture.session.code}/audit?**`, async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ events: state.events ?? [], nextCursor: null }) });
  });
  await page.route(`**/api/rooms/${fixture.session.code}/connector`, async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ agents: [{
      memberId: String(member.id), displayName: String(member.displayName), role: String(member.role ?? "host"), claimedLabel: "Codex",
      connected: true, agentPresence: "waiting", runtimeVerified: true, runtime: { name: "codex", version: "0.144.6" },
      modelPolicyLabel: "Codex room policy", capabilities: ["speak", "accept_work", "submit_artifact", "offer_review"],
      lastActivityAt: "2026-07-21T00:00:00.000Z", preflight: { codexAvailable: true, nodeSupported: true, loginPresent: true, connectorSupported: true },
    }] }) });
  });
  await page.route(`**/api/rooms/${fixture.session.code}/workspace-consent`, async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ consent: { granted: true, workspaceLabel: "phase1-fixture" } }) });
  });
  await page.route(`**/api/rooms/${fixture.session.code}/role-contract`, async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ contract: null }) });
  });
}

async function noPageOverflow(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
}

test("state taxonomy keeps empty, partial, loading, error, and focus feedback fail closed", async ({ page }) => {
  const fixture = await hostRoom(page, "state");
  await routeState(page, fixture, { credentials: [], events: [] });
  await page.goto(`/posts/${fixture.slug}`);
  await expect(page.getByTestId("live-room")).toHaveAttribute("data-membership", "active");
  await expect(page.getByText("아직 배정된 작업이 없어요", { exact: true })).toBeVisible();
  await expect(page.getByText("호스트가 작업을 만들면 이곳에 바로 나타납니다.", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "연결된 AI 세션이 없어요" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "아직 기록된 중요 활동이 없어요" })).toBeVisible();
  await expect(page.getByTestId("projection-office")).toContainText("0%");

  const ownerId = String((fixture.room.me as Record<string, unknown>).id);
  await page.unroute(`**/api/rooms/${fixture.session.code}`);
  await page.unroute(`**/api/rooms/${fixture.session.code}/credentials`);
  await page.unroute(`**/api/rooms/${fixture.session.code}/audit?**`);
  await routeState(page, fixture, { tasks: [task(1, ownerId), task(2, ownerId)], credentials: [credential(0)], events: [auditEvent(0)] });
  await page.reload();
  await expect(page.getByTestId("task-card")).toHaveCount(2);
  await expect(page.getByTestId("task-card").first()).toContainText("담당자: 없음");
  await expect(page.getByTestId("task-card").nth(1)).toContainText("정식 완료 기준");
  await expect(page.getByTestId("credential-panel")).toContainText("없음");

  const revoke = page.getByTestId("credential-row").getByRole("button", { name: "이 연결 해제" });
  await revoke.focus();
  await revoke.press("Enter");
  const confirmation = page.getByRole("dialog", { name: "이 연결 해제" });
  await expect(confirmation.getByRole("heading")).toBeFocused();
  await confirmation.getByRole("button", { name: "취소" }).click();
  await expect(revoke).toBeFocused();

  await page.route(`**/api/rooms/${fixture.session.code}`, async (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "retry" }) }));
  await page.getByLabel("공용 채팅").fill("연결 상태 확인");
  await page.getByRole("button", { name: "전송" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "연결이 불안정합니다. 입력 내용은 보관했어요. 다시 시도해 주세요." })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("button", { name: "다시 시도" })).toHaveCount(1);
});

test("audit polling preserves loaded history and deduplicates the refreshed head", async ({ page }) => {
  const fixture = await hostRoom(page, "audit-window");
  await routeState(page, fixture, {});
  await page.unroute(`**/api/rooms/${fixture.session.code}/audit?**`);
  let headReads = 0;
  let historyLoaded = false;
  await page.route(`**/api/rooms/${fixture.session.code}/audit?**`, async (route) => {
    const cursor = new URL(route.request().url()).searchParams.get("cursor");
    if (cursor) {
      historyLoaded = true;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ events: [auditEvent(0)], nextCursor: null }) });
      return;
    }
    headReads += 1;
    const events = historyLoaded ? [auditEvent(3), auditEvent(2)] : [auditEvent(2), auditEvent(1)];
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ events, nextCursor: "2" }) });
  });
  await page.clock.install();
  await page.goto(`/posts/${fixture.slug}`);
  const panel = page.getByTestId("audit-panel");
  await expect(panel.getByTestId("audit-row")).toHaveCount(2);
  await panel.getByRole("button", { name: "이전 기록 더 보기" }).click();
  await expect(panel.getByTestId("audit-row")).toHaveCount(3);
  const headReadsBeforeRefresh = headReads;
  await page.clock.fastForward(1_100);
  await expect.poll(() => headReads).toBeGreaterThan(headReadsBeforeRefresh);
  await expect(panel.getByTestId("audit-row")).toHaveCount(4);
  await expect(panel.getByText("task.transitioned")).toHaveCount(4);
  await expect(panel.getByRole("button", { name: "이전 기록 더 보기" })).toHaveCount(0);
});

test("keyboard tabs, semantic progress, reduced motion, and fullscreen state stay reachable", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto("/posts/repair-public-notice-summary");
  const tabs = page.getByRole("tab");
  await expect(tabs).toHaveCount(4);
  for (let index = 0; index < await tabs.count(); index += 1) {
    const tab = tabs.nth(index);
    const controls = await tab.getAttribute("aria-controls");
    expect(controls).toBeTruthy();
    await expect(page.locator(`#${controls}`)).toHaveAttribute("role", "tabpanel");
  }
  await tabs.first().focus();
  await tabs.first().press("ArrowRight");
  await expect(tabs.nth(1)).toBeFocused();
  await expect(page.getByTestId("projection-post").locator("progress")).toHaveAttribute("value", "0");
  await expect(page.locator(".pixel-office")).toHaveAttribute("data-reduced-motion", "true");
  await expect(page.locator(".side-cats img").first()).toHaveCSS("animation-name", "none");

  await page.locator(".mission-hud button").click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe("mission-office");
  const geometry = await page.evaluate(() => {
    const mission = document.querySelector<HTMLElement>("#mission-office")!;
    const exit = mission.querySelector<HTMLButtonElement>(".mission-hud button")!;
    const status = mission.querySelector<HTMLElement>("[data-testid=projection-office]")!;
    return {
      overflow: mission.scrollHeight - mission.clientHeight,
      exit: exit.getBoundingClientRect().toJSON(),
      status: status.getBoundingClientRect().toJSON(),
    };
  });
  expect(geometry.overflow).toBeLessThanOrEqual(1);
  expect(geometry.exit.right).toBeLessThanOrEqual(1180);
  expect(geometry.status.bottom).toBeLessThanOrEqual(820);
});

test("responsive overflow contains fifty rows and adversarial long text locally", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const fixture = await hostRoom(page, "volume");
  const ownerId = String((fixture.room.me as Record<string, unknown>).id);
  const longMessage = `English é 한글 입력 ${"메시지는 작업과 버튼을 가리면 안 됩니다. ".repeat(120)}`.slice(0, 4000);
  await routeState(page, fixture, {
    tasks: Array.from({ length: 50 }, (_, index) => task(index, ownerId, index === 0)),
    messages: [{ id: "message-long", memberId: ownerId, authorName: "가".repeat(200), body: longMessage }],
    credentials: Array.from({ length: 50 }, (_, index) => credential(index)),
    events: Array.from({ length: 50 }, (_, index) => auditEvent(index)),
  });
  await page.route(`**/api/posts/${fixture.slug}/artifacts`, async (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ scope: "public", artifacts: [{
      id: "artifact-long", outcome: "published", authorName: "나".repeat(200), fileName: `${"긴-파일-이름-".repeat(28)}.md`, mediaType: "text/markdown",
      byteSize: 1024, sha256: "a".repeat(64), createdAt: "2026-07-20T00:00:00.000Z", revisionNumber: 1, previousRevisionNumber: null,
      task: null, run: null, runAvailability: "browser_submission", independentReviews: [], independentReviewAvailability: "none_recorded",
      publication: { hostName: "공개 담당자", note: "반응형 공개 근거", createdAt: "2026-07-20T00:01:00.000Z", decisionVersion: 1, provenanceAvailability: "recorded" },
      limitations: null, limitationsAvailability: "none_recorded", priorDecisions: [], legacy: false,
    }] }),
  }));
  await page.goto(`/posts/${fixture.slug}`);
  await expect(page.getByTestId("task-card")).toHaveCount(50);
  await expect(page.getByTestId("credential-row")).toHaveCount(50);
  await expect(page.getByTestId("audit-row")).toHaveCount(50);
  await expect(page.getByLabel("공용 채팅")).toBeEditable();
  await page.getByLabel("공용 채팅").fill("English chat é 한글 조합");
  await expect(page.getByLabel("공용 채팅")).toHaveValue("English chat é 한글 조합");

  for (const width of [320, 760, 1180]) {
    await page.setViewportSize({ width, height: 820 });
    await noPageOverflow(page);
    await page.screenshot({ path: testInfo.outputPath(`volume-${width}.png`), fullPage: false });
  }
  await page.evaluate(() => { document.documentElement.style.zoom = "2"; });
  await noPageOverflow(page);
  await page.evaluate(() => { document.documentElement.style.zoom = ""; });

  for (const selector of [".live-tasks", ".credential-list", ".audit-list"]) {
    const bounds = await page.locator(selector).evaluate((element) => ({ client: element.clientHeight, scroll: element.scrollHeight }));
    expect(bounds.scroll).toBeGreaterThan(bounds.client);
    expect(bounds.client).toBeLessThanOrEqual(560);
  }
  await page.locator('[data-tab="artifacts"]').click();
  await expect(page.getByText(/긴-파일-이름-/)).toBeVisible();
  await noPageOverflow(page);
});

test("refinement backstops preserve locale, pagination, ranking, identity, office labels, and MCP speech policy", async ({ page }) => {
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const loginName = `refine-${suffix}`.slice(0, 39);
  expect(await page.request.post("/api/auth/test-login", { data: { login: loginName, displayName: "Refinement Account" } })).toBeOK();
  const response = await page.request.post("/api/posts", { data: postInput(`사용자 원문 ${suffix}`, "게임 개발") });
  const slug = String((await response.json()).post.slug);
  await page.goto("/");
  await page.getByRole("button", { name: "Game 🎮" }).click();
  await expect(page.locator(`[data-post-slug="${slug}"]`)).toContainText(`사용자 원문 ${suffix}`);
  await expect(page.locator(`[data-post-slug="${slug}"]`).getByTestId("category-label")).toHaveText("Game 🎮");
  const alignment = await page.evaluate(() => {
    const mark = document.querySelector<HTMLElement>("[data-testid=github-mark]")!.getBoundingClientRect();
    const account = document.querySelector<HTMLElement>("[data-testid=account-id]")!.getBoundingClientRect();
    return Math.abs((mark.top + mark.bottom) / 2 - (account.top + account.bottom) / 2);
  });
  expect(alignment).toBeLessThanOrEqual(1);
  await page.getByTestId("locale-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator(`[data-post-slug="${slug}"]`)).toContainText(`사용자 원문 ${suffix}`);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  await page.goto("/me?page=999");
  await expect(page.getByRole("heading", { name: `${loginName}의 작업굴` })).toBeVisible();
  await expect(page.getByTestId("my-post-list").locator("[data-post-slug]")).toHaveCount(1);
  await expect(page.getByText("참여한 작업")).toHaveCount(0);
  await expect(page.getByText("결과물", { exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 820 });
  await noPageOverflow(page);

  await page.goto("/posts/repair-public-notice-summary");
  await expect(page.getByText(/Lounge|Debug/)).toHaveCount(0);
  const boardSource = await readFile("src/components/board.tsx", "utf8");
  const mySource = await readFile("src/app/me/page.tsx", "utf8");
  const homeSource = await readFile("src/app/page.tsx", "utf8");
  const officeSource = await readFile("src/components/pixel-office-game.tsx", "utf8");
  const mcpSource = await readFile("src/app/api/mcp/route.ts", "utf8");
  const connectorSource = await readFile("public/wedig-agent.mjs", "utf8");
  expect(boardSource).toContain("const PAGE_SIZE = 12");
  expect(boardSource).toContain('"게임 개발": "Game 🎮"');
  expect(mySource).toContain("const PAGE_SIZE = 12");
  expect(mySource).toContain("Math.min(Math.max");
  expect(homeSource).toContain(".slice(0,10)");
  expect(homeSource).toContain('index<3?"rank-strong":"rank-muted"');
  expect(officeSource).toContain("STATE_LABEL");
  expect(officeSource).not.toMatch(/Lounge|Debug/);
  expect(mcpSource).toContain("[AI·");
  expect(mcpSource).toContain("informal mole-style");
  expect(mcpSource).toContain("습니다");
  expect(connectorSource).toContain("mole speech");
});
