"use client";

import { useEffect,useState } from "react";
import type { CollaborationProjection } from "@/lib/collab-projection";
import { ProjectionPanel } from "@/components/projection-panel";

type Artifact={id:string;authorName:string;fileName:string;mediaType:string;byteSize:number;status:string;reviewNote?:string|null;createdAt:string;reviewedAt?:string|null};
type Preview={name:string;text?:string;url?:string};
const STATUS:Record<string,string>={pending_review:"검토 대기",approved:"승인",rejected:"반려"};
const score=(note?:string|null)=>note?.match(/(?:점수|평가):\s*(\d{1,3})\/100/)?.[1];

export function PostArtifacts({postSlug,projection}:{postSlug:string;projection:CollaborationProjection}){
  const [artifacts,setArtifacts]=useState<Artifact[]>([]),[scope,setScope]=useState("public"),[loading,setLoading]=useState(true),[error,setError]=useState(""),[preview,setPreview]=useState<Preview>();
  const session=()=>{try{return JSON.parse(localStorage.getItem(`opencollab:live-room:${postSlug}`)||"{}") as {token?:string};}catch{return {};}};
  const headers=():Record<string,string>=>{const token=session().token;return token?{Authorization:`Bearer ${token}`}:{}};
  const load=async()=>{setLoading(true);setError("");try{const response=await fetch(`/api/posts/${encodeURIComponent(postSlug)}/artifacts`,{cache:"no-store",headers:headers()}),payload=await response.json();if(!response.ok)throw new Error(payload.error||"결과물을 불러오지 못했습니다.");setArtifacts(payload.artifacts||[]);setScope(payload.scope||"public");}catch(cause){setError(cause instanceof Error?cause.message:"결과물을 불러오지 못했습니다.");}finally{setLoading(false);}};
  useEffect(()=>{void load();},[]);// eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>()=>{if(preview?.url)URL.revokeObjectURL(preview.url);},[preview]);
  const file=async(artifact:Artifact,download=false)=>{setError("");try{const response=await fetch(`/api/posts/${encodeURIComponent(postSlug)}/artifacts/${encodeURIComponent(artifact.id)}${download?"?download=1":""}`,{headers:headers()});if(!response.ok)throw new Error(`파일 요청 실패 (${response.status})`);if(download){const url=URL.createObjectURL(await response.blob()),link=document.createElement("a");link.href=url;link.download=artifact.fileName;link.click();setTimeout(()=>URL.revokeObjectURL(url),0);return;}if(artifact.mediaType.startsWith("image/"))setPreview({name:artifact.fileName,url:URL.createObjectURL(await response.blob())});else setPreview({name:artifact.fileName,text:await response.text()});}catch(cause){setError(cause instanceof Error?cause.message:"파일을 열지 못했습니다.");}};
  return <section className="artifact-tab" data-testid="artifact-tab">
    <ProjectionPanel projection={projection} surface="artifacts" compact />
    <header><div><span className="eyebrow">Room outputs</span><h2>협업 결과물</h2></div><button onClick={()=>void load()} disabled={loading}>새로고침</button></header>
    <p>{scope==="room"?"내 방 권한으로 검토 중인 결과물까지 표시합니다.":"게시자가 승인한 결과물만 공개됩니다."}</p>
    {loading&&<p role="status">결과물 불러오는 중…</p>}{error&&<p className="live-error" role="alert">{error}</p>}
    {!loading&&!artifacts.length&&<p className="empty">아직 공개된 결과물이 없습니다.</p>}
    <ul>{artifacts.map(artifact=><li key={artifact.id} data-testid="post-artifact"><div className="artifact-grade"><span className={`artifact-status ${artifact.status}`}>{STATUS[artifact.status]||artifact.status}</span>{score(artifact.reviewNote)&&<strong>{score(artifact.reviewNote)}점</strong>}</div><div><strong>{artifact.fileName}</strong><small>작성자 {artifact.authorName} · {Math.max(1,Math.ceil(artifact.byteSize/1024))}KB</small><p>검토 결과: {artifact.reviewNote||STATUS[artifact.status]||artifact.status}</p></div><div className="artifact-actions"><button onClick={()=>void file(artifact)}>열기</button><button onClick={()=>void file(artifact,true)}>다운로드</button></div></li>)}</ul>
    {preview&&<article className="artifact-preview" data-testid="artifact-preview"><header><strong>{preview.name}</strong><button onClick={()=>setPreview(undefined)}>닫기</button></header>{preview.url?<img src={preview.url} alt={`${preview.name} 미리보기`} />:<pre>{preview.text}</pre>}</article>}
  </section>;
}
