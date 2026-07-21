import { expect, test, type Page, type Route } from "@playwright/test";

type Session = { code: string; token: string; userId: string; name: string; agentLabel: string };
type Fixture = { slug: string; session: Session; room: Record<string, unknown>; memberId: string };
type Run = Record<string, unknown>;

const RUN_STATES = ["queued", "claimed", "running", "blocked", "reviewing", "done", "cancelled", "failed", "expired", "offline"] as const;
type RunState = typeof RUN_STATES[number];

const STATE_LABEL_KO: Record<RunState, string> = {
  queued: "대기", claimed: "확보", running: "작업 중", blocked: "막힘", reviewing: "검토 중",
  done: "완료", cancelled: "취소", failed: "실패", expired: "만료", offline: "오프라인",
};
const STATE_LABEL_EN: Record<RunState, string> = {
  queued: "Queued", claimed: "Claimed", running: "Running", blocked: "Blocked", reviewing: "In review",
  done: "Done", cancelled: "Cancelled", failed: "Failed", expired: "Expired", offline: "Offline",
};

const ACTIVE_STATES = new Set<RunState>(["claimed", "running", "blocked", "reviewing"]);
const RETRYABLE_STATES = new Set<RunState>(["cancelled", "failed", "expired", "offline"]);

const postInput = (title: string) => ({
  title,
  goal: "서버가 알려준 실행 사실만 화면에 보여준다.",
  currentResult: "재생 상태와 에이전트 실행을 함께 확인한다.",
  stuckPoint: "애니메이션과 프로토콜 값이 진실을 왜곡한다.",
  neededHelp: "실행 상태, 접근성, 반응형 backstop이 필요하다.",
  doneWhen: "모든 실행 상태가 글자로 읽힌다.",
  license: "MIT",
  category: "소프트웨어 개발",
  difficulty: "어려움",
});

async function hostRoom(page: Page, label: string): Promise<Fixture> {
  const suffix = `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`.toLowerCase();
  const login = await page.request.post("/api/auth/test-login", { data: { login: `run-${suffix}`.slice(0, 39), displayName: `실행호스트-${suffix}` } });
  expect(login).toBeOK();
  const user = (await login.json()).user as { id: string; displayName: string };
  const created = await page.request.post("/api/posts", { data: postInput(`실행 상태 ${suffix}`) });
  expect(created.status()).toBe(201);
  const slug = String((await created.json()).post.slug);
  const joined = await page.request.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
  expect(joined.status()).toBe(201);
  const payload = await joined.json();
  const session = { code: String(payload.room.code), token: String(payload.token), userId: user.id, name: user.displayName, agentLabel: "Codex" };
  await page.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: `opencollab:live-room:${slug}`, value: session });
  const room = payload.room as Record<string, unknown>;
  return { slug, session, room, memberId: String((room.me as Record<string, unknown>).id) };
}

function allowedActionsFor(state: RunState) {
  if (RETRYABLE_STATES.has(state)) return ["retry"];
  if (state !== "done") return ["cancel"];
  return [];
}

function run(index: number, state: RunState, fixture: Fixture, overrides: Partial<Run> = {}): Run {
  const leaseHealth = state === "queued" ? "unclaimed" : state === "expired" ? "expired" : ACTIVE_STATES.has(state) ? "active" : "inactive";
  const leaseExpiresAt = "2099-07-20T00:00:00.000Z";
  const terminalReason = ({ done: "completed", cancelled: "host_cancelled", failed: "execution_failed", expired: "lease_expired", offline: "connector_release" } as Partial<Record<RunState, string>>)[state] ?? null;
  return {
    id: `run-identifier-${"0123456789abcdef".repeat(2)}-${index}`,
    roomId: String(fixture.room.id ?? "room"),
    memberId: fixture.memberId,
    wakeupId: `wakeup-identifier-${index}`,
    sourceEventId: `source-event-identifier-${index}`,
    causeEventId: `cause-event-identifier-${index}`,
    taskId: `task-identifier-${index}`,
    state,
    version: index + 1,
    fenceGeneration: index + 1,
    leaseExpiresAt,
    leaseHealth,
    terminalReason,
    retryOfRunId: null,
    budget: { turnsUsed: 1, maxTurns: 12, toolActionsUsed: 2, maxToolActions: 40, retriesUsed: 0, maxRetries: 3 },
    cause: { eventId: `cause-event-identifier-${index}`, taskId: `task-identifier-${index}`, title: `실행 원인 ${index}` },
    lease: { expiresAt: leaseExpiresAt, health: leaseHealth },
    lastEvent: { type: "agent.run.transitioned", sequence: 100 + index, createdAt: "2026-07-20T00:00:00.000Z" },
    allowedActions: allowedActionsFor(state),
    member: { id: fixture.memberId, displayName: fixture.session.name },
    createdAt: "2026-07-20T00:00:00.000Z",
    updatedAt: "2026-07-20T00:00:00.000Z",
    ...overrides,
  };
}

