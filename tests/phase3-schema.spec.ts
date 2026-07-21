import path from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { expect,test } from "@playwright/test";
import { migrateDatabase } from "../src/lib/db";
import { ROOM_EVENT_TYPES,appendRoomEvent } from "../src/lib/room-event-store";
import { COLLAB_ACTIONS,authorizeAction,type CollabAction,type CollabPrincipal } from "../src/lib/collab-policy";

// This suite pins the Phase 3 schema, event vocabulary, and capability declarations that every
// later Phase 3 plan builds on. It never talks to the application server: each test owns a private
// SQLite file, so it runs under a bare `playwright test` with PLAYWRIGHT_BASE_URL set and stays
// cheap enough to be the inner loop while the shared surface is being landed.

const MIGRATION_COUNT=12;
const now="2026-02-01T00:00:00.000Z";

function legacyDatabase(target:string){
  const prepared=spawnSync(process.execPath,[path.resolve("scripts","phase1-db-fixtures.cjs"),"prepare",target],{encoding:"utf8"});
  expect(prepared.status,prepared.stderr).toBe(0);
  const database=new DatabaseSync(target);database.exec("PRAGMA foreign_keys=ON");return database;
}
function freshDatabase(target:string){
  const database=new DatabaseSync(target);database.exec("PRAGMA foreign_keys=ON");migrateDatabase(database,MIGRATION_COUNT);return database;
}
function columnNames(database:DatabaseSync,table:string){
  return new Set((database.prepare(`PRAGMA table_info(${table})`).all() as Array<{name:string}>).map((row)=>row.name));
}
function seedMember(database:DatabaseSync,memberId:string,credentialId:string){
  database.prepare(`INSERT INTO members(id,room_id,display_name,role,token_hash,last_seen_at,created_at)
    VALUES(?,'legacy-room',?,'member',?,?,?)`).run(memberId,memberId,`hash-${memberId}`,now,now);
  database.prepare(`INSERT INTO credentials(id,secret_hash,credential_class,audience,room_id,member_id,purpose,scopes_json,created_at,expires_at)
    VALUES(?,?,'room-agent','room:legacy-room','legacy-room',?,'resident-agent','[]',?,'2099-01-01T00:00:00.000Z')`)
    .run(credentialId,`secret-${credentialId}`,memberId,now);
}
function insertSession(database:DatabaseSync,id:string,memberId:string,credentialId:string){
  database.prepare(`INSERT INTO connector_sessions(
    id,room_id,member_id,credential_id,connector_version,runtime_name,runtime_version,runtime_verified,
    codex_available,node_supported,login_present,started_at,last_activity_at)
    VALUES(?,'legacy-room',?,?,'3.0.0','codex-cli','0.144.6',1,1,1,1,?,?)`).run(id,memberId,credentialId,now,now);
}
function insertConsent(database:DatabaseSync,id:string,memberId:string,revokedAt:string|null){
  database.prepare(`INSERT INTO workspace_consents(id,room_id,member_id,workspace_label,version,granted_at,revoked_at)
    VALUES(?,'legacy-room',?,'workspace',1,?,?)`).run(id,memberId,now,revokedAt);
}
function insertContract(database:DatabaseSync,id:string,state:string){
  database.prepare(`INSERT INTO role_contracts(id,room_id,state,version,turns_used,created_at,updated_at)
    VALUES(?,'legacy-room',?,1,0,?,?)`).run(id,state,now,now);
}

test("SCHM-01 migration 12 applies to a fresh database and declares every Phase 3 table",async({},testInfo)=>{
  const database=freshDatabase(testInfo.outputPath("fresh.sqlite"));
  try{
    expect(database.prepare("SELECT COUNT(*) count FROM schema_migrations").get()).toMatchObject({count:MIGRATION_COUNT});
    expect(database.prepare("SELECT name FROM schema_migrations WHERE version=12").get())
      .toMatchObject({name:"resident-connector-identity-consent-and-contracts"});
    const tables=new Set((database.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{name:string}>).map((row)=>row.name));
    for(const table of ["connector_sessions","workspace_consents","role_contracts","role_contract_proposals"])expect(tables).toContain(table);
    expect(columnNames(database,"messages").has("speech_kind")).toBe(true);
    expect(columnNames(database,"messages").has("run_id")).toBe(true);
    expect(columnNames(database,"agent_runs").has("resume_thread_id")).toBe(true);
  }finally{database.close();}
});

