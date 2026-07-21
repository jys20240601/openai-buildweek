import { expect, test } from "@playwright/test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import path from "node:path";

const workspaceRoot = path.resolve(__dirname, "..");
const runnerPath = path.join(workspaceRoot, "scripts", "phase5-load.mjs");
const runnerUrl = pathToFileURL(runnerPath).href;
const METRIC_MARKERS = { utf8: "UTF-8 bytes", codePoints: "Unicode code points" } as const;
const CLASSROOM_PROFILE_FIXTURE = {
  version: "classroom-v1",
  members: 12,
  sseReaders: 12,
  protocolConnectors: 2,
  messages: 120,
  idempotencyRetries: 1,
  snapshots: 200,
  tasks: 48,
  artifacts: 12,
  artifactBytes: 64 * 1024,
  presenceWrites: 12,
  healthChecks: 20,
  publicPages: 5,
  attempts: 2,
} as const;
const WORKLOAD_FIXTURE = {
  members: 12,
  sseReaders: 12,
  protocolConnectors: 2,
  messages: 120,
  idempotencyRetries: 1,
  snapshots: 200,
  tasks: 48,
  artifacts: 12,
  presenceWrites: 12,
  healthChecks: 20,
  publicPages: 5,
} as const;
const EXPECTED_OPERATIONS_PER_ATTEMPT = 475;
const EXPECTED_RECEIPTS_PER_ATTEMPT = 208;
const EXPECTED_LATENCY_SAMPLES = { health: 20, snapshot: 200, mutation: 193, publicPage: 5 } as const;
test.describe.configure({ mode: "serial" });

function removeDirectoryAliasOnly(alias: string) {
  if (!existsSync(alias)) return;
  if (!lstatSync(alias).isSymbolicLink()) throw new Error("Refused to remove a non-alias path");
  rmSync(alias, { force: true, recursive: false });
}

function latencyFixture(count: number, floor: number) {
  return Array.from({ length: count }, (_, index) => floor + (index % 7) + 1);
}

function shaFixture(attempt: number, artifact: number) {
  return `${attempt}${String(artifact).padStart(2, "0")}`.padStart(64, "0");
}

function passingAttempt(attempt: number) {
  return {
    attempt,
    profile: { ...CLASSROOM_PROFILE_FIXTURE },
    status: "passed",
    target: { scope: "loopback", port: 43_100 + attempt, dist: "isolated", database: "isolated", artifacts: "isolated" },
    totals: {
      planned: EXPECTED_OPERATIONS_PER_ATTEMPT,
      attempted: EXPECTED_OPERATIONS_PER_ATTEMPT,
      passed: EXPECTED_OPERATIONS_PER_ATTEMPT,
      failed: 0,
    },
    workload: Object.fromEntries(Object.entries(WORKLOAD_FIXTURE).map(([name, planned]) => [name, { planned, attempted: planned, passed: planned, failed: 0 }])),
    sizes: { requestBytes: 1, responseBytes: 1, payloadBytes: 1, userTextCodePoints: 1, artifactBytes: 12 * 64 * 1024 },
    latencySamples: {
      health: latencyFixture(EXPECTED_LATENCY_SAMPLES.health, 10),
      snapshot: latencyFixture(EXPECTED_LATENCY_SAMPLES.snapshot, 100),
      mutation: latencyFixture(EXPECTED_LATENCY_SAMPLES.mutation, 300),
      publicPage: latencyFixture(EXPECTED_LATENCY_SAMPLES.publicPage, 500),
    },
    unexpected5xx: 0,
    timeouts: 0,
    eventContinuity: { readers: 12, contiguous: true, gaps: [] as Array<{ category: string }> },
    receiptUniqueness: {
      accepted: EXPECTED_RECEIPTS_PER_ATTEMPT,
      unique: EXPECTED_RECEIPTS_PER_ATTEMPT,
      duplicates: [],
      responseEffectKeys: { numerator: EXPECTED_RECEIPTS_PER_ATTEMPT, denominator: EXPECTED_RECEIPTS_PER_ATTEMPT, duplicateCount: 0 },
      idempotencyRetries: {
        numerator: 1,
        denominator: 1,
        replayed: true,
        sameReceipt: true,
        sameEffect: true,
        backendSignatureMatchesBeforeRetry: 1,
        backendSignatureMatches: 1,
        totalMessagesBeforeRetry: 120,
        totalMessagesAfterRetry: 120,
        expectedTotalMessagesAfterRetry: 120,
        duplicateEffectCount: 0,
      },
    },
    artifactChecksums: {
      expected: 12,
      matched: 12,
      checks: Array.from({ length: 12 }, (_, index) => {
        const artifact = index + 1, sha256 = shaFixture(attempt, artifact);
        return { artifact, expectedSha256: sha256, metadataSha256: sha256, downloadedSha256: sha256, matched: true };
      }),
      mismatches: [],
    },
    failures: [] as Array<{ operation: string; category: string; status: number | null }>,
    receiptIds: Array.from({ length: EXPECTED_RECEIPTS_PER_ATTEMPT }, (_, index) => `r${attempt}-${index}`),
    responseEffectKeys: Array.from({ length: EXPECTED_RECEIPTS_PER_ATTEMPT }, (_, index) => `effect:${String(attempt * 1000 + index).padStart(8, "0")}`),
  };
}

type ActionResult = {
  ok: boolean;
  value?: unknown;
  error?: string;
};