async function routeRoom(page: Page, fixture: Fixture, options: { me?: Record<string, unknown>; tasks?: Array<Record<string, unknown>>; hostMemberId?: string; agentPresence?: () => "waiting" | "working" | "stale" | "disconnected" | "failed" | "completed" } = {}) {
  const member = { ...(fixture.room.members as Array<Record<string, unknown>>)[0], ...options.me };
  const room = {
    ...fixture.room,
    hostMemberId: options.hostMemberId ?? fixture.room.hostMemberId,
    me: member,
    members: [member],
    tasks: options.tasks ?? [],
    messages: [],
    artifacts: [],
    joinRequests: [],
  };
  await page.route(`**/api/rooms/${fixture.session.code}`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ room }) });
  });
  await page.route(`**/api/rooms/${fixture.session.code}/credentials`, async (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ credentials: [] }) }));
  await page.route(`**/api/rooms/${fixture.session.code}/audit?**`, async (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ events: [], nextCursor: null }) }));
  await page.route(`**/api/rooms/${fixture.session.code}/connector`, async (route) => {
    const agentPresence = options.agentPresence?.() ?? "waiting";
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ agents: [{
      memberId: fixture.memberId, displayName: fixture.session.name, role: String(member.role ?? "host"), claimedLabel: fixture.session.agentLabel,
      connected: agentPresence !== "disconnected", agentPresence, runtimeVerified: true, runtime: { name: "codex", version: "0.144.6" },
      modelPolicyLabel: "Codex room policy", capabilities: ["speak", "accept_work", "submit_artifact", "offer_review"],
      lastActivityAt: "2026-07-21T00:00:00.000Z", preflight: { codexAvailable: true, nodeSupported: true, loginPresent: true, connectorSupported: true },
    }] }) });
  });
  await page.route(`**/api/rooms/${fixture.session.code}/workspace-consent`, async (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ consent: { granted: true, workspaceLabel: "phase2-fixture" } }) }));
}

async function routeRuns(page: Page, fixture: Fixture, handler: (route: Route) => Promise<void>) {
  await page.route(`**/api/rooms/${fixture.session.code}/runs?**`, handler);
}

const runsBody = (runs: Run[]) => ({ status: 200, contentType: "application/json", body: JSON.stringify({ runs }) });

async function noPageOverflow(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
}

test("host run monitor renders every state, lease health, and only server-returned actions", async ({ page }) => {
  const fixture = await hostRoom(page, "states");
  await routeRoom(page, fixture);
  const runs = RUN_STATES.map((state, index) => run(index, state, fixture));
  await routeRuns(page, fixture, async (route) => route.fulfill(runsBody(runs)));
  await page.goto(`/posts/${fixture.slug}`);

  const monitor = page.getByTestId("run-monitor");
  await expect(monitor.getByRole("heading", { name: "에이전트 실행" })).toBeVisible();
  await expect(monitor.getByTestId("run-row")).toHaveCount(10);
  for (let index = 0; index < RUN_STATES.length; index += 1) {
    await expect(monitor.getByTestId("run-state").nth(index)).toHaveText(STATE_LABEL_KO[RUN_STATES[index]]);
  }
  const labels = new Set(await monitor.getByTestId("run-state").allTextContents());
  expect(labels.size).toBe(10);

  await expect(monitor.getByRole("button", { name: "AI 작업 중단" })).toHaveCount(RUN_STATES.filter((state) => allowedActionsFor(state).includes("cancel")).length);
  await expect(monitor.getByRole("button", { name: "실행 다시 시도" })).toHaveCount(RUN_STATES.filter((state) => allowedActionsFor(state).includes("retry")).length);

  await expect(monitor.getByTestId("run-lease").first()).toHaveText(/./);
  await expect(monitor.getByTestId("run-summary").first()).toContainText(fixture.session.name);
  const summaryText = (await monitor.getByTestId("run-summary").allTextContents()).join(" ");
  for (const leak of ["fence", "Fence", "cursor", "receipt", "wakeup", "run-identifier", "ocr_", "Bearer"]) expect(summaryText).not.toContain(leak);

  const diagnostics = monitor.getByTestId("run-diagnostics").first();
  await expect(diagnostics.getByTestId("run-diagnostic-values")).toBeHidden();
  await diagnostics.locator("summary").click();
  await expect(diagnostics.getByTestId("run-diagnostic-values")).toBeVisible();
  await expect(diagnostics).toContainText("100");
  expect(await diagnostics.textContent()).not.toContain(String(runs[0].id));
});

