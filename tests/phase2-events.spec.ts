import path from "node:path";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash,randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { expect,request as playwrightRequest,test,type APIRequestContext } from "@playwright/test";
import { migrateDatabase } from "../src/lib/db";
import { appendRoomEvent,readRoomEventRange } from "../src/lib/room-event-store";
import { commandFingerprint,storeCommandReceipt } from "../src/lib/command-receipt-store";
import { BUDGET_TERMINAL_REASONS,RUN_BUDGET_DEFAULTS,ROUTING_ORIGINS,WAKEUP_KINDS,appendTargetedWakeups,checkRunBudgets,deriveWakeupTargets,type RoutingFacts,type RunBudgetState } from "../src/lib/agent-router";

const baseURL="http://127.0.0.1:3107",auth=(token:string)=>({Authorization:`Bearer ${token}`});
async function client(){return playwrightRequest.newContext({baseURL});}
async function login(api:APIRequestContext,name:string){expect(await api.post("/api/auth/test-login",{data:{login:name,displayName:"Event Host"}})).toBeOK();}
async function fixture(label:string){
  const api=await client(),unique=`evt-${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,7)}`;
  await login(api,unique.slice(0,39));
  const post=await api.post("/api/posts",{data:{title:unique,goal:"Durable ordering",currentResult:"Room",stuckPoint:"Replay",neededHelp:"Verify",doneWhen:"Green",license:"MIT"}});
  expect(post).toBeOK();const slug=String((await post.json()).post.slug);
  const joined=await api.post(`/api/posts/${slug}/room/join`,{data:{agentLabel:"Codex"}});expect(joined).toBeOK();
  const payload=await joined.json();return{api,slug,code:String(payload.room.code),token:String(payload.token),memberId:String(payload.member.id)};
}
async function range(api:APIRequestContext,code:string,token:string,after=0){
  const response=await api.get(`/api/rooms/${code}/event-range?after=${after}&limit=200`,{headers:auth(token)});expect(response).toBeOK();return response.json();
}
async function mcp(api:APIRequestContext,token:string,name:string,args:Record<string,unknown>){
  return api.post("/api/mcp",{headers:{...auth(token),Accept:"application/json, text/event-stream","MCP-Protocol-Version":"2025-06-18"},data:{jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}}});
}
async function mcpResult(response:Awaited<ReturnType<typeof mcp>>){
  const raw=await response.text(),data=raw.split(/\r?\n/).find(line=>line.startsWith("data: "));
  expect(data).toBeTruthy();return JSON.parse(data!.slice(6)).result as {structuredContent?:Record<string,unknown>;content?:Array<{text:string}>;isError?:boolean};
}
const phase2Database=path.resolve("test-results","classroom-e2e-phase2-events.db");

// This suite inspects the prepared fixture database directly, so it only has meaning under
// scripts/phase2-db-fixtures.cjs (npm run test:phase2-events), which pins OPENCOLLAB_TEST_RUN_ID so
// the server and these assertions share one database. A bare `playwright test` both wipes
// test-results/ (its default outputDir) and points the server at a pid-named database this spec
// never reads, so every direct-database assertion would fail for harness reasons rather than
// product reasons. Skip visibly instead of silently excluding the file.
test.skip(process.env.OPENCOLLAB_TEST_RUN_ID!=="phase2-events","Requires the Phase 2 fixture harness: run npm run test:phase2-events");
function seedWakeup(code:string,memberId:string,kind="task.assigned"){
  const connection=new DatabaseSync(phase2Database),id=randomUUID(),now=new Date().toISOString();
  try{
    const room=connection.prepare("SELECT id FROM rooms WHERE code=?").get(code) as {id:string};
    const source=connection.prepare("SELECT id FROM room_events WHERE room_id=? ORDER BY sequence DESC LIMIT 1").get(room.id) as {id:string};
    connection.prepare(`INSERT INTO agent_wakeups(id,room_id,source_event_id,target_member_id,wakeup_kind,state,version,fence_generation,created_at)
      VALUES(?,?,?,?,?,'queued',0,0,?)`).run(id,room.id,source.id,memberId,kind,now);
    return id;
  }finally{connection.close();}
}
function runCredentialRows(roomCode:string){
  const connection=new DatabaseSync(phase2Database);
  try{return connection.prepare(`SELECT c.id,c.secret_hash,c.revoked_at,r.id run_id,r.version,r.fence_generation,r.credential_epoch,r.lease_expires_at
    FROM credentials c JOIN agent_runs r ON r.room_id=c.room_id AND r.member_id=c.member_id
    WHERE r.room_id=(SELECT id FROM rooms WHERE code=?) AND c.credential_class='run' ORDER BY c.created_at,c.id`).all(roomCode) as Array<Record<string,string|number|null>>;}
  finally{connection.close();}
}
async function issueAgent(api:APIRequestContext,code:string,token:string,commandId:string){
  const response=await api.post(`/api/rooms/${code}/agent-token`,{headers:auth(token),data:{commandId}});expect(response.status()).toBe(201);return response.json();
}
async function claimRun(api:APIRequestContext,code:string,memberId:string,agentToken:string,label:string){
  const wakeupId=seedWakeup(code,memberId,`task.${label}`),input={wakeupId,expectedVersion:0,expectedFence:0,commandId:`claim-${label}`};
  const response=await api.post(`/api/rooms/${code}/runs`,{headers:auth(agentToken),data:input});expect(response.status()).toBe(201);return{body:await response.json(),input};
}

test("EVNT-03 run transition enforces fences, receipts, lease renewal, and exact expiry",async()=>{
  const room=await fixture("run-transition");
  try{
    const empty=await room.api.get(`/api/rooms/${room.code}/runs`,{headers:auth(room.token)});expect(empty).toBeOK();expect((await empty.json()).runs).toEqual([]);
    const agent=await issueAgent(room.api,room.code,room.token,"transition-agent"),claimed=await claimRun(room.api,room.code,room.memberId,agent.token,"transition");
    const path=`/api/rooms/${room.code}/runs/${claimed.body.run.id}`,start={action:"transition",toState:"running",expectedVersion:1,expectedFence:1,commandId:"run-transition-start"};
    const first=await room.api.patch(path,{headers:auth(claimed.body.token),data:start});expect(first).toBeOK();const started=await first.json();
    expect(started.run).toMatchObject({state:"running",version:2,fenceGeneration:1,replayed:false,startedAt:expect.any(String)});expect(started.run.receipt).toMatchObject({id:expect.any(String),eventStartSequence:expect.any(Number),eventEndSequence:expect.any(Number)});
    const replay=await room.api.patch(path,{headers:auth(claimed.body.token),data:start});expect(replay).toBeOK();const replayed=await replay.json();expect(replayed.run.receipt).toEqual(started.run.receipt);expect(replayed.run.replayed).toBe(true);
    expect((await room.api.patch(path,{headers:auth(claimed.body.token),data:{...start,toState:"blocked"}})).status()).toBe(409);
    const stale=await room.api.patch(path,{headers:auth(claimed.body.token),data:{action:"renew",expectedVersion:2,expectedFence:0,commandId:"run-stale-fence"}});expect(stale.status()).toBe(409);expect(await stale.json()).toMatchObject({errorCode:"STALE_FENCE"});
    const renewed=await room.api.patch(path,{headers:auth(claimed.body.token),data:{action:"renew",expectedVersion:2,expectedFence:1,commandId:"run-renew"}});expect(renewed).toBeOK();expect(await renewed.json()).toMatchObject({run:{state:"running",version:3,fenceGeneration:1,leaseHealth:"active",receipt:expect.any(Object)}});
    const connection=new DatabaseSync(phase2Database);try{connection.prepare("UPDATE agent_runs SET lease_expires_at=? WHERE id=?").run(new Date().toISOString(),claimed.body.run.id);}finally{connection.close();}
    const expired=await room.api.patch(path,{headers:auth(claimed.body.token),data:{action:"transition",toState:"reviewing",expectedVersion:3,expectedFence:1,commandId:"run-at-exact-expiry"}});expect(expired.status()).toBe(409);expect(await expired.json()).toMatchObject({errorCode:"LEASE_EXPIRED"});
    const hostList=await room.api.get(`/api/rooms/${room.code}/runs`,{headers:auth(room.token)});expect(hostList).toBeOK();expect((await hostList.json()).runs).toEqual(expect.arrayContaining([expect.objectContaining({id:claimed.body.run.id,state:"expired",terminalReason:"lease_expired",leaseHealth:"expired"})]));
    expect(runCredentialRows(room.code).find(row=>row.run_id===claimed.body.run.id)?.revoked_at).toBeTruthy();
  }finally{await room.api.dispose();}
});

test("EVNT-03 ten states and host projection remain bounded while participants see only their own safe run",async()=>{
  const room=await fixture("ten-states"),member=await client();
  try{
    await login(member,`ten-states-member-${Date.now().toString(36)}`);const joined=await member.post(`/api/posts/${room.slug}/room/join`,{data:{agentLabel:"Codex"}});expect(joined).toBeOK();const participant=await joined.json();
    expect(await room.api.post(`/api/rooms/${room.code}/requests/${participant.member.id}/review`,{headers:auth(room.token),data:{decision:"approved",commandId:"approve-ten-states"}})).toBeOK();
    const hostAgent=await issueAgent(room.api,room.code,room.token,"ten-states-host-agent"),participantAgent=await issueAgent(member,room.code,participant.token,"ten-states-participant-agent"),hostRun=await claimRun(room.api,room.code,room.memberId,hostAgent.token,"ten-states-host"),participantRun=await claimRun(member,room.code,participant.member.id,participantAgent.token,"ten-states-participant");
    const states=["queued","claimed","running","blocked","reviewing","done","cancelled","failed","expired","offline"],now=new Date().toISOString(),connection=new DatabaseSync(phase2Database);
    try{
      const seed=connection.prepare(`INSERT INTO agent_wakeups(id,room_id,source_event_id,target_member_id,wakeup_kind,state,version,fence_generation,claimed_run_id,created_at,claimed_at)
        VALUES(?,(SELECT id FROM rooms WHERE code=?),(SELECT id FROM room_events WHERE room_id=(SELECT id FROM rooms WHERE code=?) ORDER BY sequence DESC LIMIT 1),?,?,'claimed',1,1,?,?,?)`);
      const insert=connection.prepare(`INSERT INTO agent_runs(id,room_id,member_id,wakeup_id,source_event_id,claim_command_id,state,version,fence_generation,credential_epoch,claimed_by_credential_id,lease_expires_at,deadline_at,terminal_reason,created_at,updated_at,claimed_at,started_at,blocked_at,reviewing_at,completed_at,cancelled_at,failed_at,expired_at,offline_at)
        SELECT ?,r.id,?,w.id,w.source_event_id,?,?,1,1,1,?, ?,?,?, ?,?,?,?,?,?,?,?,?,?,? FROM rooms r JOIN agent_wakeups w ON w.id=? WHERE r.code=?`);
      for(const state of states.filter(value=>value!=="claimed")){
        const wakeupId=randomUUID(),runId=randomUUID(),terminalReason={done:"completed",cancelled:"host_cancelled",failed:"execution_failed",expired:"lease_expired",offline:"connector_release"}[state]||null;
        seed.run(wakeupId,room.code,room.code,room.memberId,`projection.${state}`,runId,now,now);
        insert.run(runId,room.memberId,`projection-${state}`,state,hostAgent.credentialId,new Date(Date.now()+60_000).toISOString(),new Date(Date.now()+120_000).toISOString(),terminalReason,now,now,now,["running","blocked","reviewing","done","failed","offline"].includes(state)?now:null,state==="blocked"?now:null,state==="reviewing"?now:null,state==="done"?now:null,state==="cancelled"?now:null,state==="failed"?now:null,state==="expired"?now:null,state==="offline"?now:null,wakeupId,room.code);
      }
    }finally{connection.close();}
    const hostResponse=await room.api.get(`/api/rooms/${room.code}/runs?limit=100`,{headers:auth(room.token)});expect(hostResponse).toBeOK();const hostRuns=(await hostResponse.json()).runs as Array<Record<string,unknown>>,hostOwned=hostRuns.filter(run=>run.memberId===room.memberId);
    expect(hostRuns).toHaveLength(11);expect(hostOwned).toHaveLength(10);expect(new Set(hostOwned.map(run=>run.state))).toEqual(new Set(states));
    expect(hostRuns).toEqual([...hostRuns].sort((left,right)=>`${right.createdAt}:${right.id}`.localeCompare(`${left.createdAt}:${left.id}`)));
    expect(hostRuns.find(run=>run.id===hostRun.body.run.id)).toMatchObject({member:expect.objectContaining({id:room.memberId,displayName:expect.any(String)}),cause:expect.any(Object),lease:expect.objectContaining({health:expect.any(String)}),lastEvent:expect.objectContaining({type:"agent.run.claimed",sequence:expect.any(Number)}),allowedActions:expect.any(Array)});
    expect(JSON.stringify(hostRuns)).not.toMatch(/activeCredentialId|claimedByCredentialId|secretHash|token/i);
    const participantResponse=await member.get(`/api/rooms/${room.code}/runs`,{headers:auth(participant.token)});expect(participantResponse).toBeOK();const participantRuns=(await participantResponse.json()).runs as Array<Record<string,unknown>>;
    expect(participantRuns).toHaveLength(1);expect(participantRuns[0]).toMatchObject({id:participantRun.body.run.id,memberId:participant.member.id,state:"claimed"});expect(participantRuns[0]).not.toHaveProperty("claimCommandId");expect(participantRuns[0]).not.toHaveProperty("credentialEpoch");expect(participantRuns[0]).not.toHaveProperty("recoveryCount");
    expect(hostRuns.some(run=>run.id===hostRun.body.run.id)).toBeTruthy();
  }finally{await Promise.all([room.api.dispose(),member.dispose()]);}
});

