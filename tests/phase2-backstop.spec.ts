import path from "node:path";
import { spawn,spawnSync,type ChildProcess } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { expect,request as playwrightRequest,test,type APIRequestContext } from "@playwright/test";
import { migrateDatabase } from "../src/lib/db";
import { appendRoomEvent,readRoomEventRange } from "../src/lib/room-event-store";
import { RUN_BUDGET_DEFAULTS } from "../src/lib/agent-router";

// ponytail: this suite owns its own server process and database so restart, migration, and
// listener-memory claims are proven against real boots rather than the shared harness process.
const root=process.cwd();
const fixtureScript=path.resolve(root,"scripts","phase2-db-fixtures.cjs");
const distDir=process.env.CI?".next":".next-test";
// Each worker owns a distinct port, database, and artifact directory so a fully parallel
// run cannot have one worker delete the database another worker's server still holds open.
let port=3117,baseURL=`http://127.0.0.1:${port}`;
let databasePath=path.resolve(root,"test-results","classroom-e2e-phase2-backstop.db");
let artifactDir=path.resolve(root,"test-results","classroom-artifacts-phase2-backstop");
const auth=(token:string)=>({Authorization:`Bearer ${token}`});
const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));

let server:ChildProcess|undefined;

function connect(){
  const connection=new DatabaseSync(databasePath);
  connection.exec("PRAGMA busy_timeout=5000");
  return connection;
}

async function reachable(){
  try{return (await fetch(`${baseURL}/api/auth/me`)).status<500;}catch{return false;}
}

async function startServer(){
  if(server&&server.exitCode===null&&await reachable())return;
  server=spawn(process.execPath,[path.resolve(root,"node_modules","next","dist","bin","next"),"start","--hostname","127.0.0.1","--port",String(port)],{
    cwd:root,stdio:"ignore",
    env:{...process.env,NEXT_DIST_DIR:distDir,OPENCOLLAB_TEST_AUTH:"1",OPENCOLLAB_DB_PATH:databasePath,OPENCOLLAB_ARTIFACT_DIR:artifactDir},
  });
  const deadline=Date.now()+120_000;
  while(Date.now()<deadline){if(await reachable())return;await wait(250);}
  throw new Error("Backstop server never became reachable");
}

async function stopServer(){
  const child=server;server=undefined;
  if(!child||child.exitCode!==null)return;
  const exited=new Promise<void>(resolve=>child.once("exit",()=>resolve()));
  if(process.platform==="win32")spawnSync("taskkill",["/pid",String(child.pid),"/T","/F"],{stdio:"ignore"});
  else child.kill("SIGKILL");
  await exited;
  const deadline=Date.now()+30_000;
  while(Date.now()<deadline&&await reachable())await wait(200);
}

test.beforeAll(async({},testInfo)=>{
  testInfo.setTimeout(300_000);
  port=3117+testInfo.workerIndex;
  baseURL=`http://127.0.0.1:${port}`;
  databasePath=path.resolve(root,"test-results",`classroom-e2e-phase2-backstop-${testInfo.workerIndex}.db`);
  artifactDir=path.resolve(root,"test-results",`classroom-artifacts-phase2-backstop-${testInfo.workerIndex}`);
  const prepared=spawnSync(process.execPath,[fixtureScript,"prepare",databasePath],{encoding:"utf8"});
  expect(prepared.status,prepared.stderr).toBe(0);
  await startServer();
});
test.afterAll(async()=>{await stopServer();});
test.beforeEach(async({},testInfo)=>{testInfo.setTimeout(120_000);await startServer();});

async function client(){return playwrightRequest.newContext({baseURL});}
async function login(api:APIRequestContext,name:string){
  expect(await api.post("/api/auth/test-login",{data:{login:name.slice(0,39),displayName:"Backstop User"}})).toBeOK();
}
async function makeRoom(label:string){
  const api=await client(),unique=`bck-${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,7)}`;
  await login(api,unique);
  const post=await api.post("/api/posts",{data:{title:unique,goal:"Held-out durability",currentResult:"Room",stuckPoint:"Races",neededHelp:"Verify",doneWhen:"Green",license:"MIT"}});
  expect(post).toBeOK();const slug=String((await post.json()).post.slug);
  const joined=await api.post(`/api/posts/${slug}/room/join`,{data:{agentLabel:"Codex"}});expect(joined).toBeOK();
  const payload=await joined.json();
  return {api,slug,code:String(payload.room.code),token:String(payload.token),memberId:String(payload.member.id)};
}
async function addMember(room:Awaited<ReturnType<typeof makeRoom>>,label:string){
  const api=await client();await login(api,`${label}-${Date.now().toString(36)}`);
  const joined=await api.post(`/api/posts/${room.slug}/room/join`,{data:{agentLabel:"Codex"}});expect(joined).toBeOK();
  const payload=await joined.json(),memberId=String(payload.member.id);
  expect(await room.api.post(`/api/rooms/${room.code}/requests/${memberId}/review`,{headers:auth(room.token),data:{decision:"approved",commandId:`approve-${label}`}})).toBeOK();
  return {api,memberId,token:String(payload.token)};
}
async function range(api:APIRequestContext,code:string,token:string,after=0,limit=200){
  const response=await api.get(`/api/rooms/${code}/event-range?after=${after}&limit=${limit}`,{headers:auth(token)});
  expect(response).toBeOK();return response.json();
}
async function mcp(api:APIRequestContext,token:string,name:string,args:Record<string,unknown>){
  return api.post("/api/mcp",{headers:{...auth(token),Accept:"application/json, text/event-stream","MCP-Protocol-Version":"2025-06-18"},data:{jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}}});
}
async function mcpEnvelope(response:Awaited<ReturnType<typeof mcp>>){
  const raw=await response.text(),line=raw.split(/\r?\n/).find(entry=>entry.startsWith("data: "));
  expect(line).toBeTruthy();
  return JSON.parse(line!.slice(6)) as {result?:{structuredContent?:Record<string,unknown>;content?:Array<{text:string}>;isError?:boolean};error?:{code:number;message:string}};
}
async function mcpResult(response:Awaited<ReturnType<typeof mcp>>){
  const envelope=await mcpEnvelope(response);
  expect(envelope.result,JSON.stringify(envelope.error)).toBeTruthy();
  return envelope.result!;
}
async function issueAgent(api:APIRequestContext,code:string,token:string,commandId:string){
  const response=await api.post(`/api/rooms/${code}/agent-token`,{headers:auth(token),data:{commandId}});
  expect(response.status()).toBe(201);return response.json();
}
function seedWakeup(code:string,memberId:string,kind:string){
  const connection=connect();
  try{
    const room=connection.prepare("SELECT id FROM rooms WHERE code=?").get(code) as {id:string};
    const source=connection.prepare("SELECT id FROM room_events WHERE room_id=? ORDER BY sequence DESC LIMIT 1").get(room.id) as {id:string};
    const id=crypto.randomUUID(),now=new Date().toISOString();
    connection.prepare(`INSERT INTO agent_wakeups(id,room_id,source_event_id,target_member_id,wakeup_kind,state,version,fence_generation,created_at)
      VALUES(?,?,?,?,?,'queued',0,0,?)`).run(id,room.id,source.id,memberId,kind,now);
    return id;
  }finally{connection.close();}
}
async function claimRun(api:APIRequestContext,code:string,memberId:string,agentToken:string,label:string){
  const wakeupId=seedWakeup(code,memberId,`task.${label}`);
  const input={wakeupId,expectedVersion:0,expectedFence:0,commandId:`claim-${label}`};
  const response=await api.post(`/api/rooms/${code}/runs`,{headers:auth(agentToken),data:input});
  expect(response.status()).toBe(201);return {body:await response.json(),input};
}
function runRow(runId:string){
  const connection=connect();
  try{return connection.prepare("SELECT * FROM agent_runs WHERE id=?").get(runId) as Record<string,string|number|null>;}
  finally{connection.close();}
}
function patchRun(runId:string,assignments:Record<string,string|number>){
  const connection=connect();
  try{
    const columns=Object.keys(assignments).map(name=>`${name}=?`).join(",");
    connection.prepare(`UPDATE agent_runs SET ${columns} WHERE id=?`).run(...Object.values(assignments),runId);
  }finally{connection.close();}
}
function roomCounts(code:string){
  const connection=connect();
  try{
    return connection.prepare(`SELECT
      (SELECT COUNT(*) FROM agent_wakeups WHERE room_id=r.id) wakeups,
      (SELECT COUNT(*) FROM room_events WHERE room_id=r.id) events,
      (SELECT COUNT(*) FROM agent_runs WHERE room_id=r.id) runs,
      r.event_sequence sequence FROM rooms r WHERE r.code=?`).get(code) as Record<string,number>;
  }finally{connection.close();}
}
function runEventPayload(runId:string,type:string){
  const connection=connect();
  try{
    const row=connection.prepare("SELECT payload_json FROM room_events WHERE target_id=? AND event_type=? ORDER BY sequence DESC LIMIT 1").get(runId,type) as {payload_json:string}|undefined;
    return row?JSON.parse(row.payload_json) as Record<string,unknown>:undefined;
  }finally{connection.close();}
}
function budgetEvents(runId:string){
  const connection=connect();
  try{return Number((connection.prepare("SELECT COUNT(*) count FROM room_events WHERE target_id=? AND event_type='agent.run.budget_exhausted'").get(runId) as {count:number}).count);}
  finally{connection.close();}
}
async function streamSequences(code:string,token:string,cursor:{after?:number;lastEventId?:number},until:number){
  const controller=new AbortController(),headers:Record<string,string>={...auth(token)};
  if(cursor.lastEventId!==undefined)headers["Last-Event-ID"]=String(cursor.lastEventId);
  const query=cursor.after===undefined?"":`?after=${cursor.after}`;
  const response=await fetch(`${baseURL}/api/rooms/${code}/events${query}`,{headers,signal:controller.signal});
  expect(response.ok).toBeTruthy();
  const reader=response.body!.getReader(),decoder=new TextDecoder(),deadline=Date.now()+20_000;
  let stream="";
  try{
    while(!stream.includes(`id: ${until}\n`)&&Date.now()<deadline){
      const chunk=await reader.read();if(chunk.done)break;
      stream+=decoder.decode(chunk.value,{stream:true});
    }
  }finally{controller.abort();}
  return [...stream.matchAll(/^id: (\d+)$/gm)].map(match=>Number(match[1]));
}

