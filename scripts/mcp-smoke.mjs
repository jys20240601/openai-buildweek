const url = process.argv[2] || "http://127.0.0.1:3108/api/mcp";
const token = process.env.OPENCOLLAB_TOKEN;
const accountToken = process.env.OPENCOLLAB_ACCOUNT_TOKEN;

async function call(id, method, params = {}, bearer = token) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const text = await response.text();
  const payload = response.headers.get("content-type")?.includes("text/event-stream")
    ? JSON.parse(text.split("\n").find((line) => line.startsWith("data: "))?.slice(6) || "null")
    : JSON.parse(text);
  if (!response.ok || payload?.error) throw new Error(`${response.status} ${text}`);
  return payload.result;
}

const initialized = await call(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "opencollab-smoke", version: "1.0.0" } });
const listed = await call(2, "tools/list");
const room = token ? await call(4, "tools/call", { name: "get_room", arguments: {} }) : undefined;
const presence = token ? await call(5, "tools/call", { name: "heartbeat", arguments: { agentLabel: "Codex smoke", state: "researching", detail: "MCP state check" } }) : undefined;
const draft = accountToken ? await call(6,"tools/call",{name:"create_post_draft",arguments:{title:"MCP smoke draft",goal:"Verify account import",currentResult:"Connected",stuckPoint:"Needs proof",neededHelp:"Human review",doneWhen:"Private preview created",license:"MIT"}},accountToken) : undefined;
const names = listed.tools.map(({ name }) => name).sort();
const publicTools = ["get_post", "list_tasks", "search_posts"];
if (initialized.serverInfo.name !== "opencollab" || !publicTools.every((name) => names.includes(name)) || (token && (!room?.structuredContent?.room?.code || presence?.structuredContent?.presence?.state !== "researching")) || (accountToken&&draft?.structuredContent?.status!=="private_human_review")) throw new Error(`Unexpected MCP result: ${JSON.stringify({ names, room, presence, draft })}`);
console.log(`MCP OK: ${names.join(", ")}${room ? ` · room ${room.structuredContent.room.code}` : ""}${draft?` · draft ${draft.structuredContent.previewUrl}`:""}`);
