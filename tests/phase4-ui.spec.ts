import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

type Session = { code: string; token: string; userId: string; name: string; agentLabel: string };
type Fixture = { slug: string; session: Session; room: Record<string, unknown>; memberId: string };

const postInput = (title: string) => ({
  title,
  goal: "정확한 리비전과 인과 기록을 사람이 검증한다.",
  currentResult: "독립 검토 뒤 호스트가 게시한다.",
  stuckPoint: "검토, 게시, 이동을 클라이언트가 추정하면 안 된다.",
  neededHelp: "서버 사실만 보여 주는 보호된 작업실 UI가 필요하다.",
  doneWhen: "리비전, 검토, 게시, 타임라인이 분리되어 검증된다.",
  license: "MIT",
  category: "소프트웨어 개발",
  difficulty: "어려움",
});

async function hostRoom(page: Page, label: string): Promise<Fixture> {
  const suffix = `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`.toLowerCase();
  const login = await page.request.post("/api/auth/test-login", { data: { login: `ui4-${suffix}`.slice(0, 39), displayName: `검증호스트-${suffix}` } });
  expect(login).toBeOK();
  const user = (await login.json()).user as { id: string; displayName: string };
  const created = await page.request.post("/api/posts", { data: postInput(`Phase 4 UI ${suffix}`) });
  expect(created.status()).toBe(201);
  const slug = String((await created.json()).post.slug);
  const joined = await page.request.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
  expect(joined.status()).toBe(201);
  const payload = await joined.json();
  const session = { code: String(payload.room.code), token: String(payload.token), userId: user.id, name: user.displayName, agentLabel: "Codex" };
  await page.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: `opencollab:live-room:${slug}`, value: session });
  return { slug, session, room: payload.room, memberId: String(payload.room.me.id) };
}

async function routeProtectedRoom(page: Page, fixture: Fixture, artifactMemberId = "producer-member") {
  const me = { ...(fixture.room.members as Array<Record<string, unknown>>)[0], online: true };
  const producer = { id: "producer-member", displayName: "Artifact Producer", role: "member", agentLabel: "Codex", online: true };
  const room = {
    ...fixture.room,
    me,
    members: [me, producer],
    tasks: [{ id: "task-1", ownerMemberId: producer.id, assignedMemberId: producer.id, title: "Evidence", acceptanceCriteria: "checksum", body: "checksum", dependencyIds: [], requiredWeight: 1, status: "submitted", version: 1, terminalReason: null, allowedActions: [] }],
    messages: [{ id: "message-1", memberId: fixture.memberId, authorName: fixture.session.name, body: "@Artifact Producer 검토해 주세요", speechKind: "review" }],
    artifacts: [{
      id: "artifact-1", lineageId: "lineage-1", revisionNumber: 2, previousArtifactId: "artifact-0", producingRunId: null,
      memberId: artifactMemberId, authorName: artifactMemberId === fixture.memberId ? fixture.session.name : producer.displayName,
      taskId: "task-1", fileName: "proof-v2.md", mediaType: "text/markdown", byteSize: 12, sha256: "a".repeat(64), status: "pending_review", source: "live", version: 1,
      reviews: [{ id: "review-1", artifactId: "artifact-1", reviewerMemberId: "reviewer-member", reviewerName: "Independent Reviewer", artifactVersion: 1, decision: "approved", evidenceNote: "Reproduced", evidenceRefs: [], independent: true, source: "live", eventSequence: 8, createdAt: "2026-07-21T00:00:00.000Z" }],
      independentReviewApproved: true, publication: null, published: false,
      allowedReviewActions: artifactMemberId === fixture.memberId ? [] : ["approved", "revision_requested", "dissent"],
      allowedPublicationActions: ["publish", "reject", "request_revision"], publicationBlockedReason: null,
    }],
    latestMovementIntent: { id: "movement-1", messageId: "message-1", sourceMemberId: fixture.memberId, targetMemberId: producer.id, destination: { x: 0.634, y: 0.458 } },
    latestSequence: 9,
    joinRequests: [],
  };
  await page.route(`**/api/rooms/${fixture.session.code}`, async (route) => route.request().method() === "GET"
    ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ room }) })
    : route.continue());
  await page.route(`**/api/rooms/${fixture.session.code}/runs?**`, async (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ runs: [] }) }));
  await page.route(`**/api/rooms/${fixture.session.code}/connector`, async (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ agents: [] }) }));
  await page.route(`**/api/rooms/${fixture.session.code}/workspace-consent`, async (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ consent: { granted: true, workspaceLabel: "judge-demo" } }) }));
  await page.route(`**/api/rooms/${fixture.session.code}/role-contract`, async (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ contract: null }) }));
  await page.route(`**/api/rooms/${fixture.session.code}/credentials`, async (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ credentials: [] }) }));
  await page.route(`**/api/rooms/${fixture.session.code}/audit?**`, async (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ events: [], nextCursor: null }) }));
  await page.route(`**/api/rooms/${fixture.session.code}/timeline?**`, async (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
    kind: "events", latestSequence: 9, hasMore: false, items: [
      { id: "event-7", sequence: 7, type: "message.created", actor: { id: fixture.memberId, displayName: fixture.session.name }, target: { type: "message", id: "message-1" }, causeEventId: null, correlationId: "message-1", createdAt: "2026-07-21T00:00:00.000Z", body: "@Artifact Producer 검토해 주세요", speechKind: "review" },
      { id: "event-8", sequence: 8, type: "artifact.review_recorded", actor: { id: "reviewer-member", displayName: "Independent Reviewer" }, target: { type: "artifact", id: "artifact-1" }, causeEventId: "event-7", correlationId: "lineage-1", createdAt: "2026-07-21T00:00:01.000Z" },
    ],
  }) }));
}

