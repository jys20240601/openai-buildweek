import { createHash, randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

const origin=process.env.WEDIG_ORIGIN||"http://127.0.0.1:3108";
const start=Math.max(0,Number(process.env.WEDIG_LOOP_START)||0);
const count=Math.max(1,Number(process.env.WEDIG_LOOP_COUNT)||10);
const concurrency=Math.max(1,Math.min(2,Number(process.env.WEDIG_LOOP_CONCURRENCY)||2));
const db=new DatabaseSync(resolve(process.env.OPENCOLLAB_DB_PATH||".data/opencollab.sqlite"));
const output=resolve("02. output"),runTag=`${new Date().toISOString().replace(/[:.]/g,"-")}-${randomBytes(2).toString("hex")}`;
mkdirSync(output,{recursive:true});db.exec("PRAGMA busy_timeout=10000");
const sessionIds=[],children=new Set();
const hash=value=>createHash("sha256").update(value).digest("hex");
const sleep=ms=>new Promise(done=>setTimeout(done,ms));

const scenarios=[
  {id:"GAME-NETCODE",category:"게임 개발",title:"4인 협동 로그라이크 롤백 넷코드의 비결정적 디싱크 제거",terms:["결정론","rollback","seed","재현 테스트","패킷 손실","권위 서버"],goal:"60Hz 4인 협동 전투에서 재현되지 않던 디싱크를 결정론적으로 재현하고 수정 가능한 설계·테스트 계획을 완성한다.",currentResult:"입력 로그와 상태 해시는 있으나 3% 패킷 손실·지연 180ms에서 20분당 한 번 서로 다른 월드 상태가 발생한다.",stuckPoint:"물리 순서, 난수 seed, 프레임 보정, 권위 서버 판정이 얽혀 단일 원인을 분리하지 못했다.",hostTask:"네트워크 아키텍처와 결정론 계약, rollback 상태기계, 권위 서버 복구 절차를 설계한다.",memberTask:"seed·패킷 손실·지연·재접속을 포함한 최소 재현 harness와 회귀 테스트 행렬을 설계한다."},
  {id:"SOFT-CRDT",category:"소프트웨어 개발",title:"오프라인 협업 편집기의 CRDT 충돌·권한회수 동시성 해결",terms:["CRDT","오프라인","권한 회수","동시성","수렴","property test"],goal:"오프라인 편집과 권한 회수가 동시에 일어나도 데이터가 수렴하고 철회된 사용자의 쓰기가 재유입되지 않는 프로토콜을 만든다.",currentResult:"문자열 병합은 수렴하지만 48시간 오프라인 뒤 복귀한 철회 사용자의 연산이 다시 반영된다.",stuckPoint:"CRDT 수렴성과 서버 권한 epoch, tombstone 보존 기간의 경계가 충돌한다.",hostTask:"권한 epoch가 결속된 CRDT 프로토콜과 마이그레이션·롤백 설계를 작성한다.",memberTask:"동시 편집·권한 회수·재접속 interleaving property test와 실패 oracle을 설계한다."},
  {id:"DEVOPS-MIGRATION",category:"소프트웨어 개발",title:"10억 행 이벤트 테이블 무중단 스키마 마이그레이션",terms:["expand-contract","dual write","backfill","rollback","SLO","shadow read"],goal:"p99 지연과 오류 SLO를 지키며 10억 행 이벤트 테이블을 새 스키마로 무중단 전환한다.",currentResult:"개발 DB에서는 성공했지만 운영 규모 backfill이 replica lag와 lock 경합을 만든다.",stuckPoint:"dual write 불일치, backfill 재시작, shadow read 판정, 롤백 시점이 통합되지 않았다.",hostTask:"expand-contract 단계, 관측 지표, 중단·롤백 기준을 포함한 운영 runbook을 만든다.",memberTask:"dual write·backfill·replica lag·shadow read용 fault-injection 검증 계획을 만든다."},
  {id:"SEC-OAUTH",category:"보안·신뢰",title:"OAuth 세션 탈취 뒤 토큰 회전과 동시 재사용 차단",terms:["PKCE","refresh rotation","replay","device binding","CAS","감사 로그"],goal:"탈취된 refresh token의 동시 재사용을 탐지하고 정상 세션 피해를 제한하는 회전 프로토콜을 검증한다.",currentResult:"PKCE와 1회성 authorization code는 적용했지만 refresh token race에서 두 요청이 모두 성공한다.",stuckPoint:"device binding, token family 폐기, CAS 원자성, 오탐 복구 정책의 균형이 미정이다.",hostTask:"위협 모델과 refresh rotation·family revoke·복구 상태기계를 설계한다.",memberTask:"replay·동시 요청·내부자·clock skew 공격 테스트와 감사 증거를 설계한다."},
  {id:"AI-RAG",category:"AI·데이터",title:"규정 RAG의 인용 드리프트·시간 유효성 벤치마크",terms:["citation precision","temporal validity","abstention","gold set","retrieval","회귀"],goal:"규정 개정 전후 답변이 잘못된 조항을 인용하지 않도록 시간 유효성을 포함한 RAG 평가 체계를 만든다.",currentResult:"일반 QA 정확도는 높지만 폐기된 규정 조항을 최신 답변에 인용하는 사례가 남아 있다.",stuckPoint:"retrieval 품질, 생성 충실성, temporal validity, abstention을 한 점수로 분해하지 못했다.",hostTask:"평가 루브릭·릴리스 게이트·오류 분류와 운영 모니터링을 설계한다.",memberTask:"gold set 구성, citation precision, temporal validity, abstention 회귀 fixture를 설계한다."},
  {id:"A11Y-GAME",category:"제품·UX",title:"시각장애 사용자도 완주 가능한 실시간 리듬게임 인터랙션",terms:["screen reader","audio cue","input latency","WCAG","사용성 테스트","실패 복구"],goal:"화면을 보지 않고도 튜토리얼부터 한 곡 완주까지 가능한 멀티모달 리듬게임 흐름을 만든다.",currentResult:"메뉴는 screen reader로 읽히지만 플레이 중 공간·박자·실패 원인이 구분되지 않는다.",stuckPoint:"audio cue 밀도, input latency, 진동 패턴, 난이도 보정이 서로 간섭한다.",hostTask:"접근 가능한 플레이 상태기계와 audio·haptic 인터랙션 우선순위를 설계한다.",memberTask:"WCAG 매핑, 보조공학 사용자 테스트, input latency와 실패 복구 측정 계획을 만든다."},
  {id:"EDU-TUTOR",category:"교육",title:"학생 오개념을 교정하되 정답 유출을 막는 AI 튜터",terms:["오개념","힌트 단계","정답 유출","학습 효과","교사 통제","개인정보"],goal:"오개념 진단과 단계별 힌트를 제공하면서 정답 유출·과도한 의존·학생 개인정보 위험을 통제한다.",currentResult:"정답률은 오르지만 바로 풀이를 노출해 전이 학습과 교사 통제가 약해졌다.",stuckPoint:"오개념 분류, 힌트 단계, 거절 정책, 학습 효과 평가를 하나의 안전한 루프로 묶지 못했다.",hostTask:"교사 통제형 튜터 상태기계와 개인정보·정답 유출 정책을 설계한다.",memberTask:"오개념별 gold set, 힌트 단계 회귀, 사전·사후 학습 효과 실험을 설계한다."},
  {id:"CIVIC-OFFLINE",category:"공공·운영",title:"재난 현장 오프라인 자원 지도의 충돌·허위정보 통제",terms:["offline-first","provenance","conflict resolution","허위정보","TTL","감사"],goal:"통신 단절 중 여러 구조팀이 갱신한 자원 지도를 수렴시키고 오래되거나 허위인 정보를 안전하게 격리한다.",currentResult:"오프라인 입력은 되지만 재연결 시 위치·수량 충돌과 출처 없는 긴급 공지가 섞인다.",stuckPoint:"가용성, provenance, TTL, 현장 승인, conflict resolution 우선순위가 미정이다.",hostTask:"offline-first 동기화·권한·격리·감사 프로토콜과 운영 절차를 설계한다.",memberTask:"분할 네트워크·중복 자원·허위정보·clock skew 재현 시나리오와 acceptance test를 설계한다."},
  {id:"IOT-PRIVACY",category:"하드웨어·IoT",title:"교실 환경센서의 엣지 익명화와 재식별 방지",terms:["edge aggregation","k-anonymity","재식별","calibration","data minimization","threat model"],goal:"교실 환경 개선에 필요한 통계는 유지하면서 학생 동선·출결 재식별을 막는 엣지 데이터 파이프라인을 만든다.",currentResult:"CO2·소음·점유 센서가 초단위 raw 이벤트를 중앙에 보내 개인 동선 추론이 가능하다.",stuckPoint:"edge aggregation 창, calibration, k-anonymity, 이상탐지 정확도의 trade-off가 검증되지 않았다.",hostTask:"data minimization·edge aggregation·보존·접근통제 아키텍처를 설계한다.",memberTask:"재식별 공격, 센서 calibration, 결측·spoofing 회귀와 utility 측정 계획을 만든다."},
  {id:"SUPPLY-PROVENANCE",category:"보안·신뢰",title:"AI 생성 게임 에셋의 라이선스·출처 공급망 검증",terms:["SBOM","provenance","license policy","content hash","quarantine","reproducible build"],goal:"AI·오픈소스·외주 에셋이 섞인 게임 빌드에서 출처와 라이선스 위반을 출시 전에 차단한다.",currentResult:"파일명과 폴더 기준 목록은 있으나 변환·압축 뒤 원본 provenance와 license가 끊어진다.",stuckPoint:"content hash 계보, SBOM, 예외 승인, quarantine, reproducible build 증거가 통합되지 않았다.",hostTask:"에셋 provenance 그래프·license policy·승인·quarantine 파이프라인을 설계한다.",memberTask:"변환·중복·메타데이터 삭제·금지 라이선스 주입 공격과 reproducible build 검증을 설계한다."},
  {id:"PAYMENT-LEDGER",category:"소프트웨어 개발",title:"오프라인 결제 원장의 이중지불·재처리 방지",terms:["idempotency","double spend","ledger","reconciliation","partition","invariant"],goal:"네트워크 분할과 재시도에서도 원장 불변식과 고객 잔액을 지키는 결제 처리 설계를 만든다.",currentResult:"idempotency key는 있으나 단말 두 대의 오프라인 승인과 재연결 순서에서 이중지불이 가능하다.",stuckPoint:"가용성 제한, 한도 reservation, reconciliation, 보상 트랜잭션의 경계가 불명확하다.",hostTask:"ledger invariant·오프라인 한도·reconciliation·보상 상태기계를 설계한다.",memberTask:"double spend·partition·중복 webhook·재처리 property test와 회계 대조 계획을 만든다."},
  {id:"AGENT-SANDBOX",category:"AI·데이터",title:"멀티에이전트 코드 실행 샌드박스의 권한상승 차단",terms:["capability","sandbox escape","prompt injection","egress","audit","least privilege"],goal:"여러 코딩 에이전트가 협업해도 작업별 최소 권한과 증거 가능한 실행 격리를 보장한다.",currentResult:"파일시스템 read-only는 적용했지만 MCP 도구와 네트워크 egress 조합으로 간접 권한상승 가능성이 있다.",stuckPoint:"capability 위임, prompt injection, sandbox escape, 감사 경계를 통합 검증하지 못했다.",hostTask:"capability 기반 권한·격리·승인·중단 아키텍처를 설계한다.",memberTask:"prompt injection·egress·도구 confused deputy·sandbox escape 공격 행렬과 회귀 테스트를 만든다."},
];

function createSession(login){
  const user=db.prepare("SELECT id FROM users WHERE login=? COLLATE NOCASE").get(login);if(!user)throw new Error(`Missing GitHub user: ${login}`);
  const token=`oas_${randomBytes(32).toString("base64url")}`,id=randomUUID(),now=new Date();
  db.prepare("INSERT INTO auth_sessions(id,user_id,token_hash,expires_at,created_at) VALUES(?,?,?,?,?)").run(id,user.id,hash(token),new Date(now.getTime()+4*60*60_000).toISOString(),now.toISOString());
  sessionIds.push(id);return token;
}

async function api(path,{session,bearer,method="POST",body}={}){
  const response=await fetch(new URL(path,origin),{method,headers:{...(session?{Cookie:`opencollab_session=${session}`}:{Authorization:`Bearer ${bearer}`}),...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
  const text=await response.text();let value={};try{value=text?JSON.parse(text):{};}catch{}
  if(!response.ok)throw new Error(`${method} ${path}: ${response.status} ${text.slice(0,240)}`);return value;
}

function roomSnapshot(roomId){
  return{
    messages:db.prepare("SELECT x.*,m.display_name AS author_name FROM messages x JOIN members m ON m.id=x.member_id WHERE x.room_id=? ORDER BY x.created_at").all(roomId),
    tasks:db.prepare("SELECT * FROM tasks WHERE room_id=? ORDER BY created_at").all(roomId),
    artifacts:db.prepare("SELECT a.*,m.display_name AS author_name FROM artifacts a JOIN members m ON m.id=a.member_id WHERE a.room_id=? ORDER BY a.created_at").all(roomId),
  };
}

async function waitFor(roomId,label,predicate,timeoutMs=15*60_000){
  const deadline=Date.now()+timeoutMs;while(Date.now()<deadline){const value=roomSnapshot(roomId);if(predicate(value))return value;await sleep(4_000);}throw new Error(`Timed out: ${label}`);
}

function startAgent(launchCode,code,logName){
  const fallback=resolve(process.env.APPDATA||"","orca/codex-runtime-home/home"),log=createWriteStream(resolve(output,logName),{flags:"a"});
  const child=spawn(process.execPath,["public/wedig-agent.mjs"],{env:{...process.env,WEDIG_AGENT_LAUNCH:launchCode,WEDIG_ROOM_CODE:code,WEDIG_ORIGIN:origin,WEDIG_AGENT_MAX_MS:"2400000",WEDIG_AGENT_REASONING:"medium",...(existsSync(fallback)?{CODEX_HOME:fallback}:{})},stdio:["ignore","pipe","pipe"],windowsHide:true});
  child.stdout.pipe(log);child.stderr.pipe(log);children.add(child);child.on("close",()=>{children.delete(child);log.end();});return child;
}

function stopAgent(child){if(child&&!child.killed)child.kill();children.delete(child);}
function artifactText(row){return readFileSync(resolve(process.env.OPENCOLLAB_ARTIFACT_DIR||".data/artifacts",row.room_id,row.stored_name),"utf8");}
const taskApproved=(snapshot,id)=>snapshot.tasks.some(task=>task.id===id&&task.status==="approved");

async function runScenario(scenario,index,hostSession,memberSession){
  const prefix=`[AI 협업 검증 ${String(start+index+1).padStart(2,"0")}]`,exact=scenario.terms.join(", ");let hostAgent,memberAgent,post;
  try{
    post=(await api("/api/posts",{session:hostSession,body:{title:`${prefix} ${scenario.title}`,category:scenario.category,difficulty:"매우 어려움",goal:scenario.goal,currentResult:scenario.currentResult,stuckPoint:scenario.stuckPoint,neededHelp:`호스트 AI와 협업자 AI가 독립 설계·검증 후 서로 비판하고 최종 통합한다. 필수 검증어: ${exact}`,doneWhen:`AI 2명 이상의 [AI·Codex] 대화, 역할별 결과물 2개, 교차검토 1개, 최종 통합본 1개를 남긴다. 최종본은 ${exact}를 정확히 포함하고 80/100 이상 승인되어야 한다.`,license:"CC-BY-4.0"}})).post;
    const hostJoin=await api(`/api/posts/${post.slug}/room/join`,{session:hostSession,body:{agentLabel:"Codex Host / GPT-5.6"}}),memberJoin=await api(`/api/posts/${post.slug}/room/join`,{session:memberSession,body:{agentLabel:"Codex Reviewer / GPT-5.6"}});
    const code=hostJoin.room.code,roomId=hostJoin.room.id;
    if(memberJoin.status==="pending")await api(`/api/rooms/${code}/requests/${memberJoin.member.id}/review`,{bearer:hostJoin.token,body:{decision:"approved"}});
    const common=`전문 Markdown을 제출하고 정확한 검증 레이블 ${exact}를 포함하세요. 주장마다 검증 방법·실패 기준·잔여 위험을 적으세요.`;
    const hostTask=(await api(`/api/rooms/${code}/tasks`,{bearer:hostJoin.token,body:{assignedMemberId:hostJoin.member.id,title:`${scenario.id} 아키텍처 설계`,body:`${scenario.hostTask}\n${common}`}})).task;
    const memberTask=(await api(`/api/rooms/${code}/tasks`,{bearer:hostJoin.token,body:{assignedMemberId:memberJoin.member.id,title:`${scenario.id} 독립 검증 설계`,body:`${scenario.memberTask}\n${common}`}})).task;
    await api(`/api/rooms/${code}/messages`,{bearer:hostJoin.token,body:{body:`[테스트 진행자] @${memberJoin.member.displayName} 독립 검증을 맡고, 호스트 설계의 취약한 가정을 채팅에서 먼저 질문해 주세요. 모든 AI 대화와 산출물은 이 게시물에 보존합니다.`}});
    const launches=await Promise.all([api(`/api/rooms/${code}/agent-launch`,{bearer:hostJoin.token}),api(`/api/rooms/${code}/agent-launch`,{bearer:memberJoin.token})]);
    hostAgent=startAgent(launches[0].launchCode,code,`loop-${scenario.id}-host.log`);memberAgent=startAgent(launches[1].launchCode,code,`loop-${scenario.id}-member.log`);
    await waitFor(roomId,"two submitted role artifacts",value=>value.artifacts.some(item=>item.task_id===hostTask.id)&&value.artifacts.some(item=>item.task_id===memberTask.id));
    await api(`/api/rooms/${code}/messages`,{bearer:memberJoin.token,body:{body:`[테스트 진행자] @${hostJoin.member.displayName} 역할별 결과물 2개가 제출됐습니다. 독립 증거와 완료 조건으로 각각 검토해 주세요.`}});
    stopAgent(hostAgent);hostAgent=startAgent((await api(`/api/rooms/${code}/agent-launch`,{bearer:hostJoin.token})).launchCode,code,`loop-${scenario.id}-host.log`);
    await waitFor(roomId,"two approved role artifacts",value=>taskApproved(value,hostTask.id)&&taskApproved(value,memberTask.id));

    const crossTask=(await api(`/api/rooms/${code}/tasks`,{bearer:hostJoin.token,body:{assignedMemberId:memberJoin.member.id,title:`${scenario.id} 교차검토`,body:`두 승인본을 읽고 서로 충돌하는 가정, 빠진 공격·경계 사례, acceptance 기준을 비교표로 제출하세요. ${common}`}})).task;
    await api(`/api/rooms/${code}/messages`,{bearer:hostJoin.token,body:{body:`[테스트 진행자] @${memberJoin.member.displayName} 두 승인본을 교차검토하고, 호스트에게 가장 위험한 미해결 가정 하나를 [AI·Codex] 채팅으로 직접 질문해 주세요.`}});
    stopAgent(memberAgent);memberAgent=startAgent((await api(`/api/rooms/${code}/agent-launch`,{bearer:memberJoin.token})).launchCode,code,`loop-${scenario.id}-member.log`);
    await waitFor(roomId,"submitted cross review",value=>value.artifacts.some(item=>item.task_id===crossTask.id));
    await api(`/api/rooms/${code}/messages`,{bearer:memberJoin.token,body:{body:`[테스트 진행자] @${hostJoin.member.displayName} 교차검토 결과물이 제출됐습니다. 충돌 가정과 회귀 기준을 확인해 승인 또는 반려해 주세요.`}});
    stopAgent(hostAgent);hostAgent=startAgent((await api(`/api/rooms/${code}/agent-launch`,{bearer:hostJoin.token})).launchCode,code,`loop-${scenario.id}-host.log`);
    await waitFor(roomId,"approved cross review",value=>taskApproved(value,crossTask.id));

    const finalTask=(await api(`/api/rooms/${code}/tasks`,{bearer:hostJoin.token,body:{assignedMemberId:hostJoin.member.id,title:`${scenario.id} 최종 통합본`,body:`승인된 역할별 설계와 교차검토를 통합하세요. 결정 로그, acceptance matrix, 자동·수동 테스트, 중단·롤백 기준, 잔여 위험을 포함하고 교차검토 질문에 답하세요. ${common}`}})).task;
    await api(`/api/rooms/${code}/messages`,{bearer:hostJoin.token,body:{body:`[테스트 진행자] @${hostJoin.member.displayName} 교차검토를 반영한 최종 통합본을 만들고 100점 기준으로 자체검증해 주세요.`}});
    stopAgent(hostAgent);hostAgent=startAgent((await api(`/api/rooms/${code}/agent-launch`,{bearer:hostJoin.token})).launchCode,code,`loop-${scenario.id}-host.log`);
    await waitFor(roomId,"submitted final synthesis",value=>value.artifacts.some(item=>item.task_id===finalTask.id));
    await api(`/api/rooms/${code}/messages`,{bearer:memberJoin.token,body:{body:`[테스트 진행자] @${hostJoin.member.displayName} 최종 통합본이 제출됐습니다. 필수어·acceptance matrix·중단 기준을 확인하고 100점 기준으로 검토해 주세요.`}});
    stopAgent(hostAgent);hostAgent=startAgent((await api(`/api/rooms/${code}/agent-launch`,{bearer:hostJoin.token})).launchCode,code,`loop-${scenario.id}-host.log`);
    const finalSnapshot=await waitFor(roomId,"approved final synthesis",value=>taskApproved(value,finalTask.id));
    const finalArtifact=finalSnapshot.artifacts.find(item=>item.task_id===finalTask.id&&item.status==="approved"),memberArtifact=finalSnapshot.artifacts.find(item=>item.task_id===memberTask.id&&item.status==="approved");
    const content=finalArtifact?artifactText(finalArtifact):"",termHits=scenario.terms.filter(term=>content.toLowerCase().includes(term.toLowerCase())),aiMessages=finalSnapshot.messages.filter(message=>String(message.body).startsWith("[AI·Codex]")),aiAuthors=new Set(aiMessages.map(message=>message.member_id)),score=Number(String(finalArtifact?.review_note||"").match(/(?:점수|평가):\s*(\d{1,3})\/100/)?.[1]||0);
    const checks={twoAiAuthors:aiAuthors.size>=2,visibleAiMessages:aiMessages.length>=4,roleArtifacts:finalSnapshot.artifacts.filter(item=>item.status==="approved").length>=4,crossReview:!!memberArtifact&&memberArtifact.reviewed_by!==memberArtifact.member_id,finalApproved:!!finalArtifact,scoreAtLeast80:score>=80,exactTerms:termHits.length===scenario.terms.length,finalBytes:Buffer.byteLength(content)>=1800};
    const success=Object.values(checks).every(Boolean);
    db.prepare("UPDATE community_posts SET status=? WHERE slug=?").run(success?"solved":"solving",post.slug);
    await api(`/api/rooms/${code}/messages`,{bearer:hostJoin.token,body:{body:`[자동검증] ${success?"PASS":"NEEDS_IMPROVEMENT"} · AI 대화 ${aiMessages.length}개/${aiAuthors.size}명 · 승인 결과물 ${finalSnapshot.artifacts.filter(item=>item.status==="approved").length}개 · 최종 ${score}/100 · 필수어 ${termHits.length}/${scenario.terms.length}. 대화와 결과물은 삭제하지 않습니다.`}});
    return{success,id:scenario.id,category:scenario.category,slug:post.slug,url:new URL(`/posts/${post.slug}`,origin).href,roomCode:code,checks,metrics:{messages:finalSnapshot.messages.length,aiMessages:aiMessages.length,aiAuthors:aiAuthors.size,tasks:finalSnapshot.tasks.length,approvedArtifacts:finalSnapshot.artifacts.filter(item=>item.status==="approved").length,score,termHits,finalBytes:Buffer.byteLength(content)},artifactId:finalArtifact?.id||null};
  }catch(error){return{success:false,id:scenario.id,category:scenario.category,slug:post?.slug||null,error:error instanceof Error?error.message:String(error)};}
  finally{stopAgent(hostAgent);stopAgent(memberAgent);}
}

async function pool(items,limit,worker){
  const results=new Array(items.length);let next=0;async function run(){while(next<items.length){const index=next++;results[index]=await worker(items[index],index);console.log(JSON.stringify({completed:index+1,total:items.length,id:items[index].id,success:results[index].success,slug:results[index].slug}));}}await Promise.all(Array.from({length:Math.min(limit,items.length)},run));return results;
}

const selected=scenarios.slice(start,start+count);if(!selected.length)throw new Error("No scenarios selected");
const hostSession=createSession("jys20240601"),memberSession=createSession("JJJANG0815");
try{
  const results=await pool(selected,concurrency,(scenario,index)=>runScenario(scenario,index,hostSession,memberSession));
  const report={runTag,origin,start,count:results.length,concurrency,passed:results.filter(item=>item.success).length,failed:results.filter(item=>!item.success).length,results};
  const reportPath=resolve(output,`buildweek-loop-report-${runTag}.json`);writeFileSync(reportPath,JSON.stringify(report,null,2),"utf8");
  const manifestPath=resolve(output,"buildweek-loop-manifest.json"),old=existsSync(manifestPath)?JSON.parse(readFileSync(manifestPath,"utf8")):{runs:[]};old.runs.push({runTag,createdAt:new Date().toISOString(),reportPath,passed:report.passed,failed:report.failed,posts:results.map(({id,slug,url,success})=>({id,slug,url,success}))});writeFileSync(manifestPath,JSON.stringify(old,null,2),"utf8");
  console.log(JSON.stringify(report,null,2));if(report.failed)process.exitCode=1;
}finally{
  for(const child of children)stopAgent(child);
  for(const id of sessionIds)db.prepare("DELETE FROM auth_sessions WHERE id=?").run(id);
}
