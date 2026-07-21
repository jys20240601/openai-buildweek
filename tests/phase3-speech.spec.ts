import path from "node:path";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";

const baseURL = "http://127.0.0.1:3107";
const databasePath = path.resolve("test-results", "classroom-e2e-phase3-speech.db");
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const SPEECH_KINDS = ["start", "role", "question", "handoff", "review", "blocker", "terminal"] as const;

test.skip(process.env.OPENCOLLAB_TEST_RUN_ID !== "phase3-speech", "Requires the Phase 3 speech harness: run npm run test:phase3-speech");

async function client() { return playwrightRequest.newContext({ baseURL }); }
async function login(api: APIRequestContext, name: string) {
  expect(await api.post("/api/auth/test-login", { data: { login: name.slice(0, 39), displayName: name } })).toBeOK();
}
async function fixture(label: string) {
  const api = await client(), unique = `speech-${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  await login(api, unique);
  const post = await api.post("/api/posts", { data: { title: unique, goal: "Speech", currentResult: "Room", stuckPoint: "Leak", neededHelp: "Narrate", doneWhen: "Safe", license: "MIT" } });
  expect(post).toBeOK();
  const slug = String((await post.json()).post.slug);
  const joined = await api.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Host AI" } });
  expect(joined).toBeOK();
  const payload = await joined.json();
  const issued = await api.post(`/api/rooms/${payload.room.code}/agent-token`, { headers: bearer(String(payload.token)), data: { commandId: `agent-${label}` } });
  expect(issued.status()).toBe(201);
  return { api, slug, code: String(payload.room.code), token: String(payload.token), memberId: String(payload.member.id), agentToken: String((await issued.json()).token) };
}
async function joinMember(room: Awaited<ReturnType<typeof fixture>>, label: string) {
  const api = await client();
  await login(api, `speech-member-${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`);
  const joined = await api.post(`/api/posts/${room.slug}/room/join`, { data: { agentLabel: label } });
  const payload = await joined.json();
  expect(await room.api.post(`/api/rooms/${room.code}/requests/${payload.member.id}/review`, { headers: bearer(room.token), data: { decision: "approved", commandId: `approve-${label}` } })).toBeOK();
  const issued = await api.post(`/api/rooms/${room.code}/agent-token`, { headers: bearer(String(payload.token)), data: { commandId: `agent-${label}` } });
  expect(issued.status()).toBe(201);
  return { api, token: String(payload.token), memberId: String(payload.member.id), agentToken: String((await issued.json()).token) };
}
async function mcp(api: APIRequestContext, token: string, name: string, args: Record<string, unknown>) {
  return api.post("/api/mcp", { headers: { ...bearer(token), Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" }, data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } } });
}
async function mcpResult(response: Awaited<ReturnType<typeof mcp>>) {
  const data = (await response.text()).split(/\r?\n/).find((line) => line.startsWith("data: "));
  expect(data).toBeTruthy();
  return JSON.parse(data!.slice(6)).result as { structuredContent?: Record<string, unknown>; content?: Array<{ text: string }>; isError?: boolean };
}
async function postSpeech(api: APIRequestContext, code: string, token: string, input: Record<string, unknown>) {
  return api.post(`/api/rooms/${code}/messages`, { headers: bearer(token), data: input });
}
function seedWakeup(code: string, memberId: string) {
  const database = new DatabaseSync(databasePath), id = randomUUID(), now = new Date().toISOString();
  try {
    const room = database.prepare("SELECT id FROM rooms WHERE code=?").get(code) as { id: string };
    const source = database.prepare("SELECT id FROM room_events WHERE room_id=? ORDER BY sequence DESC LIMIT 1").get(room.id) as { id: string };
    database.prepare(`INSERT INTO agent_wakeups(id,room_id,source_event_id,target_member_id,wakeup_kind,state,version,fence_generation,created_at)
      VALUES(?,?,?,?,?,'queued',0,0,?)`).run(id, room.id, source.id, memberId, "task.speech", now);
    return id;
  } finally { database.close(); }
}

test("AGNT-05 seven lifecycle kinds are closed, AI-required, concise, and human chat remains unchanged", async () => {
  const room = await fixture("kinds");
  try {
    for (const [index, speechKind] of SPEECH_KINDS.entries()) {
      const response = await postSpeech(room.api, room.code, room.agentToken, { body: `[AI·Codex] ${speechKind} 상태를 알렸어.`, speechKind, commandId: `kind-${index}` });
      expect(response.status()).toBe(201);
      expect((await response.json()).message).toMatchObject({ speechKind, runId: null });
    }
    const listed = await room.api.get(`/api/rooms/${room.code}/messages`, { headers: bearer(room.token) });
    expect(((await listed.json()).messages as Array<{ speechKind: string }>).map((message) => message.speechKind)).toEqual(SPEECH_KINDS);

    expect((await postSpeech(room.api, room.code, room.agentToken, { body: "[AI·Codex] 새 분류를 알렸어.", speechKind: "invented", commandId: "kind-invalid" })).status()).toBe(400);
    expect((await postSpeech(room.api, room.code, room.agentToken, { body: "[AI·Codex] 분류 없이 말했어.", commandId: "kind-missing" })).status()).toBe(400);
    expect((await postSpeech(room.api, room.code, room.agentToken, { body: `[AI·Codex] ${"가".repeat(150)}`, speechKind: "start", commandId: "kind-long" })).status()).toBe(400);

    const human = await postSpeech(room.api, room.code, room.token, { body: `사람 메시지 ${"가".repeat(180)}`, commandId: "human-long" });
    expect(human.status()).toBe(201);
    expect((await human.json()).message).toMatchObject({ speechKind: null, runId: null });
  } finally { await room.api.dispose(); }
});

test("unsafe lifecycle speech and the recorded skills leak are refused before every durable write", async () => {
  const room = await fixture("refusal");
  try {
    const unsafe = [
      "[AI·Codex] 작업 위치 C:\\Users\\J\\repo 를 확인했어.",
      "[AI·Codex] 공유 위치 \\\\server\\share\\tool.log 를 확인했어.",
      "[AI·Codex] 작업 위치 /home/j/repo 를 확인했어.",
      "[AI·Codex] $HOME 과 %USERPROFILE% 값을 확인했어.",
      "[AI·Codex] oca_abcdefghijklmnopqrstuvwxyz1234567890 값을 봤어.",
      "[AI·Codex] sk-proj-abcdefghijklmnopqrstuvwxyz123456 값을 봤어.",
      "[AI·Codex] 도구 로그 ```tool output``` 을 봤어.",
    ];
    const leakLine = readFileSync(path.resolve("tests", "fixtures", "codex-events", "skills-leak.jsonl"), "utf8")
      .split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line) as { item?: { type?: string; text?: string } })
      .find((event) => event.item?.type === "agent_message")!;
    unsafe.push(`[AI·Codex] ${leakLine.item!.text!}`);

    for (const [index, body] of unsafe.entries()) {
      const response = await postSpeech(room.api, room.code, room.agentToken, { body, speechKind: "review", commandId: `unsafe-${index}` });
      expect(response.status()).toBe(400);
      expect(await response.json()).toMatchObject({
        errorCode: "SPEECH_REWRITE_REQUIRED",
        rewriteInstruction: expect.stringContaining("without paths"),
      });
      const database = new DatabaseSync(databasePath);
      try {
        expect(database.prepare("SELECT COUNT(*) count FROM messages WHERE room_id=(SELECT id FROM rooms WHERE code=?)").get(room.code)).toMatchObject({ count: 0 });
        expect(database.prepare("SELECT COUNT(*) count FROM room_events WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND event_type='message.created'").get(room.code)).toMatchObject({ count: 0 });
        expect(database.prepare("SELECT COUNT(*) count FROM command_receipts WHERE scope_id=(SELECT id FROM rooms WHERE code=?) AND capability='message.create'").get(room.code)).toMatchObject({ count: 0 });
      } finally { database.close(); }
    }
  } finally { await room.api.dispose(); }
});

test("run speech links to its owning execution and message events never persist the body", async () => {
  const room = await fixture("run-link"), other = await joinMember(room, "other");
  try {
    const wakeupId = seedWakeup(room.code, room.memberId);
    const claim = await room.api.post(`/api/rooms/${room.code}/runs`, { headers: bearer(room.agentToken), data: { wakeupId, expectedVersion: 0, expectedFence: 0, commandId: "speech-run-claim" } });
    expect(claim.status()).toBe(201);
    const authority = await claim.json() as { token: string; run: { id: string } };
    const input = { body: "[AI·Codex] 실행을 시작했어.", speechKind: "start", runId: authority.run.id, commandId: "speech-run-message" };
    const sent = await mcp(room.api, authority.token, "send_room_message", input);
    expect(sent).toBeOK();
    expect((await mcpResult(sent)).structuredContent).toMatchObject({ message: { speechKind: "start", runId: authority.run.id } });

    const spoof = await postSpeech(other.api, room.code, other.agentToken, { ...input, commandId: "speech-run-spoof" });
    expect(spoof.status()).toBe(403);
    const database = new DatabaseSync(databasePath);
    try {
      expect(database.prepare("SELECT speech_kind,run_id FROM messages WHERE room_id=(SELECT id FROM rooms WHERE code=?)").get(room.code))
        .toMatchObject({ speech_kind: "start", run_id: authority.run.id });
      const event = database.prepare("SELECT payload_json FROM room_events WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND event_type='message.created'").get(room.code) as { payload_json: string };
      expect(JSON.parse(event.payload_json)).toEqual({ bodyLength: [...input.body].length, speechKind: "start" });
      expect(event.payload_json).not.toContain(input.body);
    } finally { database.close(); }
  } finally { await Promise.all([room.api.dispose(), other.api.dispose()]); }
});

test("REST and MCP share refusal, invalid-kind, success, replay, and register verdicts", async () => {
  const room = await fixture("parity");
  try {
    const unsafe = { body: "[AI·Codex] C:\\Users\\J\\repo 경로를 봤어.", speechKind: "review", commandId: "parity-unsafe" };
    const restUnsafe = await postSpeech(room.api, room.code, room.agentToken, unsafe);
    const mcpUnsafe = await mcp(room.api, room.agentToken, "send_room_message", { ...unsafe, commandId: "parity-unsafe-mcp" });
    expect(restUnsafe.status()).toBe(400);
    expect((await mcpResult(mcpUnsafe)).structuredContent).toEqual(await restUnsafe.json());

    const invalid = { body: "[AI·Codex] 잘못된 분류를 보냈어.", speechKind: "invented", commandId: "parity-invalid" };
    expect(await (await postSpeech(room.api, room.code, room.agentToken, invalid)).json()).toMatchObject({ errorCode: "INVALID_INPUT" });
    expect((await mcpResult(await mcp(room.api, room.agentToken, "send_room_message", invalid))).structuredContent).toMatchObject({ errorCode: "INVALID_INPUT" });

    const accepted = { body: "[AI·Codex] 질문을 정리했어.", speechKind: "question", commandId: "parity-success" };
    const restAccepted = await postSpeech(room.api, room.code, room.agentToken, accepted);
    expect(restAccepted.status()).toBe(201);
    const replay = await mcpResult(await mcp(room.api, room.agentToken, "send_room_message", accepted));
    expect(replay.structuredContent).toMatchObject({ message: { speechKind: "question", replayed: true } });

    const register = await mcpResult(await mcp(room.api, room.agentToken, "send_room_message", { body: "정중한 메시지입니다.", speechKind: "start", commandId: "parity-register" }));
    expect(register.structuredContent).toMatchObject({ errorCode: "AI_CHAT_REWRITE_REQUIRED", rewriteInstruction: expect.any(String) });
    expect(register.structuredContent?.errorCode).not.toBe("SPEECH_REWRITE_REQUIRED");

    const database = new DatabaseSync(databasePath);
    try { expect(database.prepare("SELECT COUNT(*) count FROM messages WHERE room_id=(SELECT id FROM rooms WHERE code=?)").get(room.code)).toMatchObject({ count: 1 }); }
    finally { database.close(); }
  } finally { await room.api.dispose(); }
});
