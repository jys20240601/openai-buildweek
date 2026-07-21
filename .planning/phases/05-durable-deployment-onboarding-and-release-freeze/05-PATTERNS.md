# Phase 5: Durable Deployment, Onboarding, and Release Freeze - Pattern Map

**Mapped:** 2026-07-21
**Scope:** CONTEXT, RESEARCH, and approved UI-SPEC
**Rule:** Preserve the Windows/Next.js/SQLite/artifact/Cloudflare topology and add no package.

## File Classification

The exact new filenames below are the recommended planner targets where upstream documents left naming to agent discretion.

| New/Modified File | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `scripts/wedig-production-task.ps1` | operations/controller | OS lifecycle, request-response | `scripts/start-wedig-production.ps1` | role-match |
| `scripts/start-wedig-production.ps1` | operations/controller | process I/O, health polling | same file | exact |
| `scripts/classroom-status.ps1` | operations/probe | request-response | same file | exact |
| `scripts/phase5-backup-restore.mjs` | utility/service | SQLite + file I/O, batch | `scripts/export-buildweek-evidence.mjs` | data-flow match |
| `scripts/phase5-trace-export.mjs` | utility/service | SQLite read + transform | `scripts/export-buildweek-evidence.mjs` | exact role |
| `scripts/phase5-load.mjs` | load runner | concurrent request-response, batch | `scripts/buildweek-multi-post-loop.mjs` | exact role |
| `scripts/phase5-release.mjs` | release controller | file I/O + public verification | `scripts/phase4-real-use.mjs` | role-match |
| `scripts/phase5-external-uat.mjs` | evidence validator | file I/O + transform | `scripts/phase4-real-use.mjs` | exact role |
| `01. docs/phase5-external-uat-template.md` | evidence template | manual capture | Phase 4 real-use JSON/Markdown contract | role-match |
| `release/wedig-release.json` + detached `.sha256` | config/evidence | immutable file I/O | Phase 4 evidence/attempt JSON | role-match |
| `src/lib/release-manifest.ts` | service/model | strict file read + readiness transform | `src/lib/connector-session-store.ts` | role-match |
| `src/lib/db.ts` | migration/store | schema migration | same file | exact |
| `src/lib/collab-store.ts` | store/service | artifact CRUD + public projection | same file | exact |
| `src/app/api/release/route.ts` | public route | request-response | `src/app/api/posts/[slug]/artifacts/route.ts` | exact role |
| `src/app/api/health/route.ts` | public route | request-response | same file | exact |
| `src/components/post-artifacts.tsx` | client component | async read + render | same file | exact |
| `src/app/game.css` | presentation | responsive styling | same file | exact |
| `src/lib/i18n.ts` | config/model | locale lookup | same file | exact |
| `scripts/phase5-ops-fixtures.cjs` | test fixture/controller | isolated process/file I/O | `scripts/phase4-artifact-fixtures.cjs` | exact role |
| `tests/phase5-release.spec.ts` | browser/integration test | mocked + live request-response | `tests/phase4-results.spec.ts` | exact role |
| `tests/phase5-onboarding.spec.ts` | browser/backstop test | multi-context governed journey | `tests/phase4-backstop.spec.ts` | exact role |
| `package.json` | config | command DAG | same file | exact |
| `.github/workflows/ci.yml` | config | CI batch | same file | exact |

## Pattern Assignments

### Windows operations: task lifecycle, exact listener, and readiness

**Apply to:** `scripts/wedig-production-task.ps1`, `scripts/start-wedig-production.ps1`, `scripts/classroom-status.ps1`.

**Analog 1 — exact WeDig listener, fail closed:** `scripts/start-wedig-production.ps1:32-50`

```powershell
function Get-WeDigListenerProcess {
    $connections = @(Get-NetTCPConnection -LocalPort 3108 -State Listen -ErrorAction SilentlyContinue)
    foreach ($connection in $connections) {
        $process = Get-CimInstance Win32_Process -Filter "ProcessId = $($connection.OwningProcess)"
        if ($process -and $process.Name -eq "node.exe" -and
            $process.CommandLine -like "*$projectRoot*" -and
            $process.CommandLine -like "*next*start*" -and
            $process.CommandLine -like "*--port 3108*") { return $process }
    }
    return $null
}
if ($portListener -and -not $wedigListener) { throw "Port 3108 ... is not the expected WeDig next start command." }
```

