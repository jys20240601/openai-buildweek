import { readFile } from "node:fs/promises";
import { expect, test, type Page, type Route } from "@playwright/test";

type Session = { code: string; token: string; userId: string; name: string; agentLabel: string };
type Fixture = { slug: string; session: Session; room: Record<string, unknown>; memberId: string };
type AgentPresence = "waiting" | "working" | "stale" | "disconnected" | "failed" | "completed";

const postInput = (title: string) => ({
  title,
  goal: "두 에이전트의 신원과 상태를 서버 사실로만 보여준다.",
  currentResult: "작업 공간 동의 뒤 연결 파일을 받는다.",
  stuckPoint: "로컬 정보와 자기 신고가 검증된 정보처럼 보이면 안 된다.",
  neededHelp: "프리플라이트, 신원, 상태, 동의 UI가 필요하다.",
  doneWhen: "여섯 상태와 동의 경계가 글자로 검증된다.",
  license: "MIT",
  category: "소프트웨어 개발",
  difficulty: "어려움",
});

async function hostRoom(page: Page, label: string): Promise<Fixture> {
  const suffix = `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`.toLowerCase();
  const login = await page.request.post("/api/auth/test-login", { data: { login: `ui3-${suffix}`.slice(0, 39), displayName: `신원호스트-${suffix}` } });
  expect(login).toBeOK();
  const user = (await login.json()).user as { id: string; displayName: string };
  const created = await page.request.post("/api/posts", { data: postInput(`Phase 3 UI ${suffix}`) });
  expect(created.status()).toBe(201);
  const slug = String((await created.json()).post.slug);
  const joined = await page.request.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Claude, Codex" } });
  expect(joined.status()).toBe(201);
  const payload = await joined.json();
  const session = { code: String(payload.room.code), token: String(payload.token), userId: user.id, name: user.displayName, agentLabel: "Claude, Codex" };
  await page.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: `opencollab:live-room:${slug}`, value: session });
  const room = payload.room as Record<string, unknown>;
  return { slug, session, room, memberId: String((room.me as Record<string, unknown>).id) };
}

function agent(fixture: Fixture, presence: AgentPresence, overrides: Record<string, unknown> = {}) {
  return {
    memberId: fixture.memberId,
    displayName: fixture.session.name,
    role: "host",
    claimedLabel: fixture.session.agentLabel,
    connected: presence !== "disconnected",
    agentPresence: presence,
    runtimeVerified: true,
    runtime: { name: "codex", version: "0.144.6" },
    modelPolicyLabel: "Codex room policy",
    capabilities: ["speak", "accept_work", "submit_artifact", "offer_review"],
    lastActivityAt: "2026-07-21T00:00:00.000Z",
    preflight: { codexAvailable: true, nodeSupported: true, loginPresent: true, connectorSupported: true },
    ...overrides,
  };
}

async function routeRoom(page: Page, fixture: Fixture, memberOverrides: Record<string, unknown> = {}, extraMembers: Array<Record<string, unknown>> = [], roomOverrides: Record<string, unknown> = {}) {
  const member = { ...(fixture.room.members as Array<Record<string, unknown>>)[0], agentState: "working", ...memberOverrides };
  const room = { ...fixture.room, me: member, members: [member, ...extraMembers], tasks: [], messages: [], artifacts: [], joinRequests: [], ...roomOverrides };
  await page.route(`**/api/rooms/${fixture.session.code}`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ room }) });
  });
  await page.route(`**/api/rooms/${fixture.session.code}/runs?**`, async (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ runs: [{
    id: "active-run", memberId: fixture.memberId, state: "running", version: 1, fenceGeneration: 1, terminalReason: null,
    taskId: null, causeEventId: null, lease: { expiresAt: "2099-01-01T00:00:00.000Z", health: "active" }, allowedActions: [],
  }] }) }));
  await page.route(`**/api/rooms/${fixture.session.code}/credentials`, async (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ credentials: [] }) }));
  await page.route(`**/api/rooms/${fixture.session.code}/audit?**`, async (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ events: [], nextCursor: null }) }));
}

async function routeAgents(page: Page, fixture: Fixture, readAgents: () => Array<Record<string, unknown>>) {
  await page.route(`**/api/rooms/${fixture.session.code}/connector`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ agents: readAgents() }) });
  });
}

