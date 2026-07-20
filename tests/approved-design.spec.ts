import { expect, test } from "@playwright/test";

const postPath = "/posts/repair-public-notice-summary";

test("승인된 데스크톱 게시판 프레임과 상세 탭을 표시한다", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/");
  await expect(page.locator(".side-cats img")).toHaveCount(2);
  await expect(page.locator(".side-cats img").first()).toHaveAttribute("src", "/assets/mole-side-v1.png");
  await expect(page.locator(".side-cats").first()).toBeVisible();
  await expect(page.locator(".home-layout")).toBeVisible();
  await expect(page.locator(".home-sidebar")).toBeVisible();
  await expect(page.locator(".start-dig-card")).toContainText("새 삽질 시작하기");
  await expect(page.locator(".start-dig-card img")).toHaveAttribute("src", "/assets/agents/wedig-office-moles-v1/yellow-helmet.png");
  await expect(page.locator(".post-card").first()).toHaveCSS("border-top-width", "2px");
  await expect(page.locator("body")).toHaveCSS("font-family", /Galmuri11/);

  await page.goto(postPath);
  await expect(page.locator(".post-author-row")).toBeVisible();
  await expect(page.locator(".detail-tabs [role=tab]")).toHaveCount(4);
  await expect(page.locator(".pixel-office")).toHaveCSS("height", "440px");
  await expect(page.locator(".pixel-office")).toHaveCSS("background-image", /mine-office-v1\.png/);
  expect(await page.request.get("/assets/office/mine-office-v1.png")).toBeOK();
  await page.getByRole("tab", { name: /전체 아웃라인/ }).click();
  await expect(page.locator(".outline-layout")).toBeVisible();
  await page.getByRole("tab", { name: /진행률/ }).click();
  await expect(page.locator(".progress-stats article")).toHaveCount(3);
});

test("390px 모바일에서 한 열 게시판과 스크롤 탭을 유지한다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator(".side-cats").first()).toBeHidden();
  await expect(page.locator(".home-ranking")).toBeHidden();
  await expect(page.locator(".start-dig-card")).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.goto(postPath);
  await expect(page.locator(".pixel-office")).toHaveCSS("height", "240px");
  const tabs = page.locator(".detail-tabs");
  await expect.poll(() => tabs.evaluate((element) => element.scrollWidth >= element.clientWidth)).toBe(true);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