test("EVNT-01 T2-BCK-01 sixty parallel changes serialize into one contiguous gap-free durable sequence",async()=>{
  const room=await makeRoom("parallel"),total=60;
  try{
    const responses=await Promise.all(Array.from({length:total},(_,index)=>
      room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body:`parallel change ${index}`,commandId:`parallel-${index}`}})));
    expect(responses.map(response=>response.status())).toEqual(Array.from({length:total},()=>201));
    const connection=connect();
    try{
      const roomRow=connection.prepare("SELECT id,event_sequence FROM rooms WHERE code=?").get(room.code) as {id:string;event_sequence:number};
      const rows=connection.prepare("SELECT sequence,event_type,target_id FROM room_events WHERE room_id=? ORDER BY sequence").all(roomRow.id) as Array<{sequence:number;event_type:string;target_id:string}>;
      expect(rows.map(row=>Number(row.sequence))).toEqual(rows.map((_,index)=>index+1));
      expect(Number(roomRow.event_sequence)).toBe(rows.length);
      const messages=rows.filter(row=>row.event_type==="message.created");
      expect(messages).toHaveLength(total);
      expect(new Set(messages.map(row=>row.target_id)).size).toBe(total);
      expect(connection.prepare("SELECT COUNT(*) count FROM messages WHERE room_id=?").get(roomRow.id)).toMatchObject({count:total});
      expect(connection.prepare("SELECT COUNT(*) count FROM command_receipts WHERE scope_id=? AND capability='message.create'").get(roomRow.id)).toMatchObject({count:total});
    }finally{connection.close();}
    const page=await range(room.api,room.code,room.token,0,50);
    expect(page.kind).toBe("events");expect(page.events).toHaveLength(50);expect(page.hasMore).toBe(true);
    expect((page.events as Array<{sequence:number}>).map(event=>event.sequence)).toEqual(Array.from({length:50},(_,index)=>index+1));
    const rest=await range(room.api,room.code,room.token,50);
    expect((rest.events as Array<{sequence:number}>).map(event=>event.sequence)).toEqual(
      Array.from({length:rest.latestSequence-50},(_,index)=>index+51));
  }finally{await room.api.dispose();}
});

test("EVNT-01 T2-BCK-01 identical timestamps keep total order and an injected rollback leaves no partial effect",async({},testInfo)=>{
  const database=new DatabaseSync(testInfo.outputPath("ordering.sqlite"));migrateDatabase(database);
  const now="2026-07-21T00:00:00.000Z";
  try{
    database.prepare("INSERT INTO rooms(id,code,title,created_at) VALUES(?,?,?,?)").run("tie-room","TIE001","Tie",now);
    database.prepare("INSERT INTO members(id,room_id,display_name,role,token_hash,last_seen_at,created_at) VALUES(?,?,?,?,?,?,?)").run("tie-member","tie-room","Tie","host","tie-hash",now,now);
    database.exec("BEGIN IMMEDIATE");
    for(let index=0;index<5;index+=1)appendRoomEvent(database,{roomId:"tie-room",type:"message.created",actorMemberId:"tie-member",targetType:"message",targetId:`tie-${index}`,payload:{bodyLength:index},createdAt:now});
    database.exec("COMMIT");
    const ordered=database.prepare("SELECT sequence,target_id,created_at FROM room_events WHERE room_id='tie-room' ORDER BY sequence").all() as Array<{sequence:number;target_id:string;created_at:string}>;
    expect(ordered.map(row=>Number(row.sequence))).toEqual([1,2,3,4,5]);
    expect(new Set(ordered.map(row=>row.created_at))).toEqual(new Set([now]));
    expect(ordered.map(row=>row.target_id)).toEqual(["tie-0","tie-1","tie-2","tie-3","tie-4"]);
    expect(readRoomEventRange("tie-room",{after:0,limit:100},()=>({latestSequence:5}),database)).toMatchObject({kind:"events",latestSequence:5});

    const settled=database.prepare("SELECT (SELECT COUNT(*) FROM room_events) events,(SELECT COUNT(*) FROM messages) messages,(SELECT event_sequence FROM rooms WHERE id='tie-room') sequence").get();
    database.exec("BEGIN IMMEDIATE");
    database.prepare("INSERT INTO messages(id,room_id,member_id,body,created_at) VALUES(?,?,?,?,?)").run("tie-message","tie-room","tie-member","rolled back",now);
    appendRoomEvent(database,{roomId:"tie-room",type:"message.created",actorMemberId:"tie-member",targetType:"message",targetId:"tie-message",payload:{bodyLength:11},createdAt:now});
    expect(()=>appendRoomEvent(database,{roomId:"tie-room",type:"message.created",actorMemberId:"tie-member",targetType:"message",targetId:"tie-secret",payload:{token:"leaked"}})).toThrow("INVALID_EVENT_PAYLOAD");
    database.exec("ROLLBACK");
    expect(database.prepare("SELECT (SELECT COUNT(*) FROM room_events) events,(SELECT COUNT(*) FROM messages) messages,(SELECT event_sequence FROM rooms WHERE id='tie-room') sequence").get()).toEqual(settled);
    expect(()=>appendRoomEvent(database,{roomId:"tie-room",type:"message.created",actorMemberId:"tie-member",targetType:"message",targetId:"tie-outside",payload:{bodyLength:1}})).toThrow("ROOM_EVENT_TRANSACTION_REQUIRED");
  }finally{if(database.isTransaction)database.exec("ROLLBACK");database.close();}
});