function moduleAction(action: string, input?: unknown): ActionResult {
  const source = String.raw`
    const module = await import(process.env.PHASE5_RUNNER_URL);
    const input = JSON.parse(Buffer.from(process.env.PHASE5_ACTION_INPUT || "bnVsbA==", "base64").toString("utf8"));
    const actions = {
      contract: () => ({
        profile: module.CLASSROOM_PROFILE,
        metricDefinitions: module.METRIC_DEFINITIONS,
        thresholds: module.RELEASE_THRESHOLDS,
        reportKeys: module.REPORT_KEYS,
        expectedOperationsPerAttempt: module.EXPECTED_OPERATIONS_PER_ATTEMPT,
        expectedReceiptsPerAttempt: module.EXPECTED_RECEIPTS_PER_ATTEMPT,
        expectedLatencySamples: module.EXPECTED_LATENCY_SAMPLES,
        sseHandshakeTimeoutMs: module.SSE_HANDSHAKE_TIMEOUT_MS,
        buildTimeoutMs: module.BUILD_TIMEOUT_MS,
      }),
      validateProfiles: () => input.map(({ name, patch }) => {
        const candidate = structuredClone(module.CLASSROOM_PROFILE);
        for (const [key, value] of Object.entries(patch || {})) {
          if (value === "__DELETE__") delete candidate[key];
          else candidate[key] = value === "__NaN__" ? Number.NaN : value;
        }
        try { module.validateClassroomProfile(candidate); return { name, accepted: true }; }
        catch { return { name, accepted: false }; }
      }),
      validateIsolation: () => input.map(({ name, target }) => {
        try { module.assertIsolatedTarget(target); return { name, accepted: true }; }
        catch { return { name, accepted: false }; }
      }),
      measure: () => ({
        requestBytes: module.utf8Bytes(input.text),
        responseBytes: module.utf8Bytes(input.text),
        payloadBytes: module.utf8Bytes(input.text),
        codePoints: module.unicodeCodePoints(input.text),
        artifactBytes: module.rawArtifactBytes(Buffer.from(input.artifactBase64, "base64")),
        percentile: module.latencySummary(input.samples),
      }),
      invalidMetrics: () => input.map(({ name, samples }) => {
        const values = samples.map((value) => value === "__NaN__" ? Number.NaN : value);
        try { module.latencySummary(values); return { name, accepted: true }; }
        catch { return { name, accepted: false }; }
      }),
      timeoutLifecycle: async () => {
        const { spawn } = await import("node:child_process");
        const handshakeController = new AbortController();
        const handshakeStarted = Date.now();
        let handshakeError = null;
        try {
          await module.boundedSseHandshake((_url, { signal }) => new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => {
              const error = new Error("aborted");
              error.name = "AbortError";
              reject(error);
            }, { once: true });
          }), "http://127.0.0.1:1/events", {}, handshakeController, 40);
        } catch (error) {
          handshakeError = error instanceof Error ? error.name : "unknown";
        }
        const unowned = spawn(process.execPath, ["--eval", "setInterval(() => {}, 1000)"], { windowsHide: true, stdio: "ignore" });
        const ownedChildren = new Set();
        try {
          const build = await module.runChild(
            process.execPath,
            ["--eval", "setInterval(() => {}, 1000)"],
            { cwd: process.cwd(), env: process.env },
            ownedChildren,
            40,
          );
          return {
            timeouts: { sse: module.SSE_HANDSHAKE_TIMEOUT_MS, build: module.BUILD_TIMEOUT_MS },
            handshake: {
              aborted: handshakeController.signal.aborted,
              error: handshakeError,
              elapsedMs: Date.now() - handshakeStarted,
            },
            build,
            ownedChildrenRemaining: ownedChildren.size,
            unownedAlive: unowned.exitCode === null && unowned.signalCode === null,
          };
        } finally {
          try { unowned.kill(); } catch {}
        }
      },
      readRetryCardinality: () => module.readBackendMessageCardinality(input.databasePath, input.roomId, input.signature),
      retryProbe: () => module.evaluateBackendRetryProbe(input.before, input.after),
      aggregate: () => module.aggregateClassroomAttempts(input),
      claimMutations: () => input.mutations.map(({ name, path, action, value }) => {
        const candidate = structuredClone(input.base);
        let owner = candidate;
        for (const segment of path.slice(0, -1)) owner = owner[segment];
        const key = path.at(-1);
        if (action === "delete") delete owner[key];
        else if (action === "drop_sample") owner[key] = owner[key].slice(0, -1);
        else if (action === "add_sample") owner[key] = [...owner[key], 1];
        else if (action === "zero_sample") owner[key] = owner[key].map((sample, index) => index === 0 ? 0 : sample);
        else owner[key] = value;
        try {
          const report = module.aggregateClassroomAttempts([candidate, structuredClone(input.control)]);
          return { name, claimable: report.claimable, failedAttempts: report.failedAttempts, failures: report.failures.length };
        } catch {
          return { name, claimable: false, failedAttempts: 2, failures: 1 };
        }
      }),
      markdown: () => {
        const report = module.aggregateClassroomAttempts(input);
        return { text: module.classroomReportMarkdown(report), safe: module.assertPublicReportSafe(report) };
      },
    };
    try {
      const value = await actions[process.env.PHASE5_ACTION]();
      process.stdout.write(JSON.stringify({ ok: true, value }));
    } catch (error) {
      process.stdout.write(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : "ACTION_FAILED" }));
      process.exitCode = 2;
    }
  `;
  const result = spawnSync(process.execPath, ["--input-type=module", "--eval", source], {
    cwd: workspaceRoot,
    encoding: "utf8",
    env: {
      ...process.env,
      PHASE5_RUNNER_URL: runnerUrl,
      PHASE5_ACTION: action,
      PHASE5_ACTION_INPUT: Buffer.from(JSON.stringify(input ?? null), "utf8").toString("base64"),
    },
    timeout: 30_000,
  });
  const output = result.stdout.trim();
  if (!output) return { ok: false, error: result.stderr.trim() || `exit_${String(result.status)}` };
  return JSON.parse(output) as ActionResult;
}

