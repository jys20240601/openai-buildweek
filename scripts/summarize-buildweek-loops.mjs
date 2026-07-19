import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

const root=resolve(import.meta.dirname,"..");
const dbPath=resolve(root,process.env.OPENCOLLAB_DB_PATH||".data/opencollab.sqlite");
const outputDir=resolve(root,"02. output");
const jsonPath=resolve(outputDir,"buildweek-loop-final-review.json");
const markdownPath=resolve(outputDir,"buildweek-loop-final-review.md");
const origin=(process.env.WEDIG_PUBLIC_ORIGIN||process.env.NEXT_PUBLIC_SITE_URL||"https://field-completed-witness-scenario.trycloudflare.com").replace(/\/$/,"");
const db=new DatabaseSync(dbPath,{readOnly:true});

const countBy=(rows,key,values)=>Object.fromEntries(values.map(value=>[value,rows.filter(row=>row[key]===value).length]));
const scoreOf=value=>{
  const match=String(value||"").match(/(?:점수|평가)\s*:\s*(\d{1,3})(?:\s*\/\s*100)?|\b(\d{1,3})\s*\/\s*100\b/);
  const score=Number(match?.[1]||match?.[2]);
  return Number.isInteger(score)&&score>=0&&score<=100?score:null;
};
const escapeTable=value=>String(value??"").replaceAll("|","\\|").replaceAll("\n"," ");

function loadRunnerEvidence(){
  const evidence=new Map();
  for(const name of readdirSync(outputDir).filter(name=>/^buildweek-loop-report-.*\.json$/.test(name))){
    try{
      const report=JSON.parse(readFileSync(resolve(outputDir,name),"utf8"));
      for(const result of report.results||[])evidence.set(result.slug,{file:name,runTag:report.runTag||null,success:result.success===true,checks:result.checks||null});
    }catch(error){
      process.stderr.write(`Skipped unreadable runner report ${name}: ${error.message}\n`);
    }
  }
  return evidence;
}

function summarizePost(post,runnerEvidence){
  const room=post.room_id?{id:post.room_id,code:post.room_code}:null;
  const members=room?db.prepare("SELECT id,display_name,role,membership_status FROM members WHERE room_id=? ORDER BY created_at").all(room.id):[];
  const messages=room?db.prepare("SELECT x.*,m.display_name author_name FROM messages x JOIN members m ON m.id=x.member_id WHERE x.room_id=? ORDER BY x.created_at").all(room.id):[];
  const tasks=room?db.prepare("SELECT * FROM tasks WHERE room_id=? ORDER BY created_at").all(room.id):[];
  const artifacts=room?db.prepare("SELECT a.*,m.display_name author_name FROM artifacts a JOIN members m ON m.id=a.member_id WHERE a.room_id=? ORDER BY a.created_at").all(room.id):[];
  const aiMessages=messages.filter(message=>String(message.body).startsWith("[AI·Codex]"));
  const aiAuthorIds=[...new Set(aiMessages.map(message=>message.member_id))];
  const aiAuthors=members.filter(member=>aiAuthorIds.includes(member.id)).map(member=>member.display_name);
  const scores=artifacts.map(artifact=>({
    artifactId:artifact.id,fileName:artifact.original_name,status:artifact.status,
    score:scoreOf(artifact.review_note),reviewedAt:artifact.reviewed_at||artifact.created_at,
  })).filter(item=>item.score!==null).sort((a,b)=>String(b.reviewedAt).localeCompare(String(a.reviewedAt)));
  const latestScore=scores[0]||null;
  const latestApprovedScore=scores.find(item=>item.status==="approved")||null;
  const marker=[...messages].reverse().find(message=>/^\[자동검증\]\s+(?:PASS|NEEDS_IMPROVEMENT)/.test(String(message.body)))||null;
  const markerState=marker?.body.match(/^\[자동검증\]\s+(PASS|NEEDS_IMPROVEMENT)/)?.[1]||null;
  const artifactCounts=countBy(artifacts,"status",["approved","pending_review","rejected"]);
  const taskCounts=countBy(tasks,"status",["assigned","pending_review","approved","rejected"]);
  const crossReviewedArtifacts=artifacts.filter(artifact=>artifact.reviewed_by&&artifact.reviewed_by!==artifact.member_id).length;
  const checks={
    machinePass:markerState==="PASS",
    postSolved:post.status==="solved",
    twoAiAuthors:aiAuthors.length>=2,
    visibleAiMessages:aiMessages.length>=4,
    fourApprovedArtifacts:artifactCounts.approved>=4,
    crossReview:crossReviewedArtifacts>=1,
    approvedScoreAtLeast80:(latestApprovedScore?.score??0)>=80,
  };
  const validationState=Object.values(checks).every(Boolean)?"passed":markerState==="NEEDS_IMPROVEMENT"?"needs_improvement":"incomplete";
  return{
    slug:post.slug,title:post.title,url:`${origin}/posts/${encodeURIComponent(post.slug)}`,
    category:post.category,difficulty:post.difficulty,postStatus:post.status,createdAt:post.created_at,
    roomCode:room?.code||null,
    metrics:{
      members:members.length,approvedMembers:members.filter(member=>member.membership_status==="approved").length,
      messages:messages.length,aiMessages:aiMessages.length,distinctAiAuthors:aiAuthors.length,aiAuthors,
      tasks:tasks.length,taskCounts,artifacts:artifacts.length,artifactCounts,crossReviewedArtifacts,
    },
    scores,latestScore,latestApprovedScore,
    machineValidation:marker?{state:markerState,message:marker.body,createdAt:marker.created_at}:null,
    runnerEvidence:runnerEvidence.get(post.slug)||null,
    validation:{state:validationState,checks},
  };
}