test("EVNT-01 EVNT-03 EVNT-06 T2-BCK-01 a hard process restart with empty listener memory preserves replay ack queued work lease truth budgets and terminal evidence",async({},testInfo)=>{
  testInfo.setTimeout(300_000);
  const room=await makeRoom("restart");
  try{
    for(const index of [0,1,2])expect(await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body:`before restart ${index}`,commandId:`restart-message-${index}`}})).toBeOK();
    const agent=await issueAgent(room.api,room.code,room.token,"restart-agent");
    const claimed=await claimRun(room.api,room.code,room.memberId,agent.token,"restart");
    const runId=claimed.body.run.id,runPath=`/api/rooms/${room.code}/runs/${runId}`;
    const started=await room.api.patch(runPath,{headers:auth(claimed.body.token),data:{action:"transition",toState:"running",expectedVersion:1,expectedFence:1,commandId:"restart-start"}});
    expect(started).toBeOK();const startedRun=(await started.json()).run;
    const queuedWakeupId=seedWakeup(room.code,room.memberId,"task.restart-queued");
    const before=await range(room.api,room.code,room.token);
    const ackInput={sequence:before.latestSequence,expectedVersion:0,commandId:"restart-ack"};
    const acked=await room.api.post(`/api/rooms/${room.code}/events/ack`,{headers:auth(agent.token),data:ackInput});
    expect(acked).toBeOK();const ackBody=(await acked.json()).consumer;

    await stopServer();
    expect(await reachable()).toBe(false);
    await startServer();

    const after=await range(room.api,room.code,room.token);
    expect(after.latestSequence).toBe(before.latestSequence);
    expect(after.events).toEqual(before.events);
    expect((after.events as Array<{sequence:number}>).map(event=>event.sequence)).toEqual(Array.from({length:after.latestSequence},(_,index)=>index+1));
    expect(await streamSequences(room.code,room.token,{after:0},after.latestSequence)).toEqual(Array.from({length:after.latestSequence},(_,index)=>index+1));

    const ackReplay=await room.api.post(`/api/rooms/${room.code}/events/ack`,{headers:auth(agent.token),data:ackInput});
    expect(ackReplay).toBeOK();
    expect((await ackReplay.json()).consumer.receipt).toEqual(ackBody.receipt);
    expect((await room.api.post(`/api/rooms/${room.code}/events/ack`,{headers:auth(agent.token),data:{sequence:0,expectedVersion:1,commandId:"restart-ack-lower"}}).then(response=>response.json())).consumer)
      .toMatchObject({ackSequence:before.latestSequence,version:1});

    const queued=runRow(runId);
    expect(queued).toMatchObject({state:"running",version:Number(startedRun.version),fence_generation:Number(startedRun.fenceGeneration),turns_used:1});
    const wakeupState=(()=>{const connection=connect();try{return connection.prepare("SELECT state FROM agent_wakeups WHERE id=?").get(queuedWakeupId);}finally{connection.close();}})();
    expect(wakeupState).toMatchObject({state:"queued"});

    const survivedList=await room.api.get(`/api/rooms/${room.code}/runs`,{headers:auth(room.token)}).then(response=>response.json());
    expect((survivedList.runs as Array<Record<string,unknown>>).find(run=>run.id===runId)).toMatchObject({state:"running",leaseHealth:"active",budget:expect.objectContaining({turnsUsed:1,maxTurns:RUN_BUDGET_DEFAULTS.maxTurns})});
    const renewed=await room.api.patch(runPath,{headers:auth(claimed.body.token),data:{action:"renew",expectedVersion:Number(startedRun.version),expectedFence:1,commandId:"restart-renew"}});
    expect(renewed).toBeOK();
    const renewedRun=(await renewed.json()).run;

    patchRun(runId,{lease_expires_at:new Date(Date.now()-1_000).toISOString()});
    const expiredList=await room.api.get(`/api/rooms/${room.code}/runs`,{headers:auth(room.token)}).then(response=>response.json());
    expect((expiredList.runs as Array<Record<string,unknown>>).find(run=>run.id===runId)).toMatchObject({state:"expired",terminalReason:"lease_expired",leaseHealth:"expired"});
    expect((await room.api.patch(runPath,{headers:auth(claimed.body.token),data:{action:"renew",expectedVersion:Number(renewedRun.version),expectedFence:1,commandId:"restart-after-expiry"}})).status()).toBe(401);

    await stopServer();await startServer();
    const terminal=await room.api.get(`/api/rooms/${room.code}/runs`,{headers:auth(room.token)}).then(response=>response.json());
    expect((terminal.runs as Array<Record<string,unknown>>).find(run=>run.id===runId)).toMatchObject({state:"expired",terminalReason:"lease_expired"});
    const final=await range(room.api,room.code,room.token);
    expect(final.latestSequence).toBeGreaterThan(before.latestSequence);
    expect((final.events as Array<{sequence:number}>).map(event=>event.sequence)).toEqual(Array.from({length:final.latestSequence},(_,index)=>index+1));
    expect((final.events as Array<{type:string}>).filter(event=>event.type==="agent.run.expired")).toHaveLength(1);
  }finally{await room.api.dispose();}
});

test("EVNT-06 T2-BCK-01 a disconnected consumer replays every missed event exactly once and duplicate delivery adds nothing",async()=>{
  const room=await makeRoom("delivery");
  try{
    for(const index of [0,1])expect(await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body:`delivered ${index}`,commandId:`delivery-${index}`}})).toBeOK();
    const first=await range(room.api,room.code,room.token),cursor=first.latestSequence;
    expect(await streamSequences(room.code,room.token,{after:0},cursor)).toEqual(Array.from({length:cursor},(_,index)=>index+1));
    for(const index of [2,3,4])expect(await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body:`missed ${index}`,commandId:`delivery-${index}`}})).toBeOK();
    const second=await range(room.api,room.code,room.token),latest=second.latestSequence;
    expect(latest).toBe(cursor+3);
    const resumed=await streamSequences(room.code,room.token,{lastEventId:cursor},latest);
    expect(resumed).toEqual([cursor+1,cursor+2,cursor+3]);
    const repeated=await streamSequences(room.code,room.token,{lastEventId:cursor},latest);
    expect(repeated).toEqual(resumed);
    expect(new Set(resumed).size).toBe(resumed.length);
    expect((await range(room.api,room.code,room.token)).latestSequence).toBe(latest);
    expect(roomCounts(room.code).events).toBe(latest);
  }finally{await room.api.dispose();}
});

