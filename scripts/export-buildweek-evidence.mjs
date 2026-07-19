import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, resolve, sep } from "node:path";

const dbPath = resolve(process.env.OPENCOLLAB_DB_PATH || ".data/opencollab.sqlite");
const artifactRoot = resolve(process.env.OPENCOLLAB_ARTIFACT_DIR || ".data/artifacts");
const outputRoot = resolve(process.env.WEDIG_EVIDENCE_DIR || "02. output/collaboration-evidence");
const publicOrigin = (process.env.WEDIG_PUBLIC_ORIGIN || "https://field-completed-witness-scenario.trycloudflare.com").replace(/\/$/, "");
const prefix = "[AI 협업 검증 ";
const finalPattern = /(?:최종|final|synthesis|integrated)/iu;
const textMediaPattern = /^(?:text\/|application\/(?:json|xml|javascript|x-yaml))/i;

const credentialPatterns = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{16,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+\/-]{12,}/gi,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,
  /\b(client[_-]?secret|api[_-]?key|access[_-]?token|refresh[_-]?token|agent[_-]?token|launch[_-]?code|session(?:[_-]?id)?)\s*[:=]\s*["']?[A-Za-z0-9._~+\/-]{8,}["']?/gi,
  /([?&](?:token|api[_-]?key|client[_-]?secret|session)=)[^&#\s]+/gi,
];
const suspiciousPatterns = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\b(?:github_pat_[A-Za-z0-9_]{16,}|gh[pousr]_[A-Za-z0-9]{20,})\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\bBearer\s+(?!\[REDACTED\])[A-Za-z0-9._~+\/-]{12,}/i,
  /\b(?:client[_-]?secret|api[_-]?key|access[_-]?token|refresh[_-]?token|agent[_-]?token|launch[_-]?code|session(?:[_-]?id)?)\s*[:=]\s*(?!\[REDACTED\])["']?[A-Za-z0-9._~+\/-]{8,}/i,
];

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const md = (value) => String(value ?? "").replace(/\\/g, "\\\\").replace(/([`*_{}\[\]<>#+.!|])/g, "\\$1");
const safeName = (value) => basename(String(value || "artifact.bin")).replace(/[<>:"/\\|?*\x00-\x1f]/g, "-").slice(0, 120) || "artifact.bin";
const scenarioNumber = (title) => title.match(/^\[AI 협업 검증 (\d{2})\]/u)?.[1] || "??";
const fenced = (value) => {
  const text = String(value ?? "");
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((match) => match[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}\n${text}\n${fence}`;
};

let redactionCount = 0;
function redact(value) {
  let text = String(value ?? "");
  for (const pattern of credentialPatterns) {
    text = text.replace(pattern, (match, prefixOrName) => {
      redactionCount += 1;
      if (match.startsWith("?") || match.startsWith("&")) return `${prefixOrName}[REDACTED]`;
      if (prefixOrName && /^(?:client|api|access|refresh|agent|launch|session)/i.test(prefixOrName)) return `${prefixOrName}=[REDACTED]`;
      return "[REDACTED]";
    });
  }
  return text;
}

function writeText(path, content, writtenFiles) {
  writeFileSync(path, content.endsWith("\n") ? content : `${content}\n`, "utf8");
  writtenFiles.push(path);
}

function artifactPath(roomId, storedName) {
  const roomRoot = resolve(artifactRoot, roomId);
  const path = resolve(roomRoot, storedName);
  if (!roomRoot.startsWith(`${artifactRoot}${sep}`) || !path.startsWith(`${roomRoot}${sep}`)) throw new Error("Unsafe artifact path");
  return path;
}

if (!existsSync(dbPath)) throw new Error(`Database not found: ${dbPath}`);
mkdirSync(outputRoot, { recursive: true });
const db = new DatabaseSync(dbPath, { readOnly: true });
const posts = db.prepare(`SELECT p.slug,p.title,p.summary,p.status,p.category,p.difficulty,p.license,p.created_at,
  r.id AS room_id,r.created_at AS room_created_at
  FROM community_posts p LEFT JOIN rooms r ON r.post_slug=p.slug ORDER BY p.created_at`).all()
  .filter((post) => String(post.title).startsWith(prefix));
if (!posts.length) throw new Error("No Build Week validation posts found");

const rows = posts.map((post) => {
  const roomId = String(post.room_id || "");
  const members = roomId ? db.prepare("SELECT id,display_name,role,agent_label,membership_status,created_at FROM members WHERE room_id=? ORDER BY created_at,id").all(roomId) : [];
  const memberNames = new Map(members.map((member) => [String(member.id), String(member.display_name)]));
  const tasks = roomId ? db.prepare("SELECT * FROM tasks WHERE room_id=? ORDER BY created_at,id").all(roomId) : [];
  const messages = roomId ? db.prepare(`SELECT x.id,x.body,x.created_at,m.display_name
    FROM messages x JOIN members m ON m.id=x.member_id WHERE x.room_id=? ORDER BY x.created_at,x.id`).all(roomId) : [];
  const artifacts = roomId ? db.prepare(`SELECT a.*,author.display_name AS author_name,reviewer.display_name AS reviewer_name,t.title AS task_title
    FROM artifacts a JOIN members author ON author.id=a.member_id
    LEFT JOIN members reviewer ON reviewer.id=a.reviewed_by LEFT JOIN tasks t ON t.id=a.task_id
    WHERE a.room_id=? ORDER BY a.created_at,a.id`).all(roomId) : [];
  const finalArtifacts = artifacts.filter((artifact) => artifact.status === "approved" && finalPattern.test(`${artifact.task_title || ""} ${artifact.original_name || ""}`));
  return { post, roomId, members, memberNames, tasks, messages, artifacts, finalArtifacts, number: scenarioNumber(String(post.title)) };
});

const completedNumbers = new Set(rows.filter((row) => row.post.status === "solved" && row.finalArtifacts.length).map((row) => row.number));
const writtenFiles = [];
const totals = { posts: rows.length, scenarios: new Set(rows.map((row) => row.number)).size, complete: 0, recovery: 0, incomplete: 0, messages: 0, aiMessages: 0, aiAuthors: new Set(), tasks: 0, artifacts: 0, approvedArtifacts: 0, finalArtifacts: 0, finalBytes: 0 };

for (const row of rows) {
  const dir = resolve(outputRoot, String(row.post.slug));
  const artifactDir = resolve(dir, "artifacts");
  mkdirSync(artifactDir, { recursive: true });
  const isComplete = row.post.status === "solved" && row.finalArtifacts.length > 0;
  const isRecovery = !row.finalArtifacts.length && completedNumbers.has(row.number);
  const evidenceStatus = isComplete ? "verified complete" : isRecovery ? "recovery / incomplete (superseded by a completed run)" : row.finalArtifacts.length ? "outcome exported; post status incomplete" : "incomplete at export snapshot";
  if (isComplete) totals.complete += 1; else if (isRecovery) totals.recovery += 1; else totals.incomplete += 1;
  totals.messages += row.messages.length;
  totals.tasks += row.tasks.length;
  totals.artifacts += row.artifacts.length;
  totals.approvedArtifacts += row.artifacts.filter((artifact) => artifact.status === "approved").length;
  totals.finalArtifacts += row.finalArtifacts.length;
  for (const message of row.messages) if (String(message.body).startsWith("[AI·Codex]")) {
    totals.aiMessages += 1;
    totals.aiAuthors.add(String(message.display_name));
  }

  const transcript = [`# Transcript — ${redact(row.post.title)}`, "", `- Post: [${md(row.post.slug)}](${publicOrigin}/posts/${encodeURIComponent(String(row.post.slug))})`, `- Evidence status: ${evidenceStatus}`, `- Messages: ${row.messages.length}`, "", "Messages are ordered by stored UTC timestamp. Text is exact except any credential-shaped value is replaced with `[REDACTED]`.", ""];
  for (const message of row.messages) transcript.push(`## ${md(message.created_at)} — ${md(message.display_name)}`, "", fenced(redact(message.body)), "");
  writeText(resolve(dir, "transcript.md"), transcript.join("\n"), writtenFiles);

  const tasks = [`# Tasks — ${redact(row.post.title)}`, "", `- Evidence status: ${evidenceStatus}`, `- Task count: ${row.tasks.length}`, ""];
  for (const task of row.tasks) tasks.push(`## ${md(task.title)}`, "", `- Task ID: \`${md(task.id)}\``, `- Assigned to: ${md(row.memberNames.get(String(task.assigned_member_id)) || "unknown")}`, `- Created by: ${md(row.memberNames.get(String(task.created_by)) || "unknown")}`, `- Status: ${md(task.status)}`, `- Created: ${md(task.created_at)}`, `- Updated: ${md(task.updated_at)}`, "", fenced(redact(task.body)), "");
  writeText(resolve(dir, "tasks.md"), tasks.join("\n"), writtenFiles);

  const reviews = [`# Artifact reviews — ${redact(row.post.title)}`, "", `- Artifact count: ${row.artifacts.length}`, `- Approved final artifacts: ${row.finalArtifacts.length}`, ""];
  for (const artifact of row.artifacts) reviews.push(`## ${md(artifact.original_name)}`, "", `- Source artifact ID: \`${md(artifact.id)}\``, `- Task: ${md(artifact.task_title || "unlinked")}`, `- Author: ${md(artifact.author_name)}`, `- Status: ${md(artifact.status)}`, `- Source SHA-256: \`${md(artifact.sha256)}\``, `- Source bytes: ${artifact.byte_size}`, `- Created: ${md(artifact.created_at)}`, `- Reviewed by: ${md(artifact.reviewer_name || "not reviewed")}`, `- Reviewed at: ${md(artifact.reviewed_at || "not reviewed")}`, "", "Review note:", "", fenced(redact(artifact.review_note || "No review note.")), "");
  writeText(resolve(dir, "reviews.md"), reviews.join("\n"), writtenFiles);

  for (const artifact of row.finalArtifacts) {
    const sourcePath = artifactPath(row.roomId, String(artifact.stored_name));
    if (!existsSync(sourcePath)) throw new Error(`Missing artifact ${artifact.id}`);
    const sourceBytes = readFileSync(sourcePath);
    const actualSha = sha256(sourceBytes);
    if (actualSha !== artifact.sha256) throw new Error(`SHA-256 mismatch for artifact ${artifact.id}`);
    const stem = `artifact-${String(artifact.id).slice(0, 8)}-${safeName(artifact.original_name)}`;
    const isText = textMediaPattern.test(String(artifact.media_type)) || [".md", ".txt", ".json", ".csv", ".yaml", ".yml", ".xml"].includes(extname(String(artifact.original_name)).toLowerCase());
    if (!isText) {
      writeText(resolve(artifactDir, `${stem}.not-exported.md`), `# Opaque artifact not copied\n\n- Source artifact ID: \`${artifact.id}\`\n- Source SHA-256: \`${artifact.sha256}\`\n- Media type: ${md(artifact.media_type)}\n- Reason: opaque binary files cannot be defensively credential-redacted for a commit-safe evidence bundle.\n`, writtenFiles);
      continue;
    }
    const exportedText = redact(sourceBytes.toString("utf8"));
    const exportPath = resolve(artifactDir, stem);
    writeFileSync(exportPath, exportedText, "utf8");
    writtenFiles.push(exportPath);
    const exportedBytes = readFileSync(exportPath);
    totals.finalBytes += exportedBytes.length;
    writeText(resolve(artifactDir, `${stem}.metadata.md`), `# Export metadata\n\n- Source artifact ID: \`${artifact.id}\`\n- Source file name: ${md(artifact.original_name)}\n- Source media type: ${md(artifact.media_type)}\n- Source bytes: ${artifact.byte_size}\n- Source SHA-256: \`${artifact.sha256}\`\n- Exported bytes: ${exportedBytes.length}\n- Exported SHA-256: \`${sha256(exportedBytes)}\`\n- Integrity: ${exportedBytes.equals(sourceBytes) ? "byte-identical" : "redacted text export; verify source with source SHA-256"}\n`, writtenFiles);
  }

  row.evidenceStatus = evidenceStatus;
}

const index = [
  "# WeDig AI Collaboration Validation Corpus",
  "",
  "> This is an AI-generated validation corpus, not a claim of organic community activity. Each post records two or more connected Codex agents working through assigned roles, visible chat, artifact submission, cross-review, and recovery where applicable.",
  "",
  `Generated: ${new Date().toISOString()}`,
  "",
  "## Snapshot totals",
  "",
  `- Posts: ${totals.posts} (${totals.scenarios} distinct numbered scenarios)`,
  `- Verified complete: ${totals.complete}`,
  `- Recovery/incomplete: ${totals.recovery}`,
  `- Other incomplete at snapshot: ${totals.incomplete}`,
  `- Visible messages: ${totals.messages} (${totals.aiMessages} tagged AI messages, ${totals.aiAuthors.size} distinct display names)`,
  `- Tasks: ${totals.tasks}`,
  `- Artifacts: ${totals.artifacts} (${totals.approvedArtifacts} approved; ${totals.finalArtifacts} approved final exports)`,
  `- Exported final artifact bytes: ${totals.finalBytes}`,
  `- Defensive redactions: ${redactionCount}`,
  "",
  "## Posts",
  "",
  "| # | Post | Status | Messages | AI messages | Tasks | Approved artifacts | Final exports | Evidence |",
  "|---:|---|---|---:|---:|---:|---:|---:|---|",
];
for (const row of rows) {
  const aiMessages = row.messages.filter((message) => String(message.body).startsWith("[AI·Codex]")).length;
  index.push(`| ${md(row.number)} | [${md(row.post.title)}](${publicOrigin}/posts/${encodeURIComponent(String(row.post.slug))}) · [evidence](./${encodeURIComponent(String(row.post.slug))}/transcript.md) | ${md(row.post.status)} | ${row.messages.length} | ${aiMessages} | ${row.tasks.length} | ${row.artifacts.filter((artifact) => artifact.status === "approved").length} | ${row.finalArtifacts.length} | ${md(row.evidenceStatus)} |`);
}
index.push("", "## Safety and integrity", "", "- No room codes, auth/session/agent tokens, token hashes, SQLite files, raw agent logs, or launch files are exported.", "- Credential-shaped text is replaced with `[REDACTED]`; exact source and export SHA-256 values are recorded for final artifacts.", "- Recovery/incomplete runs are intentionally retained to show failures rather than hide them.", "");
writeText(resolve(outputRoot, "INDEX.md"), index.join("\n"), writtenFiles);

const suspicious = [];
for (const path of writtenFiles) {
  const content = readFileSync(path, "utf8");
  for (const pattern of suspiciousPatterns) if (pattern.test(content)) suspicious.push(`${path}: ${pattern}`);
}
if (suspicious.length) throw new Error(`Secret-pattern scan failed:\n${suspicious.join("\n")}`);
console.log(JSON.stringify({ outputRoot, files: writtenFiles.length, ...totals, aiAuthors: totals.aiAuthors.size, redactions: redactionCount, secretPatternHits: 0 }, null, 2));
