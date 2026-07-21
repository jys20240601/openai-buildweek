import { expect, request as playwrightRequest, test, type APIRequestContext, type Page } from "@playwright/test";
import { deriveCollaborationProjection, type CollaborationProjection } from "../src/lib/collab-projection";

type Fixture = {
  clients: APIRequestContext[];
  host: APIRequestContext;
  member: APIRequestContext;
  code: string;
  slug: string;
  hostToken: string;
  memberToken: string;
  memberId: string;
  hostLogin: string;
};

const baseURL = "http://127.0.0.1:3107";
const headers = (token: string) => ({ Authorization: `Bearer ${token}` });
const postInput = (title: string, category = "소프트웨어 개발") => ({
  title,
  goal: "Show one canonical collaboration projection on every surface.",
  currentResult: "The public board and room are available.",
  stuckPoint: "Surface-local progress can disagree after navigation.",
  neededHelp: "Verify the same stored facts everywhere.",
  doneWhen: "Refreshes and accounts show the same projection.",
  license: "MIT",
  category,
  difficulty: "어려움",
});

async function context() {
  return playwrightRequest.newContext({ baseURL });
}

async function login(client: APIRequestContext, loginName: string, displayName: string) {
  const response = await client.post("/api/auth/test-login", { data: { login: loginName, displayName } });
  expect(response).toBeOK();
}

async function createPost(client: APIRequestContext, title: string, category?: string) {
  const response = await client.post("/api/posts", { data: postInput(title, category) });
  expect(response.status()).toBe(201);
  return String((await response.json()).post.slug);
}

async function roomFixture(label: string): Promise<Fixture> {
  const unique = `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`.toLowerCase();
  const host = await context();
  const member = await context();
  const hostLogin = `host-${unique}`.slice(0, 39);
  await login(host, hostLogin, "Cross Surface Host");
  const slug = await createPost(host, `사용자 원문 ${unique}`, "AI·데이터");
  const hostJoin = await host.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
  expect(hostJoin).toBeOK();
  const hostPayload = await hostJoin.json();
  await login(member, `member-${unique}`.slice(0, 39), "Cross Surface Member");
  const memberJoin = await member.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
  expect(memberJoin).toBeOK();
  const memberPayload = await memberJoin.json();
  const reviewed = await host.post(`/api/rooms/${hostPayload.room.code}/requests/${memberPayload.member.id}/review`, {
    headers: headers(String(hostPayload.token)),
    data: { decision: "approved", commandId: `approve-${memberPayload.member.id}` },
  });
  expect(reviewed).toBeOK();
  for (const [client, token, owner] of [[host, String(hostPayload.token), "host"], [member, String(memberPayload.token), "member"]] as const) {
    const consent = await client.post(`/api/rooms/${hostPayload.room.code}/workspace-consent`, {
      headers: headers(token),
      data: { workspaceLabel: `Phase 1 ${owner} fixture`, commandId: `consent-${owner}-${unique}` },
    });
    expect(consent.status()).toBe(201);
  }
  return {
    clients: [host, member],
    host,
    member,
    code: String(hostPayload.room.code),
    slug,
    hostToken: String(hostPayload.token),
    memberToken: String(memberPayload.token),
    memberId: String(memberPayload.member.id),
    hostLogin,
  };
}