test("EVNT-06 T2-BCK-01 invalid missing ahead and gapped cursors each return the canonical repair",async({},testInfo)=>{
  const room=await makeRoom("repair");
  try{
    expect(await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body:"repair source",commandId:"repair-source"}})).toBeOK();
    const latest=(await range(room.api,room.code,room.token)).latestSequence;
    const cases:Array<[string,string]>=[["",`missing`],["?after=bad","invalid"],["?after=-1","invalid"],[`?after=${latest+50}`,"ahead"],["?after=1&limit=999","invalid"]];
    for(const [query,reason] of cases){
      const response=await room.api.get(`/api/rooms/${room.code}/event-range${query}`,{headers:auth(room.token)});
      expect(response,query).toBeOK();
      const body=await response.json();
      expect(body,query).toMatchObject({kind:"repair",reason,cursor:latest});
      expect(body.snapshot.latestSequence,query).toBe(latest);
      expect(JSON.stringify(body),query).not.toMatch(/tokenHash|secretHash|"token"/i);
    }
    const database=new DatabaseSync(testInfo.outputPath("gap.sqlite"));migrateDatabase(database);
    try{
      const now="2026-07-21T00:00:00.000Z";
      database.prepare("INSERT INTO rooms(id,code,title,created_at,event_sequence) VALUES(?,?,?,?,?)").run("gap-room","GAP002","Gap",now,4);
      for(const sequence of [1,2,4])database.prepare(`INSERT INTO room_events(id,room_id,sequence,event_type,target_type,target_id,payload_json,created_at)
        VALUES(?,?,?,?,?,?,?,?)`).run(`gap-${sequence}`,"gap-room",sequence,"message.created","message",`message-${sequence}`,JSON.stringify({bodyLength:1}),now);
      expect(readRoomEventRange("gap-room",{after:2,limit:100},()=>({latestSequence:4}),database)).toEqual({kind:"repair",reason:"gap",cursor:4,snapshot:{latestSequence:4}});
      expect(readRoomEventRange("gap-room",{after:0,limit:100},()=>({latestSequence:4}),database)).toEqual({kind:"repair",reason:"gap",cursor:4,snapshot:{latestSequence:4}});
      expect(readRoomEventRange("gap-room",{after:4,limit:100},()=>({latestSequence:4}),database)).toMatchObject({kind:"events",events:[],latestSequence:4});
    }finally{database.close();}
  }finally{await room.api.dispose();}
});

test("EVNT-06 T2-BCK-02 acknowledgement stays credential-bound monotonic and rejects lower duplicate and ahead cursors",async()=>{
  const room=await makeRoom("ack");
  try{
    expect(await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body:"ack source",commandId:"ack-source"}})).toBeOK();
    const latest=(await range(room.api,room.code,room.token)).latestSequence,ackPath=`/api/rooms/${room.code}/events/ack`;
    const agent=await issueAgent(room.api,room.code,room.token,"ack-agent"),other=await issueAgent(room.api,room.code,room.token,"ack-agent-two");
    expect((await room.api.post(ackPath,{headers:auth(room.token),data:{sequence:latest,expectedVersion:0,commandId:"ack-browser"}})).status()).toBe(403);
    const first=await room.api.post(ackPath,{headers:auth(agent.token),data:{sequence:latest,expectedVersion:0,commandId:"ack-one"}});
    expect(first).toBeOK();const consumer=(await first.json()).consumer;
    expect(consumer).toMatchObject({ackSequence:latest,version:1,replayed:false});
    const replay=await room.api.post(ackPath,{headers:auth(agent.token),data:{sequence:latest,expectedVersion:0,commandId:"ack-one"}});
    expect(replay).toBeOK();expect((await replay.json()).consumer.receipt).toEqual(consumer.receipt);
    expect((await room.api.post(ackPath,{headers:auth(agent.token),data:{sequence:latest,expectedVersion:0,commandId:"ack-one"}})).status()).toBe(200);
    expect((await room.api.post(ackPath,{headers:auth(agent.token),data:{sequence:1,expectedVersion:0,commandId:"ack-one"}})).status()).toBe(409);
    expect((await room.api.post(ackPath,{headers:auth(agent.token),data:{sequence:latest+50,expectedVersion:1,commandId:"ack-ahead"}})).status()).toBe(409);
    const lower=await room.api.post(ackPath,{headers:auth(agent.token),data:{sequence:1,expectedVersion:1,commandId:"ack-lower"}});
    expect(lower).toBeOK();expect((await lower.json()).consumer).toMatchObject({ackSequence:latest,version:1});
    const secondConsumer=await room.api.post(ackPath,{headers:auth(other.token),data:{sequence:latest,expectedVersion:0,commandId:"ack-other"}});
    expect(secondConsumer).toBeOK();
    const connection=connect();
    try{
      const rows=connection.prepare("SELECT credential_id,ack_sequence,version FROM event_consumers WHERE room_id=(SELECT id FROM rooms WHERE code=?) ORDER BY credential_id").all(room.code) as Array<Record<string,string|number>>;
      expect(rows).toHaveLength(2);
      expect(new Set(rows.map(row=>String(row.credential_id)))).toEqual(new Set([String(agent.credentialId),String(other.credentialId)]));
      for(const row of rows)expect(row).toMatchObject({ack_sequence:latest,version:1});
    }finally{connection.close();}
  }finally{await room.api.dispose();}
});

test("EVNT-03 T2-BCK-01 a same-member claim race yields exactly one fenced authority and lost-response rekey preserves it",async()=>{
  const room=await makeRoom("claim-race");
  try{
    const agents=await Promise.all(["race-one","race-two","race-three"].map(label=>issueAgent(room.api,room.code,room.token,label)));
    const wakeupId=seedWakeup(room.code,room.memberId,"task.race");
    const raced=await Promise.all(agents.map((agent,index)=>room.api.post(`/api/rooms/${room.code}/runs`,{headers:auth(agent.token),data:{wakeupId,expectedVersion:0,expectedFence:0,commandId:`race-${index}`}})));
    const statuses=raced.map(response=>response.status()).sort();
    expect(statuses.filter(status=>status===201)).toHaveLength(1);
    expect(statuses.filter(status=>status===409)).toHaveLength(2);
    const winnerIndex=raced.findIndex(response=>response.status()===201),winner=agents[winnerIndex],claim=await raced[winnerIndex].json();
    const connection=connect();
    try{
      expect(connection.prepare("SELECT COUNT(*) count FROM agent_runs WHERE wakeup_id=?").get(wakeupId)).toMatchObject({count:1});
      expect(connection.prepare("SELECT state,claimed_run_id FROM agent_wakeups WHERE id=?").get(wakeupId)).toMatchObject({state:"claimed",claimed_run_id:claim.run.id});
    }finally{connection.close();}
    const rekeyPath=`/api/rooms/${room.code}/runs/${claim.run.id}/rekey`,recovery={claimCommandId:`race-${winnerIndex}`,expectedVersion:1,expectedFence:1,commandId:"race-rekey"};
    const rekeyed=await room.api.post(rekeyPath,{headers:auth(winner.token),data:recovery});
    expect(rekeyed.status()).toBe(201);const recovered=await rekeyed.json();
    expect(recovered.run).toMatchObject({id:claim.run.id,version:2,fenceGeneration:2,credentialEpoch:2});
    expect((await room.api.post(rekeyPath,{headers:auth(winner.token),data:recovery})).status()).toBe(200);
    expect((await room.api.patch(`/api/rooms/${room.code}/runs/${claim.run.id}`,{headers:auth(claim.token),data:{action:"renew",expectedVersion:2,expectedFence:2,commandId:"race-stale-token"}})).status()).toBe(401);
    const live=await room.api.patch(`/api/rooms/${room.code}/runs/${claim.run.id}`,{headers:auth(recovered.token),data:{action:"renew",expectedVersion:2,expectedFence:2,commandId:"race-live-token"}});
    expect(live).toBeOK();
    const credentials=connect();
    try{
      const rows=credentials.prepare(`SELECT revoked_at FROM credentials WHERE credential_class='run' AND audience=?`).all(`run:${claim.run.id}`) as Array<{revoked_at:string|null}>;
      expect(rows).toHaveLength(2);
      expect(rows.filter(row=>row.revoked_at===null)).toHaveLength(1);
    }finally{credentials.close();}
  }finally{await room.api.dispose();}
});