Keep this identity check as a shared helper or reproduce it exactly in lifecycle `status`; task-name or port-only checks are insufficient. Preserve PowerShell 5.1 syntax, `$ErrorActionPreference = "Stop"`, `-LiteralPath`, hidden child windows, and fixed task name/path comparisons.

**Analog 2 — bounded child readiness and named tunnel ensure:** `scripts/start-wedig-production.ps1:52-70,73-90`

```powershell
$deadline = (Get-Date).AddSeconds(30)
do { Start-Sleep -Milliseconds 250; $wedigListener = Get-WeDigListenerProcess }
while (-not $wedigListener -and (Get-Date) -lt $deadline)
if (-not $wedigListener) { throw "The expected WeDig production process did not become ready on port 3108." }

$namedTunnel = Get-CimInstance Win32_Process -Filter "Name = 'cloudflared.exe'" | Where-Object {
    $_.CommandLine -like "*wedig-prod*" -and $_.CommandLine -like "*config.yml*"
}
```

The new scheduler controller should offer exact `install|status|remove`; compare action path, principal, Startup/Logon/repeating triggers, `StartWhenAvailable`, `IgnoreNew`, and restart settings. Never serialize credentials.

**Analog 3 — explicit probes and nonzero aggregate exit:** `scripts/classroom-status.ps1:19-35,55-77`

```powershell
$listener = Get-NetTCPConnection -State Listen -LocalPort $uri.Port -ErrorAction SilentlyContinue
try {
  $response = Invoke-WebRequest -UseBasicParsing "$base/..." -TimeoutSec 4
  $webOk = $response.StatusCode -eq 200
} catch { ... }
if (Test-Path -LiteralPath $DataPath) { $db = Get-Item -LiteralPath $DataPath }
if (-not $listener -or -not $webOk -or -not $lanOk) { exit 1 }
```

Replace human-only messages with five explicit safe check records plus aggregate exit status; omit PID/path/error details from any public response.

### Release manifest, readiness route, and artifact binding

**Apply to:** `src/lib/release-manifest.ts`, `src/lib/db.ts`, `src/lib/collab-store.ts`, `src/app/api/release/route.ts`, `src/app/api/health/route.ts`, `release/wedig-release.json`.

**Analog 1 — strict closed vocabulary and compatibility:** `src/lib/connector-session-store.ts:25-40,66-110`

```typescript
export const SUPPORTED_RUNTIMES = [
  { name: "codex", minimumVersion: "0.144.0", maximumVersionExclusive: "1.0.0" },
] as const;
export const SUPPORTED_CONNECTOR_RANGE = { minimumVersion: "1.0.0", maximumVersionExclusive: "2.0.0" } as const;
const REPORT_KEYS = new Set(["connectorVersion", "runtimeName", "runtimeVersion", "codexAvailable", "nodeSupported", "loginPresent", "commandId"]);

function strictReport(input: ReportConnectorSessionInput) {
  if (!input || Object.keys(input).some((key) => !REPORT_KEYS.has(key)) ||
      Object.keys(input).length !== REPORT_KEYS.size) throw new Error("INVALID_INPUT");
  ...
}
```

`release-manifest.ts` should use `as const` field/check orders, exact key counts, bounded normalized strings, semver range checks, server timestamps, detached SHA-256 verification, and a least-ready aggregate. A missing/unknown/stale check cannot become Ready.

**Analog 2 — atomic migrations and server-owned immutable artifact fields:** `src/lib/db.ts:609-625`; `src/lib/collab-store.ts:1173-1255`

```typescript
database.exec("BEGIN IMMEDIATE");
try {
  migration.up(database);
  database.prepare("INSERT INTO schema_migrations(version,name,applied_at) VALUES(?,?,?)")
    .run(migration.version, migration.name, new Date().toISOString());
  database.exec("COMMIT");
} catch (error) {
  try { database.exec("ROLLBACK"); } catch {}
  throw error;
}
```

Add `release_id` through the next migration and populate it only from the server's current candidate release during artifact insertion; do not accept it in `ArtifactInput`. Preserve write-once blob/hash behavior and rollback file cleanup (`collab-store.ts:1182-1254`).