function valueOf<T>(result: ActionResult): T {
  expect(result.ok, result.error).toBe(true);
  return result.value as T;
}

test("RED phase5 load requires missing runner implementation", () => {
  expect(existsSync(runnerPath), "PHASE5_RED_LOAD_EXPECTED: scripts/phase5-load.mjs is absent").toBe(true);
});

test("classroom-v1 locks the exact finite operation totals and release thresholds", () => {
  if (!existsSync(runnerPath)) return;
  const contract = valueOf<{
    profile: Record<string, unknown>;
    thresholds: Record<string, unknown>;
    expectedOperationsPerAttempt: number;
    expectedReceiptsPerAttempt: number;
    expectedLatencySamples: Record<string, number>;
  }>(moduleAction("contract"));

  expect(contract.profile).toEqual(CLASSROOM_PROFILE_FIXTURE);
  expect(contract.expectedOperationsPerAttempt).toBe(EXPECTED_OPERATIONS_PER_ATTEMPT);
  expect(contract.expectedReceiptsPerAttempt).toBe(EXPECTED_RECEIPTS_PER_ATTEMPT);
  expect(contract.expectedLatencySamples).toEqual(EXPECTED_LATENCY_SAMPLES);
  expect(contract.thresholds).toEqual({
    unexpected5xx: 0,
    timeouts: 0,
    eventGaps: 0,
    duplicateAcceptedEffects: 0,
    artifactChecksumMismatches: 0,
    healthP95Ms: 250,
    snapshotP95Ms: 750,
    mutationP95Ms: 1000,
    publicPageP95Ms: 3000,
  });
});

test("SSE handshake and candidate build have bounded owned-only timeout cleanup", () => {
  const lifecycle = valueOf<{
    timeouts: { sse: number; build: number };
    handshake: { aborted: boolean; error: string; elapsedMs: number };
    build: { code: number; timedOut: boolean; cleanupComplete: boolean };
    ownedChildrenRemaining: number;
    unownedAlive: boolean;
  }>(moduleAction("timeoutLifecycle"));
  expect(lifecycle.timeouts.sse).toBeGreaterThan(0);
  expect(lifecycle.timeouts.sse).toBeLessThanOrEqual(30_000);
  expect(lifecycle.timeouts.build).toBeGreaterThan(0);
  expect(lifecycle.timeouts.build).toBeLessThanOrEqual(9 * 60_000);
  expect(lifecycle.handshake.aborted).toBe(true);
  expect(lifecycle.handshake.error).toBe("AbortError");
  expect(lifecycle.handshake.elapsedMs).toBeLessThan(5_000);
  expect(lifecycle.build).toMatchObject({ code: -1, timedOut: true, cleanupComplete: true });
  expect(lifecycle.ownedChildrenRemaining).toBe(0);
  expect(lifecycle.unownedAlive).toBe(true);
});

test("classroom-v1 rejects zero negative fractional string NaN missing and extra profile fields before side effects", () => {
  if (!existsSync(runnerPath)) return;
  const invalid = [
    { name: "zero", patch: { messages: 0 } },
    { name: "negative", patch: { snapshots: -1 } },
    { name: "fractional", patch: { tasks: 47.5 } },
    { name: "string", patch: { artifacts: "12" } },
    { name: "NaN", patch: { members: "__NaN__" } },
    { name: "missing", patch: { sseReaders: "__DELETE__" } },
    { name: "extra", patch: { releaseOverride: 99 } },
    { name: "changed exact count", patch: { protocolConnectors: 3 } },
  ];
  const outcomes = valueOf<Array<{ name: string; accepted: boolean }>>(moduleAction("validateProfiles", invalid));
  expect(outcomes.map((outcome) => [outcome.name, outcome.accepted])).toEqual(invalid.map((item) => [item.name, false]));
});

test("classroom-v1 refuses production origin port paths and release-profile CLI overrides before mutation", () => {
  if (!existsSync(runnerPath)) return;
  const safeRoot = path.join(workspaceRoot, "test-results", "phase5-isolation-contract");
  const safe = {
    origin: "http://127.0.0.1:43117",
    port: 43117,
    workspaceRoot,
    distRoot: path.join(safeRoot, "dist"),
    databasePath: path.join(safeRoot, "attempt-1", "classroom.db"),
    artifactRoot: path.join(safeRoot, "attempt-1", "artifacts"),
    reportRoot: path.join(safeRoot, "reports"),
  };
  const cases = [
    { name: "safe isolated target", target: safe },
    { name: "production port", target: { ...safe, origin: "http://127.0.0.1:3108", port: 3108 } },
    { name: "public production origin", target: { ...safe, origin: "https://wedig.dev" } },
    { name: "live database", target: { ...safe, databasePath: path.join(workspaceRoot, ".data", "opencollab.sqlite") } },
    { name: "live artifacts", target: { ...safe, artifactRoot: path.join(workspaceRoot, ".data", "artifacts") } },
    { name: "workspace root", target: { ...safe, reportRoot: workspaceRoot } },
    { name: "zero port", target: { ...safe, origin: "http://127.0.0.1:0", port: 0 } },
    { name: "fractional port", target: { ...safe, origin: "http://127.0.0.1:43117", port: 43117.5 } },
    { name: "numeric override", target: { ...safe, messages: 1 } },
  ];
  const outcomes = valueOf<Array<{ name: string; accepted: boolean }>>(moduleAction("validateIsolation", cases));
  expect(outcomes).toEqual(cases.map((item, index) => ({ name: item.name, accepted: index === 0 })));
});