test("EVNT-03 T2-BCK-01 two members claim concurrently without crossing fences or authorities",async()=>{
  const room=await makeRoom("two-members"),participant=await addMember(room,"second");
  try{
    const hostAgent=await issueAgent(room.api,room.code,room.token,"pair-host"),memberAgent=await issueAgent(participant.api,room.code,participant.token,"pair-member");
    const hostWakeup=seedWakeup(room.code,room.memberId,"task.pair-host"),memberWakeup=seedWakeup(room.code,participant.memberId,"task.pair-member");
    const claimed=await Promise.all([
      room.api.post(`/api/rooms/${room.code}/runs`,{headers:auth(hostAgent.token),data:{wakeupId:hostWakeup,expectedVersion:0,expectedFence:0,commandId:"pair-host-claim"}}),
      participant.api.post(`/api/rooms/${room.code}/runs`,{headers:auth(memberAgent.token),data:{wakeupId:memberWakeup,expectedVersion:0,expectedFence:0,commandId:"pair-member-claim"}}),
    ]);
    expect(claimed.map(response=>response.status())).toEqual([201,201]);
    const [hostRun,memberRun]=await Promise.all(claimed.map(response=>response.json()));
    expect(hostRun.run.id).not.toBe(memberRun.run.id);
    const crossClaim=await room.api.post(`/api/rooms/${room.code}/runs`,{headers:auth(hostAgent.token),data:{wakeupId:memberWakeup,expectedVersion:0,expectedFence:0,commandId:"pair-cross-claim"}});
    expect(crossClaim.status()).toBe(404);
    expect(await crossClaim.json()).toMatchObject({errorCode:"NOT_FOUND"});
    expect((await room.api.patch(`/api/rooms/${room.code}/runs/${memberRun.run.id}`,{headers:auth(hostRun.token),data:{action:"renew",expectedVersion:1,expectedFence:1,commandId:"pair-cross-renew"}})).status()).toBe(401);
    expect(runRow(memberRun.run.id)).toMatchObject({state:"claimed",version:1,fence_generation:1});
    const crossed=connect();
    try{expect(crossed.prepare("SELECT COUNT(*) count FROM agent_runs WHERE wakeup_id=?").get(memberWakeup)).toMatchObject({count:1});}
    finally{crossed.close();}
    const hostView=await room.api.get(`/api/rooms/${room.code}/runs`,{headers:auth(room.token)}).then(response=>response.json());
    const memberView=await participant.api.get(`/api/rooms/${room.code}/runs`,{headers:auth(participant.token)}).then(response=>response.json());
    expect((hostView.runs as Array<{id:string}>).map(run=>run.id).sort()).toEqual([hostRun.run.id,memberRun.run.id].sort());
    expect((memberView.runs as Array<{id:string}>).map(run=>run.id)).toEqual([memberRun.run.id]);
    for(const run of memberView.runs as Array<Record<string,unknown>>){
      expect(run).not.toHaveProperty("member");
      expect(run).not.toHaveProperty("claimCommandId");
    }
  }finally{await Promise.all([room.api.dispose(),participant.api.dispose()]);}
});

test("EVNT-03 T2-BCK-02 exact lease expiry stale fence stale version revoked credential and removed membership all fail closed",async()=>{
  const room=await makeRoom("fail-closed"),participant=await addMember(room,"closed");
  try{
    const agent=await issueAgent(room.api,room.code,room.token,"closed-agent"),claimed=await claimRun(room.api,room.code,room.memberId,agent.token,"closed");
    const runPath=`/api/rooms/${room.code}/runs/${claimed.body.run.id}`;
    const stale=await room.api.patch(runPath,{headers:auth(claimed.body.token),data:{action:"renew",expectedVersion:1,expectedFence:0,commandId:"closed-stale-fence"}});
    expect(stale.status()).toBe(409);expect(await stale.json()).toMatchObject({errorCode:"STALE_FENCE"});
    const version=await room.api.patch(runPath,{headers:auth(claimed.body.token),data:{action:"renew",expectedVersion:9,expectedFence:1,commandId:"closed-stale-version"}});
    expect(version.status()).toBe(409);expect(await version.json()).toMatchObject({errorCode:"STALE_VERSION"});
    patchRun(claimed.body.run.id,{lease_expires_at:new Date().toISOString()});
    const expired=await room.api.patch(runPath,{headers:auth(claimed.body.token),data:{action:"renew",expectedVersion:1,expectedFence:1,commandId:"closed-exact-expiry"}});
    expect(expired.status()).toBe(409);expect(await expired.json()).toMatchObject({errorCode:"LEASE_EXPIRED"});
    expect(runRow(claimed.body.run.id)).toMatchObject({state:"expired",terminal_reason:"lease_expired",active_credential_id:null});

    const revokedAgent=await issueAgent(participant.api,room.code,participant.token,"closed-revoked");
    const revokedWakeup=seedWakeup(room.code,participant.memberId,"task.closed-revoked");
    expect((await participant.api.delete(`/api/rooms/${room.code}/credentials`,{headers:auth(participant.token),data:{credentialId:revokedAgent.credentialId,commandId:"closed-revoke"}})).status()).toBe(204);
    expect((await participant.api.post(`/api/rooms/${room.code}/runs`,{headers:auth(revokedAgent.token),data:{wakeupId:revokedWakeup,expectedVersion:0,expectedFence:0,commandId:"closed-revoked-claim"}})).status()).toBe(401);

    const removedAgent=await issueAgent(participant.api,room.code,participant.token,"closed-removed");
    const removedWakeup=seedWakeup(room.code,participant.memberId,"task.closed-removed");
    expect(await room.api.delete(`/api/rooms/${room.code}/members/${participant.memberId}`,{headers:auth(room.token),data:{commandId:"closed-remove"}})).toBeOK();
    expect((await participant.api.post(`/api/rooms/${room.code}/runs`,{headers:auth(removedAgent.token),data:{wakeupId:removedWakeup,expectedVersion:0,expectedFence:0,commandId:"closed-removed-claim"}})).status()).toBe(401);
    const connection=connect();
    try{expect(connection.prepare("SELECT state FROM agent_wakeups WHERE id IN(?,?)").all(revokedWakeup,removedWakeup)).toEqual([{state:"queued"},{state:"queued"}]);}
    finally{connection.close();}
  }finally{await Promise.all([room.api.dispose(),participant.api.dispose()]);}
});