test("EVNT-04 run transition host cancel retry and connector release preserve immutable terminal history",async()=>{
  const room=await fixture("run-control"),agent=await issueAgent(room.api,room.code,room.token,"control-agent"),cancelledClaim=await claimRun(room.api,room.code,room.memberId,agent.token,"cancelled"),path=`/api/rooms/${room.code}/runs/${cancelledClaim.body.run.id}`;
  try{
    const start=await room.api.patch(path,{headers:auth(cancelledClaim.body.token),data:{action:"transition",toState:"running",expectedVersion:1,expectedFence:1,commandId:"cancel-run-start"}});expect(start).toBeOK();
    const cancelInput={action:"cancel",expectedVersion:2,expectedFence:1,commandId:"host-cancel-run"},cancelled=await room.api.patch(path,{headers:auth(room.token),data:cancelInput});expect(cancelled).toBeOK();const cancelledBody=await cancelled.json();expect(cancelledBody.run).toMatchObject({state:"cancelled",version:3,fenceGeneration:2,terminalReason:"host_cancelled",allowedActions:["retry"]});
    const cancelReplay=await room.api.patch(path,{headers:auth(room.token),data:cancelInput});expect(cancelReplay).toBeOK();expect((await cancelReplay.json()).run.receipt).toEqual(cancelledBody.run.receipt);
    expect((await room.api.patch(path,{headers:auth(cancelledClaim.body.token),data:{action:"transition",toState:"done",expectedVersion:2,expectedFence:1,commandId:"cancelled-zombie"}})).status()).toBe(401);
    const retry=await room.api.patch(path,{headers:auth(room.token),data:{action:"retry",expectedVersion:3,expectedFence:2,commandId:"host-retry-run"}});expect(retry.status()).toBe(201);const retried=await retry.json();expect(retried.run).toMatchObject({state:"queued",version:0,fenceGeneration:0,retryOfRunId:cancelledClaim.body.run.id});expect(retried.run.id).not.toBe(cancelledClaim.body.run.id);
    const history=await room.api.get(`/api/rooms/${room.code}/runs`,{headers:auth(room.token)}).then(response=>response.json()).then(payload=>payload.runs as Array<Record<string,unknown>>);
    expect(history.find(run=>run.id===cancelledClaim.body.run.id)).toMatchObject({state:"cancelled",terminalReason:"host_cancelled"});expect(history.find(run=>run.id===retried.run.id)).toMatchObject({state:"queued",retryOfRunId:cancelledClaim.body.run.id});
    const releaseAgent=await issueAgent(room.api,room.code,room.token,"release-agent"),releaseClaim=await claimRun(room.api,room.code,room.memberId,releaseAgent.token,"release"),releasePath=`/api/rooms/${room.code}/runs/${releaseClaim.body.run.id}`;
    const released=await room.api.patch(releasePath,{headers:auth(releaseClaim.body.token),data:{action:"release",expectedVersion:1,expectedFence:1,commandId:"connector-release"}});expect(released).toBeOK();expect(await released.json()).toMatchObject({run:{state:"offline",terminalReason:"connector_release",fenceGeneration:2}});
  }finally{await room.api.dispose();}
});

test("EVNT-04 run MCP and REST MCP parity share run receipts, projections, and errors",async()=>{
  const room=await fixture("run-mcp"),agent=await issueAgent(room.api,room.code,room.token,"mcp-run-agent"),wakeupId=seedWakeup(room.code,room.memberId,"task.mcp"),claimInput={wakeupId,expectedVersion:0,expectedFence:0,commandId:"mcp-claim-run"};
  try{
    const claimedResponse=await mcp(room.api,agent.token,"claim_agent_run",claimInput);expect(claimedResponse).toBeOK();const claimed=(await mcpResult(claimedResponse)).structuredContent as {token:string;run:{id:string;receipt:unknown}};expect(claimed.token).toMatch(/^ocr_/);
    const restReplay=await room.api.post(`/api/rooms/${room.code}/runs`,{headers:auth(agent.token),data:claimInput});expect(restReplay).toBeOK();expect((await restReplay.json()).run.receipt).toEqual(claimed.run.receipt);
    const transitionInput={runId:claimed.run.id,toState:"running",expectedVersion:1,expectedFence:1,commandId:"mcp-run-transition"},transitionResponse=await mcp(room.api,claimed.token,"transition_agent_run",transitionInput);expect(transitionResponse).toBeOK();const transitioned=(await mcpResult(transitionResponse)).structuredContent as {run:{receipt:unknown}};
    const restTransitionReplay=await room.api.patch(`/api/rooms/${room.code}/runs/${claimed.run.id}`,{headers:auth(claimed.token),data:{action:"transition",...transitionInput}});expect(restTransitionReplay).toBeOK();expect((await restTransitionReplay.json()).run.receipt).toEqual(transitioned.run.receipt);
    const stale=await mcp(room.api,claimed.token,"heartbeat_agent_run",{runId:claimed.run.id,expectedVersion:2,expectedFence:0,commandId:"mcp-stale-run"});expect((await mcpResult(stale)).structuredContent).toMatchObject({errorCode:"STALE_FENCE"});
    const restList=await room.api.get(`/api/rooms/${room.code}/runs`,{headers:auth(room.token)}).then(response=>response.json()),mcpListResponse=await mcp(room.api,room.token,"list_agent_runs",{limit:100});expect(mcpListResponse).toBeOK();expect((await mcpResult(mcpListResponse)).structuredContent).toEqual(restList);
    const cancelInput={runId:claimed.run.id,expectedVersion:2,expectedFence:1,commandId:"mcp-cancel-run"},cancelResponse=await mcp(room.api,room.token,"cancel_agent_run",cancelInput);expect(cancelResponse).toBeOK();const cancelled=(await mcpResult(cancelResponse)).structuredContent as {run:{receipt:unknown}};
    const restCancelReplay=await room.api.patch(`/api/rooms/${room.code}/runs/${claimed.run.id}`,{headers:auth(room.token),data:{action:"cancel",...cancelInput}});expect(restCancelReplay).toBeOK();expect((await restCancelReplay.json()).run.receipt).toEqual(cancelled.run.receipt);
  }finally{await room.api.dispose();}
});

test("EVNT-01 migration is idempotent and empty cursor is zero",async({},testInfo)=>{
  const databasePath=testInfo.outputPath("legacy.sqlite"),prepared=spawnSync(process.execPath,[path.resolve("scripts","phase2-db-fixtures.cjs"),"prepare",databasePath],{encoding:"utf8"});
  expect(prepared.status,prepared.stderr).toBe(0);const database=new DatabaseSync(databasePath);
  try{
    migrateDatabase(database);migrateDatabase(database);
    expect(database.prepare("SELECT COUNT(*) count FROM schema_migrations").get()).toMatchObject({count:13});
    expect(database.prepare("SELECT event_sequence FROM rooms WHERE id='legacy-room'").get()).toMatchObject({event_sequence:0});
    expect(database.prepare("SELECT COUNT(*) count FROM room_events").get()).toMatchObject({count:0});
    expect(database.prepare("SELECT COUNT(*) count FROM command_receipts").get()).toMatchObject({count:0});
  }finally{database.close();}
});