test("isolation canonicalizes a junction ancestor and rejects its alias to protected .data without mutation", () => {
  const listed = spawnSync("git", ["worktree", "list", "--porcelain"], { cwd: workspaceRoot, encoding: "utf8" });
  const primaryRoot = listed.stdout.split(/\r?\n/).find((line) => line.startsWith("worktree "))?.slice(9);
  let protectedData = primaryRoot ? path.join(primaryRoot, ".data") : "";
  let fallbackRoot: string | undefined;
  if (!protectedData || !existsSync(protectedData)) {
    fallbackRoot = mkdtempSync(path.join(tmpdir(), "phase5-protected-"));
    protectedData = path.join(fallbackRoot, ".data");
    mkdirSync(path.join(protectedData, "artifacts"), { recursive: true });
  }
  const aliasContainer = path.join(workspaceRoot, "test-results", `phase5-isolation-alias-${process.pid}-${Date.now()}`);
  const alias = path.join(aliasContainer, "data-alias");
  const mutationCanary = path.join(protectedData, `phase5-must-not-create-${process.pid}`);
  mkdirSync(aliasContainer, { recursive: true });
  try {
    symlinkSync(protectedData, alias, "junction");
    expect(existsSync(mutationCanary)).toBe(false);
    const target = {
      origin: "http://127.0.0.1:43119",
      port: 43119,
      workspaceRoot,
      distRoot: path.join(aliasContainer, "dist"),
      databasePath: path.join(alias, "opencollab.sqlite"),
      artifactRoot: path.join(alias, "artifacts"),
      reportRoot: path.join(aliasContainer, "reports"),
    };
    const outcomes = valueOf<Array<{ name: string; accepted: boolean }>>(moduleAction("validateIsolation", [
      { name: "junction alias to protected data", target },
    ]));
    expect(outcomes).toEqual([{ name: "junction alias to protected data", accepted: false }]);
    expect(existsSync(mutationCanary)).toBe(false);
  } finally {
    removeDirectoryAliasOnly(alias);
    expect(existsSync(protectedData)).toBe(true);
    expect(existsSync(mutationCanary)).toBe(false);
    if (existsSync(aliasContainer)) rmdirSync(aliasContainer);
    if (fallbackRoot) {
      const resolvedFallback = path.resolve(fallbackRoot), resolvedTemp = path.resolve(tmpdir());
      expect(resolvedFallback.startsWith(`${resolvedTemp}${path.sep}`)).toBe(true);
      rmSync(resolvedFallback, { recursive: true, force: true });
    }
  }
});

test("metric definitions distinguish UTF-8 bytes Unicode code points raw artifact bytes operation counts and monotonic milliseconds", () => {
  if (!existsSync(runnerPath)) return;
  const contract = valueOf<{ metricDefinitions: Record<string, string> }>(moduleAction("contract"));
  expect(contract.metricDefinitions).toEqual({
    requestBytes: "UTF-8 bytes via Buffer.byteLength(serialized request, utf8)",
    responseBytes: "UTF-8 bytes via Buffer.byteLength(serialized response, utf8)",
    payloadBytes: "UTF-8 bytes via Buffer.byteLength(user payload, utf8)",
    userTextCodePoints: "Unicode code points via string iteration",
    artifactBytes: "raw decoded bytes",
    operationCounts: "attempted operations including every success and failure",
    latencyMilliseconds: "monotonic performance.now elapsed milliseconds",
  });

  const text = "A🚀e\u0301한";
  const measured = valueOf<{
    requestBytes: number;
    responseBytes: number;
    payloadBytes: number;
    codePoints: number;
    artifactBytes: number;
    percentile: { p50: number; p95: number; max: number };
  }>(moduleAction("measure", {
    text,
    artifactBase64: Buffer.from([0, 255, 1, 2, 3]).toString("base64"),
    samples: [9, 1, 7, 3, 5],
  }));
  expect(measured.requestBytes).toBe(Buffer.byteLength(text, "utf8"));
  expect(measured.responseBytes).toBe(Buffer.byteLength(text, "utf8"));
  expect(measured.payloadBytes).toBe(Buffer.byteLength(text, "utf8"));
  expect(measured.codePoints).toBe([...text].length);
  expect(measured.requestBytes).toBeGreaterThan(measured.codePoints);
  expect(measured.artifactBytes).toBe(5);
  expect(measured.percentile).toEqual({ p50: 5, p95: 9, max: 9 });
});

test("p50 p95 max selection is deterministic and zero negative non-finite samples fail", () => {
  if (!existsSync(runnerPath)) return;
  const cases = [
    { name: "zero samples", samples: [] },
    { name: "zero latency", samples: [0] },
    { name: "negative latency", samples: [1, -1] },
    { name: "string latency", samples: ["1"] },
    { name: "NaN latency", samples: ["__NaN__"] },
  ];
  const outcomes = valueOf<Array<{ name: string; accepted: boolean }>>(moduleAction("invalidMetrics", cases));
  expect(outcomes).toEqual(cases.map((item) => ({ name: item.name, accepted: false })));
});

test("report preserves the two-run denominator failed attempt p50 p95 max and fixed redacted keys", () => {
  if (!existsSync(runnerPath)) return;
  const first = passingAttempt(1), second = passingAttempt(2);
  second.totals.passed -= 1;
  second.totals.failed = 1;
  second.eventContinuity.contiguous = false;
  second.eventContinuity.gaps.push({ category: "event_gap" });
  second.failures.push({ operation: "snapshot", category: "timeout", status: null });
  const aggregate = valueOf<Record<string, unknown>>(moduleAction("aggregate", [first, second]));
  expect(Object.keys(aggregate)).toEqual([
    "schemaVersion", "profile", "metricDefinitions", "thresholds", "attemptDenominator", "passedAttempts",
    "failedAttempts", "claimable", "totals", "latency", "integrity", "failures", "attempts",
  ]);
  expect(aggregate.attemptDenominator).toBe(2);
  expect(aggregate.passedAttempts).toBe(1);
  expect(aggregate.failedAttempts).toBe(1);
  expect(aggregate.claimable).toBe(false);
  expect(aggregate.totals).toEqual({ planned: 950, attempted: 950, passed: 949, failed: 1 });
  expect(JSON.stringify(aggregate)).not.toMatch(/Bearer|oca_|oc_|token|password|C:\\|\/Users\/|rawError|private content/i);
});