async function routeRoleContract(page: Page, fixture: Fixture, readContract: () => Record<string, unknown> | null, onDecision?: (input: Record<string, unknown>) => Record<string, unknown>) {
  await page.route(`**/api/rooms/${fixture.session.code}/role-contract`, async (route) => {
    if (route.request().method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ contract: readContract() }) });
    if (route.request().method() === "PATCH" && onDecision) {
      const contract = onDecision(route.request().postDataJSON() as Record<string, unknown>);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ contract, tasks: [] }) });
    }
    return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: "forbidden" }) });
  });
}

function uiRun(fixture: Fixture, id: string, state: string, allowedActions: string[]) {
  return {
    id, memberId: fixture.memberId, state, version: 4, fenceGeneration: 3, terminalReason: null, taskId: null, causeEventId: null,
    cause: { title: `실행 ${id}` }, lease: { expiresAt: "2099-01-01T00:00:00.000Z", health: state === "running" ? "active" : "inactive" },
    lastEvent: { type: "agent.run.transitioned", sequence: 9, createdAt: "2026-07-21T00:00:00.000Z" }, allowedActions,
    member: { id: fixture.memberId, displayName: fixture.session.name },
  };
}

async function routeConsent(page: Page, fixture: Fixture, initialGranted = true, initialLabel = "judge-demo") {
  let granted = initialGranted;
  let workspaceLabel = initialLabel;
  const capabilitySecret = `ocw_${"a".repeat(43)}`;
  await page.route(`**/api/rooms/${fixture.session.code}/workspace-consent`, async (route: Route) => {
    const method = route.request().method();
    if (method === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ consent: granted ? { granted: true, workspaceLabel } : { granted: false } }) });
    if (method === "POST") {
      granted = true;
      const input = route.request().postDataJSON() as { workspaceLabel: string };
      workspaceLabel = input.workspaceLabel;
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ consent: { granted: true, workspaceLabel }, capabilitySecret }) });
    }
    if (method === "DELETE") {
      granted = false;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ consent: { granted: false }, terminatedRuns: 1 }) });
    }
    return route.continue();
  });
  return { capabilitySecret };
}

test("owner-only preflight and verified identity never render connector-originated text", async ({ page }) => {
  const fixture = await hostRoom(page, "identity");
  const otherId = "other-member";
  await routeRoom(page, fixture, {}, [{ id: otherId, displayName: "다른 참여자", role: "member", agentLabel: "Gemini", online: true, agentState: "working" }]);
  await routeConsent(page, fixture);
  const hostileRuntime = "evil-runtime C:\\Users\\private\\secret-token";
  await routeAgents(page, fixture, () => [
    agent(fixture, "waiting", { preflight: { codexAvailable: false, nodeSupported: true, loginPresent: false, connectorSupported: true } }),
    agent(fixture, "waiting", { memberId: otherId, displayName: "다른 참여자", runtimeVerified: false, runtime: null, rawRuntime: hostileRuntime, preflight: { codexAvailable: false, nodeSupported: false, loginPresent: false, connectorSupported: true } }),
  ]);
  await page.goto(`/posts/${fixture.slug}`);

  const preflight = page.getByTestId("connector-preflight");
  await expect(preflight).toHaveCount(1);
  await expect(preflight.getByRole("heading", { name: "연결 준비 확인" })).toBeVisible();
  await expect(preflight.getByText("서버 확인", { exact: true })).toBeVisible();
  await expect(preflight.getByText("이 컴퓨터에서 확인 (자기 보고)", { exact: true })).toBeVisible();
  await expect(preflight.getByTestId("preflight-local-row")).toHaveCount(3);
  await expect(preflight.getByTestId("preflight-local-row").filter({ hasText: "Codex CLI" })).toContainText("확인 안 됨");
  await expect(preflight).toContainText("codex login");
  for (const leak of [hostileRuntime, "C:\\Users", "secret-token", "0.9.0-untrusted"]) await expect(page.locator("body")).not.toContainText(leak);

  const identity = page.getByTestId("agent-identity").first();
  await expect(identity.getByTestId("agent-runtime")).toHaveText("codex 0.144.6");
  await expect(identity).toContainText("확인됨");
  await identity.locator("summary").click();
  const text = await identity.innerText();
  const ordered = ["codex 0.144.6", "Codex room policy", "대화", "대기 중", "방장"];
  for (let index = 1; index < ordered.length; index += 1) expect(text.indexOf(ordered[index - 1])).toBeLessThan(text.indexOf(ordered[index]));
  await expect(identity.getByTestId("self-reported-model")).toContainText("자기 신고");
  await expect(identity.getByTestId("self-reported-model")).toContainText("Claude, Codex");
  const unverified = page.getByTestId("agent-identity").nth(1);
  await expect(unverified.getByTestId("agent-runtime")).toHaveText("확인되지 않은 런타임");
  await expect(unverified.getByTestId("verified-marker")).toHaveCount(0);
  await unverified.locator("summary").click();
  await expect(unverified.getByTestId("self-reported-model")).toContainText("자기 신고 · Gemini");
});