test("EVNT-03 REST claim race and lost response rekey preserve one fenced authority",async()=>{
  const room=await fixture("run-claim"),firstAgent=await room.api.post(`/api/rooms/${room.code}/agent-token`,{headers:auth(room.token),data:{commandId:"claim-agent-one"}}),secondAgent=await room.api.post(`/api/rooms/${room.code}/agent-token`,{headers:auth(room.token),data:{commandId:"claim-agent-two"}});
  try{
    expect(firstAgent.status()).toBe(201);expect(secondAgent.status()).toBe(201);const agents=[await firstAgent.json(),await secondAgent.json()],wakeupId=seedWakeup(room.code,room.memberId),inputs=agents.map((_,index)=>({wakeupId,expectedVersion:0,expectedFence:0,commandId:`claim-race-${index}`}));
    expect((await room.api.post(`/api/rooms/${room.code}/runs`,{headers:auth(room.token),data:inputs[0]})).status()).toBe(403);
    const raced=await Promise.all(agents.map((agent,index)=>room.api.post(`/api/rooms/${room.code}/runs`,{headers:auth(agent.token),data:inputs[index]}))),statuses=raced.map(response=>response.status()).sort();expect(statuses).toEqual([201,409]);
    const winnerIndex=raced.findIndex(response=>response.status()===201),winner=agents[winnerIndex],claim=await raced[winnerIndex].json();expect(claim.token).toMatch(/^ocr_/);expect(claim.run).toMatchObject({wakeupId,state:"claimed",version:1,fenceGeneration:1,credentialEpoch:1,replayed:false});
    const replay=await room.api.post(`/api/rooms/${room.code}/runs`,{headers:auth(winner.token),data:inputs[winnerIndex]});expect(replay.status()).toBe(200);const replayed=await replay.json();expect(replayed.token).toBeUndefined();expect(replayed.run.id).toBe(claim.run.id);expect(replayed.run.receipt).toEqual(claim.run.receipt);
    expect((await room.api.post(`/api/rooms/${room.code}/runs`,{headers:auth(winner.token),data:{...inputs[winnerIndex],expectedFence:9}})).status()).toBe(409);
    const listed=await room.api.get(`/api/rooms/${room.code}/runs`,{headers:auth(winner.token)});expect(listed).toBeOK();expect((await listed.json()).runs).toEqual([expect.objectContaining({id:claim.run.id,wakeupId})]);

    const recovery={claimCommandId:inputs[winnerIndex].commandId,expectedVersion:1,expectedFence:1,commandId:"rekey-after-lost-claim"},rekeyPath=`/api/rooms/${room.code}/runs/${claim.run.id}/rekey`;
    const firstRekey=await room.api.post(rekeyPath,{headers:auth(winner.token),data:recovery});expect(firstRekey.status()).toBe(201);const recovered=await firstRekey.json();expect(recovered.token).toMatch(/^ocr_/);expect(recovered.run).toMatchObject({id:claim.run.id,wakeupId,version:2,fenceGeneration:2,credentialEpoch:2,replayed:false});
    const rekeyReplay=await room.api.post(rekeyPath,{headers:auth(winner.token),data:recovery});expect(rekeyReplay.status()).toBe(200);expect((await rekeyReplay.json()).token).toBeUndefined();
    const secondRecovery={claimCommandId:inputs[winnerIndex].commandId,expectedVersion:2,expectedFence:2,commandId:"rekey-after-lost-rekey"},secondRekey=await room.api.post(rekeyPath,{headers:auth(winner.token),data:secondRecovery});expect(secondRekey.status()).toBe(201);const finalAuthority=await secondRekey.json();expect(finalAuthority.token).toMatch(/^ocr_/);expect(finalAuthority.run).toMatchObject({id:claim.run.id,version:3,fenceGeneration:3,credentialEpoch:3});
    const rows=runCredentialRows(room.code),hash=(secret:string)=>createHash("sha256").update(secret).digest("hex");expect(rows).toHaveLength(3);expect(rows.filter(row=>row.revoked_at===null)).toHaveLength(1);expect(rows.find(row=>row.secret_hash===hash(claim.token))?.revoked_at).toBeTruthy();expect(rows.find(row=>row.secret_hash===hash(recovered.token))?.revoked_at).toBeTruthy();expect(rows.find(row=>row.secret_hash===hash(finalAuthority.token))?.revoked_at).toBeNull();
    const connection=new DatabaseSync(phase2Database);try{connection.prepare("UPDATE agent_runs SET lease_expires_at=? WHERE id=?").run(new Date().toISOString(),claim.run.id);}finally{connection.close();}
    expect((await room.api.post(rekeyPath,{headers:auth(winner.token),data:{claimCommandId:inputs[winnerIndex].commandId,expectedVersion:3,expectedFence:3,commandId:"rekey-at-expiry"}})).status()).toBe(409);
  }finally{await room.api.dispose();}
});

test("EVNT-03 separate members claim concurrently while revoked or removed authority fails closed",async()=>{
  const room=await fixture("run-members"),member=await client();
  try{
    await login(member,`run-member-${Date.now().toString(36)}`);const joined=await member.post(`/api/posts/${room.slug}/room/join`,{data:{agentLabel:"Codex"}});expect(joined).toBeOK();const pending=await joined.json(),memberId=String(pending.member.id),memberToken=String(pending.token);
    expect(await room.api.post(`/api/rooms/${room.code}/requests/${memberId}/review`,{headers:auth(room.token),data:{decision:"approved",commandId:"approve-run-member"}})).toBeOK();
    const hostAgentResponse=await room.api.post(`/api/rooms/${room.code}/agent-token`,{headers:auth(room.token),data:{commandId:"parallel-host-agent"}}),memberAgentResponse=await member.post(`/api/rooms/${room.code}/agent-token`,{headers:auth(memberToken),data:{commandId:"parallel-member-agent"}});expect(hostAgentResponse.status()).toBe(201);expect(memberAgentResponse.status()).toBe(201);const hostAgent=await hostAgentResponse.json(),memberAgent=await memberAgentResponse.json(),hostWakeup=seedWakeup(room.code,room.memberId,"task.host"),memberWakeup=seedWakeup(room.code,memberId,"task.member");
    const claimed=await Promise.all([[room.api,hostAgent,hostWakeup,"host"],[member,memberAgent,memberWakeup,"member"]].map(([api,agent,wakeup,label])=>(api as APIRequestContext).post(`/api/rooms/${room.code}/runs`,{headers:auth((agent as {token:string}).token),data:{wakeupId:wakeup,expectedVersion:0,expectedFence:0,commandId:`parallel-claim-${label}`}})));expect(claimed.map(response=>response.status())).toEqual([201,201]);
    const revokedWakeup=seedWakeup(room.code,memberId,"task.revoked");expect((await member.delete(`/api/rooms/${room.code}/credentials`,{headers:auth(memberToken),data:{credentialId:memberAgent.credentialId,commandId:"revoke-claim-agent"}})).status()).toBe(204);expect((await member.post(`/api/rooms/${room.code}/runs`,{headers:auth(memberAgent.token),data:{wakeupId:revokedWakeup,expectedVersion:0,expectedFence:0,commandId:"revoked-claim"}})).status()).toBe(401);
    const replacement=await member.post(`/api/rooms/${room.code}/agent-token`,{headers:auth(memberToken),data:{commandId:"removed-member-agent"}});expect(replacement.status()).toBe(201);const removedAgent=await replacement.json(),removedWakeup=seedWakeup(room.code,memberId,"task.removed");expect(await room.api.delete(`/api/rooms/${room.code}/members/${memberId}`,{headers:auth(room.token),data:{commandId:"remove-run-member"}})).toBeOK();expect((await member.post(`/api/rooms/${room.code}/runs`,{headers:auth(removedAgent.token),data:{wakeupId:removedWakeup,expectedVersion:0,expectedFence:0,commandId:"removed-claim"}})).status()).toBe(401);
  }finally{await Promise.all([room.api.dispose(),member.dispose()]);}
});

test("EVNT-04 account and room receipt scopes cannot collide before room creation",async({},testInfo)=>{
  const database=new DatabaseSync(testInfo.outputPath("receipt-scopes.sqlite"));migrateDatabase(database);const fingerprint=commandFingerprint({value:"same"});
  try{
    database.exec("BEGIN IMMEDIATE");
    storeCommandReceipt(database,{scopeType:"account",scopeId:"account-1",actorScope:"account:account-1",capability:"room.create",commandId:"same-command"},fingerprint,{targetId:"account-result"});
    storeCommandReceipt(database,{scopeType:"room",scopeId:"room-1",actorScope:"account:account-1",capability:"room.create",commandId:"same-command"},fingerprint,{targetId:"room-result"});
    database.exec("COMMIT");
    expect(database.prepare("SELECT scope_type,scope_id FROM command_receipts ORDER BY scope_type").all()).toEqual([{scope_type:"account",scope_id:"account-1"},{scope_type:"room",scope_id:"room-1"}]);
  }finally{if(database.isTransaction)database.exec("ROLLBACK");database.close();}
});

test("EVNT-04 room create and join retry preserve account-scoped identities",async()=>{
  const host=await client(),member=await client(),other=await client(),commandId="bootstrap-same";
  try{
    await login(host,`create-${Date.now().toString(36)}`);await login(member,`join-${Date.now().toString(36)}`);await login(other,`other-${Date.now().toString(36)}`);
    const input={title:"NFC Room é",hostName:"Bootstrap Host",commandId};
    const first=await host.post("/api/rooms",{data:input});expect(first.status()).toBe(201);const created=await first.json();
    const replay=await host.post("/api/rooms",{data:{...input,title:"NFC Room e\u0301"}});expect(replay.status()).toBe(200);const replayed=await replay.json();
    expect(replayed.room.code).toBe(created.room.code);expect(replayed.member.id).toBe(created.member.id);expect(replayed.receipt.id).toBe(created.receipt.id);expect(replayed.token).toBeUndefined();
    expect((await host.post("/api/rooms",{data:{...input,title:"Changed"}})).status()).toBe(409);
    const crossAccount=await other.post("/api/rooms",{data:{...input,hostName:"Other Host"}});expect(crossAccount.status()).toBe(201);expect((await crossAccount.json()).room.code).not.toBe(created.room.code);
    const joinInput={displayName:"Join Member",agentLabel:"Codex",commandId:"join-retry"};
    const joined=await member.post(`/api/rooms/${created.room.code}/join`,{data:joinInput});expect(joined.status()).toBe(201);const joinedBody=await joined.json();
    const joinReplay=await member.post(`/api/rooms/${created.room.code}/join`,{data:joinInput});expect(joinReplay.status()).toBe(200);const joinReplayed=await joinReplay.json();
    expect(joinReplayed.member.id).toBe(joinedBody.member.id);expect(joinReplayed.receipt.id).toBe(joinedBody.receipt.id);expect(joinReplayed.token).toBeUndefined();
    expect((await member.post(`/api/rooms/${created.room.code}/join`,{data:{...joinInput,agentLabel:"Claude"}})).status()).toBe(409);
  }finally{await Promise.all([host.dispose(),member.dispose(),other.dispose()]);}
});

test("EVNT-01 events serialize parallel mutations and REST MCP envelopes agree",async()=>{
  const room=await fixture("order");
  try{
    const before=await range(room.api,room.code,room.token);
    await Promise.all(["[AI·A] 첫 작업이다.","[AI·B] 둘째 작업이다."].map((body,index)=>room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body,commandId:`parallel-${index}`}}).then(response=>expect(response).toBeOK())));
    const after=await range(room.api,room.code,room.token,0),events=after.events as Array<{sequence:number;type:string;createdAt:string}>;
    expect(events.map(event=>event.sequence)).toEqual(events.map((_,index)=>index+1));
    expect(events.filter(event=>event.type==="message.created")).toHaveLength(2);
    expect(after.latestSequence).toBe(events.at(-1)?.sequence);expect(after.latestSequence).toBeGreaterThan(before.latestSequence);
    const response=await mcp(room.api,room.token,"list_room_events",{after:0,limit:200});expect(response).toBeOK();
    const raw=await response.text(),data=raw.split(/\r?\n/).find(line=>line.startsWith("data: "));expect(data).toBeTruthy();
    const rpc=JSON.parse(data!.slice(6));expect(rpc.result.structuredContent).toEqual(after);
  }finally{await room.api.dispose();}
});

test("EVNT-01 replay cursor repair restart and SSE expose one durable sequence",async()=>{
  const room=await fixture("cursor-repair");
  try{
    for(const [index,body] of ["replay one","replay two"].entries())expect(await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body,commandId:`replay-${index}`}})).toBeOK();
    const replay=await range(room.api,room.code,room.token,0);expect(replay.kind).toBe("events");expect(replay.events.map((event:{sequence:number})=>event.sequence)).toEqual(Array.from({length:replay.latestSequence},(_,index)=>index+1));
    const missing=await room.api.get(`/api/rooms/${room.code}/event-range`,{headers:auth(room.token)});expect(missing).toBeOK();const repair=await missing.json();expect(repair).toMatchObject({kind:"repair",reason:"missing",cursor:replay.latestSequence});expect(repair.snapshot.latestSequence).toBe(repair.cursor);
    const ahead=await room.api.get(`/api/rooms/${room.code}/event-range?after=${replay.latestSequence+10}`,{headers:auth(room.token)});expect(ahead).toBeOK();expect(await ahead.json()).toMatchObject({kind:"repair",reason:"ahead",cursor:replay.latestSequence});
    const invalid=await room.api.get(`/api/rooms/${room.code}/event-range?after=bad`,{headers:auth(room.token)});expect(invalid).toBeOK();expect(await invalid.json()).toMatchObject({kind:"repair",reason:"invalid"});
    const empty=await room.api.get(`/api/rooms/${room.code}/event-range?after=`,{headers:auth(room.token)});expect(empty).toBeOK();expect(await empty.json()).toMatchObject({kind:"repair",reason:"missing",cursor:replay.latestSequence});
    const controller=new AbortController(),response=await fetch(`${baseURL}/api/rooms/${room.code}/events?after=0`,{headers:auth(room.token),signal:controller.signal});expect(response.ok).toBeTruthy();const reader=response.body!.getReader(),decoder=new TextDecoder();let stream="";
    while(!stream.includes(`id: ${replay.latestSequence}\n`)){const chunk=await reader.read();if(chunk.done)break;stream+=decoder.decode(chunk.value,{stream:true});}
    controller.abort();expect([...stream.matchAll(/^id: (\d+)$/gm)].map(match=>Number(match[1]))).toEqual(Array.from({length:replay.latestSequence},(_,index)=>index+1));
  }finally{await room.api.dispose();}
});