**Analog 3 — public allowlisted projection, exact effective record:** `src/lib/collab-store.ts:1098-1157`; route `src/app/api/posts/[slug]/artifacts/route.ts:5-8`

```typescript
if (!publicationRow || publicationRow.decision !== "publish" ||
    Number(publicationRow.artifact_version) !== Number(artifact.version)) {
  throw new Error("PUBLICATION_PROJECTION_INVALID");
}
return { artifacts: [...selected.values()].map((artifact) => publicArtifactDossier(artifact, connection)), scope: "public" as const };

export async function GET(_request: Request, { params }: ...) {
  ...
  return Response.json(listPostArtifacts(slug), { headers: { "Cache-Control": "no-store" } });
}
```

The new release route must return one sanitized response resolving manifest, result relation, server freshness, seven version fields, and five checks for the same release ID. Keep `/api/health` backward-compatible with its exact `{service,schemaVersion,buildId}` shape (`src/app/api/health/route.ts:8-18`); do not merge release fields into it.

### Backup/restore, trace export, load, release, and external UAT scripts

**Apply to:** all new `scripts/phase5-*.mjs`, the UAT template, and frozen manifest files.

**Analog 1 — path containment, read-only SQLite, SHA-256, and secret scan:** `scripts/export-buildweek-evidence.mjs:1-9,14-34,64-78,129-147,181-190`

```javascript
const db = new DatabaseSync(dbPath, { readOnly: true });
function artifactPath(roomId, storedName) {
  const roomRoot = resolve(artifactRoot, roomId);
  const path = resolve(roomRoot, storedName);
  if (!roomRoot.startsWith(`${artifactRoot}${sep}`) || !path.startsWith(`${roomRoot}${sep}`)) {
    throw new Error("Unsafe artifact path");
  }
  return path;
}
const actualSha = sha256(readFileSync(sourcePath));
if (actualSha !== artifact.sha256) throw new Error(...);
if (suspicious.length) throw new Error(`Secret-pattern scan failed...`);
```

The backup runner should stage under an explicit isolated root, use `node:sqlite.backup()`, copy only DB-allowlisted immutable blobs, validate exact set/size/hash plus DB integrity, refuse workspace/live roots and port 3108, then atomically promote the snapshot. Restore validation never overwrites production. The trace exporter should select fixed causal columns and alias identifiers before output; never query message/review/publication bodies or secrets.

**Analog 2 — strict CLI/evidence allowlist and fixed public verification:** `scripts/phase4-real-use.mjs:39-108,208-255,363-446,515-535`

```javascript
function assertExactKeys(value, allowed, label) {
  const actual = Object.keys(value).sort(), expected = allowed.slice().sort();
  if (actual.join("|") !== expected.join("|")) throw new Error(`${label} has unexpected fields`);
}
const healthResponse = await readOnlyFetch(`${origin}/api/health`);
assertExactKeys(healthPayload, ["service", "schemaVersion", "buildId"], "health response");
...
assertRedacted({ evidence, markdown: md });
process.exitCode = 1;
```

Reuse this for candidate/freeze verification and the external UAT validator: explicit expected release/artifact/SHA inputs, exact-key JSON, denominator fields (`total/passed/failed`), fixed-origin redirect guard, no token/path/private-body output, JSON + Markdown, and nonzero exit on missing or false required evidence. The template must separately record `cleanBrowserAndMachine` and `githubIdentityNeverSeenBefore`; absence remains failure.

**Analog 3 — bounded concurrency and honest denominator:** `scripts/buildweek-multi-post-loop.mjs:7-13,40-55,112-123`

```javascript
const count = Math.max(1, Number(process.env.WEDIG_LOOP_COUNT) || 10);
const concurrency = Math.max(1, Math.min(2, Number(process.env.WEDIG_LOOP_CONCURRENCY) || 2));
async function pool(items, limit, worker) { ... await Promise.all(...); return results; }
const report = { runTag, origin, count: results.length, concurrency,
  passed: results.filter((item) => item.success).length,
  failed: results.filter((item) => !item.success).length, results };
if (report.failed) process.exitCode = 1;
```

The load runner uses the locked profile exactly, isolated data/port, `performance.now()` samples, deterministic p50/p95/max, every failure, event gaps/duplicates, and checksum facts. Run twice; publish only the actually passing envelope.

