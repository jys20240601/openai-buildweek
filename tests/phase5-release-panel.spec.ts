import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, type Page, type Route } from "@playwright/test";
import { migrateDatabase } from "../src/lib/db";

const slug = "repair-public-notice-summary";
const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3107";
const releaseUrl = `**/api/release?slug=${slug}`;
const versionKeys = ["app", "connector", "node", "codex", "modelPolicy", "schema", "rubric"] as const;
const checkKeys = ["application", "database", "artifactStorage", "connectorCompatibility", "publicOrigin"] as const;

type ReleaseState = "ready" | "partial" | "stale" | "unavailable" | "not_frozen";
type CheckState = "ready" | "failed" | "unknown" | "stale";
type ReleaseFixture = {
  state: ReleaseState;
  releaseId: string | null;
  observedAt: string | null;
  versions: Record<typeof versionKeys[number], string | null>;
  checks: Array<{ key: typeof checkKeys[number] | string; state: CheckState; explanationKey: string }>;
};

const readyFixture = (overrides: Partial<ReleaseFixture> = {}): ReleaseFixture => ({
  state: "ready",
  releaseId: "wedig-a1b2c3d4-build-20260721",
  observedAt: "2026-07-21T12:00:00.000Z",
  versions: {
    app: "1.0.0+a1b2c3d4",
    connector: "1.0.0",
    node: "24.18.0",
    codex: "0.144.6",
    modelPolicy: "codex-room-policy-v1",
    schema: "14",
    rubric: "buildweek-evidence-v1",
  },
  checks: checkKeys.map((key) => ({ key, state: "ready", explanationKey: `${key}.ready` })),
  ...overrides,
});