test("run monitor empty, loading, error, and partial states follow the contract", async ({ page }) => {
  const fixture = await hostRoom(page, "shell");
  await routeRoom(page, fixture);
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let served = 0;
  await routeRuns(page, fixture, async (route) => {
    served += 1;
    if (served === 1) await gate;
    await route.fulfill(runsBody([]));
  });
  await page.goto(`/posts/${fixture.slug}`);

  const monitor = page.getByTestId("run-monitor");
  await expect(monitor).toContainText("방 변경 기록을 불러오는 중…");
  await expect(monitor.getByTestId("run-skeleton")).toHaveCount(3);
  await expect(monitor.getByTestId("run-skeleton").first()).toHaveCSS("animation-name", "none");
  await expect(page.getByTestId("live-room")).toHaveAttribute("data-membership", "active");
  release!();

  await expect(monitor.getByRole("heading", { name: "아직 시작된 에이전트 작업이 없어요." })).toBeVisible();
  await expect(monitor.getByText("작업 배정이나 직접 호출이 생기면 여기에 표시돼요.", { exact: true })).toBeVisible();
  await expect(monitor.getByTestId("run-row")).toHaveCount(0);

  await page.unroute(`**/api/rooms/${fixture.session.code}/runs?**`);
  await routeRuns(page, fixture, async (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) }));
  await expect(monitor.getByRole("alert")).toContainText("실행 기록을 불러오지 못했어요. 다시 시도해 주세요.");
  await expect(monitor.getByRole("button", { name: "실행 기록 다시 불러오기" })).toHaveCount(1);

  await page.unroute(`**/api/rooms/${fixture.session.code}/runs?**`);
  await routeRuns(page, fixture, async (route) => route.fulfill(runsBody([
    run(0, "running", fixture, { causeEventId: null, taskId: null, cause: { eventId: null, taskId: null, title: null }, terminalReason: null, lastEvent: null }),
    run(1, "failed", fixture, { terminalReason: "turn_budget_exhausted" }),
  ])));
  await expect(monitor.getByTestId("run-row")).toHaveCount(2);
  await expect(monitor.getByTestId("run-row").first()).toContainText("정보 없음");
  await expect(monitor.getByTestId("run-row").nth(1)).toContainText("대화 한도 소진");
});

test("replay banner localizes connection recovery without protocol jargon", async ({ page }) => {
  const fixture = await hostRoom(page, "replay");
  await routeRoom(page, fixture);
  await routeRuns(page, fixture, async (route) => route.fulfill(runsBody([])));
  await page.goto(`/posts/${fixture.slug}`);

  const banner = page.getByTestId("replay-status");
  await expect(banner).toHaveAttribute("aria-live", "polite");
  await expect(banner).toContainText("연결됨");
  const bannerText = String(await banner.textContent());
  for (const leak of ["cursor", "커서", "fence", "sequence", "receipt", "영수증"]) expect(bannerText).not.toContain(leak);

  await page.getByTestId("locale-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(banner).toContainText("Live updates connected");
  await expect(page.getByTestId("run-monitor").getByRole("heading", { name: "Agent runs" })).toBeVisible();
  await page.getByTestId("locale-toggle").click();

  await page.unroute(`**/api/rooms/${fixture.session.code}`);
  await page.route(`**/api/rooms/${fixture.session.code}`, async (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "retry" }) }));
  await page.getByLabel("공용 채팅").fill("연결 상태 확인");
  await page.getByRole("button", { name: "전송" }).click();
  await expect(banner).toContainText("다시 연결 중이에요. 입력 내용은 보관했어요.", { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "연결 다시 시도" })).toHaveCount(1);
  await page.getByLabel("공용 채팅").fill("연결이 끊겨도 보관되는 입력");
  await expect(page.getByLabel("공용 채팅")).toHaveValue("연결이 끊겨도 보관되는 입력", { timeout: 5_000 });
});