test("the six server-projected presence values map directly to labels and office states", async ({ page }) => {
  const fixture = await hostRoom(page, "presence");
  await routeRoom(page, fixture, { agentState: "working" });
  await routeConsent(page, fixture);
  let presence: AgentPresence = "waiting";
  await routeAgents(page, fixture, () => [agent(fixture, presence)]);
  await page.goto(`/posts/${fixture.slug}`);

  const expected: Record<AgentPresence, { label: string; office: string; online: boolean }> = {
    waiting: { label: "대기 중", office: "idle", online: true },
    working: { label: "작업 중", office: "working", online: true },
    stale: { label: "응답 지연", office: "idle", online: true },
    disconnected: { label: "연결 끊김", office: "idle", online: true },
    failed: { label: "실패", office: "error", online: true },
    completed: { label: "완료", office: "done", online: true },
  };
  for (const next of Object.keys(expected) as AgentPresence[]) {
    presence = next;
    const row = page.getByTestId("member-row").first();
    await expect(row).toHaveAttribute("data-presence", next, { timeout: 4_000 });
    await expect(row.getByTestId("agent-presence")).toHaveText(expected[next].label);
    const office = page.getByTestId("live-office-cat").filter({ hasText: fixture.session.name });
    if (expected[next].online) await expect(office).toHaveAttribute("data-state", expected[next].office);
    else await expect(office).toHaveCount(0);
  }

  const source = await readFile("src/components/live-room.tsx", "utf8");
  expect(source).toContain("PRESENCE_OFFICE_STATE");
  expect(source).not.toContain("activeRunMembers");
  expect(source).not.toMatch(/agentPresence[\s\S]{0,240}(Date\.parse|Date\.now|setTimeout|setInterval)/);
});

test("workspace consent is blocking, escapable, explicit, revocable, and required by the connector file", async ({ page }) => {
  const fixture = await hostRoom(page, "consent");
  await routeRoom(page, fixture);
  await routeAgents(page, fixture, () => [agent(fixture, "waiting")]);
  const { capabilitySecret } = await routeConsent(page, fixture, false);
  await page.route(`**/api/rooms/${fixture.session.code}/agent-launch`, async (route) => route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ launchCode: `ocl_${"b".repeat(43)}` }) }));
  await page.goto(`/posts/${fixture.slug}`);

  const dialog = page.getByRole("dialog", { name: "이 방에서 작업 공간을 연결할까요?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "이 방에서 작업 공간을 연결할까요?" })).toBeFocused();
  const columns = dialog.getByTestId("consent-disclosure");
  await expect(columns).toHaveCount(2);
  expect(await columns.nth(0).getByRole("heading").innerText()).toBe("내 컴퓨터를 절대 떠나지 않는 것");
  expect(await columns.nth(1).getByRole("heading").innerText()).toBe("내 컴퓨터를 떠나는 것");
  await expect(dialog).toContainText("호스트를 포함한 다른 참여자에게 보이지 않아요.");
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await expect(dialog.getByRole("button", { name: "작업 공간 연결 허용" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "AI 자동 연결 파일 받기" })).toBeDisabled();
  await expect(page.getByText("공용 채팅", { exact: false }).first()).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "작업 공간 연결 검토" })).toBeFocused();
  await page.getByRole("button", { name: "작업 공간 연결 검토" }).click();
  await dialog.getByLabel("작업 공간 이름").fill("실사용-작업실");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "작업 공간 연결 허용" }).click();
  await expect(dialog).toHaveCount(0);

  const identity = page.getByTestId("agent-identity").first();
  await identity.locator("summary").click();
  await expect(identity).toContainText("실사용-작업실");
  await expect(identity.getByRole("button", { name: "작업 공간 연결 해제" })).toBeVisible();
  const connectorButton = page.getByRole("button", { name: "AI 자동 연결 파일 받기" });
  await expect(connectorButton).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent("download"), connectorButton.click()]);
  const path = await download.path();
  expect(path).toBeTruthy();
  const command = await readFile(path!, "utf8");
  expect(command).toContain(`WEDIG_WORKSPACE_CONSENT=${capabilitySecret}`);
  expect(command).toContain("WEDIG_WORKSPACE");
  expect(command).not.toContain("실사용-작업실");

  await identity.getByRole("button", { name: "작업 공간 연결 해제" }).click();
  const revoke = page.getByRole("dialog", { name: "작업 공간 연결 해제" });
  await expect(revoke).toContainText("진행 중이던 실행은 종료됩니다.");
  await revoke.getByRole("button", { name: "작업 공간 연결 해제" }).click();
  await expect(page.getByRole("status").filter({ hasText: "작업 공간 연결을 해제했어요." })).toBeVisible();
  await expect(connectorButton).toBeDisabled();
});

