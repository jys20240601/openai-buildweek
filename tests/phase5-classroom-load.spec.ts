import { expect, test } from "@playwright/test";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import path from "node:path";

const workspaceRoot = path.resolve(__dirname, "..");
const runnerPath = path.join(workspaceRoot, "scripts", "phase5-load.mjs");
const runnerUrl = pathToFileURL(runnerPath).href;
const METRIC_MARKERS = { utf8: "UTF-8 bytes", codePoints: "Unicode code points" } as const;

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
      aggregate: () => module.aggregateClassroomAttempts(input),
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
  }>(moduleAction("contract"));

  expect(contract.profile).toEqual({
    version: "classroom-v1",
    members: 12,
    sseReaders: 12,
    protocolConnectors: 2,
    messages: 120,
    snapshots: 200,
    tasks: 48,
    artifacts: 12,
    artifactBytes: 64 * 1024,
    presenceWrites: 12,
    healthChecks: 20,
    publicPages: 5,
    attempts: 2,
  });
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
  const aggregate = valueOf<Record<string, unknown>>(moduleAction("aggregate", [
    {
      attempt: 1,
      status: "passed",
      totals: { planned: 441, attempted: 441, passed: 441, failed: 0 },
      latencySamples: { health: [10, 20], snapshot: [100, 200], mutation: [300, 400], publicPage: [500, 600] },
      eventContinuity: { readers: 12, contiguous: true, gaps: [] },
      receiptUniqueness: { accepted: 300, unique: 300, duplicates: [] },
      artifactChecksums: { expected: 12, matched: 12, mismatches: [] },
      failures: [],
    },
    {
      attempt: 2,
      status: "passed",
      totals: { planned: 441, attempted: 441, passed: 440, failed: 1 },
      latencySamples: { health: [11, 21], snapshot: [101, 201], mutation: [301, 401], publicPage: [501, 601] },
      eventContinuity: { readers: 12, contiguous: false, gaps: [{ category: "event_gap" }] },
      receiptUniqueness: { accepted: 300, unique: 300, duplicates: [] },
      artifactChecksums: { expected: 12, matched: 12, mismatches: [] },
      failures: [{ operation: "snapshot", category: "timeout", status: null }],
    },
  ]));
  expect(Object.keys(aggregate)).toEqual([
    "schemaVersion", "profile", "metricDefinitions", "thresholds", "attemptDenominator", "passedAttempts",
    "failedAttempts", "claimable", "totals", "latency", "integrity", "failures", "attempts",
  ]);
  expect(aggregate.attemptDenominator).toBe(2);
  expect(aggregate.passedAttempts).toBe(1);
  expect(aggregate.failedAttempts).toBe(1);
  expect(aggregate.claimable).toBe(false);
  expect(aggregate.totals).toEqual({ planned: 882, attempted: 882, passed: 881, failed: 1 });
  expect(JSON.stringify(aggregate)).not.toMatch(/Bearer|oca_|oc_|token|password|C:\\|\/Users\/|rawError|private content/i);
});

test("Markdown evidence reports the measured envelope units thresholds and every redacted failure without averages", () => {
  const attempts = [
    {
      attempt: 1,
      status: "passed",
      totals: { planned: 474, attempted: 474, passed: 474, failed: 0 },
      latencySamples: { health: [10, 20], snapshot: [100, 200], mutation: [300, 400], publicPage: [500, 600] },
      eventContinuity: { readers: 12, contiguous: true, gaps: [] },
      receiptUniqueness: { accepted: 208, unique: 208, duplicates: [] },
      artifactChecksums: { expected: 12, matched: 12, mismatches: [] },
      failures: [],
    },
    {
      attempt: 2,
      status: "failed",
      totals: { planned: 474, attempted: 474, passed: 473, failed: 1 },
      latencySamples: { health: [11, 21], snapshot: [101, 201], mutation: [301, 401], publicPage: [501, 601] },
      eventContinuity: { readers: 12, contiguous: false, gaps: [{ category: "event_gap" }] },
      receiptUniqueness: { accepted: 208, unique: 208, duplicates: [] },
      artifactChecksums: { expected: 12, matched: 12, mismatches: [] },
      failures: [{ operation: "C:\\Users\\private content", category: "timeout", status: null }],
    },
  ];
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

test("classroom-v1 real isolated HTTP SSE protocol continuity checksum and receipt uniqueness pass twice", async () => {
  test.setTimeout(10 * 60_000);
  if (!existsSync(runnerPath)) return;
  const result = spawnSync(process.execPath, [runnerPath], {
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
  expect(JSON.stringify(report)).not.toMatch(/wedig\.dev|:3108|Bearer|oca_|oc_|token|password|C:\\|\/Users\/|rawError/i);
});