const runnerEvidence=loadRunnerEvidence();
db.exec("BEGIN");
const candidates=db.prepare(`SELECT p.*,r.id room_id,r.code room_code FROM community_posts p LEFT JOIN rooms r ON r.post_slug=p.slug ORDER BY p.created_at`).all();
const posts=candidates.filter(post=>String(post.title).startsWith("[AI 협업 검증 ")).map(post=>summarizePost(post,runnerEvidence));
db.exec("COMMIT");
db.close();

const stateCounts=countBy(posts.map(post=>({state:post.validation.state})),"state",["passed","needs_improvement","incomplete"]);
const summary={
  generatedAt:new Date().toISOString(),database:dbPath,publicOrigin:origin,
  validationRule:"PASS requires a current [자동검증] PASS message, solved post, >=2 visible AI authors, >=4 AI messages, >=4 approved artifacts, >=1 cross-reviewed artifact, and an approved score >=80.",
  totals:{posts:posts.length,...stateCounts},posts,
};

const status={passed:"PASS",needs_improvement:"개선 필요",incomplete:"미완료/복구"};
const rows=posts.map((post,index)=>{
  const a=post.metrics.artifactCounts;
  return `| ${index+1} | ${status[post.validation.state]} | [${escapeTable(post.title)}](${post.url}) | ${post.roomCode||"없음"} | ${post.metrics.aiMessages}/${post.metrics.distinctAiAuthors} | ${post.metrics.tasks} | ${a.approved}/${a.pending_review}/${a.rejected} | ${post.latestApprovedScore?.score??"-"} |`;
});
const incomplete=posts.filter(post=>post.validation.state!=="passed").map(post=>{
  const missing=Object.entries(post.validation.checks).filter(([,ok])=>!ok).map(([name])=>name).join(", ");
  return `- [${post.title}](${post.url}) · 방 ${post.roomCode||"없음"} · ${status[post.validation.state]} · 미충족: ${missing}`;
});
const runnerMismatch=posts.filter(post=>post.runnerEvidence?.success&&!post.validation.checks.machinePass).map(post=>`- ${post.slug}: runner report는 성공이나 현재 DB PASS 표식이 없어 성공으로 집계하지 않음.`);
const markdown=`# Build Week AI 협업 루프 최종 증거 집계

- 생성: ${summary.generatedAt}
- 공개 기준 URL: ${origin}
- DB 읽기 전용 스냅샷: \`${dbPath}\`
- 집계: ${posts.length}개 · PASS ${stateCounts.passed} · 개선 필요 ${stateCounts.needs_improvement} · 미완료/복구 ${stateCounts.incomplete}

## 판정 기준

성공은 현재 DB에서 **[자동검증] PASS, 게시물 solved, AI 작성자 2명 이상, AI 채팅 4개 이상, 승인 결과물 4개 이상, 교차검토 1개 이상, 승인 점수 80점 이상**이 모두 확인될 때만 기록했다. 기존 runner JSON은 보조 증거이며 DB 관측과 충돌하면 성공으로 올리지 않는다.

## 게시물별 증거

| # | 판정 | 게시물 | 방 | AI 채팅/작성자 | 작업 | 결과물 승인/대기/반려 | 최신 승인 점수 |
|---:|---|---|---|---:|---:|---:|---:|
${rows.join("\n")||"| - | - | 검증 게시물 없음 | - | - | - | - | - |"}

## 미완료·복구 게시물

${incomplete.join("\n")||"- 없음"}

## runner/DB 불일치

${runnerMismatch.join("\n")||"- 없음"}

## 해석 제한

- 집계는 실행 시점의 SQLite 스냅샷이다. 진행 중인 게시물은 다음 실행에서 수치가 바뀔 수 있다.
- 점수는 결과물의 검토 메모에서 파싱했으며 독립 외부 벤치마크 점수가 아니다.
- 게시물, 채팅, 작업, 결과물은 수정·삭제하지 않았다.
`;

mkdirSync(dirname(jsonPath),{recursive:true});
writeFileSync(jsonPath,`${JSON.stringify(summary,null,2)}\n`);
writeFileSync(markdownPath,markdown);
const written=JSON.parse(readFileSync(jsonPath,"utf8"));
assert.equal(written.posts.length,written.totals.posts);
assert(written.posts.filter(post=>post.validation.state==="passed").every(post=>Object.values(post.validation.checks).every(Boolean)));
console.log(JSON.stringify({jsonPath,markdownPath,totals:summary.totals},null,2));
