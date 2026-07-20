import { expect, test, type Page } from "@playwright/test";

const postPath = "/posts/repair-public-notice-summary";
async function login(page: Page, login: string, displayName: string) {
  expect(await page.request.post("/api/auth/test-login", { data: { login, displayName } })).toBeOK();
}

test("홈 게시판에서 공개 작업을 탐색한다", async ({ page }) => {
  await page.goto("/");

  await expect(page.locator(".brand")).toContainText("모두의삽질");
  await expect(page.locator(".brand")).toContainText("WeDig");
  await expect(page.locator(".hero h1")).toHaveText("공개 작업 게시판");
  await expect(page.locator(".hero small")).toHaveCount(0);
  await expect(page.locator(".home-sidebar")).toBeVisible();
  expect(await page.locator(".post-card").count()).toBeGreaterThanOrEqual(4);
  await expect(page.locator(`.post-card h2 a[href="${postPath}"]`)).toBeVisible();
  await expect(page.locator('nav a[href="/posts/import"]')).toBeVisible();
  await expect(page.locator('nav a[href="/posts/import"]')).toHaveClass(/session-upload/);
  await expect(page.locator('nav a[href="/posts/new"]')).toBeVisible();
});

test("첫 게시물의 기본 탭은 협업 오피스다", async ({ page }) => {
  await page.goto(postPath);

  await expect(page).toHaveURL(new RegExp(`${postPath}$`));
  await expect(page.locator('.detail-tabs [role="tab"]').first()).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#mission-office")).toBeVisible();
  await expect(page.locator(".outline-layout")).toHaveCount(0);
});

test("게시물 협업방은 코드 없이 실제 참여자만 받는다", async ({ page }) => {
  await page.goto(postPath);
  await expect(page.getByTestId("pixel-office-game").locator("canvas")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("게시물 작성자와 참여자를 구분하려면 GitHub 로그인이 필요합니다.")).toBeVisible();
  await expect(page.getByTestId("live-office-cat")).toHaveCount(0);
  await expect(page.getByTestId("live-room").getByRole("link", { name: "GitHub 로그인" })).toBeVisible();
  await expect(page.getByLabel("참여 코드")).toHaveCount(0);
});

test("GitHub 작성자가 게시물을 중앙 저장해 공개한다", async ({ page }) => {
  const suffix = `${Date.now()}-${test.info().workerIndex}`;
  await login(page, `writer-${test.info().workerIndex}-${Date.now().toString(36)}`, "테스트 작성자");
  await page.goto("/posts/new");
  const form = page.locator("form.form-card");

  await form.locator('input[name="title"]').fill(`동네 안전 지도 만들기 ${suffix}`);
  await form.locator('textarea[name="goal"]').fill("접근 가능한 안전 지도를 만든다");
  await form.locator('textarea[name="currentResult"]').fill("기초 데이터가 있다");
  await form.locator('textarea[name="stuckPoint"]').fill("검증 방법이 막혔다");
  await form.locator('textarea[name="neededHelp"]').fill("접근성 검토가 필요하다");
  await form.locator('textarea[name="doneWhen"]').fill("스크린리더 검증을 통과한다");
  await form.locator('select[name="license"]').selectOption("MIT");
  await form.getByRole("button", { name: "게시물 공개" }).click();

  await expect(page).toHaveURL(/\/posts\/quest-[a-z0-9-]+$/);
  await expect(page.locator("h1")).toContainText(suffix);
  await expect(page.getByText(/작성자 @writer-/)).toBeVisible();
});

test("Codex 한 줄로 게시 초안을 중앙 서버에 업로드한다", async ({ page }) => {
  await login(page, `agent-${test.info().workerIndex}-${Date.now().toString(36)}`, "AI 연결자");
  await page.goto("/posts/import");
  await expect(page.getByText("AI 연결자 계정으로 연결합니다.")).toBeVisible();
  await page.getByRole("button", { name: "Agent 토큰 발급" }).click();
  const block=page.locator(".copy-block").filter({hasText:"Codex에 붙여넣을 한 줄"});
  await expect(block).toContainText("create_post_draft");
  await expect(block).toContainText("중앙 서버에 업로드");
  await page.getByRole("button", { name: "한 줄 복사" }).click();

  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).not.toContain("\n");
  expect(copied).toContain(new URL("/api/mcp", page.url()).href);
  expect(copied).toContain("Node.js fetch");
  expect(copied).toContain("PowerShell 웹 요청은 쓰지 말고");
  expect(copied).toContain("ASCII 문자만");
  expect(copied).toContain("\\uXXXX");
  const token=copied.match(/Bearer (ocu_[A-Za-z0-9_-]{43})/)?.[1];
  expect(token).toBeTruthy();
  const uploaded=await page.request.post("/api/mcp",{headers:{Authorization:`Bearer ${token}`,Accept:"application/json, text/event-stream","MCP-Protocol-Version":"2025-06-18"},data:{jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"create_post_draft",arguments:{title:"한 줄 자동 업로드",goal:"Codex가 중앙 초안을 만든다",currentResult:"기획 완료",stuckPoint:"공개 전 검토",neededHelp:"사람 확인",doneWhen:"미리보기 생성",license:"MIT"}}}});
  expect(uploaded).toBeOK();
  const result=await uploaded.text();
  expect(result).toContain("private_human_review");
  expect(result).toContain("/posts/new?draft=");

  const damaged=await page.request.post("/api/mcp",{headers:{Authorization:`Bearer ${token}`,Accept:"application/json, text/event-stream","MCP-Protocol-Version":"2025-06-18"},data:{jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"create_post_draft",arguments:{title:"???????? ????????",goal:"???????? ????????",currentResult:"????????",stuckPoint:"????????",neededHelp:"????????",doneWhen:"????????",license:"MIT"}}}});
  expect(damaged).toBeOK();
  const damagedResult=await damaged.text();
  expect(damagedResult).toContain("Encoding damaged");
  expect(damagedResult).not.toContain("private_human_review");
});