test("per-attempt JSON and Markdown preserve exact safe artifact SHA-256 evidence", () => {
  const attempts = [passingAttempt(1), passingAttempt(2)];
  const aggregate = valueOf<{ attempts: Array<{ artifactChecksums: { checks: unknown[] } }> }>(moduleAction("aggregate", attempts));
  const rendered = valueOf<{ text: string; safe: boolean }>(moduleAction("markdown", attempts));
  for (let attemptIndex = 0; attemptIndex < attempts.length; attemptIndex += 1) {
    const expected = attempts[attemptIndex].artifactChecksums.checks;
    expect(aggregate.attempts[attemptIndex].artifactChecksums.checks).toEqual(expected);
    for (const check of expected) {
      expect(rendered.text).toContain(`| ${attemptIndex + 1} | ${check.artifact} | ${check.expectedSha256} | ${check.metadataSha256} | ${check.downloadedSha256} | yes |`);
    }
  }
  expect(rendered.safe).toBe(true);
  expect(rendered.text).not.toMatch(/classroom-\d+-\d+\.bin|Bearer|token|password|private content|[A-Za-z]:[\\/]|\/Users\//i);
});

test("receipt evidence records distinct response effect keys and deterministic backend replay proof", () => {
  const attempts = [passingAttempt(1), passingAttempt(2)];
  const aggregate = valueOf<{ claimable: boolean; attempts: Array<{ receiptUniqueness: Record<string, unknown> }> }>(moduleAction("aggregate", attempts));
  const rendered = valueOf<{ text: string; safe: boolean }>(moduleAction("markdown", attempts));
  expect(aggregate.claimable).toBe(true);
  for (const attempt of aggregate.attempts) {
    expect(attempt.receiptUniqueness).toEqual({
      accepted: EXPECTED_RECEIPTS_PER_ATTEMPT,
      unique: EXPECTED_RECEIPTS_PER_ATTEMPT,
      duplicateCount: 0,
      responseEffectKeys: { numerator: EXPECTED_RECEIPTS_PER_ATTEMPT, denominator: EXPECTED_RECEIPTS_PER_ATTEMPT, duplicateCount: 0 },
      idempotencyRetries: {
        numerator: 1,
        denominator: 1,
        replayed: true,
        sameReceipt: true,
        sameEffect: true,
        backendSignatureMatchesBeforeRetry: 1,
        backendSignatureMatches: 1,
        totalMessagesBeforeRetry: 120,
        totalMessagesAfterRetry: 120,
        expectedTotalMessagesAfterRetry: 120,
        duplicateEffectCount: 0,
      },
    });
  }
  expect(rendered.text.match(/distinct response effect keys 208\/208; duplicate response effect keys 0; identical-command retries 1\/1; replayed yes; same receipt yes; same returned effect yes; backend signature matches before retry 1; backend signature matches after retry 1; total backend messages before retry 120; total backend messages after retry 120; expected total backend messages after retry 120; backend retry duplicate effects 0/g)).toHaveLength(2);
  expect(rendered.safe).toBe(true);
});

test("backend retry proof reads uncapped isolated SQLite cardinality and rejects a different-ID duplicate beyond 100 rows", ({}, testInfo) => {
  const databasePath = testInfo.outputPath("retry-cardinality.sqlite");
  const roomId = "room-target";
  const signature = { body: "unique retry probe", memberId: "member-12345678" };
  const database = new DatabaseSync(databasePath);
  database.exec("CREATE TABLE messages(id TEXT PRIMARY KEY, room_id TEXT NOT NULL, member_id TEXT NOT NULL, body TEXT NOT NULL)");
  const insert = database.prepare("INSERT INTO messages(id,room_id,member_id,body) VALUES(?,?,?,?)");
  for (let index = 0; index < 120; index += 1) {
    const isProbe = index === 119;
    insert.run(`message-${index}`, roomId, isProbe ? signature.memberId : `member-${index % 12}`, isProbe ? signature.body : `body-${index}`);
  }
  insert.run("other-room-duplicate", "room-other", signature.memberId, signature.body);
  database.close();

  const before = valueOf<Record<string, unknown>>(moduleAction("readRetryCardinality", { databasePath, roomId, signature }));
  expect(before).toEqual({ totalMessages: 120, signatureMatches: 1 });
  expect(JSON.stringify(before)).not.toContain(databasePath);
  expect(JSON.stringify(before)).not.toContain(signature.body);
  expect(valueOf<Record<string, unknown>>(moduleAction("retryProbe", { before, after: before }))).toEqual({
    numerator: 1,
    denominator: 1,
    backendSignatureMatchesBeforeRetry: 1,
    backendSignatureMatches: 1,
    totalMessagesBeforeRetry: 120,
    totalMessagesAfterRetry: 120,
    expectedTotalMessagesAfterRetry: 120,
    duplicateEffectCount: 0,
  });

  const writable = new DatabaseSync(databasePath);
  writable.prepare("INSERT INTO messages(id,room_id,member_id,body) VALUES(?,?,?,?)")
    .run("message-duplicate-with-new-id", roomId, signature.memberId, signature.body);
  writable.close();
  const after = valueOf<Record<string, unknown>>(moduleAction("readRetryCardinality", { databasePath, roomId, signature }));
  expect(after).toEqual({ totalMessages: 121, signatureMatches: 2 });
  expect(valueOf<Record<string, unknown>>(moduleAction("retryProbe", { before, after }))).toEqual({
    numerator: 0,
    denominator: 1,
    backendSignatureMatchesBeforeRetry: 1,
    backendSignatureMatches: 2,
    totalMessagesBeforeRetry: 120,
    totalMessagesAfterRetry: 121,
    expectedTotalMessagesAfterRetry: 120,
    duplicateEffectCount: 1,
  });
});

test("claimability rejects every missing extra or altered classroom profile workload count and failure field", () => {
  const base = passingAttempt(1), control = passingAttempt(2);
  const mutations: Array<{ name: string; path: Array<string>; action: "delete" | "set"; value?: unknown }> = [];
  for (const [name, value] of Object.entries(CLASSROOM_PROFILE_FIXTURE)) {
    mutations.push({ name: `profile missing ${name}`, path: ["profile", name], action: "delete" });
    mutations.push({ name: `profile changed ${name}`, path: ["profile", name], action: "set", value: typeof value === "number" ? value + 1 : "classroom-v2" });
  }
  mutations.push({ name: "profile extra field", path: ["profile", "releaseOverride"], action: "set", value: 1 });
  for (const [name, planned] of Object.entries(WORKLOAD_FIXTURE)) {
    mutations.push({ name: `workload missing ${name}`, path: ["workload", name], action: "delete" });
    for (const count of ["planned", "attempted", "passed", "failed"]) {
      mutations.push({ name: `workload ${name} changed ${count}`, path: ["workload", name, count], action: "set", value: count === "failed" ? 1 : planned - 1 });
    }
  }
  mutations.push({ name: "workload extra field", path: ["workload", "largerProfile"], action: "set", value: { planned: 1, attempted: 1, passed: 1, failed: 0 } });
  for (const count of ["planned", "attempted", "passed", "failed"]) {
    mutations.push({ name: `totals missing ${count}`, path: ["totals", count], action: "delete" });
    mutations.push({ name: `totals changed ${count}`, path: ["totals", count], action: "set", value: count === "failed" ? 1 : EXPECTED_OPERATIONS_PER_ATTEMPT - 1 });
  }
  mutations.push(
    { name: "totals extra field", path: ["totals", "omitted"], action: "set", value: 1 },
    { name: "empty receipts", path: ["receiptIds"], action: "set", value: [] },
    { name: "empty receipt counts", path: ["receiptUniqueness"], action: "set", value: { accepted: 0, unique: 0, duplicates: [] } },
    { name: "receipt count below expected", path: ["receiptUniqueness", "accepted"], action: "set", value: EXPECTED_RECEIPTS_PER_ATTEMPT - 1 },
    { name: "receipt duplicate", path: ["receiptIds", String(EXPECTED_RECEIPTS_PER_ATTEMPT - 1)], action: "set", value: "r1-0" },
    { name: "response effect key duplicate", path: ["responseEffectKeys", String(EXPECTED_RECEIPTS_PER_ATTEMPT - 1)], action: "set", value: "effect:00001000" },
    { name: "response effect key numerator below expected", path: ["receiptUniqueness", "responseEffectKeys", "numerator"], action: "set", value: EXPECTED_RECEIPTS_PER_ATTEMPT - 1 },
    { name: "response effect key duplicate count", path: ["receiptUniqueness", "responseEffectKeys", "duplicateCount"], action: "set", value: 1 },
    { name: "idempotency retry numerator missing", path: ["receiptUniqueness", "idempotencyRetries", "numerator"], action: "set", value: 0 },
    { name: "idempotency retry not replayed", path: ["receiptUniqueness", "idempotencyRetries", "replayed"], action: "set", value: false },
    { name: "idempotency retry receipt changed", path: ["receiptUniqueness", "idempotencyRetries", "sameReceipt"], action: "set", value: false },
    { name: "idempotency retry effect changed", path: ["receiptUniqueness", "idempotencyRetries", "sameEffect"], action: "set", value: false },
    { name: "idempotency retry preflight signature missing", path: ["receiptUniqueness", "idempotencyRetries", "backendSignatureMatchesBeforeRetry"], action: "set", value: 0 },
    { name: "idempotency retry duplicate backend signature", path: ["receiptUniqueness", "idempotencyRetries", "backendSignatureMatches"], action: "set", value: 2 },
    { name: "idempotency retry preflight backend total truncated", path: ["receiptUniqueness", "idempotencyRetries", "totalMessagesBeforeRetry"], action: "set", value: 100 },
    { name: "idempotency retry backend cardinality changed", path: ["receiptUniqueness", "idempotencyRetries", "totalMessagesAfterRetry"], action: "set", value: 121 },
    { name: "idempotency retry expected backend total changed", path: ["receiptUniqueness", "idempotencyRetries", "expectedTotalMessagesAfterRetry"], action: "set", value: 100 },
    { name: "idempotency retry duplicate effect count", path: ["receiptUniqueness", "idempotencyRetries", "duplicateEffectCount"], action: "set", value: 1 },
    { name: "artifact SHA checks omitted", path: ["artifactChecksums", "checks"], action: "delete" },
    { name: "artifact SHA check missing", path: ["artifactChecksums", "checks"], action: "set", value: base.artifactChecksums.checks.slice(0, -1) },
    { name: "artifact SHA invalid", path: ["artifactChecksums", "checks", "0", "downloadedSha256"], action: "set", value: "not-a-sha256" },
    { name: "artifact SHA mismatch", path: ["artifactChecksums", "checks", "0", "downloadedSha256"], action: "set", value: shaFixture(9, 9) },
    { name: "failures omitted", path: ["failures"], action: "delete" },
    { name: "unexpected failures field", path: ["unknownFailures"], action: "set", value: 1 },
    { name: "unexpected 5xx omitted", path: ["unexpected5xx"], action: "delete" },
    { name: "timeouts omitted", path: ["timeouts"], action: "delete" },
  );
  const outcomes = valueOf<Array<{ name: string; claimable: boolean; failedAttempts: number; failures: number }>>(
    moduleAction("claimMutations", { base, control, mutations }),
  );
  expect(outcomes).toHaveLength(mutations.length);
  expect(outcomes.every((outcome) => !outcome.claimable && outcome.failedAttempts >= 1 && outcome.failures >= 1)).toBe(true);

  const passing = valueOf<Record<string, unknown>>(moduleAction("aggregate", [base, control]));
  expect(passing.claimable).toBe(true);
  expect(passing.totals).toEqual({ planned: 950, attempted: 950, passed: 950, failed: 0 });
});

test("claimability requires the exact complete latency sample denominator for every measured class", () => {
  const base = passingAttempt(1), control = passingAttempt(2);
  const mutations: Array<{ name: string; path: Array<string>; action: string; value?: unknown }> = [];
  for (const name of Object.keys(EXPECTED_LATENCY_SAMPLES)) {
    mutations.push(
      { name: `${name} omitted`, path: ["latencySamples", name], action: "delete" },
      { name: `${name} missing sample`, path: ["latencySamples", name], action: "drop_sample" },
      { name: `${name} extra sample`, path: ["latencySamples", name], action: "add_sample" },
      { name: `${name} failed sample`, path: ["latencySamples", name], action: "zero_sample" },
    );
  }
  mutations.push({ name: "unknown measured class", path: ["latencySamples", "other"], action: "set", value: [1] });
  const outcomes = valueOf<Array<{ name: string; claimable: boolean; failedAttempts: number; failures: number }>>(
    moduleAction("claimMutations", { base, control, mutations }),
  );
  expect(outcomes).toHaveLength(17);
  expect(outcomes.every((outcome) => !outcome.claimable && outcome.failedAttempts >= 1 && outcome.failures >= 1)).toBe(true);
  const passing = valueOf<Record<string, unknown>>(moduleAction("aggregate", [base, control]));
  expect(passing.claimable).toBe(true);
  expect(passing.latency).toEqual({
    health: { p50: 14, p95: 17, max: 17, sampleCount: 40 },
    snapshot: { p50: 104, p95: 107, max: 107, sampleCount: 400 },
    mutation: { p50: 304, p95: 307, max: 307, sampleCount: 386 },
    publicPage: { p50: 503, p95: 505, max: 505, sampleCount: 10 },
  });
});

test("Markdown evidence reports the measured envelope units thresholds and every redacted failure without averages", () => {
  const first = passingAttempt(1), second = passingAttempt(2);
  second.status = "failed";
  second.totals.passed -= 1;
  second.totals.failed = 1;
  second.eventContinuity.contiguous = false;
  second.eventContinuity.gaps.push({ category: "event_gap" });
  second.failures.push({ operation: "C:\\Users\\private content", category: "timeout", status: null });
  const attempts = [first, second];
  const rendered = valueOf<{ text: string; safe: boolean }>(moduleAction("markdown", attempts));
  expect(rendered.safe).toBe(true);
  expect(rendered.text).toContain("classroom-v1");
  expect(rendered.text).toContain("Attempt denominator | 2");
  expect(rendered.text).toMatch(/p50.*p95.*max/i);
  expect(rendered.text).toContain(METRIC_MARKERS.utf8);
  expect(rendered.text).toContain(METRIC_MARKERS.codePoints);
  expect(rendered.text).toContain("timeout");
  expect(rendered.text).toContain("Attempt 2");
  expect(rendered.text).not.toMatch(/average|Bearer|oca_|oc_|token|password|C:\\|\/Users\/|rawError|private content/i);
});

test("runner rejects a canonical output-root junction before its first filesystem or child mutation", () => {
  test.setTimeout(10 * 60_000);
  const resultsRoot = path.join(workspaceRoot, "test-results");
  const protectedRoot = mkdtempSync(path.join(tmpdir(), "phase5-preflight-"));
  const protectedData = path.join(protectedRoot, ".data");
  const alias = path.join(resultsRoot, `phase5-load-preflight-${process.pid}-${Date.now()}`);
  mkdirSync(protectedData, { recursive: true });
  mkdirSync(resultsRoot, { recursive: true });
  try {
    symlinkSync(protectedData, alias, "junction");
    const result = spawnSync(process.execPath, ["--no-warnings", runnerPath], {
      cwd: workspaceRoot,
      encoding: "utf8",
      env: {
        ...process.env,
        PHASE5_LOAD_TEST_RUN: "1",
        PHASE5_LOAD_TEST_ROOT: alias,
      },
      timeout: 9 * 60_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    expect(result.status, result.stderr || result.stdout).not.toBe(0);
    expect(readdirSync(protectedData)).toEqual([]);
    expect(existsSync(path.join(protectedData, "reports"))).toBe(false);
    expect(existsSync(path.join(protectedData, "build"))).toBe(false);
    expect(existsSync(path.join(protectedData, "dist"))).toBe(false);
  } finally {
    removeDirectoryAliasOnly(alias);
    expect(existsSync(protectedData)).toBe(true);
    expect(readdirSync(protectedData)).toEqual([]);
    const resolvedProtected = path.resolve(protectedRoot), resolvedTemp = path.resolve(tmpdir());
    expect(resolvedProtected.startsWith(`${resolvedTemp}${path.sep}`)).toBe(true);
    rmSync(resolvedProtected, { recursive: true, force: true });
  }
});

test("an early report mkdir failure still attempts every bounded cleanup target", () => {
  test.setTimeout(10 * 60_000);
  const resultsRoot = path.join(workspaceRoot, "test-results");
  const runRoot = path.join(resultsRoot, `phase5-load-mkdir-failure-${process.pid}-${Date.now()}`);
  mkdirSync(runRoot, { recursive: true });
  writeFileSync(path.join(runRoot, "reports"), "blocks mkdir", "utf8");
  for (const name of ["attempt-1", "attempt-2", "build", "dist"]) mkdirSync(path.join(runRoot, name), { recursive: true });
  try {
    const result = spawnSync(process.execPath, ["--no-warnings", runnerPath], {
      cwd: workspaceRoot,
      encoding: "utf8",
      env: { ...process.env, PHASE5_LOAD_TEST_RUN: "1", PHASE5_LOAD_TEST_ROOT: runRoot },
      timeout: 9 * 60_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    expect(result.status, result.stderr || result.stdout).not.toBe(0);
    const diagnostic = JSON.parse(result.stderr.trim().split(/\r?\n/).at(-1) || "{}") as Record<string, unknown>;
    expect(diagnostic).toEqual({
      originalFailure: "report_mkdir_failed",
      childStopsAttempted: 0,
      rootCleanupAttempted: ["attempt_1", "attempt_2", "build", "dist"],
      cleanupFailures: [],
      ownedChildrenRemaining: 0,
    });
    expect(readdirSync(runRoot)).toEqual(["reports"]);
  } finally {
    const resolved = path.resolve(runRoot), boundary = path.resolve(resultsRoot);
    expect(resolved.startsWith(`${boundary}${path.sep}`) && path.basename(resolved).startsWith("phase5-load-")).toBe(true);
    rmSync(resolved, { recursive: true, force: true });
  }
});

test("one cleanup failure preserves the post-start failure and does not skip later cleanup", () => {
  test.setTimeout(10 * 60_000);
  const resultsRoot = path.join(workspaceRoot, "test-results");
  const runRoot = path.join(resultsRoot, `phase5-load-cleanup-failure-${process.pid}-${Date.now()}`);
  mkdirSync(resultsRoot, { recursive: true });
  try {
    const result = spawnSync(process.execPath, ["--no-warnings", runnerPath], {
      cwd: workspaceRoot,
      encoding: "utf8",
      env: {
        ...process.env,
        PHASE5_LOAD_TEST_RUN: "1",
        PHASE5_LOAD_TEST_ROOT: runRoot,
        PHASE5_LOAD_TEST_FAILURE: "after_server_start",
        PHASE5_LOAD_TEST_CLEANUP_FAILURE: "attempt_1",
      },
      timeout: 9 * 60_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    expect(result.status, result.stderr || result.stdout).not.toBe(0);
    const evidence = JSON.parse(readFileSync(path.join(runRoot, "reports", "cleanup-probe.json"), "utf8")) as Record<string, unknown>;
    expect(evidence).toEqual({
      originalFailure: "test_failure_after_server_start",
      childStopsAttempted: 0,
      rootCleanupAttempted: ["attempt_1", "attempt_2", "build", "dist"],
      cleanupFailures: [{ target: "attempt_1", category: "cleanup_failed" }],
      ownedChildrenRemaining: 0,
    });
    expect(existsSync(path.join(runRoot, "attempt-1"))).toBe(true);
    expect(existsSync(path.join(runRoot, "attempt-2"))).toBe(false);
    expect(existsSync(path.join(runRoot, "build"))).toBe(false);
    expect(existsSync(path.join(runRoot, "dist"))).toBe(false);
  } finally {
    const resolved = path.resolve(runRoot), boundary = path.resolve(resultsRoot);
    expect(resolved.startsWith(`${boundary}${path.sep}`) && path.basename(resolved).startsWith("phase5-load-")).toBe(true);
    rmSync(resolved, { recursive: true, force: true });
  }
});

test("classroom-v1 real isolated HTTP SSE protocol continuity checksum and receipt uniqueness pass twice", async () => {
  test.setTimeout(10 * 60_000);
  if (!existsSync(runnerPath)) return;
  const result = spawnSync(process.execPath, ["--no-warnings", runnerPath], {
    cwd: workspaceRoot,
    encoding: "utf8",
    env: { ...process.env, PHASE5_LOAD_TEST_RUN: "1" },
    timeout: 9 * 60_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  expect(result.status, result.stderr || result.stdout).toBe(0);
  const report = JSON.parse(result.stdout) as Record<string, unknown>;
  expect(report.attemptDenominator).toBe(2);
  expect(report.passedAttempts).toBe(2);
  expect(report.failedAttempts).toBe(0);
  expect(report.claimable).toBe(true);
  expect(report.failures).toEqual([]);
  expect(report.integrity).toEqual({ eventContinuity: true, receiptUniqueness: true, artifactChecksums: true });
  const attempts = report.attempts as Array<{
    receiptUniqueness: {
      responseEffectKeys: Record<string, unknown>;
      idempotencyRetries: Record<string, unknown>;
    };
    artifactChecksums: { checks: Array<{ matched: boolean }> };
  }>;
  expect(attempts).toHaveLength(2);
  for (const attempt of attempts) {
    expect(attempt.receiptUniqueness.responseEffectKeys).toEqual({ numerator: 208, denominator: 208, duplicateCount: 0 });
    expect(attempt.receiptUniqueness.idempotencyRetries).toEqual({
      numerator: 1,
      denominator: 1,
      replayed: true,
      sameReceipt: true,
      sameEffect: true,
      backendSignatureMatchesBeforeRetry: 1,
      backendSignatureMatches: 1,
      totalMessagesBeforeRetry: 120,
      totalMessagesAfterRetry: 120,
      expectedTotalMessagesAfterRetry: 120,
      duplicateEffectCount: 0,
    });
    expect(attempt.artifactChecksums.checks).toHaveLength(12);
    expect(attempt.artifactChecksums.checks.every((check) => check.matched)).toBe(true);
  }
  expect(JSON.stringify(report)).not.toMatch(/wedig\.dev|:3108|Bearer|oca_|oc_|token|password|C:\\|\/Users\/|rawError/i);
});