### Results release panel, CSS, and bilingual copy

**Apply to:** `src/components/post-artifacts.tsx`, `src/app/game.css`, `src/lib/i18n.ts`.

**Analog 1 — existing async panel boundary:** `src/components/post-artifacts.tsx:29-50,76-104`

```tsx
const [artifacts, setArtifacts] = useState<PublicArtifactDossier[]>([]);
const [loading, setLoading] = useState(true), [error, setError] = useState("");
const load = async () => {
  setLoading(true); setError("");
  try {
    const response = await fetch(..., { cache: "no-store" });
    if (!response.ok) throw new Error(...);
    setArtifacts(...);
  } catch (cause) { setError(cause instanceof Error ? cause.message : t(...)); }
  finally { setLoading(false); }
};
```

Mount one semantic release `<section>` after the existing header/intro and before current loading/error/empty/list content. Keep the one `ProjectionPanel` at lines 76-79. Use server `observedAt`, a `<dl>` in fixed version order, a list in fixed readiness order, disabled refresh while loading, polite status, sanitized alert, and no destructive control. Reject stale responses/races rather than mixing snapshots.

**Analog 2 — square dossier and mobile reflow:** `src/app/game.css:48-49`

```css
.public-result-dossier{min-width:0;border:2px solid var(--border-strong);background:var(--card);padding:20px}
.public-proof-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.public-proof-grid>div{min-width:0;border-left:4px solid #3e6f81;background:#f3f1e9;padding:11px}
@media(max-width:760px){.public-proof-grid,.public-result-columns{grid-template-columns:minmax(0,1fr)}}
```

Add release-specific selectors adjacent to these rules. Use only UI-SPEC tokens/colors, `overflow-wrap:anywhere` for IDs, 48px controls, one-column mobile, and no animation (existing reduced-motion policy remains untouched).

**Analog 3 — paired locale dictionaries and typed keys:** `src/lib/i18n.ts:1-5,283-316,610-643,659-668`

```typescript
export const LOCALES = ["ko", "en"] as const;
const messages = { ko: { ... }, en: { ... } } as const;
export type MessageKey = keyof typeof messages.ko;
export function translate(locale: Locale, key: MessageKey) { return messages[locale][key]; }
```

Add every UI-SPEC release string once to both dictionaries with identical keys. Do not concatenate translated fragments around evidence values. Locale switching must alter chrome only, not release data/state.

### Fixtures and browser verification

**Apply to:** `scripts/phase5-ops-fixtures.cjs`, `tests/phase5-release.spec.ts`, `tests/phase5-onboarding.spec.ts`.

**Analog 1 — isolated fail-closed suite runner:** `scripts/phase4-artifact-fixtures.cjs:7-50,130-150,152-220`

```javascript
function assertTestPath(target) {
  if (target !== testRoot && !target.startsWith(`${testRoot}${path.sep}`)) {
    throw new Error(`Refusing fixture operation outside test-results: ${target}`);
  }
}
if (total === 0) throw new Error("... discovered zero tests");
if (executed === 0) throw new Error("... skipped all ... tests");
```

Reuse unique DB/artifact/dist/report roots, a free nonproduction port, bounded server wait, exact child cleanup, JSON report validation, suite allowlist, and nonzero exit. Add fixture modes for readiness, scheduler shape, backup/restore tampering, trace privacy/completeness, and freeze mismatch. Never target live paths.

**Analog 2 — public state/privacy/responsive test:** `tests/phase4-results.spec.ts:159-194,196-217,252-266`

```typescript
await page.route(`**/api/posts/${room.slug}/artifacts`, (route) => route.fulfill({ status: 503, ... }));
await expect(page.locator(".public-results .live-error")).toContainText(...);
for (const width of [320, 760, 1180]) {
  await page.setViewportSize({ width, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}
await page.getByTestId("locale-toggle").click();
```

Cover loading, ready, partial, stale, unavailable, not-frozen, release/result mismatch, missing values, repeated refresh, both locales, 375px/desktop, 200% zoom, reduced motion, 48px controls, exact field order, no second projection panel, and public-private canaries.

**Analog 3 — independent identities and governed journey:** `tests/phase4-backstop.spec.ts:138-208,289-304`; `tests/session-recovery.spec.ts:3-20`