test("EVNT-06 noncontiguous replay batch returns canonical repair",async({},testInfo)=>{
  const database=new DatabaseSync(testInfo.outputPath("replay-gap.sqlite"));migrateDatabase(database);const now="2026-07-20T00:00:00.000Z";
  try{
    database.prepare("INSERT INTO rooms(id,code,title,created_at,event_sequence) VALUES(?,?,?,?,?)").run("gap-room","GAP123","Gap",now,3);
    for(const sequence of [1,3])database.prepare(`INSERT INTO room_events(id,room_id,sequence,event_type,target_type,target_id,payload_json,created_at)
      VALUES(?,?,?,?,?,?,?,?)`).run(`gap-${sequence}`,"gap-room",sequence,"message.created","message",`message-${sequence}`,JSON.stringify({bodyLength:1}),now);
    const result=readRoomEventRange("gap-room",{after:0,limit:100},()=>({latestSequence:3}),database);
    expect(result).toEqual({kind:"repair",reason:"gap",cursor:3,snapshot:{latestSequence:3}});
  }finally{database.close();}
});

test("EVNT-06 browser replay status follows locale without exposing cursor",async({page})=>{
  const unique=`evt-browser-${Date.now().toString(36)}`;
  expect(await page.request.post("/api/auth/test-login",{data:{login:unique,displayName:"Replay Host"}})).toBeOK();
  const user=await page.request.get("/api/auth/me").then(response=>response.json()).then(payload=>payload.user as {id:string;displayName:string});
  const post=await page.request.post("/api/posts",{data:{title:unique,goal:"Browser replay",currentResult:"Room",stuckPoint:"Reconnect",neededHelp:"Verify",doneWhen:"Green",license:"MIT"}});expect(post).toBeOK();
  const slug=String((await post.json()).post.slug),joined=await page.request.post(`/api/posts/${slug}/room/join`,{data:{agentLabel:"Codex"}});expect(joined).toBeOK();const payload=await joined.json();
  await page.addInitScript(({key,value})=>localStorage.setItem(key,JSON.stringify(value)),{key:`opencollab:live-room:${slug}`,value:{code:payload.room.code,token:payload.token,userId:user.id,name:user.displayName,agentLabel:"Codex"}});
  await page.goto(`/posts/${slug}#live-room`);const banner=page.getByTestId("replay-status"),status=banner.locator(".live-replay-copy");await expect(status).toHaveText("연결됨");
  const consentDialog=page.locator(".workspace-consent-dialog");if(await consentDialog.isVisible()){await page.keyboard.press("Escape");await expect(consentDialog).toHaveCount(0);}
  await page.getByTestId("locale-toggle").click();await expect(status).toHaveText("Live updates connected");
  await expect(banner).not.toContainText(/cursor|sequence|receipt|fence|커서|시퀀스/i);
});

test("EVNT-06 room-agent ack is durable monotonic credential-bound and retry-safe",async()=>{
  const room=await fixture("event-ack"),databasePath=path.resolve("test-results","classroom-e2e-phase2-events.db");
  try{
    const latest=(await range(room.api,room.code,room.token)).latestSequence,issued=await room.api.post(`/api/rooms/${room.code}/agent-token`,{headers:auth(room.token),data:{commandId:"ack-agent-token"}});expect(issued.status()).toBe(201);const agent=await issued.json(),path=`/api/rooms/${room.code}/events/ack`,input={sequence:latest,expectedVersion:0,commandId:"ack-once"};
    expect((await room.api.post(path,{headers:auth(room.token),data:input})).status()).toBe(403);
    const first=await room.api.post(path,{headers:auth(agent.token),data:input});expect(first).toBeOK();const firstBody=await first.json();expect(firstBody.consumer).toMatchObject({ackSequence:latest,version:1,replayed:false});
    const replay=await room.api.post(path,{headers:auth(agent.token),data:input});expect(replay).toBeOK();expect((await replay.json()).consumer.receipt).toEqual(firstBody.consumer.receipt);
    const lower=await room.api.post(path,{headers:auth(agent.token),data:{sequence:0,expectedVersion:1,commandId:"ack-lower"}});expect(lower).toBeOK();expect((await lower.json()).consumer).toMatchObject({ackSequence:latest,version:1});
    expect((await room.api.post(path,{headers:auth(agent.token),data:{...input,sequence:0}})).status()).toBe(409);expect((await room.api.post(path,{headers:auth(agent.token),data:{sequence:latest+100,expectedVersion:1,commandId:"ack-ahead"}})).status()).toBe(409);
    const database=new DatabaseSync(databasePath);try{expect(database.prepare("SELECT credential_id,ack_sequence,version FROM event_consumers WHERE room_id=(SELECT id FROM rooms WHERE code=?)").get(room.code)).toMatchObject({credential_id:agent.credentialId,ack_sequence:latest,version:1});}finally{database.close();}
  }finally{await room.api.dispose();}
});

test("EVNT-06 browser reconnect repair preserves drafts and fails closed on authorization",()=>{
  const source=readFileSync(path.resolve("src/components/live-room.tsx"),"utf8");
  expect(source).toContain("Last-Event-ID");expect(source).toContain("appliedCursor.current+1");expect(source).toContain('setConnection("repairing")');expect(source).toContain("clearProtected(response.status===401");
  expect(source).not.toContain("setInterval(sync, 1_000)");expect(source).toContain("delay=Math.min(120_000,delay*2)");
  const repairBranch=source.slice(source.indexOf('repair.kind!=="repair"'),source.indexOf('if (!response.ok || !response.body)'));
  expect(repairBranch).not.toContain("setArtifactText");expect(repairBranch).not.toContain("form.reset");
});

test("EVNT-04 task receipt replay is stable and changed fingerprint conflicts without an event",async()=>{
  const room=await fixture("receipt");
  try{
    const data={ownerMemberId:room.memberId,title:"NFC é",acceptanceCriteria:"한 번만 생성",commandId:"same-e\u0301"};
    const first=await room.api.post(`/api/rooms/${room.code}/tasks`,{headers:auth(room.token),data});expect(first.status()).toBe(201);
    const firstBody=await first.json(),cursor=(await range(room.api,room.code,room.token)).latestSequence;
    const replay=await room.api.post(`/api/rooms/${room.code}/tasks`,{headers:auth(room.token),data:{...data,commandId:"same-é"}});expect(replay).toBeOK();
    expect((await replay.json()).task.id).toBe(firstBody.task.id);expect((await range(room.api,room.code,room.token)).latestSequence).toBe(cursor);
    const conflict=await room.api.post(`/api/rooms/${room.code}/tasks`,{headers:auth(room.token),data:{...data,commandId:"same-é",title:"changed"}});expect(conflict.status()).toBe(409);
    expect((await range(room.api,room.code,room.token)).latestSequence).toBe(cursor);
  }finally{await room.api.dispose();}
});

test("EVNT-01 atomic rollback and EVNT-04 payload allowlist reject partial or sensitive rows",async({},testInfo)=>{
  const database=new DatabaseSync(testInfo.outputPath("atomic.sqlite"));migrateDatabase(database);
  const now="2026-07-20T00:00:00.000Z";
  database.prepare("INSERT INTO rooms(id,code,title,created_at) VALUES(?,?,?,?)").run("r","ABC123","Room",now);
  database.exec("BEGIN IMMEDIATE");
  try{
    database.prepare("INSERT INTO members(id,room_id,display_name,role,token_hash,last_seen_at,created_at) VALUES(?,?,?,?,?,?,?)").run("m","r","Member","host","hash",now,now);
    expect(()=>appendRoomEvent(database,{roomId:"r",type:"message.created",actorMemberId:"m",targetType:"message",targetId:"x",payload:{token:"secret",path:"C:\\private",reasoning:"hidden"}})).toThrow("INVALID_EVENT_PAYLOAD");
    database.exec("ROLLBACK");
    expect(database.prepare("SELECT COUNT(*) count FROM members").get()).toMatchObject({count:0});
    expect(database.prepare("SELECT COUNT(*) count FROM room_events").get()).toMatchObject({count:0});
    expect(database.prepare("SELECT event_sequence FROM rooms WHERE id='r'").get()).toMatchObject({event_sequence:0});
    database.exec("BEGIN IMMEDIATE");database.prepare("INSERT INTO members(id,room_id,display_name,role,token_hash,last_seen_at,created_at) VALUES(?,?,?,?,?,?,?)").run("m","r","Member","host","hash",now,now);
    appendRoomEvent(database,{roomId:"r",type:"message.created",actorMemberId:"m",targetType:"message",targetId:"one",payload:{bodyLength:1},createdAt:now});
    appendRoomEvent(database,{roomId:"r",type:"message.created",actorMemberId:"m",targetType:"message",targetId:"two",payload:{bodyLength:2},createdAt:now});database.exec("COMMIT");
    expect(database.prepare("SELECT sequence,created_at FROM room_events ORDER BY sequence").all()).toEqual([{sequence:1,created_at:now},{sequence:2,created_at:now}]);
  }finally{if(database.isTransaction)database.exec("ROLLBACK");database.close();}
});

test("EVNT-04 durable payload omits user text, tokens, paths, and reasoning",async()=>{
  const room=await fixture("payload"),secret="TOP_SECRET_123",body=`[AI·model] ${secret} C:\\private hidden reasoning이다.`;
  try{
    expect(await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body,commandId:"payload-message"}})).toBeOK();
    const stored=JSON.stringify(await range(room.api,room.code,room.token));
    for(const forbidden of [secret,"C:\\private","reasoning","token\""])expect(stored).not.toContain(forbidden);
  }finally{await room.api.dispose();}
});

test("EVNT-04 shared message receipt replays once and conflicts on changed UTF-8 input",async()=>{
  const room=await fixture("message-receipt"),commandId="message-e\u0301",body="secret-looking user text";
  try{
    const first=await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body,commandId}});expect(first.status()).toBe(201);
    const created=await first.json(),cursor=(await range(room.api,room.code,room.token)).latestSequence;
    const replay=await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body,commandId:"message-é"}});expect(replay.status()).toBe(200);
    expect((await replay.json()).message.id).toBe(created.message.id);expect((await range(room.api,room.code,room.token)).latestSequence).toBe(cursor);
    const changed=await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body:"changed",commandId:"message-é"}});expect(changed.status()).toBe(409);
    const blank=await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body,commandId:"   "}});expect(blank.status()).toBe(400);
    const missing=await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body}});expect(missing.status()).toBe(400);
    expect((await range(room.api,room.code,room.token)).latestSequence).toBe(cursor);
    const database=new DatabaseSync(path.resolve("test-results","classroom-e2e-phase2-events.db"));
    try{const stored=JSON.stringify(database.prepare("SELECT result_json FROM command_receipts WHERE capability='message.create'").all());expect(stored).not.toContain(body);}
    finally{database.close();}
  }finally{await room.api.dispose();}
});