test("Phase 3 chrome is localized and the accent/reduced-motion rules stay narrow", async ({ page }) => {
  const fixture = await hostRoom(page, "locale");
  await routeRoom(page, fixture);
  await routeConsent(page, fixture);
  let presence: AgentPresence = "working";
  await routeAgents(page, fixture, () => [agent(fixture, presence)]);
  await page.addInitScript(() => localStorage.setItem("wedig:locale", "en"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/posts/${fixture.slug}`);
  await expect(page.getByTestId("agent-identity").first()).toContainText("Verified");
  await expect(page.getByTestId("agent-presence").first()).toHaveText("Working");
  await expect(page.getByRole("button", { name: "Download resident AI connector" })).toBeVisible();
  await expect(page.getByTestId("verified-marker").first()).toHaveCSS("background-color", "rgb(200, 241, 105)");
  await expect(page.getByTestId("self-reported-model").first()).not.toHaveCSS("background-color", "rgb(200, 241, 105)");
  presence = "failed";
  await expect(page.getByTestId("agent-presence").first()).toHaveText("Failed", { timeout: 4_000 });
  await expect(page.getByTestId("live-office-cat").first()).toHaveAttribute("data-state", "error");

  const i18n = await readFile("src/lib/i18n.ts", "utf8");
  for (const key of ["preflightHeading", "identityHeading", "consentHeading", "connectorPreparing", "connectorDownload", "presenceWaiting", "presenceWorking", "presenceStale", "presenceDisconnected", "presenceFailed", "presenceCompleted"]) {
    expect(i18n.match(new RegExp(`${key}:`, "g"))?.length).toBe(2);
  }
  const css = await readFile("src/app/live-room.css", "utf8");
  expect(css).toMatch(/prefers-reduced-motion:reduce[\s\S]*live-office-cat\[data-state=working\]/);
});

test("role contracts use server counters and actions while speech kinds remain typed and untranslated", async ({ page }) => {
  const fixture = await hostRoom(page, "contract-speech");
  const speechKinds = ["start", "role", "question", "handoff", "review", "blocker", "terminal"];
  const speechBodies = speechKinds.map((kind) => `[AI·Codex] ${kind} 본문 <a href="https://evil.invalid">링크</a>`);
  const messages = speechKinds.map((speechKind, index) => ({ id: `speech-${index}`, memberId: fixture.memberId, authorName: fixture.session.name, body: speechBodies[index], speechKind }));
  const task = { id: "role-task", ownerMemberId: fixture.memberId, assignedMemberId: fixture.memberId, title: "검증 작업", acceptanceCriteria: "사람 승인", body: "", dependencyIds: [], requiredWeight: 1, status: "queued", version: 1, terminalReason: null, allowedActions: [] };
  await routeRoom(page, fixture, {}, [], { messages, tasks: [task] });
  await routeConsent(page, fixture);
  await routeAgents(page, fixture, () => [agent(fixture, "waiting")]);
  let contract: Record<string, unknown> | null = null;
  let decision: Record<string, unknown> | undefined;
  await routeRoleContract(page, fixture, () => contract, (input) => {
    decision = input;
    contract = { ...(contract ?? {}), state: "ratified", version: 8, allowedActions: [], ratifiedRoles: [{ ownerMemberId: fixture.memberId, role: "검증 담당" }] };
    return contract;
  });
  await page.goto(`/posts/${fixture.slug}`);

  const card = page.getByTestId("role-contract");
  await expect(card.getByRole("heading", { name: "역할 계약" })).toBeVisible();
  await expect(card).toContainText("아직 제안된 역할이 없어요.");
  contract = { id: "contract", state: "negotiating", version: 6, turnsUsed: 5, maxTurns: 99, proposals: [], terminalReason: null, allowedActions: [] };
  await expect(card).toHaveAttribute("data-state", "negotiating", { timeout: 4_000 });
  await expect(card.getByTestId("role-turn-counter")).toHaveText("5 / 99");
  await expect(card.getByRole("button", { name: "역할 계약 승인" })).toHaveCount(0);

  const hostile = `<a href="https://evil.invalid">${"역할제안".repeat(20)}</a>`;
  contract = {
    id: "contract", state: "proposed", version: 7, turnsUsed: 6, maxTurns: 99, terminalReason: null, allowedActions: ["ratify", "reject"],
    proposals: [{ id: "proposal", proposerMemberId: fixture.memberId, ownerMemberId: fixture.memberId, role: hostile, taskTitle: "검증 작업", acceptanceCriteria: "사람 승인", turnIndex: 6 }],
  };
  await expect(card).toHaveAttribute("data-state", "proposed", { timeout: 4_000 });
  await expect(card).toContainText(hostile);
  await expect(card.locator("a")).toHaveCount(0);
  await expect(card.getByRole("button", { name: "역할 계약 승인" })).toBeVisible();
  await expect(card.getByRole("button", { name: "역할 계약 반려" })).toBeVisible();
  await card.getByRole("button", { name: "역할 계약 승인" }).click();
  await expect(card).toHaveAttribute("data-state", "ratified");
  expect(decision).toMatchObject({ contractId: "contract", decision: "ratify", expectedVersion: 7 });
  await expect(page.getByTestId("agent-identity").first()).toContainText("검증 담당");
  await expect(page.getByTestId("task-card").first()).toContainText("검증 담당");

  const chips = page.getByTestId("speech-chip");
  await expect(chips).toHaveText(["시작", "역할", "질문", "인계", "검토", "막힘", "종료"]);
  await expect(page.locator(".live-messages a")).toHaveCount(0);
  for (const body of speechBodies) await expect(page.getByTestId("speech-body").filter({ hasText: body })).toHaveText(body);
  await page.getByTestId("locale-toggle").click();
  await expect(chips).toHaveText(["Start", "Role", "Question", "Handoff", "Review", "Blocked", "Terminal"]);
  for (const body of speechBodies) await expect(page.getByTestId("speech-body").filter({ hasText: body })).toHaveText(body);

  contract = { id: "contract", state: "abandoned", version: 9, turnsUsed: 99, maxTurns: 99, proposals: [], terminalReason: "turn_budget_exhausted", allowedActions: [] };
  await expect(card).toHaveAttribute("data-state", "abandoned", { timeout: 4_000 });
  await expect(card).toContainText("No partial role took effect");
});

test("revoke disables one row and leaves the office unchanged until server presence changes", async ({ page }) => {
  const fixture = await hostRoom(page, "truthful-revoke");
  await routeRoom(page, fixture);
  await routeConsent(page, fixture);
  let presence: AgentPresence = "working";
  await routeAgents(page, fixture, () => [agent(fixture, presence)]);
  await routeRoleContract(page, fixture, () => null);
  let runs = [uiRun(fixture, "revoke-run", "running", ["cancel", "revoke"]), uiRun(fixture, "other-run", "failed", ["retry"] )];
  await page.route(`**/api/rooms/${fixture.session.code}/runs?**`, async (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ runs }) }));
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let command: Record<string, unknown> | undefined;
  await page.route(`**/api/rooms/${fixture.session.code}/runs/revoke-run`, async (route) => {
    command = route.request().postDataJSON() as Record<string, unknown>;
    await gate;
    runs = [{ ...runs[0], state: "cancelled", allowedActions: [] }, runs[1]];
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ run: runs[0] }) });
  });
  await page.goto(`/posts/${fixture.slug}`);

  const rows = page.getByTestId("run-row");
  await expect(rows).toHaveCount(2);
  await rows.first().getByRole("button", { name: "연결 권한 해제" }).click();
  const dialog = page.getByRole("dialog", { name: "연결 권한 해제" });
  await expect(dialog).toContainText("연결 파일을 다시 받아야 참여할 수 있어요.");
  await dialog.getByRole("button", { name: "연결 권한 해제" }).click();
  await expect(rows.first()).toContainText("적용 중");
  for (const button of await rows.first().getByRole("button").all()) await expect(button).toBeDisabled();
  await expect(rows.nth(1).getByRole("button", { name: "실행 다시 시도" })).toBeEnabled();
  await expect(page.getByTestId("live-office-cat").first()).toHaveAttribute("data-state", "working");
  release!();
  await expect(rows.first()).toHaveAttribute("data-state", "cancelled");
  expect(command).toMatchObject({ action: "revoke", expectedVersion: 4, expectedFence: 3 });
  await expect(page.getByTestId("live-office-cat").first()).toHaveAttribute("data-state", "working");

  presence = "failed";
  await expect.poll(async () => ({
    label: await page.getByTestId("agent-presence").first().innerText(),
    office: await page.getByTestId("live-office-cat").first().getAttribute("data-state"),
  })).toEqual({ label: "실패", office: "error" });
});

test("contract and identity surfaces contain long hostile content at every locked width", async ({ page }) => {
  test.setTimeout(60_000);
  const fixture = await hostRoom(page, "phase3-volume");
  const workspaceLabel = `<img src=x>${"긴이름".repeat(9)}`.slice(0, 40);
  const speechBody = `<script>bad()</script>${"발화 본문 ".repeat(12)}`;
  await routeRoom(page, fixture, {}, [], { messages: [{ id: "hostile-speech", memberId: fixture.memberId, authorName: fixture.session.name, body: speechBody, speechKind: "review" }] });
  await routeConsent(page, fixture, true, workspaceLabel);
  await routeAgents(page, fixture, () => [agent(fixture, "waiting", { preflight: { codexAvailable: true, nodeSupported: true, loginPresent: false, connectorSupported: true } })]);
  const proposalText = `<a href="https://evil.invalid">${"긴 역할 제안 ".repeat(20)}</a>`;
  const proposals = Array.from({ length: 50 }, (_, index) => ({ id: `proposal-${index}`, proposerMemberId: fixture.memberId, ownerMemberId: fixture.memberId, role: `${index} ${proposalText}`, taskTitle: `${index} ${"긴 작업 ".repeat(20)}`, acceptanceCriteria: "검증", turnIndex: 6 }));
  await routeRoleContract(page, fixture, () => ({ id: "volume-contract", state: "proposed", version: 1, turnsUsed: 6, maxTurns: 6, proposals, terminalReason: null, allowedActions: ["ratify", "reject"] }));
  await page.goto(`/posts/${fixture.slug}`);
  await page.getByTestId("agent-identity").first().locator("summary").click();
  await expect(page.getByTestId("agent-identity").first()).toContainText(workspaceLabel);
  await expect(page.getByTestId("role-proposals").locator("li")).toHaveCount(50);
  const sideCards = page.locator(".live-side > article");
  const roleIndex = await sideCards.evaluateAll((cards) => cards.findIndex((card) => card.getAttribute("data-testid") === "role-contract"));
  const taskIndex = await sideCards.evaluateAll((cards) => cards.findIndex((card) => card.textContent?.includes("작업 퀘스트")));
  expect(taskIndex).toBe(roleIndex + 1);
  await expect(page.locator("a[href='https://evil.invalid']")).toHaveCount(0);
  await expect(page.locator(".live-messages script")).toHaveCount(0);
  await expect(page.locator("img[src='x']")).toHaveCount(0);
  await expect(page.getByTestId("speech-body")).toHaveText(speechBody);

  for (const width of [320, 760, 1180]) {
    await page.setViewportSize({ width, height: 820 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    for (const button of await page.getByTestId("role-contract").getByRole("button").all()) {
      const box = await button.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  }
  const bounded = await page.getByTestId("role-proposals").evaluate((element) => ({ client: element.clientHeight, scroll: element.scrollHeight }));
  expect(bounded.scroll).toBeGreaterThan(bounded.client);
  expect(bounded.client).toBeLessThanOrEqual(400);
  await page.evaluate(() => { document.documentElement.style.zoom = "2"; });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});