async function completeRequiredWork(fixture: Fixture) {
  const created = await fixture.host.post(`/api/rooms/${fixture.code}/tasks`, {
    headers: headers(fixture.hostToken),
    data: {
      ownerMemberId: fixture.memberId,
      title: "Canonical projection task",
      acceptanceCriteria: "An approved artifact proves the result.",
      dependencyIds: [],
      requiredWeight: 5,
      commandId: `create-${fixture.slug}`,
    },
  });
  expect(created.status()).toBe(201);
  const taskId = String((await created.json()).task.id);
  const transition = (toState: string, expectedVersion: number, commandId: string) => fixture.member.patch(
    `/api/rooms/${fixture.code}/tasks/${taskId}`,
    { headers: headers(fixture.memberToken), data: { toState, expectedVersion, commandId } },
  );
  expect(await transition("in_progress", 1, `start-${fixture.slug}`)).toBeOK();
  const artifact = await fixture.member.post(`/api/rooms/${fixture.code}/artifacts`, {
    headers: headers(fixture.memberToken),
    data: {
      taskId,
      fileName: "approved-evidence.md",
      mediaType: "text/markdown",
      encoding: "utf8",
      content: "public approved evidence",
      idempotencyKey: `approved-${fixture.slug}`,
    },
  });
  expect(artifact.status()).toBe(201);
  const artifactId = String((await artifact.json()).artifact.id);
  expect(await transition("submitted", 2, `submit-${fixture.slug}`)).toBeOK();
  expect(await fixture.host.post(`/api/rooms/${fixture.code}/artifacts/${artifactId}/review`, {
    headers: headers(fixture.hostToken),
    data: { decision: "approved", evidenceNote: "Independent public verification passed.", evidenceRefs: [], expectedVersion: 1, commandId: `approve-${artifactId}` },
  })).toBeOK();
  expect(await fixture.host.post(`/api/rooms/${fixture.code}/artifacts/${artifactId}/publication`, {
    headers: headers(fixture.hostToken),
    data: { decision: "publish", note: "Human-selected public evidence.", limitations: "Small-room fixture only.", expectedArtifactVersion: 1, expectedDecisionVersion: 0, commandId: `publish-${artifactId}` },
  })).toBeOK();
  const approved = await fixture.host.patch(`/api/rooms/${fixture.code}/tasks/${taskId}`, {
    headers: headers(fixture.hostToken),
    data: { toState: "approved", expectedVersion: 3, commandId: `approve-${fixture.slug}` },
  });
  expect(approved).toBeOK();

  const privateArtifact = await fixture.member.post(`/api/rooms/${fixture.code}/artifacts`, {
    headers: headers(fixture.memberToken),
    data: {
      fileName: "private-rejected.md",
      mediaType: "text/markdown",
      encoding: "utf8",
      content: "must not be public",
      idempotencyKey: `private-${fixture.slug}`,
    },
  });
  expect(privateArtifact.status()).toBe(201);
  const privateArtifactId = String((await privateArtifact.json()).artifact.id);
  expect(await fixture.host.post(`/api/rooms/${fixture.code}/artifacts/${privateArtifactId}/review`, {
    headers: headers(fixture.hostToken),
    data: { decision: "revision_requested", evidenceNote: "Private revision request.", evidenceRefs: [], expectedVersion: 1, commandId: `reject-${privateArtifactId}` },
  })).toBeOK();

  const room = await fixture.host.get(`/api/rooms/${fixture.code}`, { headers: headers(fixture.hostToken) });
  expect(room).toBeOK();
  return { projection: (await room.json()).room.projection as CollaborationProjection, privateArtifactId };
}

async function projectionValue(page: Page, testId: string) {
  const panel = page.getByTestId(testId);
  await expect(panel).toBeVisible();
  return panel.getAttribute("data-projection");
}

test("canonical zero, partial, task-100, and fully gated fixtures keep exact gate semantics", () => {
  const fixtures = [
    deriveCollaborationProjection({ tasks: [], artifacts: [], hostPublished: false }),
    deriveCollaborationProjection({
      tasks: [{ id: "task-a", status: "approved", requiredWeight: 1 }, { id: "task-b", status: "in_progress", requiredWeight: 3 }],
      artifacts: [],
      hostPublished: false,
    }),
    deriveCollaborationProjection({
      tasks: [{ id: "task-a", status: "approved", requiredWeight: 1 }],
      artifacts: [{ id: "artifact-a", taskId: "task-a", status: "approved", independentlyReviewed: false }],
      hostPublished: false,
    }),
    deriveCollaborationProjection({
      tasks: [{ id: "task-a", status: "approved", requiredWeight: 1 }],
      artifacts: [{ id: "artifact-a", taskId: "task-a", status: "approved", independentlyReviewed: true }],
      hostPublished: true,
    }),
  ];
  expect(fixtures.map(({ progress, completionState, unmetGates }) => ({ progress, completionState, unmetGates }))).toEqual([
    { progress: 0, completionState: "incomplete", unmetGates: ["required_tasks", "required_artifact", "independent_review", "host_publication"] },
    { progress: 25, completionState: "incomplete", unmetGates: ["required_tasks", "required_artifact", "independent_review", "host_publication"] },
    { progress: 100, completionState: "incomplete", unmetGates: ["required_artifact", "independent_review", "host_publication"] },
    { progress: 100, completionState: "complete", unmetGates: [] },
  ]);
});