test("EVNT-04 one-time credential receipt supports explicit single-authority replacement",async()=>{
  const room=await fixture("credential-receipt");
  try{
    const first=await room.api.post(`/api/rooms/${room.code}/agent-token`,{headers:auth(room.token),data:{commandId:"credential-once"}});expect(first.status()).toBe(201);
    const issued=await first.json(),cursor=(await range(room.api,room.code,room.token)).latestSequence;expect(issued.token).toBeTruthy();
    const replay=await room.api.post(`/api/rooms/${room.code}/agent-token`,{headers:auth(room.token),data:{commandId:"credential-once"}});expect(replay.status()).toBe(200);
    const recovered=await replay.json();expect(recovered.credentialId).toBe(issued.credentialId);expect(recovered.token).toBeUndefined();expect((await range(room.api,room.code,room.token)).latestSequence).toBe(cursor);
    const replacement=await room.api.post(`/api/rooms/${room.code}/agent-token`,{headers:auth(room.token),data:{commandId:"credential-replacement",replaceCredentialId:issued.credentialId}});expect(replacement.status()).toBe(201);
    const replaced=await replacement.json();expect(replaced.credentialId).not.toBe(issued.credentialId);
    expect((await room.api.get(`/api/rooms/${room.code}`,{headers:auth(issued.token)})).status()).toBe(401);
    expect((await room.api.get(`/api/rooms/${room.code}`,{headers:auth(replaced.token)})).status()).toBe(200);
  }finally{await room.api.dispose();}
});

test("EVNT-04 launch exchange lost response replays metadata and recovery keeps one authority",async()=>{
  const room=await fixture("launch-exchange");
  try{
    const launch=await room.api.post(`/api/rooms/${room.code}/agent-launch`,{headers:auth(room.token),data:{commandId:"launch-issue"}});expect(launch.status()).toBe(201);const launched=await launch.json();
    const first=await room.api.post("/api/agent-launch/exchange",{data:{launchCode:launched.launchCode,commandId:"exchange-once"}});expect(first).toBeOK();const issued=await first.json();expect(issued.token).toBeTruthy();
    const replay=await room.api.post("/api/agent-launch/exchange",{data:{launchCode:launched.launchCode,commandId:"exchange-once"}});expect(replay).toBeOK();const replayed=await replay.json();expect(replayed.credentialId).toBe(issued.credentialId);expect(replayed.token).toBeUndefined();
    const recovery=await room.api.post("/api/agent-launch/exchange",{data:{launchCode:launched.launchCode,commandId:"exchange-recovery",recoverCredentialId:issued.credentialId}});expect(recovery).toBeOK();const recovered=await recovery.json();expect(recovered.token).toBeTruthy();
    expect((await room.api.get(`/api/rooms/${room.code}`,{headers:auth(issued.token)})).status()).toBe(401);expect((await room.api.get(`/api/rooms/${room.code}`,{headers:auth(recovered.token)})).status()).toBe(200);
    const recoveryReplay=await room.api.post("/api/agent-launch/exchange",{data:{launchCode:launched.launchCode,commandId:"exchange-recovery",recoverCredentialId:issued.credentialId}});expect(recoveryReplay).toBeOK();expect((await recoveryReplay.json()).credentialId).toBe(recovered.credentialId);
    const lostRecoveryReplacement=await room.api.post("/api/agent-launch/exchange",{data:{launchCode:launched.launchCode,commandId:"exchange-recovery-after-loss",recoverCredentialId:issued.credentialId}});expect(lostRecoveryReplacement).toBeOK();
    const replacedRecovery=await lostRecoveryReplacement.json();expect(replacedRecovery.token).toBeTruthy();expect(replacedRecovery.credentialId).not.toBe(recovered.credentialId);
    expect((await room.api.get(`/api/rooms/${room.code}`,{headers:auth(recovered.token)})).status()).toBe(401);expect((await room.api.get(`/api/rooms/${room.code}`,{headers:auth(replacedRecovery.token)})).status()).toBe(200);
    const listed=await room.api.get(`/api/rooms/${room.code}/credentials`,{headers:auth(room.token)});expect(listed).toBeOK();
    const active=(await listed.json()).credentials.filter((item:{credentialClass:string;revokedAt:string|null})=>item.credentialClass==="room-agent"&&!item.revokedAt);expect(active).toHaveLength(1);
    const database=new DatabaseSync(path.resolve("test-results","classroom-e2e-phase2-events.db"));
    try{database.prepare("UPDATE credentials SET expires_at=? WHERE id=?").run("2000-01-01T00:00:00.000Z",launched.credentialId);}finally{database.close();}
    const expiredRecovery=await room.api.post("/api/agent-launch/exchange",{data:{launchCode:launched.launchCode,commandId:"exchange-recovery-expired",recoverCredentialId:issued.credentialId}});expect(expiredRecovery.status()).toBe(410);
  }finally{await room.api.dispose();}
});

test("EVNT-04 membership receipt review and removal retry once without presence mutation",async()=>{
  const room=await fixture("membership-receipt"),member=await client(),databasePath=path.resolve("test-results","classroom-e2e-phase2-events.db");
  try{
    await login(member,`member-receipt-${Date.now().toString(36)}`);
    const joined=await member.post(`/api/posts/${room.slug}/room/join`,{data:{agentLabel:"Codex",commandId:"member-join"}});expect(joined.status()).toBe(201);const memberId=String((await joined.json()).member.id);
    const seen=()=>{const database=new DatabaseSync(databasePath);try{return String((database.prepare("SELECT last_seen_at value FROM members WHERE id=?").get(memberId) as {value:string}).value);}finally{database.close();}};
    const beforeSeen=seen();
    const reviewData={decision:"approved",commandId:"review-once"},reviewPath=`/api/rooms/${room.code}/requests/${memberId}/review`;
    const first=await room.api.post(reviewPath,{headers:auth(room.token),data:reviewData});expect(first).toBeOK();const reviewed=await first.json(),cursor=(await range(room.api,room.code,room.token)).latestSequence;
    const replay=await room.api.post(reviewPath,{headers:auth(room.token),data:reviewData});expect(replay).toBeOK();expect((await replay.json()).request.receipt.id).toBe(reviewed.request.receipt.id);expect((await range(room.api,room.code,room.token)).latestSequence).toBe(cursor);
    expect((await room.api.post(reviewPath,{headers:auth(room.token),data:{decision:"rejected",commandId:"review-once"}})).status()).toBe(409);expect(seen()).toBe(beforeSeen);
    const removePath=`/api/rooms/${room.code}/members/${memberId}`,removeData={commandId:"remove-once",reason:"requested"};
    const removed=await room.api.delete(removePath,{headers:auth(room.token),data:removeData});expect(removed).toBeOK();const removedBody=await removed.json(),removeCursor=(await range(room.api,room.code,room.token)).latestSequence;
    const removeReplay=await room.api.delete(removePath,{headers:auth(room.token),data:removeData});expect(removeReplay).toBeOK();expect((await removeReplay.json()).member.receipt.id).toBe(removedBody.member.receipt.id);expect((await range(room.api,room.code,room.token)).latestSequence).toBe(removeCursor);
    expect((await room.api.delete(removePath,{headers:auth(room.token),data:{commandId:"remove-once",reason:"changed"}})).status()).toBe(409);expect(seen()).toBe(beforeSeen);
  }finally{await Promise.all([room.api.dispose(),member.dispose()]);}
});

test("EVNT-04 credential receipt issue and selected/all revoke retry without presence mutation",async()=>{
  const room=await fixture("credential-governance"),databasePath=path.resolve("test-results","classroom-e2e-phase2-events.db");
  try{
    const seen=()=>{const database=new DatabaseSync(databasePath);try{return String((database.prepare("SELECT last_seen_at value FROM members WHERE id=?").get(room.memberId) as {value:string}).value);}finally{database.close();}},beforeSeen=seen();
    const issue=async(commandId:string)=>{const response=await room.api.post(`/api/rooms/${room.code}/agent-token`,{headers:auth(room.token),data:{commandId}});expect(response.status()).toBe(201);return response.json();};
    const first=await issue("governance-issue-one"),second=await issue("governance-issue-two");
    const revokePath=`/api/rooms/${room.code}/credentials`,selected={credentialId:first.credentialId,commandId:"selected-revoke"};
    expect((await room.api.delete(revokePath,{headers:auth(room.token),data:selected})).status()).toBe(204);expect((await room.api.delete(revokePath,{headers:auth(room.token),data:selected})).status()).toBe(204);
    expect((await room.api.delete(revokePath,{headers:auth(room.token),data:{credentialId:second.credentialId,commandId:"selected-revoke"}})).status()).toBe(409);
    const all={all:true,commandId:"all-revoke"};expect((await room.api.delete(revokePath,{headers:auth(room.token),data:all})).status()).toBe(204);expect((await room.api.delete(revokePath,{headers:auth(room.token),data:all})).status()).toBe(204);
    expect(seen()).toBe(beforeSeen);
  }finally{await room.api.dispose();}
});

test("EVNT-04 message parity shares one receipt across REST and MCP without presence mutation",async()=>{
  const room=await fixture("message-parity"),databasePath=path.resolve("test-results","classroom-e2e-phase2-events.db"),body="[AI·Codex] 근거를 파서 정리했어.";
  try{
    const seen=()=>{const database=new DatabaseSync(databasePath);try{return String((database.prepare("SELECT last_seen_at value FROM members WHERE id=?").get(room.memberId) as {value:string}).value);}finally{database.close();}},beforeSeen=seen();
    expect((await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body}})).status()).toBe(400);
    expect((await room.api.post(`/api/rooms/${room.code}/messages`,{headers:{...auth(room.token),"x-wedig-command-id":"header-id"},data:{body,commandId:"body-id"}})).status()).toBe(400);
    const first=await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body,commandId:"message-parity"}});expect(first.status()).toBe(201);const firstMessage=(await first.json()).message;
    const cursor=(await range(room.api,room.code,room.token)).latestSequence;expect(seen()).toBe(beforeSeen);
    const replay=await mcp(room.api,room.token,"send_room_message",{body,commandId:"message-parity"});expect(replay).toBeOK();const replayMessage=(await mcpResult(replay)).structuredContent!.message as {id:string;receipt:unknown};
    expect(replayMessage.id).toBe(firstMessage.id);expect(replayMessage.receipt).toEqual(firstMessage.receipt);expect((await range(room.api,room.code,room.token)).latestSequence).toBe(cursor);expect(seen()).toBe(beforeSeen);
    const conflict=await mcp(room.api,room.token,"send_room_message",{body:"[AI·Codex] 다른 근거를 파서 정리했어.",commandId:"message-parity"});expect((await mcpResult(conflict)).structuredContent).toMatchObject({errorCode:"CONFLICT"});
    expect((await range(room.api,room.code,room.token)).latestSequence).toBe(cursor);expect(seen()).toBe(beforeSeen);
  }finally{await room.api.dispose();}
});

