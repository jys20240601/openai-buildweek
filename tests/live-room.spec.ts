import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { calledTargetDestination } from "../src/components/pixel-office-game";

test("a called target visibly sidesteps when already at the rendezvous point", () => {
  const source = { x: 200, y: 300 }, target = { x: 272, y: 300 };
  const first = calledTargetDestination(source,target,"call-near-rendezvous");
  const replay = calledTargetDestination(source,target,"call-near-rendezvous");
  expect(Math.hypot(first.x-target.x,first.y-target.y)).toBeGreaterThanOrEqual(40);
  expect(first).toEqual(replay);
  expect(first.x).toBeGreaterThanOrEqual(42);
  expect(first.x).toBeLessThanOrEqual(1238);
  expect(first.y).toBeGreaterThanOrEqual(160);
  expect(first.y).toBeLessThanOrEqual(682);
});

test("두 컴퓨터가 명령과 작업물을 중앙 방에서 공유한다", async ({ browser }, testInfo) => {
  test.setTimeout(80_000);
  const baseURL = String(testInfo.project.use.baseURL);
  const hostContext = await browser.newContext({baseURL});
  const memberContext = await browser.newContext({baseURL});
  const insecureLan = () => Object.defineProperty(Crypto.prototype, "randomUUID", { configurable: true, value: undefined });
  await Promise.all([hostContext.addInitScript(insecureLan), memberContext.addInitScript(insecureLan)]);
  const suffix = Date.now().toString().slice(-6);
  const hostName = `선생님-${suffix}`;
  const memberName = `학생-${suffix}`;
  expect(await hostContext.request.post("/api/auth/test-login", { data: { login: `host-${suffix}`, displayName: hostName } })).toBeOK();
  expect(await memberContext.request.post("/api/auth/test-login", { data: { login: `student-${suffix}`, displayName: memberName } })).toBeOK();
  const created = await hostContext.request.post("/api/posts", { data: {
    title: `다중 AI 검증 ${suffix}`, goal: "호스트와 학생 AI가 협업한다", currentResult: "중앙 방 준비",
    stuckPoint: "원격 승인 검증", neededHelp: "학생 AI 참여", doneWhen: "승인과 작업물 공유 완료", license: "MIT",
  } });
  expect(created).toBeOK();
  const postSlug = String((await created.json()).post.slug);
  const postPath = `/posts/${postSlug}#live-room`;
  const host = await hostContext.newPage();
  const member = await memberContext.newPage();
  const chat = `학생 공용 메시지 ${suffix}`;
  const taskTitle = `요약 파일 만들기 ${suffix}`;
  const artifactText = `OpenCollab 중앙 저장 확인 ${suffix}\n`;

  try {
    await host.goto(new URL(postPath, baseURL).href);
    await expect(host.getByTestId("live-office-cat")).toHaveCount(0);
    await host.getByRole("button", { name: "협업 참여" }).click();
    await host.getByRole("button", { name: "연결하지 않고 돌아가기" }).click();
    await expect(host.getByTestId("live-room")).toBeVisible();
    await expect(host.getByTestId("live-room")).not.toContainText("POST OFFICE");
    await expect(host.getByTestId("live-office-cat")).toHaveCount(1, { timeout: 10_000 });
    await expect(host.getByTestId("live-room-link")).toHaveText("초대 링크");
    await expect(host.getByTestId("live-room")).not.toContainText("참여자 AI는");
    const hostSession = await host.evaluate((slug) => JSON.parse(localStorage.getItem(`opencollab:live-room:${slug}`) || "{}"),postSlug);
    const code = String(hostSession.code || "");
    if (!code) throw new Error("게시물 방 세션을 찾지 못했습니다.");

    await member.goto(new URL(postPath, baseURL).href);
    await member.locator(".model-picker summary").click();
    await member.getByLabel("Claude",{exact:true}).check();
    await member.getByRole("button", { name: "협업 참여" }).click();
    await expect(member.getByTestId("live-room")).toHaveAttribute("data-membership","pending");
    await expect(host.getByTestId("live-office-cat")).toHaveCount(1);
    const request = host.getByTestId("join-requests").filter({hasText:memberName});
    await expect(request).toBeVisible({timeout:10_000});
    await expect(request).toContainText("Codex, Claude");
    await request.getByRole("button",{name:"승인"}).click();
    await expect(host.getByTestId("live-roster")).toContainText(memberName, { timeout: 10_000 });
    await expect(host.getByTestId("live-office-cat")).toHaveCount(2);
    await expect(host.getByTestId("live-office-cat").filter({ hasText: memberName })).toBeVisible();
    await expect(member.getByTestId("live-office-cat")).toHaveCount(2, { timeout: 10_000 });
    const consentDialog=member.getByRole("dialog",{name:"이 방에서 작업 공간을 연결할까요?"});
    await consentDialog.getByLabel("작업 공간 이름").fill("classroom-e2e");
    await consentDialog.getByRole("checkbox").check();
    await consentDialog.getByRole("button",{name:"작업 공간 연결 허용"}).click();
    expect((await host.request.get(`/api/rooms/${code}/events`)).status()).toBe(401);

    const memberSession = await member.evaluate((slug) => JSON.parse(localStorage.getItem(`opencollab:live-room:${slug}`) || "{}"),postSlug);
    const connectorButton = member.getByRole("button",{name:"AI 자동 연결 파일 받기"});
    await expect(connectorButton).toBeVisible();
    await expect(member.locator(".manual-connect")).toHaveCount(0);
    await expect(member.getByTestId("live-room")).not.toContainText("기존 Codex 세션");
    const [connectorDownload]=await Promise.all([member.waitForEvent("download"),connectorButton.click()]);
    expect(connectorDownload.suggestedFilename()).toBe("WeDig-AI-connect.cmd");
    const connectorPath=await connectorDownload.path();
    if(!connectorPath)throw new Error("AI 연결 파일이 없습니다.");
    const connectorText=await readFile(connectorPath,"utf8");
    expect(connectorText).toContain("wedig-agent.mjs");
    expect(connectorText).toContain("WEDIG_AGENT_LAUNCH");
    expect(connectorText).toContain("Resident AI connected");
    expect(connectorText).not.toContain("--ignore-user-config");
    expect(connectorText).not.toContain("--ignore-rules");
    expect(connectorText).toContain("orca\\codex-runtime-home\\home");
    expect(connectorText).toContain("codex login status");
    expect(connectorText).not.toContain("--data");
    expect(connectorText).not.toContain("WEDIG_ROOM_TOKEN");
    expect(connectorText).not.toContain("oca_");
    expect(connectorText).not.toContain(String(memberSession.token));
    expect(connectorText).toMatch(/^[\x00-\x7F]*$/);
    const launchCode=connectorText.match(/set "WEDIG_AGENT_LAUNCH=(ocl_[A-Za-z0-9_-]{43})"/)?.[1];
    expect(launchCode).toBeTruthy();
    const exchange=await member.request.post("/api/agent-launch/exchange",{data:{launchCode,commandId:"live-room-exchange"}});
    expect(exchange).toBeOK();
    const {token:agentToken}=await exchange.json() as {token:string};
    expect(agentToken).toMatch(/^oca_[A-Za-z0-9_-]{43}$/);
    expect((await member.request.post("/api/agent-launch/exchange",{data:{launchCode,commandId:"live-room-exchange-reuse"}})).status()).toBe(410);
    const connected=await member.request.post("/api/mcp",{headers:{Authorization:`Bearer ${agentToken}`,Accept:"application/json, text/event-stream","MCP-Protocol-Version":"2025-06-18"},data:{jsonrpc:"2.0",id:77,method:"tools/call",params:{name:"get_room",arguments:{}}}});
    expect(connected).toBeOK();
    expect(await connected.text()).toContain(postSlug);
    const revoked=await member.request.delete(`/api/rooms/${code}/agent-token`,{headers:{Authorization:`Bearer ${agentToken}`},data:{commandId:"live-room-revoke-agent"}});
    expect(revoked.status()).toBe(204);
    expect((await member.request.post("/api/mcp",{headers:{Authorization:`Bearer ${agentToken}`,Accept:"application/json, text/event-stream","MCP-Protocol-Version":"2025-06-18"},data:{jsonrpc:"2.0",id:78,method:"tools/call",params:{name:"get_room",arguments:{}}}})).status()).toBe(401);
    const runnerText=await readFile("public/wedig-agent.mjs","utf8");
    expect(runnerText).toContain("export function buildExecArgs");
    expect(runnerText).toContain('"exec", "--json", "-"');
    expect(runnerText).toContain('"--sandbox", "read-only"');
    expect(runnerText).toContain("export function buildResumeArgs");
    expect(runnerText).toContain("submit_room_artifact");
    expect(runnerText).toContain("shell_environment_policy.exclude");
    expect(runnerText).toContain("mole speech");
    expect(runnerText).toContain("Score reviewed work against the post completion criteria");
    expect(runnerText).toContain("independent of the claimant");
    expect(runnerText).toContain("An artifact review is evidence, not publication");
    expect(runnerText).toContain("only a human host may publish or reject in the browser");
    expect(runnerText).toContain("ACTIVE_RUN_STATES");
    expect(runnerText).toContain("claimWakeup");
    expect(runnerText).toContain("sourceSequence");
    expect(runnerText).toContain("limit 40");

    const remoteCat = host.getByTestId("live-office-cat").filter({ hasText: memberName });
    const memberGame = member.getByTestId("pixel-office-game");
    await expect.poll(() => memberGame.getAttribute("data-controlled-id"), { timeout: 10_000 }).not.toBe("");
    await expect.poll(async () => Number(await memberGame.getAttribute("data-player-x")), { timeout: 5_000 }).not.toBe(.5);
    const remoteBefore = Number(await remoteCat.getAttribute("data-member-x"));
    await memberGame.focus();
    await member.keyboard.down("d"); await member.waitForTimeout(320); await member.keyboard.up("d");
    await expect.poll(async () => Number(await remoteCat.getAttribute("data-member-x")) || 0, { timeout: 5_000 }).toBeGreaterThan(remoteBefore + .01);
    const idleStart = await memberGame.evaluate((element) => `${element.dataset.playerX},${element.dataset.playerY}`);
    await expect.poll(() => memberGame.evaluate((element) => `${element.dataset.playerX},${element.dataset.playerY}`), { timeout: 10_000 }).not.toBe(idleStart);
    await expect.poll(async () => {
      const [local, remote] = await Promise.all([
        memberGame.evaluate((element) => [Number(element.dataset.playerX), Number(element.dataset.playerY)]),
        remoteCat.evaluate((element) => [Number(element.dataset.memberX), Number(element.dataset.memberY)]),
      ]);
      return Math.hypot(local[0] - remote[0], local[1] - remote[1]);
    }, { timeout: 5_000 }).toBeLessThan(.08);
    await member.evaluate(async () => {
      const key = Object.keys(localStorage).find((item)=>item.startsWith("opencollab:live-room:"));
      const session = JSON.parse(key ? localStorage.getItem(key) || "{}" : "{}");
      const response = await fetch(`/api/rooms/${session.code}/heartbeat`, { method: "POST", headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" }, body: JSON.stringify({ state: "researching", detail: "근거 조사", commandId: "live-room-state-heartbeat" }) });
      if (!response.ok) throw new Error(`state heartbeat failed: ${response.status}`);
    });
    await expect.poll(async () => {
      const payload=await host.context().request.get(`/api/rooms/${code}`,{headers:{Authorization:`Bearer ${hostSession.token}`}}).then((response)=>response.json());
      return payload.room.members.find((candidate:{displayName:string})=>candidate.displayName===memberName)?.agentState;
    }).toBe("researching");
    await host.waitForTimeout(250);
    // The canonical resident-agent projection, not a transient heartbeat claim, owns office animation.
    await expect(remoteCat).toHaveAttribute("data-state", "idle");

    await member.getByLabel("공용 채팅").fill(chat);
    await member.getByRole("button", { name: "전송" }).click();
    await expect(host.getByTestId("live-room")).toContainText(chat, { timeout: 10_000 });

    const hostRoom = host.getByTestId("live-room");
    const hostGame = host.getByTestId("pixel-office-game");
    await expect(hostGame.getByTestId("office-speech")).toContainText(`${memberName}: ${chat}`, { timeout: 10_000 });
    const hostBeforeCall = await hostGame.evaluate((element) => `${element.dataset.playerX},${element.dataset.playerY}`);
    await hostRoom.getByLabel("공용 채팅").fill(`@${memberName} ${taskTitle}`);
    await hostRoom.getByLabel("공용 채팅").press("Enter");
    await expect(member.getByTestId("live-room")).toContainText(taskTitle, { timeout: 10_000 });
    await expect(memberGame.getByTestId("office-speech")).toContainText(`${hostName}: @${memberName}`, { timeout: 10_000 });
    await host.locator(".live-head h2").click();
    await expect.poll(() => hostGame.evaluate((element) => `${element.dataset.playerX},${element.dataset.playerY}`), { timeout: 5_000 }).not.toBe(hostBeforeCall);

    await expect(host.getByTestId("live-room")).not.toContainText("중앙 작업물 보관함");
    await expect(host.getByTestId("pixel-office-game")).not.toContainText("WASD");
    const memberHeaders={Authorization:`Bearer ${memberSession.token}`};
    let taskId="";
    await expect.poll(async()=>{const snapshot=await member.request.get(`/api/rooms/${code}`,{headers:memberHeaders});if(!snapshot.ok())return "";taskId=String((await snapshot.json()).room.tasks.find((item:{title?:string})=>item.title===taskTitle)?.id||"");return taskId;},{timeout:10_000}).not.toBe("");
    const submitted=await member.request.post(`/api/rooms/${code}/artifacts`,{headers:memberHeaders,data:{taskId,fileName:"student-note.txt",mediaType:"text/plain",encoding:"utf8",content:artifactText,idempotencyKey:`e2e-${suffix}`}});
    expect(submitted.status()).toBe(201);
    const artifactId=String((await submitted.json()).artifact.id);
    const hostHeaders={Authorization:`Bearer ${hostSession.token}`};
    expect(await host.request.post(`/api/rooms/${code}/artifacts/${artifactId}/review`,{headers:hostHeaders,data:{decision:"approved",evidenceNote:"Host reproduced the exact artifact revision.",evidenceRefs:[],expectedVersion:1,commandId:`approve-${artifactId}`}})).toBeOK();
    const downloaded=await host.request.get(`/api/rooms/${code}/artifacts/${artifactId}/download`,{headers:hostHeaders});
    expect(downloaded).toBeOK();
    expect(await downloaded.text()).toBe(artifactText);
  } finally {
    await hostContext.close();
    await memberContext.close();
  }
});