async function mockRelease(page: Page, fixture: ReleaseFixture | (() => Promise<ReleaseFixture>), status = 200) {
  await page.route(releaseUrl, async (route: Route) => {
    const body = typeof fixture === "function" ? await fixture() : fixture;
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
}

async function openResults(page: Page) {
  await page.goto(`/posts/${slug}/result`);
  return page.getByTestId("release-panel");
}

test("RED phase5 release panel requires missing implementation", async ({ page }) => {
  await mockRelease(page, readyFixture());
  const panel = await openResults(page);
  await expect(panel, "PHASE5_RED_RELEASE_PANEL_EXPECTED").toBeVisible();
  await expect(panel.getByRole("heading", { name: "결과를 만든 배포 버전" })).toBeVisible();
  await expect(panel).toHaveAttribute("data-release-state", "ready");
  await expect(page.locator(".projection-panel")).toHaveCount(1);
});

test("release API fail closed strict projection and evidence relation", async () => {
  const root = path.resolve("test-results", `phase5-release-api-${randomUUID()}`);
  const databasePath = path.join(root, "release.db");
  const manifestPath = path.join(root, "wedig-release.json");
  const readinessPath = path.join(root, "wedig-readiness.json");
  mkdirSync(root, { recursive: true });
  const connection = new DatabaseSync(databasePath);
  try {
    migrateDatabase(connection);
    const now = "2026-07-21T12:00:00.000Z";
    const releaseId = "wedig-a1b2c3d4-build-20260721";
    connection.prepare("INSERT INTO rooms(id,code,title,post_slug,created_at) VALUES(?,?,?,?,?)")
      .run("room-release", "RLS001", "Release room", slug, now);
    connection.prepare(`INSERT INTO members(id,room_id,display_name,role,token_hash,membership_status,last_seen_at,created_at)
      VALUES(?,?,?,?,?,'approved',?,?)`).run("member-release", "room-release", "Release producer", "host", "hash-release", now, now);
    connection.prepare(`INSERT INTO artifacts(id,room_id,member_id,original_name,stored_name,media_type,byte_size,sha256,status,idempotency_key,
      created_at,lineage_id,revision_number,release_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run("artifact-release", "room-release", "member-release", "release.md", "artifact-release.blob", "text/markdown", 7,
        createHash("sha256").update("release").digest("hex"), "pending_review", "artifact-release", now, "artifact-release", 1, releaseId);
    connection.prepare(`INSERT INTO artifact_publication_decisions(id,room_id,artifact_id,host_member_id,artifact_version,decision_version,decision,
      note,limitations,command_id,command_fingerprint,source,created_at) VALUES(?,?,?,?,1,1,'publish',?,?,?,?, 'live',?)`)
      .run("publication-release", "room-release", "artifact-release", "member-release", "Published", "Small rooms", "publish-release", "publish-release", now);

    const manifest = {
      schemaVersion: 1,
      releaseId,
      frozen: true,
      createdAt: now,
      frozenAt: now,
      sourceCommit: "a".repeat(40),
      buildId: "build-20260721",
      versions: readyFixture().versions,
      compatibility: {
        node: ">=22.16.0 <25.0.0",
        codex: ">=0.144.0 <1.0.0",
        connector: ">=1.0.0 <2.0.0",
      },
    };
    const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
    writeFileSync(manifestPath, manifestText, "utf8");
    writeFileSync(`${manifestPath}.sha256`, `${createHash("sha256").update(manifestText).digest("hex")}\n`, "utf8");
    writeFileSync(readinessPath, `${JSON.stringify({
      schemaVersion: 1,
      releaseId,
      observedAt: now,
      checks: Object.fromEntries(checkKeys.map((key) => [key, { state: "ready" }])),
    }, null, 2)}\n`, "utf8");

    // Keep this production graph on Playwright's CommonJS hook so tsconfig aliases
    // resolve consistently; native dynamic import bypasses the hook on Linux.
    const release = require("../src/lib/release-manifest") as typeof import("../src/lib/release-manifest");
    const projected = release.readPublicRelease(slug, { connection, manifestPath, readinessPath, now: Date.parse(now) + 1_000 });
    expect(projected.state).toBe("ready");
    expect(projected.releaseId).toBe(releaseId);
    expect(Object.keys(projected)).toEqual(["state", "releaseId", "observedAt", "versions", "checks"]);
    expect(Object.keys(projected.versions)).toEqual(versionKeys);
    expect(projected.checks.map((check: { key: string }) => check.key)).toEqual(checkKeys);
    expect(JSON.stringify(projected)).not.toMatch(/token|credential|prompt|reasoning|[A-Za-z]:\\|stack|processId|tunnelId|requestBody/i);
    expect(release.currentArtifactReleaseId(manifestPath)).toBe(releaseId);
    expect(connection.prepare("PRAGMA table_info(artifacts)").all()).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "release_id", notnull: 0 }),
    ]));
    expect(() => connection.prepare("UPDATE artifacts SET release_id=? WHERE id=?")
      .run("wedig-mutated-release", "artifact-release")).toThrow(/ARTIFACT_RELEASE_IMMUTABLE/);

    writeFileSync(`${manifestPath}.sha256`, `${"0".repeat(64)}\n`, "utf8");
    const badHash = release.readPublicRelease(slug, { connection, manifestPath, readinessPath, now: Date.parse(now) + 1_000 });
    expect(badHash).toMatchObject({ state: "not_frozen", releaseId: null, observedAt: null });
    expect(Object.values(badHash.versions)).toEqual(Array(7).fill(null));
    writeFileSync(`${manifestPath}.sha256`, `${createHash("sha256").update(manifestText).digest("hex")}\n`, "utf8");

    connection.prepare(`INSERT INTO artifacts(id,room_id,member_id,original_name,stored_name,media_type,byte_size,sha256,status,idempotency_key,
      created_at,lineage_id,revision_number,release_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run("artifact-mismatch", "room-release", "member-release", "mismatch.md", "artifact-mismatch.blob", "text/markdown", 8,
        createHash("sha256").update("mismatch").digest("hex"), "pending_review", "artifact-mismatch", now, "artifact-mismatch", 1, "wedig-mismatched-release");
    connection.prepare(`INSERT INTO artifact_publication_decisions(id,room_id,artifact_id,host_member_id,artifact_version,decision_version,decision,
      note,limitations,command_id,command_fingerprint,source,created_at) VALUES(?,?,?,?,1,1,'publish',?,?,?,?, 'live',?)`)
      .run("publication-mismatch", "room-release", "artifact-mismatch", "member-release", "Published", "Small rooms", "publish-mismatch", "publish-mismatch", now);
    expect(release.readPublicRelease(slug, { connection, manifestPath, readinessPath, now: Date.parse(now) + 1_000 }).state).toBe("partial");

    const extraManifest = { ...manifest, unexpected: "must-fail-closed" };
    const extraText = `${JSON.stringify(extraManifest, null, 2)}\n`;
    writeFileSync(manifestPath, extraText, "utf8");
    writeFileSync(`${manifestPath}.sha256`, `${createHash("sha256").update(extraText).digest("hex")}\n`, "utf8");
    const invalid = release.readPublicRelease(slug, { connection, manifestPath, readinessPath, now: Date.parse(now) + 1_000 });
    expect(invalid.state).not.toBe("ready");
    expect(invalid.versions.app).toBeNull();
  } finally {
    connection.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("ready partial stale unavailable absent and release mismatch stay truthful", async ({ page }) => {
  let fixture = readyFixture();
  await mockRelease(page, () => Promise.resolve(fixture));
  const panel = await openResults(page);
  await expect(panel).toHaveAttribute("data-release-state", "ready");
  await expect(panel.getByText("릴리스 고정 · 공개 준비 완료")).toBeVisible();

  for (const [state, copy] of [
    ["partial", "일부 준비 상태를 확인하지 못했습니다"],
    ["stale", "마지막 확인이 오래되었습니다"],
    ["not_frozen", "증거 기준 릴리스가 아직 고정되지 않았습니다"],
  ] as const) {
    fixture = readyFixture({
      state,
      ...(state === "partial" ? { versions: { ...readyFixture().versions, rubric: null } } : {}),
    });
    await panel.getByRole("button", { name: "상태 다시 확인" }).click();
    await expect(panel).toHaveAttribute("data-release-state", state);
    await expect(panel.getByText(copy)).toBeVisible();
    await expect(panel.locator(".release-state.ready")).toHaveCount(0);
  }

  fixture = readyFixture({
    state: "not_frozen",
    releaseId: null,
    observedAt: null,
    versions: Object.fromEntries(versionKeys.map((key) => [key, null])) as ReleaseFixture["versions"],
    checks: [],
  });
  await panel.getByRole("button", { name: "상태 다시 확인" }).click();
  await expect(panel.getByText("고정된 릴리스 정보가 없습니다")).toBeVisible();
  await expect(panel.locator(".release-version-list dd", { hasText: "확인되지 않음" })).toHaveCount(7);
  await expect(panel.getByRole("list", { name: "공개 준비 상태" }).getByRole("listitem")).toHaveCount(5);

  fixture = readyFixture({ state: "partial", releaseId: "wedig-other-release" });
  await panel.getByRole("button", { name: "상태 다시 확인" }).click();
  await expect(panel).not.toHaveAttribute("data-release-state", "ready");
});

test("loading and refresh race keep one active request and latest accepted snapshot", async ({ page }) => {
  let call = 0;
  await mockRelease(page, async () => {
    call += 1;
    if (call === 1) return readyFixture({ state: "partial", releaseId: "release-initial" });
    if (call === 2) {
      await new Promise((resolve) => setTimeout(resolve, 120));
      return readyFixture({ state: "stale", releaseId: "release-slower" });
    }
    return readyFixture({ releaseId: "release-latest" });
  });
  const panel = await openResults(page);
  const refresh = panel.getByRole("button", { name: "상태 다시 확인" });
  await expect(refresh).toBeEnabled();
  await refresh.click();
  await expect(panel.getByRole("button", { name: "확인 중…" })).toBeDisabled();
  await expect(panel.getByRole("status")).toContainText("릴리스와 준비 상태를 확인하고 있습니다.");
  await panel.getByRole("button", { name: "확인 중…" }).evaluate((button: HTMLButtonElement) => button.click());
  await expect(panel).toContainText("release-slower");
  expect(call).toBe(2);
});

test("request errors are sanitized and forbidden operational canaries never render", async ({ page }) => {
  const canaries = [
    "SECRET_BEARER_TOKEN_742", "RAW_REQUEST_BODY_742", "C:\\private\\release.json", "PROMPT_CANARY_742",
    "PRIVATE_REASONING_742", "PROCESS_ID_742", "TUNNEL_ID_742", "RAW_LOG_742", "RAW_ERROR_STACK_742",
  ];
  await page.route(releaseUrl, (route) => route.fulfill({
    status: 500,
    contentType: "application/json",
    body: JSON.stringify({ error: canaries.join(" ") }),
  }));
  const panel = await openResults(page);
  await expect(panel.getByRole("alert")).toHaveText("릴리스 상태를 확인하지 못했습니다. 잠시 뒤 다시 확인해 주세요.");
  const body = await page.locator("body").innerText();
  for (const canary of canaries) expect(body).not.toContain(canary);
  await expect(panel.getByRole("button", { name: "상태 다시 확인" })).toBeVisible();
});

test("locale switches all release chrome without changing evidence values or state", async ({ page }) => {
  const fixture = readyFixture();
  await mockRelease(page, fixture);
  const panel = await openResults(page);
  await expect(panel.getByRole("heading", { name: "결과를 만든 배포 버전" })).toBeVisible();
  await page.getByTestId("locale-toggle").click();
  await expect(panel.getByRole("heading", { name: "Deployment version behind this result" })).toBeVisible();
  await expect(panel.getByText("Release frozen · Publicly ready")).toBeVisible();
  await expect(panel).toContainText(fixture.releaseId!);
  await expect(panel).toHaveAttribute("data-release-state", "ready");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("overflow keeps maximum bilingual evidence visible at narrow widths and zoom", async ({ page }) => {
  const long = `${"릴리스-아주긴값-".repeat(18)}${"long-release-value-".repeat(18)}`;
  await mockRelease(page, readyFixture({
    releaseId: long,
    versions: { ...readyFixture().versions, app: long, modelPolicy: long, rubric: long },
  }));
  const panel = await openResults(page);
  for (const width of [320, 760, 1180]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expect(panel).toBeVisible();
  }
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("visual-regression preserves Results hierarchy fixed order and artifact dossier placement", async ({ page }) => {
  await mockRelease(page, readyFixture());
  const panel = await openResults(page);
  const projection = page.getByTestId("projection-artifacts");
  await expect(projection).toHaveCount(1);
  const order = await page.locator(".public-results > *").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-testid") || node.tagName.toLowerCase()));
  expect(order.indexOf("projection-artifacts")).toBeLessThan(order.indexOf("release-panel"));
  expect(order.indexOf("release-panel")).toBeLessThan(order.indexOf("div"));
  await expect(panel.locator(".release-version-list dt")).toHaveText([
    "앱 버전", "커넥터 버전", "Node.js 버전", "Codex CLI 버전", "모델 정책 버전", "데이터베이스 스키마 버전", "평가표 버전",
  ]);
  await expect(panel.getByRole("list", { name: "공개 준비 상태" }).getByRole("listitem")).toHaveText([
    /애플리케이션.*정상/, /데이터베이스.*정상/, /결과물 저장소.*정상/, /커넥터 호환성.*정상/, /공개 주소.*정상/,
  ]);
});

test("semantic accessibility reduced motion and public destructive absence are enforced", async ({ browser }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce" });
  const page = await context.newPage();
  try {
    await mockRelease(page, readyFixture());
    const panel = await openResults(page);
    await expect(panel.locator("dl.release-version-list")).toHaveCount(1);
    await expect(panel.locator("time[datetime]")).toHaveCount(1);
    const refresh = panel.getByRole("button", { name: "상태 다시 확인" });
    const box = await refresh.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(48);
    expect(box?.height).toBeGreaterThanOrEqual(48);
    await refresh.focus();
    await expect(refresh).toBeFocused();
    await expect(page.getByRole("button", { name: /릴리스 고정 해제|Unfreeze release/i })).toHaveCount(0);
    expect(await panel.evaluate((node) => getComputedStyle(node).animationName)).toBe("none");
  } finally {
    await context.close();
  }
});