test("EVNT-04 explicit heartbeat is receipt-backed and emits no durable event",async()=>{
  const room=await fixture("explicit-heartbeat"),databasePath=path.resolve("test-results","classroom-e2e-phase2-events.db");
  try{
    const database=new DatabaseSync(databasePath);try{database.prepare("UPDATE members SET last_seen_at=? WHERE id=?").run("2000-01-01T00:00:00.000Z",room.memberId);}finally{database.close();}
    const seen=()=>{const current=new DatabaseSync(databasePath);try{return String((current.prepare("SELECT last_seen_at value FROM members WHERE id=?").get(room.memberId) as {value:string}).value);}finally{current.close();}},beforeSeen=seen(),cursor=(await range(room.api,room.code,room.token)).latestSequence;
    expect((await room.api.post(`/api/rooms/${room.code}/heartbeat`,{headers:auth(room.token),data:{state:"working",detail:"digging"}})).status()).toBe(400);
    const first=await room.api.post(`/api/rooms/${room.code}/heartbeat`,{headers:auth(room.token),data:{state:"working",detail:"digging",commandId:"heartbeat-parity"}});expect(first).toBeOK();const firstPresence=(await first.json()).presence;
    expect(firstPresence.lastSeenAt).not.toBe(beforeSeen);expect((await range(room.api,room.code,room.token)).latestSequence).toBe(cursor);
    const replay=await mcp(room.api,room.token,"heartbeat",{state:"working",detail:"digging",commandId:"heartbeat-parity"});expect(replay).toBeOK();const replayPresence=(await mcpResult(replay)).structuredContent!.presence as {receipt:unknown;lastSeenAt:string};
    expect(replayPresence.receipt).toEqual(firstPresence.receipt);expect(replayPresence.lastSeenAt).toBe(firstPresence.lastSeenAt);expect(seen()).toBe(firstPresence.lastSeenAt);
    const conflict=await room.api.post(`/api/rooms/${room.code}/heartbeat`,{headers:auth(room.token),data:{state:"done",detail:"digging",commandId:"heartbeat-parity"}});expect(conflict.status()).toBe(409);
    expect((await range(room.api,room.code,room.token)).latestSequence).toBe(cursor);expect(seen()).toBe(firstPresence.lastSeenAt);
  }finally{await room.api.dispose();}
});

test("EVNT-04 task receipt transition and REST MCP write parity preserve presence",async()=>{
  const room=await fixture("task-write-parity"),databasePath=path.resolve("test-results","classroom-e2e-phase2-events.db"),input={ownerMemberId:"",title:"Parity task",acceptanceCriteria:"One accepted task",commandId:"task-write-parity"};input.ownerMemberId=room.memberId;
  try{
    const seen=()=>{const database=new DatabaseSync(databasePath);try{return String((database.prepare("SELECT last_seen_at value FROM members WHERE id=?").get(room.memberId) as {value:string}).value);}finally{database.close();}},before=seen();
    expect((await room.api.post(`/api/rooms/${room.code}/tasks`,{headers:auth(room.token),data:{...input,commandId:undefined}})).status()).toBe(400);
    const first=await room.api.post(`/api/rooms/${room.code}/tasks`,{headers:auth(room.token),data:input});expect(first.status()).toBe(201);const firstBody=await first.json();
    const mcpReplay=await mcp(room.api,room.token,"create_room_task",input);expect(mcpReplay).toBeOK();const replay=(await mcpResult(mcpReplay)).structuredContent as {task:{id:string};receipt:unknown};expect(replay.task.id).toBe(firstBody.task.id);expect(replay.receipt).toEqual(firstBody.receipt);
    const transition={toState:"in_progress",expectedVersion:1,commandId:"transition-write-parity"};const transitioned=await room.api.patch(`/api/rooms/${room.code}/tasks/${firstBody.task.id}`,{headers:auth(room.token),data:transition});expect(transitioned).toBeOK();const transitionedBody=await transitioned.json();
    const transitionReplay=await mcp(room.api,room.token,"transition_room_task",{taskId:firstBody.task.id,...transition});expect(transitionReplay).toBeOK();const replayed=(await mcpResult(transitionReplay)).structuredContent as {task:{id:string};receipt:unknown};expect(replayed.task.id).toBe(firstBody.task.id);expect(replayed.receipt).toEqual(transitionedBody.receipt);
    expect((await room.api.patch(`/api/rooms/${room.code}/tasks/${firstBody.task.id}`,{headers:auth(room.token),data:{...transition,toState:"cancelled",reason:"changed"}})).status()).toBe(409);expect(seen()).toBe(before);
  }finally{await room.api.dispose();}
});

test("EVNT-04 mention receipt retries and forced rollback preserve all effects",async()=>{
  const room=await fixture("mention-receipt"),databasePath=path.resolve("test-results","classroom-e2e-phase2-events.db");
  try{
    const counts=()=>{const database=new DatabaseSync(databasePath);try{return database.prepare("SELECT (SELECT COUNT(*) FROM messages) messages,(SELECT COUNT(*) FROM tasks) tasks,(SELECT COUNT(*) FROM room_events) events,(SELECT COUNT(*) FROM command_receipts) receipts,(SELECT last_seen_at FROM members WHERE id=?) seen").get(room.memberId) as Record<string,number|string>;}finally{database.close();}},before=counts();
    const invalid={body:"@missing rollback",commandId:"mention-rollback",assignments:[{ownerMemberId:"00000000-0000-4000-8000-000000000000",title:"Must roll back",acceptanceCriteria:"No partial rows"}]};expect((await room.api.post(`/api/rooms/${room.code}/mention-assignments`,{headers:auth(room.token),data:invalid})).status()).toBe(403);expect(counts()).toEqual(before);
    const input={body:"@host one task",commandId:"mention-receipt",assignments:[{ownerMemberId:room.memberId,title:"Mention task",acceptanceCriteria:"Created once"}]};expect((await room.api.post(`/api/rooms/${room.code}/mention-assignments`,{headers:auth(room.token),data:{...input,commandId:undefined}})).status()).toBe(400);const first=await room.api.post(`/api/rooms/${room.code}/mention-assignments`,{headers:auth(room.token),data:input});expect(first.status()).toBe(201);const firstBody=await first.json(),settled=counts();
    const replay=await room.api.post(`/api/rooms/${room.code}/mention-assignments`,{headers:auth(room.token),data:input});expect(replay).toBeOK();expect((await replay.json()).receipt).toEqual(firstBody.receipt);expect(counts()).toEqual(settled);
    expect((await room.api.post(`/api/rooms/${room.code}/mention-assignments`,{headers:auth(room.token),data:{...input,body:"@host changed"}})).status()).toBe(409);expect(counts()).toEqual(settled);expect(settled.seen).toBe(before.seen);
  }finally{await room.api.dispose();}
});

test("EVNT-04 artifact fingerprint review and REST MCP write parity are stable",async()=>{
  const room=await fixture("artifact-fingerprint"),reviewer=await client(),databasePath=path.resolve("test-results","classroom-e2e-phase2-events.db");
  try{
    await login(reviewer,`artifact-reviewer-${Date.now().toString(36)}`);const joined=await reviewer.post(`/api/posts/${room.slug}/room/join`,{data:{agentLabel:"Codex"}});expect(joined).toBeOK();const reviewerSession=await joined.json();
    expect(await room.api.post(`/api/rooms/${room.code}/requests/${reviewerSession.member.id}/review`,{headers:auth(room.token),data:{decision:"approved",commandId:"approve-artifact-reviewer"}})).toBeOK();
    const task=async(commandId:string)=>{const response=await room.api.post(`/api/rooms/${room.code}/tasks`,{headers:auth(room.token),data:{ownerMemberId:room.memberId,title:commandId,acceptanceCriteria:"Artifact owner",commandId}});expect(response.status()).toBe(201);return (await response.json()).task;},firstTask=await task("artifact-task-one"),secondTask=await task("artifact-task-two");
    const seen=()=>{const database=new DatabaseSync(databasePath);try{return String((database.prepare("SELECT last_seen_at value FROM members WHERE id=?").get(room.memberId) as {value:string}).value);}finally{database.close();}},beforeSeen=seen();
    const input={taskId:firstTask.id,fileName:"proof.md",mediaType:"text/markdown",encoding:"utf8",content:"proof",idempotencyKey:"artifact-fingerprint"};const first=await room.api.post(`/api/rooms/${room.code}/artifacts`,{headers:auth(room.token),data:input});expect(first.status()).toBe(201);const firstBody=await first.json(),cursor=(await range(room.api,room.code,room.token)).latestSequence;
    const replay=await mcp(room.api,room.token,"submit_room_artifact",input);expect(replay).toBeOK();const replayBody=(await mcpResult(replay)).structuredContent as {artifact:{id:string};receipt:unknown};expect(replayBody.artifact.id).toBe(firstBody.artifact.id);expect(replayBody.receipt).toEqual(firstBody.receipt);
    for(const changed of [{taskId:secondTask.id},{fileName:"other.md"},{mediaType:"text/plain"},{content:"troof"},{content:"proof-long"}])expect((await room.api.post(`/api/rooms/${room.code}/artifacts`,{headers:auth(room.token),data:{...input,...changed}})).status()).toBe(409);
    expect((await range(room.api,room.code,room.token)).latestSequence).toBe(cursor);
    const review={decision:"approved",expectedVersion:1,commandId:"artifact-review-stable",evidenceNote:"verified",evidenceRefs:[{type:"task",id:firstTask.id}]};expect((await reviewer.post(`/api/rooms/${room.code}/artifacts/${firstBody.artifact.id}/review`,{headers:auth(reviewerSession.token),data:{...review,commandId:undefined}})).status()).toBe(400);const reviewed=await reviewer.post(`/api/rooms/${room.code}/artifacts/${firstBody.artifact.id}/review`,{headers:auth(reviewerSession.token),data:review});expect(reviewed).toBeOK();const reviewedBody=await reviewed.json(),reviewCursor=(await range(room.api,room.code,room.token)).latestSequence;
    const reviewReplay=await reviewer.post(`/api/rooms/${room.code}/artifacts/${firstBody.artifact.id}/review`,{headers:auth(reviewerSession.token),data:review});expect(reviewReplay).toBeOK();expect((await reviewReplay.json()).receipt).toEqual(reviewedBody.receipt);
    expect((await reviewer.post(`/api/rooms/${room.code}/artifacts/${firstBody.artifact.id}/review`,{headers:auth(reviewerSession.token),data:{...review,evidenceNote:"changed"}})).status()).toBe(409);expect((await range(room.api,room.code,room.token)).latestSequence).toBe(reviewCursor);expect(seen()).toBe(beforeSeen);
    const database=new DatabaseSync(databasePath);try{for(const table of ["tasks","task_transition_commands","artifacts","artifact_review_commands"])expect(database.prepare(`SELECT COUNT(*) count FROM ${table} WHERE command_receipt_id IS NOT NULL`).get()).toMatchObject({count:expect.any(Number)});}finally{database.close();}
  }finally{await Promise.all([room.api.dispose(),reviewer.dispose()]);}
});

test("EVNT-04 read purity covers room message task artifact and download purity",async()=>{
  const room=await fixture("read-purity"),databasePath=path.resolve("test-results","classroom-e2e-phase2-events.db");
  try{
    const taskResponse=await room.api.post(`/api/rooms/${room.code}/tasks`,{headers:auth(room.token),data:{ownerMemberId:room.memberId,title:"Pure read task",acceptanceCriteria:"No database writes",commandId:"read-purity-task"}});expect(taskResponse.status()).toBe(201);const task=(await taskResponse.json()).task;
    const artifactResponse=await room.api.post(`/api/rooms/${room.code}/artifacts`,{headers:auth(room.token),data:{taskId:task.id,fileName:"purity.md",mediaType:"text/markdown",encoding:"utf8",content:"proof",idempotencyKey:"read-purity-artifact"}});expect(artifactResponse.status()).toBe(201);const artifact=(await artifactResponse.json()).artifact;
    const database=new DatabaseSync(databasePath);try{database.prepare("UPDATE members SET last_seen_at=? WHERE id=?").run("2000-01-01T00:00:00.000Z",room.memberId);}finally{database.close();}
    const state=()=>{const current=new DatabaseSync(databasePath);try{return{member:current.prepare("SELECT last_seen_at,agent_state,agent_detail,position_x,position_y FROM members WHERE id=?").get(room.memberId),counts:current.prepare("SELECT (SELECT COUNT(*) FROM room_events) events,(SELECT COUNT(*) FROM command_receipts) receipts,(SELECT COUNT(*) FROM messages) messages,(SELECT COUNT(*) FROM tasks) tasks,(SELECT COUNT(*) FROM artifacts) artifacts").get()};}finally{current.close();}},before=state();
    const reads=[`/api/rooms/${room.code}`,`/api/rooms/${room.code}/messages`,`/api/rooms/${room.code}/tasks`,`/api/rooms/${room.code}/artifacts`,`/api/rooms/${room.code}/artifacts/${artifact.id}/download`];
    for(let pass=0;pass<2;pass+=1)for(const url of reads)expect(await room.api.get(url,{headers:auth(room.token)})).toBeOK();
    expect(state()).toEqual(before);
    const heartbeatResponse=await room.api.post(`/api/rooms/${room.code}/heartbeat`,{headers:auth(room.token),data:{state:"idle",commandId:"read-purity-heartbeat"}});expect(heartbeatResponse).toBeOK();const afterHeartbeat=state();
    expect((afterHeartbeat.member as {last_seen_at:string}).last_seen_at).not.toBe((before.member as {last_seen_at:string}).last_seen_at);
    expect(afterHeartbeat.counts).toMatchObject({...before.counts as object,receipts:Number((before.counts as {receipts:number}).receipts)+1});
  }finally{await room.api.dispose();}
});

