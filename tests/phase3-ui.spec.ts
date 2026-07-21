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

async function routeRoom(page: Page, fixture: Fixture, memberOverrides: Record<string, unknown> = {}, extraMembers: Array<Record<string, unknown>> = []) {
  const member = { ...(fixture.room.members as Array<Record<string, unknown>>)[0], agentState: "working", ...memberOverrides };
  const room = { ...fixture.room, me: member, members: [member, ...extraMembers], tasks: [], messages: [], artifacts: [], joinRequests: [] };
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

async function routeConsent(page: Page, fixture: Fixture, initialGranted = true) {
  let granted = initialGranted;
  const capabilitySecret = `ocw_${"a".repeat(43)}`;
  await page.route(`**/api/rooms/${fixture.session.code}/workspace-consent`, async (route: Route) => {
    const method = route.request().method();
    if (method === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ consent: granted ? { granted: true, workspaceLabel: "judge-demo" } : { granted: false } }) });
    if (method === "POST") {
      granted = true;
      const input = route.request().postDataJSON() as { workspaceLabel: string };
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ consent: { granted: true, workspaceLabel: input.workspaceLabel }, capabilitySecret }) });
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
    disconnected: { label: "연결 끊김", office: "idle", online: false },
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
  await routeAgents(page, fixture, () => [agent(fixture, "working")]);
  await page.addInitScript(() => localStorage.setItem("wedig:locale", "en"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/posts/${fixture.slug}`);
  await expect(page.getByTestId("agent-identity").first()).toContainText("Verified");
  await expect(page.getByTestId("agent-presence").first()).toHaveText("Working");
  await expect(page.getByTestId("verified-marker").first()).toHaveCSS("background-color", "rgb(200, 241, 105)");
  await expect(page.getByTestId("self-reported-model").first()).not.toHaveCSS("background-color", "rgb(200, 241, 105)");

  const i18n = await readFile("src/lib/i18n.ts", "utf8");
  for (const key of ["preflightHeading", "identityHeading", "consentHeading", "presenceWaiting", "presenceWorking", "presenceStale", "presenceDisconnected", "presenceFailed", "presenceCompleted"]) {
    expect(i18n.match(new RegExp(`${key}:`, "g"))?.length).toBe(2);
  }
  const css = await readFile("src/app/live-room.css", "utf8");
  expect(css).toMatch(/prefers-reduced-motion:reduce[\s\S]*live-office-cat\[data-state=working\]/);
});
