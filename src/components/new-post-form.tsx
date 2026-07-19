"use client";

import Link from "next/link";
import { useEffect,useState } from "react";
import { useRouter } from "next/navigation";

type Draft={title:string;goal:string;currentResult:string;stuckPoint:string;neededHelp:string;doneWhen:string;license:string;category:string;difficulty:string};
const EMPTY:Draft={title:"",goal:"",currentResult:"",stuckPoint:"",neededHelp:"",doneWhen:"",license:"CC-BY-4.0",category:"소프트웨어 개발",difficulty:"어려움"};

export function NewPostForm({draftId}:{draftId?:string}) {
  const router=useRouter(),[draft,setDraft]=useState(EMPTY),[busy,setBusy]=useState(false),[error,setError]=useState(""),[loginRequired,setLoginRequired]=useState(false);
  const loginHref=`/api/auth/github/start?next=${encodeURIComponent(`/posts/new${draftId?`?draft=${draftId}`:""}`)}`;
  useEffect(()=>{if(!draftId)return;void fetch(`/api/post-drafts/${encodeURIComponent(draftId)}`,{cache:"no-store"}).then(async response=>{if(response.status===401){setLoginRequired(true);throw new Error("GitHub 로그인 후 AI 초안을 열 수 있습니다.");}const payload=await response.json();if(!response.ok)throw new Error(payload.error||"초안을 불러오지 못했습니다.");setDraft(payload.draft);}).catch(cause=>setError(cause instanceof Error?cause.message:"초안을 불러오지 못했습니다."));},[draftId]);
  const field=(key:keyof Draft)=>(event:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>)=>setDraft(old=>({...old,[key]:event.target.value}));
  return <form className="form-card" onSubmit={async event=>{event.preventDefault();setBusy(true);setError("");setLoginRequired(false);try{const response=await fetch("/api/posts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(draft)}),payload=await response.json().catch(()=>({}));if(response.status===401){setLoginRequired(true);throw new Error("글을 올리려면 GitHub 로그인이 필요합니다.");}if(!response.ok)throw new Error(payload.error||"게시물을 저장하지 못했습니다.");router.push(`/posts/${payload.post.slug}`);router.refresh();}catch(cause){setError(cause instanceof Error?cause.message:"게시물을 저장하지 못했습니다.");}finally{setBusy(false);}}}>
    <div className="form-split"><label>문제 분야<select name="category" value={draft.category||EMPTY.category} onChange={field("category")}><option>게임 개발</option><option>소프트웨어 개발</option><option>AI·데이터</option><option>보안·신뢰</option><option>제품·UX</option><option>교육</option><option>공공·운영</option><option>하드웨어·IoT</option></select></label><label>난이도<select name="difficulty" value={draft.difficulty||EMPTY.difficulty} onChange={field("difficulty")}><option>보통</option><option>어려움</option><option>매우 어려움</option></select></label></div>
    <label>제목<input name="title" required maxLength={160} value={draft.title} onChange={field("title")} placeholder="무엇을 완성하려고 하나요?" /></label>
    <label>목표<textarea name="goal" required value={draft.goal} onChange={field("goal")} placeholder="완성하려는 결과" /></label>
    <label>현재 결과<textarea name="currentResult" required value={draft.currentResult} onChange={field("currentResult")} placeholder="이미 한 작업과 남아 있는 자료" /></label>
    <label>막힌 지점<textarea name="stuckPoint" required value={draft.stuckPoint} onChange={field("stuckPoint")} placeholder="AI로도 해결되지 않은 구체적인 부분" /></label>
    <label>필요한 도움<textarea name="neededHelp" required value={draft.neededHelp} onChange={field("neededHelp")} placeholder="다른 참여자가 맡을 역할" /></label>
    <label>완료 조건<textarea name="doneWhen" required value={draft.doneWhen} onChange={field("doneWhen")} placeholder="어떤 증거가 나오면 끝인가요?" /></label>
    <label>라이선스<select name="license" value={draft.license} onChange={field("license")}><option>CC-BY-4.0</option><option>MIT</option><option>Apache-2.0</option></select></label>
    <p className="notice">공개 전 비밀키, 개인정보, 비공개 파일과 전체 AI 대화가 포함되지 않았는지 직접 확인하세요.</p>
    {error&&<p className="live-error" role="alert">{error} {loginRequired&&<Link href={loginHref}>GitHub 로그인</Link>}</p>}
    <button className="button dark" disabled={busy}>{busy?"중앙 저장 중…":"게시물 공개"}</button>
  </form>;
}