```typescript
const api = await client();
await login(api, label, displayName);
const joined = await api.post(`/api/posts/${room.slug}/room/join`, ...);
await room.host.api.post(`/api/rooms/${room.code}/requests/${body.member.id}/review`, ...);
...
const reported = await actor.api.post(`/api/rooms/${room.code}/connector`, {
  headers: bearer(resident.token), data: { connectorVersion: "1.0.0", runtimeName: "codex", ... }
});
```

The deterministic onboarding spec proves approval, connector/preflight, speech, task/run/artifact, independent review, host publication, and clean public checksum across separate contexts. It is a backstop only; it must not claim real OAuth, another physical machine, or a never-seen account.

### Package and CI gates

**Apply to:** `package.json`, `.github/workflows/ci.yml`.

**Analog 1:** `package.json:32-42` groups focused suites into one phase and then into one ordered release chain. Add `test:phase5-ops`, `test:phase5-ui`, `test:phase5-load`, and `test:phase5`; insert Phase 5 before regression. Keep `&&` fail-closed ordering.

**Analog 2:** `.github/workflows/ci.yml:10-22` performs one clean Node install, Chromium install, and `npm run test:release`. Pin Node to a compatible 22 patch at or above 22.16 because Phase 5 uses `node:sqlite.backup()`; keep read-only permissions and the timeout explicit.

**Analog 3:** `playwright.config.ts:4-33` owns isolated build/DB/artifact paths, CI workers/retries, and a managed nonproduction server. Phase 5 fixtures should override these paths per suite rather than alter global production defaults.

## Shared Patterns

### Privacy and correlation

- `src/lib/audit-store.ts:23-39,53-68` allowlists state keys before persistence and bounds every identifier.
- `src/lib/room-event-store.ts:26-75,151-159` defines event/payload allowlists and stores `causeEventId`, `correlationId`, `commandId`, and `auditEventId` explicitly.
- `src/lib/command-receipt-store.ts:12-35` canonicalizes fingerprints, requires a transaction, caps output, and rejects token/secret/path/reasoning-shaped result keys.

The Phase 5 trace exporter should join these durable seams plus runs/tasks/artifacts/reviews/publications, but emit aliases and fixed safe facts only. Do not introduce generic request-body logging.

### Error and response boundaries

- Public reads return sanitized `Response.json(..., {headers:{"Cache-Control":"no-store"}})` and explicit 404s.
- Domain validation throws stable uppercase sentinels; routes do not expose exception text.
- Operational/fixture scripts print structured JSON and set nonzero `process.exitCode` on any missing, skipped, partial, stale, mismatched, or tampered requirement.

### Release truth

- Server owns release ID, timestamps, readiness aggregate, artifact binding, and candidate-to-frozen transition.
- Browser only renders one response; it never supplies a version, release ID, timestamp, or freshness threshold.
- Freeze is one-way in the public workflow and requires the complete gate, isolated restore/load, restart recovery, public identity match, real external UAT, trace privacy/completeness, and representative checksum.

## No Close Analog

| File/capability | Reason | Planner guidance |
|---|---|---|
| `scripts/wedig-production-task.ps1` Scheduled Task lifecycle | No checked-in install/status/remove scheduler controller exists. | Follow the existing PowerShell exact-process style plus RESEARCH scheduler settings; test against a uniquely named task and remove only that exact task. |
| `scripts/phase5-backup-restore.mjs` Online Backup API | Existing scripts read SQLite and hash blobs but do not call `node:sqlite.backup()`. | Use RESEARCH's WAL-safe seam, prove it under Node 22.16+ and Node 24, and never fall back to copying the live main/WAL files. |
| Real second-PC/never-seen-account UAT | Browser contexts cannot prove physical-machine or GitHub-history facts. | Use the checked-in template/validator plus human-recorded pass/fail fields and footage references; keep OPS-05 failed when facts are absent. |

## Metadata

**Analog search scope:** `scripts/`, `src/app/api/`, `src/lib/`, `src/components/`, `src/app/*.css`, `tests/`, `package.json`, `.github/workflows/ci.yml`, `playwright.config.ts`

**Strong analogs per role:** maximum 3

**Planner-ready:** yes