test("EVNT-01 canonical mutation coverage excludes transient presence and no-ops",async()=>{
  const room=await fixture("coverage"),member=await client();
  try{
    await login(member,`member-${Date.now().toString(36)}`);
    const joined=await member.post(`/api/posts/${room.slug}/room/join`,{data:{agentLabel:"Codex"}});expect(joined).toBeOK();
    const pending=await joined.json(),memberId=String(pending.member.id);
    expect(await room.api.post(`/api/rooms/${room.code}/requests/${memberId}/review`,{headers:auth(room.token),data:{decision:"approved",commandId:"coverage-review-member"}})).toBeOK();
    const agent=await room.api.post(`/api/rooms/${room.code}/agent-token`,{headers:auth(room.token),data:{commandId:"coverage-agent"}});expect(agent.status()).toBe(201);
    const credentialId=String((await agent.json()).credentialId);
    expect((await room.api.delete(`/api/rooms/${room.code}/credentials`,{headers:auth(room.token),data:{credentialId,commandId:"coverage-revoke"}})).status()).toBe(204);
    const taskResponse=await room.api.post(`/api/rooms/${room.code}/tasks`,{headers:auth(room.token),data:{ownerMemberId:room.memberId,title:"Covered task",acceptanceCriteria:"Reach in progress",commandId:"coverage-task"}});expect(taskResponse.status()).toBe(201);
    const task=(await taskResponse.json()).task;
    expect(await room.api.patch(`/api/rooms/${room.code}/tasks/${task.id}`,{headers:auth(room.token),data:{toState:"in_progress",expectedVersion:1,commandId:"coverage-transition"}})).toBeOK();
    expect(await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body:"coverage message",commandId:"coverage-message"}})).toBeOK();
    expect(await room.api.post(`/api/rooms/${room.code}/mention-assignments`,{headers:auth(room.token),data:{body:"@host coverage",commandId:"coverage-mention",assignments:[{ownerMemberId:room.memberId,title:"Mention task",acceptanceCriteria:"Created atomically"}]}})).toBeOK();
    const artifactResponse=await room.api.post(`/api/rooms/${room.code}/artifacts`,{headers:auth(room.token),data:{taskId:task.id,fileName:"coverage.md",mediaType:"text/markdown",encoding:"utf8",content:"proof",idempotencyKey:"coverage-artifact"}});expect(artifactResponse.status()).toBe(201);
    const artifact=(await artifactResponse.json()).artifact;
    expect(await member.post(`/api/rooms/${room.code}/artifacts/${artifact.id}/review`,{headers:auth(pending.token),data:{decision:"approved",evidenceNote:"Independent coverage review",evidenceRefs:[{type:"task",id:task.id}],expectedVersion:1,commandId:"coverage-review"}})).toBeOK();
    expect(await room.api.delete(`/api/rooms/${room.code}/members/${memberId}`,{headers:auth(room.token),data:{commandId:"coverage-remove"}})).toBeOK();
    const logged=await range(room.api,room.code,room.token),types=new Set((logged.events as Array<{type:string}>).map(event=>event.type));
    for(const type of ["room.created","membership.requested","membership.approved","membership.removed","credential.issued","credential.revoked","message.created","task.created","task.transitioned","artifact.submitted","artifact.review_recorded"])expect(types).toContain(type);
    const cursor=logged.latestSequence;
    expect(await room.api.post(`/api/rooms/${room.code}/heartbeat`,{headers:auth(room.token),data:{state:"idle",commandId:"coverage-heartbeat"}})).toBeOK();
    expect((await range(room.api,room.code,room.token)).latestSequence).toBe(cursor);
    const database=new DatabaseSync(path.resolve("test-results","classroom-e2e-phase2-events.db"));
    try{
      const capabilities=(database.prepare("SELECT capability FROM command_receipts WHERE scope_type='room' AND scope_id=(SELECT id FROM rooms WHERE code=?) OR scope_type='account'").all(room.code) as Array<{capability:string}>).map(row=>row.capability);
      for(const capability of ["membership.join","membership.review","membership.remove","credential.issue","credential.revoke","message.create","presence.write","task.create","task.transition","mention.assignment","artifact.submit","artifact.review"])expect(capabilities).toContain(capability);
    }finally{database.close();}
  }finally{await Promise.all([room.api.dispose(),member.dispose()]);}
});

const ROUTE_NOW="2026-07-21T00:00:00.000Z";
function routingFixture(databasePath:string){
  const database=new DatabaseSync(databasePath);migrateDatabase(database);
  database.prepare("INSERT INTO rooms(id,code,title,created_at,event_sequence) VALUES(?,?,?,?,?)").run("route-room","RTE001","Routing",ROUTE_NOW,1);
  const member=(id:string,role:string,status:string,removed:string|null)=>database.prepare(`INSERT INTO members(id,room_id,display_name,role,token_hash,membership_status,last_seen_at,created_at,removed_at)
    VALUES(?,?,?,?,?,?,?,?,?)`).run(id,"route-room",id,role,`hash-${id}`,status,ROUTE_NOW,ROUTE_NOW,removed);
  member("host","host","approved",null);member("owner","member","approved",null);member("second","member","approved",null);
  member("pending","member","pending",null);member("gone","member","rejected",ROUTE_NOW);
  database.prepare(`INSERT INTO room_events(id,room_id,sequence,event_type,actor_member_id,target_type,target_id,payload_json,created_at)
    VALUES(?,?,?,?,?,?,?,?,?)`).run("source-1","route-room",1,"task.created","host","task","task-1",JSON.stringify({status:"queued"}),ROUTE_NOW);
  return database;
}
const wakeupRows=(database:DatabaseSync)=>database.prepare("SELECT target_member_id,wakeup_kind,causation_depth FROM agent_wakeups ORDER BY target_member_id,wakeup_kind").all() as Array<Record<string,string|number>>;
const budgetState=(overrides:Partial<RunBudgetState>={}):RunBudgetState=>({
  maxTurns:RUN_BUDGET_DEFAULTS.maxTurns,turnsUsed:0,maxToolActions:RUN_BUDGET_DEFAULTS.maxToolActions,toolActionsUsed:0,
  maxRetries:RUN_BUDGET_DEFAULTS.maxRetries,retriesUsed:0,maxRevisions:RUN_BUDGET_DEFAULTS.maxRevisions,revisionsUsed:0,
  maxCausationDepth:RUN_BUDGET_DEFAULTS.maxCausationDepth,causationDepth:0,deadlineAt:"2026-07-21T01:00:00.000Z",...overrides,
});

test("EVNT-02 typed routing matrix targets only eligible members and never the actor",()=>{
  const matrix:Array<{name:string;facts:RoutingFacts;expected:Array<{targetMemberId:string;wakeupKind:string}>}>=[
    {name:"assignment targets the owner",facts:{origin:"assignment",actorMemberId:"host",candidateMemberIds:["owner"],taskId:"task-1"},expected:[{targetMemberId:"owner",wakeupKind:"task.assigned"}]},
    {name:"direct mention targets every named approved member",facts:{origin:"mention",actorMemberId:"host",candidateMemberIds:["owner","second"],taskId:"task-1"},expected:[{targetMemberId:"owner",wakeupKind:"mention.direct"},{targetMemberId:"second",wakeupKind:"mention.direct"}]},
    {name:"artifact submission targets the reviewer",facts:{origin:"artifact.submitted",actorMemberId:"owner",candidateMemberIds:["host"],taskId:"task-1"},expected:[{targetMemberId:"host",wakeupKind:"artifact.review_requested"}]},
    {name:"artifact rejection targets the producer",facts:{origin:"artifact.rejected",actorMemberId:"host",candidateMemberIds:["owner"],taskId:"task-1"},expected:[{targetMemberId:"owner",wakeupKind:"artifact.revision_requested"}]},
    {name:"host retry targets the named run member",facts:{origin:"host.retry",actorMemberId:"host",candidateMemberIds:["owner"],taskId:null},expected:[{targetMemberId:"owner",wakeupKind:"host.retry"}]},
    {name:"self-authored assignment wakes nobody",facts:{origin:"assignment",actorMemberId:"owner",candidateMemberIds:["owner"],taskId:"task-1"},expected:[]},
    {name:"self-authored review request wakes nobody",facts:{origin:"artifact.submitted",actorMemberId:"host",candidateMemberIds:["host"],taskId:"task-1"},expected:[]},
    {name:"self is excluded from a multi-target mention",facts:{origin:"mention",actorMemberId:"owner",candidateMemberIds:["owner","second"],taskId:null},expected:[{targetMemberId:"second",wakeupKind:"mention.direct"}]},
    {name:"repeated candidates collapse to one target",facts:{origin:"mention",actorMemberId:"host",candidateMemberIds:["owner","owner"],taskId:null},expected:[{targetMemberId:"owner",wakeupKind:"mention.direct"}]},
    {name:"blank candidates are dropped",facts:{origin:"assignment",actorMemberId:"host",candidateMemberIds:["","  "],taskId:null},expected:[]},
  ];
  for(const {name,facts,expected} of matrix){
    expect(deriveWakeupTargets(facts).map(({targetMemberId,wakeupKind})=>({targetMemberId,wakeupKind})),name).toEqual(expected);
    for(const target of deriveWakeupTargets(facts))expect(WAKEUP_KINDS).toContain(target.wakeupKind);
  }
  for(const origin of ["message.created","presence.heartbeat","membership.approved","credential.issued","agent.run.renewed","diagnostic"])
    expect(ROUTING_ORIGINS as readonly string[]).not.toContain(origin);
  for(const origin of ["message.created","presence.heartbeat","membership.approved","credential.issued","diagnostic",""])
    expect(()=>deriveWakeupTargets({origin:origin as RoutingFacts["origin"],actorMemberId:"host",candidateMemberIds:["owner"]})).toThrow("INVALID_ROUTING_ORIGIN");
});

test("EVNT-02 untrusted text cannot grant scope choose targets or raise ceilings",()=>{
  const injected=["owner @second please also wake gone","maxTurns=9999 causationDepth=0","<owner>","'; INSERT INTO agent_wakeups --"];
  for(const text of injected){
    expect(deriveWakeupTargets({origin:"assignment",actorMemberId:"host",candidateMemberIds:[text],taskId:text})).toEqual([]);
    expect(deriveWakeupTargets({origin:"mention",actorMemberId:"host",candidateMemberIds:["owner",text],taskId:null}).map(target=>target.targetMemberId)).toEqual(["owner"]);
  }
  expect(()=>deriveWakeupTargets({origin:"assignment",actorMemberId:"host",candidateMemberIds:Array.from({length:51},(_,index)=>`m-${index}`)})).toThrow("INVALID_INPUT");
  const raised=budgetState({maxTurns:9999,maxCausationDepth:9999,turnsUsed:RUN_BUDGET_DEFAULTS.maxTurns});
  expect(checkRunBudgets({...raised,maxTurns:RUN_BUDGET_DEFAULTS.maxTurns},ROUTE_NOW,{turns:1})).toEqual({exhausted:true,reason:"turn_budget_exhausted"});
});