test("board chrome persists locale without translating user content and paginates newest work", async ({ page }) => {
  const unique = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  await login(page.request, `pager-${unique}`.slice(0, 39), "Pagination Account");
  const slugs: string[] = [];
  for (let index = 1; index <= 14; index += 1) {
    slugs.push(await createPost(page.request, `원문 보존 ${unique} ${String(index).padStart(2, "0")}`, index === 14 ? "보안·신뢰" : "소프트웨어 개발"));
  }

  await page.goto("/");
  await expect(page.locator("[data-board-card]")).toHaveCount(12);
  await expect(page.locator(`[data-post-slug="${slugs.at(-1)}"]`)).toContainText(`원문 보존 ${unique} 14`);
  await expect(page.getByTestId("category-label").filter({ hasText: "Security 🔐" })).toBeVisible();
  await expect(page.locator("[data-feature-rank]")).toHaveCount(10);
  await expect(page.locator('[data-feature-rank="1"]')).toHaveClass(/rank-strong/);
  await expect(page.locator('[data-feature-rank="4"]')).toHaveClass(/rank-muted/);

  const brandSize = await page.getByTestId("site-brand").evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize));
  const navSize = await page.locator(".site-nav a").first().evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize));
  expect(brandSize).toBeGreaterThan(navSize);
  await expect(page.getByTestId("github-mark")).toBeVisible();
  await expect(page.getByTestId("account-id")).toHaveText(`@${`pager-${unique}`.slice(0, 39)}`);

  await page.getByTestId("locale-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator(`[data-post-slug="${slugs.at(-1)}"]`)).toContainText(`원문 보존 ${unique} 14`);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  expect(await page.evaluate(() => localStorage.getItem("wedig:locale"))).toBe("en");

  await page.getByRole("link", { name: "2", exact: true }).last().click();
  await expect(page).toHaveURL(/\?page=2$/);
  await expect(page.locator('[data-current-page="2"]')).toBeVisible();
  await page.goto("/?page=999");
  await expect(page.locator("[data-current-page]")).toHaveAttribute("data-current-page", /\d+/);
});

test("board, post, and office serialize one projection across refresh and accounts", async ({ page }) => {
  const fixture = await roomFixture("cross-surface");
  try {
    const { projection } = await completeRequiredWork(fixture);
    expect(projection).toMatchObject({
      progress: 100,
      completionState: "complete",
      publicationReady: true,
      complete: true,
      gates: {
        tasksApproved: true,
        requiredArtifactApproved: true,
        independentReviewApproved: true,
        hostPublished: true,
      },
      unmetGates: [],
    });

    await login(page.request, fixture.hostLogin, "Cross Surface Host");
    await page.goto("/");
    await page.getByRole("button", { name: "AI/Data 🤖" }).click();
    const boardProjection = await page.locator(`[data-post-slug="${fixture.slug}"]`).getByTestId("projection-board").getAttribute("data-projection");
    expect(boardProjection).toBe(JSON.stringify(projection));

    await page.goto(`/posts/${fixture.slug}`);
    const values = [await projectionValue(page, "projection-post"), await projectionValue(page, "projection-office")];
    expect(values).toEqual(Array(values.length).fill(boardProjection));

    await page.reload();
    expect(await projectionValue(page, "projection-post")).toBe(boardProjection);
    await login(page.request, `observer-${fixture.slug}`.slice(0, 39), "Second Account");
    await page.goto(`/posts/${fixture.slug}`);
    expect(await projectionValue(page, "projection-post")).toBe(boardProjection);
  } finally {
    await Promise.all(fixture.clients.map((client) => client.dispose()));
  }
});

test("an accepted live mutation updates post office progress and artifact projections without reload", async ({ page }) => {
  test.setTimeout(120_000);
  const fixture = await roomFixture("live-projection");
  try {
    await login(page.request, fixture.hostLogin, "Cross Surface Host");
    await page.goto(`/posts/${fixture.slug}`);
    await page.getByRole("button", { name: "협업 참여" }).click();
    await expect(page.getByTestId("live-room")).toHaveAttribute("data-membership", "active");
    await page.locator('[data-tab="progress"]').click();
    await expect(page.locator("#post-panel-progress")).toBeVisible();
    const { projection } = await completeRequiredWork(fixture);
    const expected = JSON.stringify(projection);
    await expect(page.getByTestId("projection-post")).toHaveAttribute("data-projection", expected, { timeout: 15_000 });
    await expect(page.locator('[data-tab="progress"]')).toContainText(`${projection.progress}%`);
    await expect(page.locator(".progress-stats article").filter({ hasText: "승인 작업" }).locator("strong")).toHaveText(String(projection.task.approvedCount));
    await page.locator('[data-tab="artifacts"]').click();
    expect(await projectionValue(page, "projection-artifacts")).toBe(expected);
  } finally {
    await Promise.all(fixture.clients.map((client) => client.dispose()));
  }
});