test("participants receive no host diagnostics shell and no foreign run rows", async ({ page }) => {
  const fixture = await hostRoom(page, "role");
  await routeRoom(page, fixture, { me: { role: "member" }, hostMemberId: "another-host-member" });
  const own = run(0, "running", fixture);
  delete own.member;
  await routeRuns(page, fixture, async (route) => route.fulfill(runsBody([own])));
  await page.goto(`/posts/${fixture.slug}`);

  const monitor = page.getByTestId("run-monitor");
  await expect(monitor.getByTestId("run-row")).toHaveCount(1);
  await expect(monitor.getByTestId("run-diagnostics")).toHaveCount(0);
  await expect(page.getByText("진단 정보")).toHaveCount(0);
  await expect(page.getByTestId("audit-panel")).toHaveCount(0);
  await expect(monitor.getByRole("button", { name: /AI 작업 중단|실행 다시 시도|연결 권한 해제/ })).toHaveCount(0);
  const html = String(await monitor.innerHTML());
  for (const leak of ["fenceGeneration", "cursor", "receipt", "wakeupId"]) expect(html).not.toContain(leak);
  await expect(monitor).toContainText("진행 중 1");
});

test("host run actions confirm, disable the pending row, and refresh stale state", async ({ page }) => {
  const fixture = await hostRoom(page, "actions");
  await routeRoom(page, fixture);
  await routeRuns(page, fixture, async (route) => route.fulfill(runsBody([run(0, "running", fixture), run(1, "failed", fixture)])));
  const commands: Array<Record<string, unknown>> = [];
  let stale = true;
  await page.route(`**/api/rooms/${fixture.session.code}/runs/*`, async (route) => {
    commands.push(route.request().postDataJSON() as Record<string, unknown>);
    if (stale) { stale = false; return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "stale", errorCode: "STALE_VERSION" }) }); }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ run: { id: "run", state: "cancelled" } }) });
  });
  await page.goto(`/posts/${fixture.slug}`);

  const monitor = page.getByTestId("run-monitor");
  await monitor.getByRole("button", { name: "AI 작업 중단" }).click();
  const dialog = page.getByRole("dialog", { name: "AI 작업 중단" });
  await expect(dialog).toContainText("이 에이전트 작업을 중지할까요? 진행 중인 연결은 더 이상 결과를 제출할 수 없어요.");
  await dialog.getByRole("button", { name: "작업으로 돌아가기" }).click();
  await expect(dialog).toHaveCount(0);
  expect(commands).toHaveLength(0);

  await monitor.getByRole("button", { name: "AI 작업 중단" }).click();
  await page.getByRole("dialog", { name: "AI 작업 중단" }).getByRole("button", { name: "이 실행 중단" }).click();
  await expect(monitor.getByRole("status").filter({ hasText: "다른 연결이 먼저 작업 상태를 바꿨어요. 최신 상태를 불러왔어요." })).toBeVisible();
  expect(commands[0]).toMatchObject({ action: "cancel", expectedVersion: 1, expectedFence: 1 });
  await expect(monitor.getByTestId("run-row").first()).toContainText("작업 중");

  await monitor.getByRole("button", { name: "실행 다시 시도" }).click();
  const retryDialog = page.getByRole("dialog", { name: "실행 다시 시도" });
  await expect(retryDialog).toContainText("이 작업을 새 실행으로 다시 대기열에 넣을까요?");
  await retryDialog.getByRole("button", { name: "실행 다시 시도" }).click();
  await expect.poll(() => commands.length).toBe(2);
  expect(commands[1]).toMatchObject({ action: "retry" });
});