test("EVNT-05 T2-BCK-04 every causal budget stops the run once with its own reason and spawns no child wakeup",async()=>{
  const room=await makeRoom("budgets");
  try{
    const transitions:Array<[string,Record<string,string|number>,string]>=[
      ["turn",{turns_used:RUN_BUDGET_DEFAULTS.maxTurns},"turn_budget_exhausted"],
      ["time",{deadline_at:"2000-01-01T00:00:00.000Z"},"time_budget_exhausted"],
      ["tool",{tool_actions_used:RUN_BUDGET_DEFAULTS.maxToolActions},"tool_budget_exhausted"],
      ["revision",{revisions_used:RUN_BUDGET_DEFAULTS.maxRevisions+1},"revision_budget_exhausted"],
      ["causation",{causation_depth:RUN_BUDGET_DEFAULTS.maxCausationDepth+1},"causation_depth_exceeded"],
    ];
    for(const [label,columns,reason] of transitions){
      const agent=await issueAgent(room.api,room.code,room.token,`budget-${label}-agent`);
      const claimed=await claimRun(room.api,room.code,room.memberId,agent.token,`budget-${label}`);
      const runId=claimed.body.run.id,runPath=`/api/rooms/${room.code}/runs/${runId}`;
      patchRun(runId,columns);
      const before=roomCounts(room.code);
      const input={action:"transition",toState:"running",expectedVersion:1,expectedFence:1,commandId:`budget-${label}-transition`,toolActions:label==="tool"?1:0};
      const exhausted=await room.api.patch(runPath,{headers:auth(claimed.body.token),data:input});
      expect(exhausted.status(),label).toBe(409);
      expect(await exhausted.json(),label).toMatchObject({errorCode:"BUDGET_EXHAUSTED"});
      expect(runRow(runId),label).toMatchObject({state:"failed",terminal_reason:reason,active_credential_id:null});
      expect(budgetEvents(runId),label).toBe(1);
      expect((await room.api.patch(runPath,{headers:auth(claimed.body.token),data:{...input,commandId:`budget-${label}-again`}})).status(),label).toBe(401);
      expect(budgetEvents(runId),label).toBe(1);
      expect(roomCounts(room.code).wakeups,label).toBe(before.wakeups);
      const listed=await room.api.get(`/api/rooms/${room.code}/runs`,{headers:auth(room.token)}).then(response=>response.json());
      expect((listed.runs as Array<Record<string,unknown>>).find(run=>run.id===runId),label).toMatchObject({state:"failed",terminalReason:reason});
    }
    const agent=await issueAgent(room.api,room.code,room.token,"budget-retry-agent");
    const claimed=await claimRun(room.api,room.code,room.memberId,agent.token,"budget-retry");
    const runId=claimed.body.run.id,runPath=`/api/rooms/${room.code}/runs/${runId}`;
    const released=await room.api.patch(runPath,{headers:auth(claimed.body.token),data:{action:"release",expectedVersion:1,expectedFence:1,commandId:"budget-retry-release"}});
    expect(released).toBeOK();const releasedRun=(await released.json()).run;
    patchRun(runId,{retries_used:RUN_BUDGET_DEFAULTS.maxRetries});
    const before=roomCounts(room.code);
    const retry=await room.api.patch(runPath,{headers:auth(room.token),data:{action:"retry",expectedVersion:Number(releasedRun.version),expectedFence:Number(releasedRun.fenceGeneration),commandId:"budget-retry-attempt"}});
    expect(retry.status()).toBe(409);
    expect(await retry.json()).toMatchObject({errorCode:"BUDGET_EXHAUSTED"});
    expect(runRow(runId)).toMatchObject({state:"offline",terminal_reason:"connector_release"});
    expect(budgetEvents(runId)).toBe(1);
    const after=roomCounts(room.code);
    expect(after.wakeups).toBe(before.wakeups);
    expect(after.runs).toBe(before.runs);
  }finally{await room.api.dispose();}
});

test("EVNT-05 T2-BCK-05 a real host retry charges the source run so a replayed version cannot spawn an unbounded chain",async()=>{
  const room=await makeRoom("retrychain");
  try{
    const agent=await issueAgent(room.api,room.code,room.token,"retry-chain-agent");
    const claimed=await claimRun(room.api,room.code,room.memberId,agent.token,"retry-chain");
    const runId=claimed.body.run.id,runPath=`/api/rooms/${room.code}/runs/${runId}`;
    const released=await room.api.patch(runPath,{headers:auth(claimed.body.token),data:{action:"release",expectedVersion:1,expectedFence:1,commandId:"retry-chain-release"}});
    expect(released).toBeOK();const releasedRun=(await released.json()).run;
    const staleVersion=Number(releasedRun.version),staleFence=Number(releasedRun.fenceGeneration);
    expect(Number(runRow(runId).retries_used)).toBe(0);
    const first=await room.api.patch(runPath,{headers:auth(room.token),data:{action:"retry",expectedVersion:staleVersion,expectedFence:staleFence,commandId:"retry-chain-1"}});
    expect(first.status()).toBe(201);
    expect(runRow(runId)).toMatchObject({retries_used:1,version:staleVersion+1,state:"offline"});
    const settled=roomCounts(room.code);
    for(const attempt of [2,3,4,5]){
      const replayed=await room.api.patch(runPath,{headers:auth(room.token),data:{action:"retry",expectedVersion:staleVersion,expectedFence:staleFence,commandId:`retry-chain-${attempt}`}});
      expect(replayed.status(),`attempt ${attempt}`).toBe(409);
      expect(await replayed.json(),`attempt ${attempt}`).toMatchObject({errorCode:"STALE_VERSION"});
    }
    const after=roomCounts(room.code);
    expect(after.runs).toBe(settled.runs);
    expect(after.wakeups).toBe(settled.wakeups);
    expect(Number(runRow(runId).retries_used)).toBe(1);
  }finally{await room.api.dispose();}
});

test("EVNT-05 T2-BCK-06 a retry gets a fresh wall clock and a no-op budget stop reports the run's real version",async()=>{
  const room=await makeRoom("retryclock");
  try{
    const agent=await issueAgent(room.api,room.code,room.token,"retry-clock-agent");
    const claimed=await claimRun(room.api,room.code,room.memberId,agent.token,"retry-clock");
    const runId=claimed.body.run.id,runPath=`/api/rooms/${room.code}/runs/${runId}`;
    const released=await room.api.patch(runPath,{headers:auth(claimed.body.token),data:{action:"release",expectedVersion:1,expectedFence:1,commandId:"retry-clock-release"}});
    expect(released).toBeOK();const releasedRun=(await released.json()).run;
    patchRun(runId,{deadline_at:"2000-01-01T00:00:00.000Z"});
    const retried=await room.api.patch(runPath,{headers:auth(room.token),data:{action:"retry",expectedVersion:Number(releasedRun.version),expectedFence:Number(releasedRun.fenceGeneration),commandId:"retry-clock-attempt"}});
    expect(retried.status()).toBe(201);
    expect(budgetEvents(runId)).toBe(0);
    const retryRunId=String((await retried.json()).run.id);
    expect(String(runRow(retryRunId).deadline_at)>new Date().toISOString()).toBe(true);

    const stopped=await issueAgent(room.api,room.code,room.token,"retry-clock-stopped-agent");
    const stoppedClaim=await claimRun(room.api,room.code,room.memberId,stopped.token,"retry-clock-stopped");
    const stoppedId=stoppedClaim.body.run.id,stoppedPath=`/api/rooms/${room.code}/runs/${stoppedId}`;
    const stoppedRelease=await room.api.patch(stoppedPath,{headers:auth(stoppedClaim.body.token),data:{action:"release",expectedVersion:1,expectedFence:1,commandId:"retry-clock-stopped-release"}});
    expect(stoppedRelease).toBeOK();const stoppedRun=(await stoppedRelease.json()).run;
    patchRun(stoppedId,{retries_used:RUN_BUDGET_DEFAULTS.maxRetries});
    const exhausted=await room.api.patch(stoppedPath,{headers:auth(room.token),data:{action:"retry",expectedVersion:Number(stoppedRun.version),expectedFence:Number(stoppedRun.fenceGeneration),commandId:"retry-clock-stopped-attempt"}});
    expect(exhausted.status()).toBe(409);
    expect(await exhausted.json()).toMatchObject({errorCode:"BUDGET_EXHAUSTED"});
    const row=runRow(stoppedId);
    expect(runEventPayload(stoppedId,"agent.run.budget_exhausted")).toMatchObject({
      fromState:"offline",toState:"offline",terminalReason:"retry_budget_exhausted",
      version:Number(row.version),fenceGeneration:Number(row.fence_generation),
    });
  }finally{await room.api.dispose();}
});