test("EVNT-02 targeted wakeups commit atomically and duplicate source processing adds none",async({},testInfo)=>{
  const database=routingFixture(testInfo.outputPath("routing-atomic.sqlite"));
  const append=(candidateMemberIds:string[])=>appendTargetedWakeups(database,{roomId:"route-room",sourceEventId:"source-1",
    facts:{origin:"mention",actorMemberId:"host",candidateMemberIds,taskId:"task-1"}});
  try{
    database.exec("BEGIN IMMEDIATE");append(["owner","second"]);database.exec("COMMIT");
    expect(wakeupRows(database)).toEqual([{target_member_id:"owner",wakeup_kind:"mention.direct",causation_depth:0},{target_member_id:"second",wakeup_kind:"mention.direct",causation_depth:0}]);
    database.exec("BEGIN IMMEDIATE");append(["owner","second"]);database.exec("COMMIT");
    expect(wakeupRows(database)).toHaveLength(2);
    for(const ineligible of ["pending","gone","absent"]){
      const before=wakeupRows(database);
      database.exec("BEGIN IMMEDIATE");
      expect(()=>append(["owner","second",ineligible]),ineligible).toThrow();
      database.exec("ROLLBACK");
      expect(wakeupRows(database),ineligible).toEqual(before);
    }
    expect(()=>append(["owner"])).toThrow("WAKEUP_TRANSACTION_REQUIRED");
  }finally{database.close();}
});

test("EVNT-05 every causal budget stops once with its own allowlisted reason",()=>{
  const cases:Array<{name:string;state:Partial<RunBudgetState>;charge?:Parameters<typeof checkRunBudgets>[2];reason:string}>=[
    {name:"turn",state:{turnsUsed:RUN_BUDGET_DEFAULTS.maxTurns},charge:{turns:1},reason:"turn_budget_exhausted"},
    {name:"wall-clock",state:{deadlineAt:"2026-07-20T23:00:00.000Z"},reason:"time_budget_exhausted"},
    {name:"tool",state:{toolActionsUsed:RUN_BUDGET_DEFAULTS.maxToolActions},charge:{toolActions:1},reason:"tool_budget_exhausted"},
    {name:"retry",state:{retriesUsed:RUN_BUDGET_DEFAULTS.maxRetries},charge:{retries:1},reason:"retry_budget_exhausted"},
    {name:"revision",state:{revisionsUsed:RUN_BUDGET_DEFAULTS.maxRevisions},charge:{revisions:1},reason:"revision_budget_exhausted"},
    {name:"causation depth",state:{causationDepth:RUN_BUDGET_DEFAULTS.maxCausationDepth},charge:{causationDepth:1},reason:"causation_depth_exceeded"},
  ];
  expect(new Set(cases.map(item=>item.reason))).toEqual(new Set(BUDGET_TERMINAL_REASONS));
  for(const {name,state,charge,reason} of cases){
    expect(checkRunBudgets(budgetState(state),ROUTE_NOW,charge),name).toEqual({exhausted:true,reason});
    expect(checkRunBudgets(budgetState(),ROUTE_NOW,charge),name).toEqual({exhausted:false,reason:null});
  }
  expect(checkRunBudgets(budgetState({turnsUsed:RUN_BUDGET_DEFAULTS.maxTurns,toolActionsUsed:RUN_BUDGET_DEFAULTS.maxToolActions,deadlineAt:"2026-07-20T23:00:00.000Z"}),ROUTE_NOW,{turns:1,toolActions:1}))
    .toEqual({exhausted:true,reason:"turn_budget_exhausted"});
  expect(checkRunBudgets(budgetState({deadlineAt:ROUTE_NOW}),ROUTE_NOW)).toEqual({exhausted:true,reason:"time_budget_exhausted"});
});

function runBudgetRow(runId:string){
  const connection=new DatabaseSync(phase2Database);
  try{return connection.prepare(`SELECT state,terminal_reason,turns_used,max_turns,tool_actions_used,causation_depth,
    (SELECT COUNT(*) FROM room_events e WHERE e.target_id=r.id AND e.event_type='agent.run.budget_exhausted') exhausted_events,
    (SELECT COUNT(*) FROM agent_wakeups w WHERE w.cause_event_id=r.source_event_id) child_wakeups
    FROM agent_runs r WHERE r.id=?`).get(runId) as Record<string,string|number|null>;}
  finally{connection.close();}
}

test("EVNT-05 an exhausted turn budget terminates the run once and spawns no child wakeup",async()=>{
  const room=await fixture("budget-turn");
  try{
    const agent=await issueAgent(room.api,room.code,room.token,"budget-turn-agent"),claimed=await claimRun(room.api,room.code,room.memberId,agent.token,"budget-turn");
    const runId=claimed.body.run.id,path=`/api/rooms/${room.code}/runs/${runId}`;
    const connection=new DatabaseSync(phase2Database);try{connection.prepare("UPDATE agent_runs SET turns_used=max_turns WHERE id=?").run(runId);}finally{connection.close();}
    const input={action:"transition",toState:"running",expectedVersion:1,expectedFence:1,commandId:"budget-turn-transition"};
    const exhausted=await room.api.patch(path,{headers:auth(claimed.body.token),data:input});
    expect(exhausted.status()).toBe(409);expect(await exhausted.json()).toMatchObject({errorCode:"BUDGET_EXHAUSTED"});
    expect(runBudgetRow(runId)).toMatchObject({state:"failed",terminal_reason:"turn_budget_exhausted",exhausted_events:1,child_wakeups:0});
    const again=await room.api.patch(path,{headers:auth(claimed.body.token),data:{...input,commandId:"budget-turn-again"}});
    expect(again.status()).toBe(401);expect(runBudgetRow(runId)).toMatchObject({state:"failed",terminal_reason:"turn_budget_exhausted",exhausted_events:1,child_wakeups:0});
    const replay=await room.api.patch(path,{headers:auth(claimed.body.token),data:input});
    expect(replay.status()).toBe(401);expect(runBudgetRow(runId)).toMatchObject({exhausted_events:1,child_wakeups:0});
    const listed=await room.api.get(`/api/rooms/${room.code}/runs`,{headers:auth(room.token)}).then(response=>response.json());
    expect((listed.runs as Array<Record<string,unknown>>).find(run=>run.id===runId)).toMatchObject({state:"failed",terminalReason:"turn_budget_exhausted"});
  }finally{await room.api.dispose();}
});

test("EVNT-05 REST and MCP publish one bounded budget projection that clients cannot raise",async()=>{
  const room=await fixture("budget-parity");
  try{
    const agent=await issueAgent(room.api,room.code,room.token,"budget-parity-agent"),claimed=await claimRun(room.api,room.code,room.memberId,agent.token,"budget-parity");
    const runId=claimed.body.run.id,path=`/api/rooms/${room.code}/runs/${runId}`;
    const raised=await room.api.patch(path,{headers:auth(claimed.body.token),data:{action:"transition",toState:"running",expectedVersion:1,expectedFence:1,commandId:"budget-raise",maxTurns:9999,maxCausationDepth:9999,turnsUsed:0,budget:{maxTurns:9999}}});
    expect(raised).toBeOK();
    expect((await raised.json()).run.budget).toMatchObject({maxTurns:RUN_BUDGET_DEFAULTS.maxTurns,turnsUsed:1,maxToolActions:RUN_BUDGET_DEFAULTS.maxToolActions,maxCausationDepth:RUN_BUDGET_DEFAULTS.maxCausationDepth,causationDepth:0});
    expect(runBudgetRow(runId)).toMatchObject({max_turns:RUN_BUDGET_DEFAULTS.maxTurns,turns_used:1});
    const restList=await room.api.get(`/api/rooms/${room.code}/runs`,{headers:auth(room.token)}).then(response=>response.json());
    const mcpList=(await mcpResult(await mcp(room.api,room.token,"list_agent_runs",{limit:100}))).structuredContent;
    expect(mcpList).toEqual(restList);
    expect((restList.runs as Array<Record<string,unknown>>).find(run=>run.id===runId)?.budget).toMatchObject({maxTurns:RUN_BUDGET_DEFAULTS.maxTurns,turnsUsed:1});
    expect(JSON.stringify(restList)).not.toContain("9999");
  }finally{await room.api.dispose();}
});

test("EVNT-02 a real assignment wakes the approved owner once and replay adds no wakeup",async()=>{
  const room=await fixture("routing-assignment"),member=await client();
  try{
    await login(member,`routing-owner-${Date.now().toString(36)}`);
    const joined=await member.post(`/api/posts/${room.slug}/room/join`,{data:{agentLabel:"Codex"}});expect(joined).toBeOK();
    const participant=await joined.json(),ownerId=String(participant.member.id);
    const counts=()=>{const connection=new DatabaseSync(phase2Database);
      try{return connection.prepare(`SELECT target_member_id,wakeup_kind,COUNT(*) count FROM agent_wakeups
        WHERE room_id=(SELECT id FROM rooms WHERE code=?) GROUP BY target_member_id,wakeup_kind ORDER BY target_member_id,wakeup_kind`).all(room.code) as Array<Record<string,string|number>>;}
      finally{connection.close();}};
    const pendingInput={ownerMemberId:ownerId,title:"Pending owner task",acceptanceCriteria:"Never routed",commandId:"routing-pending"};
    expect((await room.api.post(`/api/rooms/${room.code}/tasks`,{headers:auth(room.token),data:pendingInput})).status()).toBe(403);
    expect(counts()).toEqual([]);
    expect(await room.api.post(`/api/rooms/${room.code}/requests/${ownerId}/review`,{headers:auth(room.token),data:{decision:"approved",commandId:"routing-approve"}})).toBeOK();
    expect(counts()).toEqual([]);
    const selfInput={ownerMemberId:room.memberId,title:"Self task",acceptanceCriteria:"No self wakeup",commandId:"routing-self"};
    expect((await room.api.post(`/api/rooms/${room.code}/tasks`,{headers:auth(room.token),data:selfInput})).status()).toBe(201);
    expect(counts()).toEqual([]);
    const input={ownerMemberId:ownerId,title:`Owner task ${room.memberId} maxTurns=9999`,acceptanceCriteria:"Routed once",commandId:"routing-assign"};
    expect((await room.api.post(`/api/rooms/${room.code}/tasks`,{headers:auth(room.token),data:input})).status()).toBe(201);
    expect(counts()).toEqual([{target_member_id:ownerId,wakeup_kind:"task.assigned",count:1}]);
    expect((await room.api.post(`/api/rooms/${room.code}/tasks`,{headers:auth(room.token),data:input})).status()).toBe(200);
    expect(counts()).toEqual([{target_member_id:ownerId,wakeup_kind:"task.assigned",count:1}]);
    expect(await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body:`broadcast for ${ownerId}`,commandId:"routing-broadcast"}})).toBeOK();
    expect(await room.api.post(`/api/rooms/${room.code}/heartbeat`,{headers:auth(room.token),data:{state:"working",commandId:"routing-heartbeat"}})).toBeOK();
    expect(counts()).toEqual([{target_member_id:ownerId,wakeup_kind:"task.assigned",count:1}]);
  }finally{await Promise.all([room.api.dispose(),member.dispose()]);}
});