test("Results, artifacts, and My Dig Site preserve equality and public approval privacy", async ({ page }) => {
  const fixture = await roomFixture("result-surface");
  try {
    const { projection, privateArtifactId } = await completeRequiredWork(fixture);
    const expected = JSON.stringify(projection);
    const publicArtifacts = await fixture.host.get(`/api/posts/${fixture.slug}/artifacts`);
    expect(publicArtifacts).toBeOK();
    const publicPayload = await publicArtifacts.json();
    expect(publicPayload.scope).toBe("public");
    expect(publicPayload.artifacts).toHaveLength(1);
    expect(publicPayload.artifacts[0].fileName).toBe("approved-evidence.md");
    expect(await fixture.host.get(`/api/posts/${fixture.slug}/artifacts/${privateArtifactId}`)).not.toBeOK();

    await login(page.request, fixture.hostLogin, "Cross Surface Host");
    await page.goto("/");
    await page.getByRole("button", { name: "AI/Data 🤖" }).click();
    const values = [await page.locator(`[data-post-slug="${fixture.slug}"]`).getByTestId("projection-board").getAttribute("data-projection")];
    await page.goto(`/posts/${fixture.slug}`);
    values.push(await projectionValue(page, "projection-post"), await projectionValue(page, "projection-office"));
    await page.locator('[data-tab="artifacts"]').click();
    values.push(await projectionValue(page, "projection-artifacts"));
    await expect(page.getByText("approved-evidence.md")).toBeVisible();
    await expect(page.getByText("private-rejected.md")).toHaveCount(0);

    await page.goto(`/posts/${fixture.slug}/result`);
    values.push(await projectionValue(page, "projection-results"), await projectionValue(page, "projection-artifacts"));
    await expect(page.getByText("approved-evidence.md")).toBeVisible();
    await expect(page.getByText("private-rejected.md")).toHaveCount(0);
    await page.goto("/me");
    values.push(await page.locator(`[data-post-slug="${fixture.slug}"]`).getByTestId("projection-my-page").getAttribute("data-projection"));
    expect(values).toEqual(Array(values.length).fill(expected));

    await page.reload();
    expect(await page.locator(`[data-post-slug="${fixture.slug}"]`).getByTestId("projection-my-page").getAttribute("data-projection")).toBe(expected);
    await login(page.request, `observer-${fixture.slug}`.slice(0, 39), "Second Account");
    await page.goto(`/posts/${fixture.slug}/result`);
    expect(await projectionValue(page, "projection-results")).toBe(expected);
    await expect(page.getByText("private-rejected.md")).toHaveCount(0);
  } finally {
    await Promise.all(fixture.clients.map((client) => client.dispose()));
  }
});

test("My Dig Site shows only real owner cards with a clamped twelve-item URL pager", async ({ page }) => {
  const unique = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  await login(page.request, `my-${unique}`.slice(0, 39), "My Pagination Account");
  const slugs: string[] = [];
  for (let index = 1; index <= 13; index += 1) slugs.push(await createPost(page.request, `내 포스팅 ${unique} ${index}`));

  await page.goto("/me");
  await expect(page.getByTestId("my-post-list").locator("[data-post-slug]")).toHaveCount(12);
  await expect(page.getByText("참여한 작업")).toHaveCount(0);
  await expect(page.getByText("결과물", { exact: true })).toHaveCount(0);
  await page.goto("/me?page=999");
  await expect(page.locator('[data-current-page="2"]')).toBeVisible();
  await expect(page.getByTestId("my-post-list").locator("[data-post-slug]")).toHaveCount(1);
  await expect(page.locator(`[data-post-slug="${slugs[0]}"]`)).toBeVisible();
  await page.goto("/me?page=-4");
  await expect(page.locator('[data-current-page="1"]')).toBeVisible();

  await login(page.request, `single-${unique}`.slice(0, 39), "Single Post Account");
  await createPost(page.request, `한 페이지 ${unique}`);
  await page.goto("/me");
  await expect(page.getByTestId("my-pagination")).toHaveCount(0);
});