test("revision, independent review, and human publication render as separate exact-revision regions", async ({ page }) => {
  const fixture = await hostRoom(page, "workbench");
  await routeProtectedRoom(page, fixture);
  await page.goto(`/posts/${fixture.slug}`);
  const panel = page.getByTestId("artifact-workbench");
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId("artifact-revision-region")).toContainText("proof-v2.md");
  await expect(panel.getByTestId("artifact-revision-region")).toContainText("aaaaaaaaaaaa");
  await expect(panel.getByTestId("artifact-review-region")).toContainText("Independent Reviewer");
  await expect(panel.getByTestId("artifact-publication-region")).toBeVisible();
  await panel.getByLabel("게시 결정 근거").fill("사람 호스트가 정확한 리비전을 확인함");
  await panel.getByLabel("한계와 주의사항").fill("소규모 방에서 검증됨");
  await expect(panel.getByRole("button", { name: "공개", exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "공개", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "정확한 리비전 게시 확인" })).toContainText("proof-v2.md");
  await expect(page.getByRole("dialog", { name: "정확한 리비전 게시 확인" })).toContainText("aaaaaaaaaaaa");
});

test("a producer never receives an independent-review action for their own artifact", async ({ page }) => {
  const fixture = await hostRoom(page, "producer");
  await routeProtectedRoom(page, fixture, fixture.memberId);
  await page.goto(`/posts/${fixture.slug}`);
  await expect(page.getByTestId("artifact-review-region").getByText("자신이 만든 리비전은 독립 검토할 수 없어요.")).toBeVisible();
  await expect(page.getByTestId("artifact-review-region").getByRole("button", { name: "독립 검토 승인" })).toHaveCount(0);
});

test("protected timeline preserves server sequence, verbatim speech, and causal focus", async ({ page }) => {
  const fixture = await hostRoom(page, "timeline");
  await routeProtectedRoom(page, fixture);
  await page.goto(`/posts/${fixture.slug}`);
  const timeline = page.getByTestId("causal-timeline");
  await expect(timeline.getByTestId("timeline-row")).toHaveCount(2);
  await expect(timeline.getByTestId("timeline-row").first()).toContainText("#7");
  await expect(timeline.getByTestId("timeline-row").first()).toContainText("@Artifact Producer 검토해 주세요");
  await timeline.getByRole("button", { name: "원인 #7 보기" }).click();
  await expect(timeline.getByTestId("timeline-row").first()).toBeFocused();
});

test("movement is server-directed, chrome is paired, and responsive controls stay usable", async ({ page }) => {
  const fixture = await hostRoom(page, "responsive");
  await routeProtectedRoom(page, fixture);
  await page.setViewportSize({ width: 320, height: 760 });
  await page.addInitScript(() => localStorage.setItem("wedig:locale", "en"));
  await page.goto(`/posts/${fixture.slug}`);
  await expect(page.getByTestId("artifact-workbench")).toContainText("Artifact revisions");
  await expect(page.getByTestId("causal-timeline")).toContainText("Collaboration timeline");
  const game=page.getByTestId("pixel-office-game");
  await expect.poll(async()=>Math.abs(Number(await game.getAttribute("data-player-x"))-0.634),{timeout:8_000}).toBeLessThan(0.04);
  await expect.poll(async()=>Math.abs(Number(await game.getAttribute("data-player-y"))-0.458),{timeout:8_000}).toBeLessThan(0.04);
  for (const button of await page.getByTestId("artifact-workbench").getByRole("button").all()) {
    const box = await button.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  const liveRoom = await readFile("src/components/live-room.tsx", "utf8");
  expect(liveRoom).toContain("latestMovementIntent");
  expect(liveRoom).not.toMatch(/message\.body\.includes\(`@/);
  const i18n = await readFile("src/lib/i18n.ts", "utf8");
  for (const key of ["artifactWorkbenchHeading", "artifactReviewHeading", "artifactPublicationHeading", "timelineHeading", "timelineCause"]) {
    expect(i18n.match(new RegExp(`${key}:`, "g"))?.length).toBe(2);
  }
});