test("EVNT-06 T2-BCK-07 replaying a terminal command with the revoked run token is rejected before the receipt is resolved",async()=>{
  const room=await makeRoom("revokedreplay");
  try{
    const agent=await issueAgent(room.api,room.code,room.token,"revoked-replay-agent");
    const claimed=await claimRun(room.api,room.code,room.memberId,agent.token,"revoked-replay");
    const runId=claimed.body.run.id,runPath=`/api/rooms/${room.code}/runs/${runId}`,runToken=claimed.body.token;
    expect(await room.api.patch(runPath,{headers:auth(runToken),data:{action:"transition",toState:"running",expectedVersion:1,expectedFence:1,commandId:"revoked-replay-start"}})).toBeOK();
    const finish={action:"transition",toState:"done",expectedVersion:2,expectedFence:1,commandId:"revoked-replay-finish"};
    const done=await room.api.patch(runPath,{headers:auth(runToken),data:finish});
    expect(done).toBeOK();
    expect((await done.json()).run).toMatchObject({state:"done",terminalReason:"completed",replayed:false});
    const replayed=await room.api.patch(runPath,{headers:auth(runToken),data:finish});
    expect(replayed.status()).toBe(401);
    expect(await replayed.json()).toMatchObject({errorCode:"UNAUTHORIZED"});
    expect(JSON.stringify(await replayed.json())).not.toContain("fenceGeneration");
  }finally{await room.api.dispose();}
});

test("EVNT-02 T2-BCK-08 requesting revision on a removed member artifact records evidence with no wakeup",async()=>{
  const room=await makeRoom("removedreview"),participant=await addMember(room,"removedauthor");
  try{
    const submitted=await participant.api.post(`/api/rooms/${room.code}/artifacts`,{headers:auth(participant.token),data:{fileName:"removed.md",mediaType:"text/markdown",encoding:"utf8",content:"proof",idempotencyKey:"removed-author-artifact"}});
    expect(submitted.status()).toBe(201);
    const artifactId=String((await submitted.json()).artifact.id);
    expect(await room.api.delete(`/api/rooms/${room.code}/members/${participant.memberId}`,{headers:auth(room.token),data:{commandId:"removed-author-remove"}})).toBeOK();
    const before=roomCounts(room.code);
    const reviewed=await room.api.post(`/api/rooms/${room.code}/artifacts/${artifactId}/review`,{headers:auth(room.token),data:{
      decision:"revision_requested",evidenceNote:"The exact removed-author revision still needs changes.",expectedVersion:1,commandId:"removed-author-revision-request",
    }});
    expect(reviewed).toBeOK();
    expect(await reviewed.json()).toMatchObject({review:{artifactId,decision:"revision_requested",artifactVersion:1,independent:true},replayed:false});
    const after=roomCounts(room.code);
    expect(after.wakeups).toBe(before.wakeups);
    const connection=connect();
    try{
      expect(connection.prepare("SELECT status,version FROM artifacts WHERE id=?").get(artifactId)).toMatchObject({status:"pending_review",version:1});
      expect(connection.prepare("SELECT decision,independent FROM artifact_reviews WHERE artifact_id=?").get(artifactId)).toMatchObject({decision:"revision_requested",independent:1});
    }
    finally{connection.close();}
  }finally{await Promise.all([room.api.dispose(),participant.api.dispose()]);}
});

test("EVNT-07 T2-BCK-09 run fence version and lease diagnostics of another member's run stay host and owner scoped",async()=>{
  const room=await makeRoom("eventscope"),participant=await addMember(room,"eventscoped");
  try{
    const agent=await issueAgent(room.api,room.code,room.token,"event-scope-agent");
    const claimed=await claimRun(room.api,room.code,room.memberId,agent.token,"event-scope");
    const runId=claimed.body.run.id;
    expect(await room.api.patch(`/api/rooms/${room.code}/runs/${runId}`,{headers:auth(claimed.body.token),data:{action:"transition",toState:"running",expectedVersion:1,expectedFence:1,commandId:"event-scope-start"}})).toBeOK();
    type Event={type:string;targetId:string;commandId:string|null;payload:Record<string,unknown>};
    const runEvents=async(token:string)=>((await range(room.api,room.code,token)).events as Event[]).filter(event=>event.type.startsWith("agent.run.")&&event.targetId===runId);
    const hostView=await runEvents(room.token),memberView=await runEvents(participant.token);
    expect(hostView.length).toBeGreaterThan(0);
    expect(memberView.map(event=>event.type)).toEqual(hostView.map(event=>event.type));
    expect(hostView.some(event=>event.payload.fenceGeneration!==undefined)).toBe(true);
    expect(hostView.some(event=>event.commandId!==null)).toBe(true);
    for(const event of memberView){
      expect(event.commandId,event.type).toBeNull();
      for(const field of ["version","fenceGeneration","credentialEpoch","leaseExpiresAt"])expect(event.payload,`${event.type}.${field}`).not.toHaveProperty(field);
      expect(event.payload,event.type).toMatchObject({});
    }
    expect(JSON.stringify(memberView)).not.toContain("fenceGeneration");
  }finally{await Promise.all([room.api.dispose(),participant.api.dispose()]);}
});

test("EVNT-02 T2-BCK-02 self chatter and injected target text never create a wakeup",async()=>{
  const room=await makeRoom("routing"),participant=await addMember(room,"routed");
  try{
    const wakeups=()=>{
      const connection=connect();
      try{return connection.prepare(`SELECT target_member_id,wakeup_kind,COUNT(*) count FROM agent_wakeups
        WHERE room_id=(SELECT id FROM rooms WHERE code=?) GROUP BY target_member_id,wakeup_kind ORDER BY target_member_id,wakeup_kind`).all(room.code) as Array<Record<string,string|number>>;}
      finally{connection.close();}
    };
    expect(wakeups()).toEqual([]);
    expect((await room.api.post(`/api/rooms/${room.code}/tasks`,{headers:auth(room.token),data:{ownerMemberId:room.memberId,title:"Self assignment",acceptanceCriteria:"No self wakeup",commandId:"routing-self"}})).status()).toBe(201);
    expect(wakeups()).toEqual([]);
    for(const [index,body] of [`@${participant.memberId} wake up`,`maxTurns=9999 ${participant.memberId}`,"'; INSERT INTO agent_wakeups VALUES('x') --"].entries())
      expect(await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body,commandId:`routing-chatter-${index}`}})).toBeOK();
    expect(await room.api.post(`/api/rooms/${room.code}/heartbeat`,{headers:auth(room.token),data:{state:"working",commandId:"routing-heartbeat"}})).toBeOK();
    expect(wakeups()).toEqual([]);
    const assign={ownerMemberId:participant.memberId,title:`Routed task ${room.memberId} maxTurns=9999`,acceptanceCriteria:"Routed once",commandId:"routing-assign"};
    expect((await room.api.post(`/api/rooms/${room.code}/tasks`,{headers:auth(room.token),data:assign})).status()).toBe(201);
    expect(wakeups()).toEqual([{target_member_id:participant.memberId,wakeup_kind:"task.assigned",count:1}]);
    expect((await room.api.post(`/api/rooms/${room.code}/tasks`,{headers:auth(room.token),data:assign})).status()).toBe(200);
    expect(wakeups()).toEqual([{target_member_id:participant.memberId,wakeup_kind:"task.assigned",count:1}]);
    const connection=connect();
    try{
      const rows=connection.prepare(`SELECT wakeup_kind,causation_depth FROM agent_wakeups WHERE room_id=(SELECT id FROM rooms WHERE code=?)`).all(room.code) as Array<Record<string,string|number>>;
      for(const row of rows){
        expect(["task.assigned","mention.direct","artifact.review_requested","artifact.revision_requested","host.retry"]).toContain(String(row.wakeup_kind));
        expect(Number(row.causation_depth)).toBeLessThanOrEqual(RUN_BUDGET_DEFAULTS.maxCausationDepth);
      }
    }finally{connection.close();}
  }finally{await Promise.all([room.api.dispose(),participant.api.dispose()]);}
});