test("SCHM-01 migration 12 is idempotent and carries a legacy database forward without loss",async({},testInfo)=>{
  const target=testInfo.outputPath("legacy.sqlite"),database=legacyDatabase(target);
  try{
    migrateDatabase(database,MIGRATION_COUNT);migrateDatabase(database,MIGRATION_COUNT);
    expect(database.prepare("SELECT COUNT(*) count FROM schema_migrations").get()).toMatchObject({count:MIGRATION_COUNT});
    expect(database.prepare("SELECT id,display_name FROM members WHERE id='legacy-member'").get())
      .toMatchObject({id:"legacy-member",display_name:"Legacy User"});
    expect(database.prepare("SELECT COUNT(*) count FROM artifacts").get()).toMatchObject({count:1});
    expect(database.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    // The acknowledged cursor must exist as a nullable column so a connector restarting with empty
    // process memory recovers from the server rather than from a local file it may not have written.
    expect(columnNames(database,"connector_sessions").has("acked_event_sequence")).toBe(true);
    seedMember(database,"member-ack","credential-ack");
    insertSession(database,"session-ack","member-ack","credential-ack");
    expect(database.prepare("SELECT acked_event_sequence FROM connector_sessions WHERE id='session-ack'").get())
      .toMatchObject({acked_event_sequence:null});
  }finally{database.close();}
});

test("SCHM-02 the database rejects a second live connector session on one credential",async({},testInfo)=>{
  const database=legacyDatabase(testInfo.outputPath("sessions.sqlite"));
  try{
    migrateDatabase(database);
    seedMember(database,"member-one","credential-one");seedMember(database,"member-two","credential-two");
    insertSession(database,"session-one","member-one","credential-one");
    insertSession(database,"session-two","member-two","credential-two");
    expect(database.prepare("SELECT COUNT(*) count FROM connector_sessions").get()).toMatchObject({count:2});
    expect(()=>insertSession(database,"session-replay","member-one","credential-one")).toThrow();
    expect(()=>database.prepare(`INSERT INTO connector_sessions(
      id,room_id,member_id,credential_id,connector_version,runtime_name,runtime_version,runtime_verified,
      codex_available,node_supported,login_present,started_at,last_activity_at)
      VALUES('session-bad','legacy-room','member-two','credential-two','3.0.0','codex-cli','0.144.6',7,1,1,1,?,?)`)
      .run(now,now)).toThrow();
  }finally{database.close();}
});

test("SCHM-03 the database allows one active workspace consent per member",async({},testInfo)=>{
  const database=legacyDatabase(testInfo.outputPath("consents.sqlite"));
  try{
    migrateDatabase(database);seedMember(database,"member-consent","credential-consent");
    insertConsent(database,"consent-one","member-consent",null);
    expect(()=>insertConsent(database,"consent-two","member-consent",null)).toThrow();
    database.prepare("UPDATE workspace_consents SET revoked_at=? WHERE id='consent-one'").run(now);
    insertConsent(database,"consent-three","member-consent",null);
    expect(database.prepare("SELECT COUNT(*) count FROM workspace_consents WHERE revoked_at IS NULL").get()).toMatchObject({count:1});
  }finally{database.close();}
});

test("SCHM-04 the database allows one open role contract per room",async({},testInfo)=>{
  const database=legacyDatabase(testInfo.outputPath("contracts.sqlite"));
  try{
    migrateDatabase(database);
    insertContract(database,"contract-one","negotiating");
    expect(()=>insertContract(database,"contract-two","proposed")).toThrow();
    expect(()=>insertContract(database,"contract-bad","withdrawn")).toThrow();
    database.prepare("UPDATE role_contracts SET state='ratified' WHERE id='contract-one'").run();
    insertContract(database,"contract-three","negotiating");
    expect(database.prepare("SELECT COUNT(*) count FROM role_contracts").get()).toMatchObject({count:2});
    expect(database.prepare("SELECT max_turns FROM role_contracts WHERE id='contract-three'").get()).toMatchObject({max_turns:6});
    database.prepare(`INSERT INTO role_contract_proposals(
      id,contract_id,room_id,proposer_member_id,owner_member_id,proposed_role,proposed_task_title,
      proposed_acceptance_criteria,turn_index,created_at) VALUES(?,'contract-three','legacy-room','legacy-member','legacy-member','builder','Ship','Green',0,?)`)
      .run("proposal-one",now);
    expect(()=>database.prepare(`INSERT INTO role_contract_proposals(
      id,contract_id,room_id,proposer_member_id,owner_member_id,proposed_role,proposed_task_title,
      proposed_acceptance_criteria,turn_index,created_at) VALUES(?,'contract-three','legacy-room','legacy-member','legacy-member','builder','Ship','Green',0,?)`)
      .run("proposal-replay",now)).toThrow();
  }finally{database.close();}
});

const PHASE3_EVENT_TYPES=[
  "connector.session.started","connector.session.ended","connector.preflight.reported",
  "workspace.consent.granted","workspace.consent.revoked",
  "role.contract.proposed","role.contract.countered","role.contract.ratified","role.contract.abandoned",
  "agent.authority.revoked",
] as const;

function eventDatabase(target:string){
  const database=freshDatabase(target);
  database.prepare("INSERT INTO rooms(id,code,title,created_at) VALUES('room-1','EVT','Events',?)").run(now);
  return database;
}
function append(database:DatabaseSync,type:string,payload:Record<string,unknown>){
  database.exec("BEGIN IMMEDIATE");
  try{
    const event=appendRoomEvent(database,{roomId:"room-1",type:type as (typeof ROOM_EVENT_TYPES)[number],targetType:"room",targetId:"room-1",payload});
    database.exec("COMMIT");return event;
  }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
}

test("EVNT-P3 every Phase 3 event type exists with a closed scalar allowlist",async({},testInfo)=>{
  const database=eventDatabase(testInfo.outputPath("events.sqlite"));
  try{
    for(const type of PHASE3_EVENT_TYPES)expect(ROOM_EVENT_TYPES).toContain(type);
    for(const type of PHASE3_EVENT_TYPES)expect(()=>append(database,type,{workspacePath:"C:/secret"})).toThrow(/INVALID_EVENT_PAYLOAD/);
    expect(append(database,"connector.session.started",{connectorVersion:"3.0.0",runtimeName:"codex-cli",runtimeVersion:"0.144.6",runtimeVerified:true}).payload)
      .toMatchObject({runtimeVerified:true});
    expect(()=>append(database,"connector.session.started",{runtimeVerified:1})).toThrow(/INVALID_EVENT_PAYLOAD/);
    expect(append(database,"connector.preflight.reported",{codexAvailable:true,nodeSupported:true,loginPresent:false,connectorSupported:true}).payload)
      .toMatchObject({loginPresent:false});
    // The consent feed carries a length, never the label or the path it was derived from.
    expect(append(database,"workspace.consent.granted",{labelLength:12}).payload).toMatchObject({labelLength:12});
    expect(()=>append(database,"workspace.consent.granted",{workspaceLabel:"C:/Users/J/project"})).toThrow(/INVALID_EVENT_PAYLOAD/);
    expect(append(database,"workspace.consent.revoked",{terminatedRuns:2}).payload).toMatchObject({terminatedRuns:2});
    expect(append(database,"role.contract.proposed",{contractId:"contract-1",state:"negotiating",version:1,turnIndex:0,proposalCount:2}).payload)
      .toMatchObject({turnIndex:0,proposalCount:2});
    expect(append(database,"role.contract.ratified",{contractId:"contract-1",state:"ratified",version:3,taskCount:2}).payload)
      .toMatchObject({taskCount:2});
    expect(append(database,"role.contract.abandoned",{contractId:"contract-1",state:"abandoned",terminalReason:"turn_limit",version:4}).payload)
      .toMatchObject({terminalReason:"turn_limit"});
    expect(append(database,"agent.authority.revoked",{credentialClass:"room-agent",purpose:"resident-agent",terminatedRuns:1}).payload)
      .toMatchObject({terminatedRuns:1});
    expect(append(database,"message.created",{bodyLength:8,speechKind:"plan"}).payload).toMatchObject({speechKind:"plan"});
    expect(()=>append(database,"message.created",{bodyLength:8,threadId:"thread-1"})).toThrow(/INVALID_EVENT_PAYLOAD/);
  }finally{database.close();}
});

test("EVNT-P3 existing Phase 1 and Phase 2 allowlists keep their current behavior",async({},testInfo)=>{
  const database=eventDatabase(testInfo.outputPath("legacy-events.sqlite"));
  try{
    expect(append(database,"room.created",{postLinked:true}).payload).toMatchObject({postLinked:true});
    expect(()=>append(database,"room.created",{postLinked:"yes"})).toThrow(/INVALID_EVENT_PAYLOAD/);
    expect(append(database,"task.created",{status:"queued",version:1,ownerMemberId:"member-1",dependencyCount:0,requiredWeight:1}).payload)
      .toMatchObject({dependencyCount:0,requiredWeight:1});
    expect(append(database,"agent.run.claimed",{state:"claimed",version:1,fenceGeneration:1,credentialEpoch:1,leaseExpiresAt:now,wakeupKind:"task.assigned"}).payload)
      .toMatchObject({fenceGeneration:1,credentialEpoch:1});
    expect(()=>append(database,"task.created",{version:-1})).toThrow(/INVALID_EVENT_PAYLOAD/);
    expect(append(database,"credential.revoked",{credentialClass:"run",purpose:"resident-agent"}).payload)
      .toMatchObject({credentialClass:"run"});
  }finally{database.close();}
});

const principal=(overrides:Partial<CollabPrincipal>={}):CollabPrincipal=>({
  memberId:"member-1",roomId:"room-1",code:"EVT",displayName:"Member",role:"member",
  membershipStatus:"approved",credentialClass:"browser",...overrides,
});
const allows=(actor:CollabPrincipal,action:CollabAction)=>{try{authorizeAction(actor,action);return true;}catch{return false;}};

test("POLI-P3 Phase 3 capabilities are declared once with role and credential-class gates",async()=>{
  for(const action of ["connector.report","consent.manage","contract.propose","contract.ratify","authority.revoke"] as const){
    expect(COLLAB_ACTIONS).toContain(action);
  }
  const hostBrowser=principal({role:"host"}),memberBrowser=principal();
  const hostAgent=principal({role:"host",credentialClass:"room-agent"}),memberAgent=principal({credentialClass:"room-agent"});

  expect(allows(memberAgent,"connector.report")).toBe(true);
  expect(allows(memberAgent,"contract.propose")).toBe(true);
  expect(allows(memberBrowser,"connector.report")).toBe(false);
  expect(allows(memberBrowser,"contract.propose")).toBe(false);

  expect(allows(hostBrowser,"consent.manage")).toBe(true);
  expect(allows(memberBrowser,"consent.manage")).toBe(true);
  expect(allows(memberAgent,"consent.manage")).toBe(false);
  expect(allows(hostAgent,"consent.manage")).toBe(false);

  // Ratification and authority revocation are the human approval boundary: host role is not enough,
  // the actor must also be driving a browser credential rather than a resident agent credential.
  expect(allows(hostBrowser,"contract.ratify")).toBe(true);
  expect(allows(hostBrowser,"authority.revoke")).toBe(true);
  expect(allows(memberBrowser,"contract.ratify")).toBe(false);
  expect(allows(memberBrowser,"authority.revoke")).toBe(false);
  expect(allows(hostAgent,"contract.ratify")).toBe(false);
  expect(allows(hostAgent,"authority.revoke")).toBe(false);
});

test("POLI-P3 Phase 1 and Phase 2 verdicts are unchanged for every principal shape",async()=>{
  const hostBrowser=principal({role:"host"}),memberBrowser=principal();
  const hostAgent=principal({role:"host",credentialClass:"room-agent"}),memberAgent=principal({credentialClass:"room-agent"});

  expect(allows(memberBrowser,"room.read")).toBe(true);
  expect(allows(memberAgent,"message.create")).toBe(true);
  expect(allows(hostBrowser,"membership.review")).toBe(true);
  expect(allows(memberBrowser,"membership.review")).toBe(false);
  expect(allows(hostBrowser,"task.create")).toBe(true);
  expect(allows(memberBrowser,"task.create")).toBe(false);
  // Phase 4 opens evidence-backed review to every approved browser or resident agent; the domain
  // still rejects producer self-review and keeps publication on the host-browser-only boundary.
  expect(allows(hostBrowser,"artifact.review")).toBe(true);
  expect(allows(memberBrowser,"artifact.review")).toBe(true);
  expect(allows(hostAgent,"artifact.review")).toBe(true);
  expect(allows(memberAgent,"artifact.review")).toBe(true);
  expect(allows(memberBrowser,"credential.manage")).toBe(true);
  expect(allows(memberAgent,"credential.manage")).toBe(false);
  expect(allows(memberAgent,"run.claim")).toBe(true);
  expect(allows(memberAgent,"run.rekey")).toBe(true);
  expect(allows(memberBrowser,"run.claim")).toBe(false);
  expect(allows(hostBrowser,"audit.read")).toBe(true);
  expect(allows(memberBrowser,"audit.read")).toBe(false);
  expect(allows({...memberBrowser,membershipStatus:"pending" as unknown as "approved"},"room.read")).toBe(false);
});