test("pixel office shows working only for an active server run with a valid lease", async ({ page }) => {
  const fixture = await hostRoom(page, "office");
  let active = false;
  const busyTask = {
    id: "office-task", ownerMemberId: fixture.memberId, assignedMemberId: fixture.memberId,
    title: "진행 중처럼 보이는 작업", acceptanceCriteria: "서버 실행 없이도 작업 중으로 보이면 안 된다.", body: "",
    dependencyIds: [], requiredWeight: 1, status: "in_progress", version: 1, terminalReason: null, allowedActions: [],
  };
  await routeRoom(page, fixture, { tasks: [busyTask], agentPresence: () => active ? "working" : "waiting" });
  await routeRuns(page, fixture, async (route) => route.fulfill(runsBody(active ? [run(0, "running", fixture)] : [run(0, "claimed", fixture), run(1, "expired", fixture)])));
  await page.goto(`/posts/${fixture.slug}`);

  await expect(page.getByTestId("run-monitor").getByTestId("run-row")).toHaveCount(2);
  await expect(page.getByTestId("live-office-cat").first()).toHaveAttribute("data-state", "idle");
  await expect(page.getByTestId("live-roster")).not.toContainText("작업 중");

  active = true;
  await expect(page.getByTestId("live-office-cat").first()).toHaveAttribute("data-state", "working", { timeout: 15_000 });
  await expect(page.getByTestId("live-roster")).toContainText("작업 중");
});

test("run monitor contains volume and adversarial text at 320, 760, 1180, and 200% zoom", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const fixture = await hostRoom(page, "volume");
  await routeRoom(page, fixture);
  const longReason = `안전한 종료 사유 ${"긴 설명이 화면 밖으로 밀리지 않고 안전하게 줄바꿈되어야 합니다. ".repeat(90)}`.slice(0, 4000);
  const runs = Array.from({ length: 50 }, (_, index) => run(index, RUN_STATES[index % RUN_STATES.length], fixture, index === 0 ? {
    terminalReason: "execution_failed",
    cause: { eventId: `cause-${index}`, taskId: `task-${index}`, title: longReason },
  } : {}));
  await routeRuns(page, fixture, async (route) => route.fulfill(runsBody(runs)));
  await page.goto(`/posts/${fixture.slug}`);

  const monitor = page.getByTestId("run-monitor");
  await expect(monitor.getByTestId("run-row")).toHaveCount(50);
  for (const width of [320, 760, 1180]) {
    await page.setViewportSize({ width, height: 820 });
    await noPageOverflow(page);
    const controls = await monitor.getByRole("button").all();
    for (const control of controls) {
      const box = await control.boundingBox();
      if (!box) continue;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({ path: testInfo.outputPath(`run-monitor-${width}.png`), fullPage: false });
  }
  const bounds = await page.locator(".live-run-list").evaluate((element) => ({ client: element.clientHeight, scroll: element.scrollHeight }));
  expect(bounds.scroll).toBeGreaterThan(bounds.client);
  expect(bounds.client).toBeLessThanOrEqual(560);

  await page.evaluate(() => { document.documentElement.style.zoom = "2"; });
  await noPageOverflow(page);
  await page.evaluate(() => { document.documentElement.style.zoom = ""; });
  await expect(page.getByLabel("공용 채팅")).toBeEditable();
});

test("run monitor stays keyboard reachable, announced, and motion-free under reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const fixture = await hostRoom(page, "a11y");
  await routeRoom(page, fixture);
  await routeRuns(page, fixture, async (route) => route.fulfill(runsBody([run(0, "running", fixture)])));
  await page.goto(`/posts/${fixture.slug}`);

  const monitor = page.getByTestId("run-monitor");
  await expect(monitor.getByRole("heading", { name: "에이전트 실행" })).toBeVisible();
  await expect(monitor.getByRole("list")).toHaveCount(1);
  await expect(monitor.getByRole("status")).toHaveAttribute("aria-live", "polite");
  await expect(monitor.getByTestId("run-row").first()).toHaveCSS("transition-duration", "0s");

  const stop = monitor.getByRole("button", { name: "AI 작업 중단" });
  await stop.focus();
  await expect(stop).toBeFocused();
  await expect(stop).toHaveCSS("outline-style", /solid|auto/);
  await stop.press("Enter");
  const dialog = page.getByRole("dialog", { name: "AI 작업 중단" });
  await expect(dialog.getByRole("heading")).toBeFocused();
  await dialog.getByRole("button", { name: "작업으로 돌아가기" }).press("Enter");
  await expect(stop).toBeFocused();

  const diagnostics = monitor.getByTestId("run-diagnostics").first();
  await diagnostics.locator("summary").press("Enter");
  await expect(diagnostics).toHaveAttribute("open", "");
});