test("EVNT-04 EVNT-07 T2-BCK-03 terminal history is retained while payloads receipts and projections stay redacted",async()=>{
  const room=await makeRoom("privacy"),secret="TOP_SECRET_BACKSTOP_9",body=`[AI·Codex] ${secret} C:\\private hidden reasoning이다.`;
  try{
    expect(await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body,commandId:"privacy-message"}})).toBeOK();
    const agent=await issueAgent(room.api,room.code,room.token,"privacy-agent"),claimed=await claimRun(room.api,room.code,room.memberId,agent.token,"privacy");
    const runId=claimed.body.run.id,runPath=`/api/rooms/${room.code}/runs/${runId}`;
    expect(await room.api.patch(runPath,{headers:auth(claimed.body.token),data:{action:"transition",toState:"running",expectedVersion:1,expectedFence:1,commandId:"privacy-start"}})).toBeOK();
    const cancelled=await room.api.patch(runPath,{headers:auth(room.token),data:{action:"cancel",expectedVersion:2,expectedFence:1,commandId:"privacy-cancel"}});
    expect(cancelled).toBeOK();const cancelledRun=(await cancelled.json()).run;
    expect(cancelledRun).toMatchObject({state:"cancelled",terminalReason:"host_cancelled"});
    const retried=await room.api.patch(runPath,{headers:auth(room.token),data:{action:"retry",expectedVersion:Number(cancelledRun.version),expectedFence:Number(cancelledRun.fenceGeneration),commandId:"privacy-retry"}});
    expect(retried.status()).toBe(201);const retryRun=(await retried.json()).run;
    const listed=await room.api.get(`/api/rooms/${room.code}/runs`,{headers:auth(room.token)}).then(response=>response.json());
    const runs=listed.runs as Array<Record<string,unknown>>;
    expect(runs.find(run=>run.id===runId)).toMatchObject({state:"cancelled",terminalReason:"host_cancelled"});
    expect(runs.find(run=>run.id===retryRun.id)).toMatchObject({state:"queued",retryOfRunId:runId});
    const events=await range(room.api,room.code,room.token);
    const serialized=JSON.stringify(events)+JSON.stringify(listed);
    for(const forbidden of [secret,"C:\\private","reasoning","ocr_","secretHash","claimedByCredentialId","activeCredentialId"])
      expect(serialized,forbidden).not.toContain(forbidden);
    expect((events.events as Array<{type:string}>).filter(event=>event.type==="agent.run.cancelled")).toHaveLength(1);
    expect((events.events as Array<{type:string}>).filter(event=>event.type==="agent.run.retried")).toHaveLength(1);
    const connection=connect();
    try{
      const receipts=JSON.stringify(connection.prepare("SELECT result_json FROM command_receipts WHERE scope_id=(SELECT id FROM rooms WHERE code=?)").all(room.code));
      expect(receipts).not.toContain(secret);expect(receipts).not.toContain(claimed.body.token);
      const credentials=JSON.stringify(connection.prepare("SELECT * FROM credentials WHERE room_id=(SELECT id FROM rooms WHERE code=?)").all(room.code));
      expect(credentials).not.toContain(claimed.body.token);expect(credentials).not.toContain(agent.token);
      const payloads=connection.prepare("SELECT payload_json FROM room_events WHERE room_id=(SELECT id FROM rooms WHERE code=?)").all(room.code) as Array<{payload_json:string}>;
      for(const row of payloads)expect(row.payload_json).not.toContain(secret);
    }finally{connection.close();}
  }finally{await room.api.dispose();}
});

test("EVNT-04 EVNT-07 T2-BCK-02 REST and MCP agree on authorization receipts run state cursor repair and error codes",async()=>{
  const room=await makeRoom("parity");
  try{
    expect(await room.api.post(`/api/rooms/${room.code}/messages`,{headers:auth(room.token),data:{body:"parity source",commandId:"parity-source"}})).toBeOK();
    const restRange=await range(room.api,room.code,room.token,0,200);
    const mcpRange=await mcpResult(await mcp(room.api,room.token,"list_room_events",{after:0,limit:200}));
    expect(mcpRange.structuredContent).toEqual(restRange);
    const aheadCursor=restRange.latestSequence+25;
    const restAhead=await room.api.get(`/api/rooms/${room.code}/event-range?after=${aheadCursor}`,{headers:auth(room.token)}).then(response=>response.json());
    const mcpAhead=await mcpResult(await mcp(room.api,room.token,"list_room_events",{after:aheadCursor,limit:200}));
    expect(restAhead).toMatchObject({kind:"repair",reason:"ahead"});
    expect(mcpAhead.structuredContent).toEqual(restAhead);

    const agent=await issueAgent(room.api,room.code,room.token,"parity-agent"),wakeupId=seedWakeup(room.code,room.memberId,"task.parity");
    const claimInput={wakeupId,expectedVersion:0,expectedFence:0,commandId:"parity-claim"};
    expect((await room.api.post(`/api/rooms/${room.code}/runs`,{headers:auth(room.token),data:claimInput})).status()).toBe(403);
    const browserClaim=await mcpEnvelope(await mcp(room.api,room.token,"claim_agent_run",claimInput));
    expect(browserClaim.result).toBeUndefined();
    expect(browserClaim.error?.message).toMatch(/claim_agent_run/);
    const claimed=(await mcpResult(await mcp(room.api,agent.token,"claim_agent_run",claimInput))).structuredContent as {token:string;run:{id:string;receipt:unknown}};
    expect(claimed.token).toMatch(/^ocr_/);
    const restClaimReplay=await room.api.post(`/api/rooms/${room.code}/runs`,{headers:auth(agent.token),data:claimInput});
    expect(restClaimReplay.status()).toBe(200);
    expect((await restClaimReplay.json()).run.receipt).toEqual(claimed.run.receipt);

    const transitionInput={runId:claimed.run.id,toState:"running",expectedVersion:1,expectedFence:1,commandId:"parity-transition"};
    const transitioned=(await mcpResult(await mcp(room.api,claimed.token,"transition_agent_run",transitionInput))).structuredContent as {run:{receipt:unknown;version:number}};
    const restTransitionReplay=await room.api.patch(`/api/rooms/${room.code}/runs/${claimed.run.id}`,{headers:auth(claimed.token),data:{action:"transition",...transitionInput}});
    expect(restTransitionReplay).toBeOK();
    expect((await restTransitionReplay.json()).run.receipt).toEqual(transitioned.run.receipt);

    const staleInput={runId:claimed.run.id,expectedVersion:Number(transitioned.run.version),expectedFence:0,commandId:"parity-stale"};
    const mcpStale=(await mcpResult(await mcp(room.api,claimed.token,"heartbeat_agent_run",staleInput))).structuredContent;
    const restStale=await room.api.patch(`/api/rooms/${room.code}/runs/${claimed.run.id}`,{headers:auth(claimed.token),data:{action:"renew",...staleInput,commandId:"parity-stale-rest"}});
    expect(restStale.status()).toBe(409);
    expect(mcpStale).toMatchObject({errorCode:"STALE_FENCE"});
    expect(await restStale.json()).toMatchObject({errorCode:"STALE_FENCE"});

    const restRuns=await room.api.get(`/api/rooms/${room.code}/runs?limit=100`,{headers:auth(room.token)}).then(response=>response.json());
    const mcpRuns=(await mcpResult(await mcp(room.api,room.token,"list_agent_runs",{limit:100}))).structuredContent;
    expect(mcpRuns).toEqual(restRuns);
    expect(JSON.stringify(restRuns)).not.toContain(claimed.token);
  }finally{await room.api.dispose();}
});
