"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { clientId } from "@/lib/client-id";

export type RoomRequest = (path: string, init?: RequestInit) => Promise<Response>;

type Credential = {
  id: string;
  credentialClass: "browser" | "account-agent" | "room-agent" | "launch" | "run";
  audience: string;
  purpose: string;
  scopes: string[];
  label: string | null;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  consumedAt: string | null;
  current: boolean;
};

type Confirmation = { kind: "one"; credential: Credential } | { kind: "all" };

function displayTime(value: string | null) {
  if(!value)return "없음";
  const time=Date.parse(value);
  return Number.isFinite(time)?new Date(time).toLocaleString("ko-KR"):"없음";
}

function statusOf(credential: Credential) {
  if(credential.revokedAt)return "해제됨";
  if(credential.consumedAt)return "사용 완료";
  if(Date.parse(credential.expiresAt)<=Date.now())return "만료됨";
  return "활성";
}

function redactedId(value: string) {
  return value.length>8?`${value.slice(0,8)}…`:"숨김";
}

export function CredentialPanel({ code, request, onAuthorizationEnd }: { code: string; request: RoomRequest; onAuthorizationEnd: (message: string) => void }) {
  const [credentials,setCredentials]=useState<Credential[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [confirmation,setConfirmation]=useState<Confirmation|null>(null);
  const [submitting,setSubmitting]=useState(false);
  const headingRef=useRef<HTMLHeadingElement>(null);
  const triggerRef=useRef<HTMLButtonElement|null>(null);
  const requestController=useRef<AbortController|null>(null);
  const loaded=useRef(false);

  const load=useCallback(async()=>{
    if(requestController.current)return;
    const controller=new AbortController();requestController.current=controller;
    if(!loaded.current)setLoading(true);setError("");
    try{
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(5_000)]);
      const response=await request(`/api/rooms/${code}/credentials`,{cache:"no-store",signal});
      if(response.status===401||response.status===403){onAuthorizationEnd("이 연결의 권한이 만료되었거나 해제되었습니다.");return;}
      if(!response.ok)throw new Error("연결 목록을 불러오지 못했습니다.");
      const payload=await response.json() as {credentials?:Credential[]};
      setCredentials(Array.isArray(payload.credentials)?payload.credentials:[]);loaded.current=true;
    }catch(cause){if((cause as {name?:string}).name!=="AbortError")setError(cause instanceof Error?cause.message:"연결 목록을 불러오지 못했습니다.");}
    finally{if(requestController.current===controller){requestController.current=null;setLoading(false);}}
  },[code,onAuthorizationEnd,request]);

  useEffect(()=>{void load();const timer=window.setInterval(()=>void load(),1_000);return()=>{window.clearInterval(timer);requestController.current?.abort();requestController.current=null;};},[load]);
  useEffect(()=>{if(confirmation)headingRef.current?.focus();},[confirmation]);

  function confirm(event:MouseEvent<HTMLButtonElement>,next:Confirmation){triggerRef.current=event.currentTarget;setConfirmation(next);}
  function cancel(){setConfirmation(null);window.requestAnimationFrame(()=>triggerRef.current?.focus());}

  async function revoke(){
    if(!confirmation)return;
    setSubmitting(true);setError("");
    const current=confirmation.kind==="one"&&confirmation.credential.current;
    try{
      const response=await request(`/api/rooms/${code}/credentials`,{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify(confirmation.kind==="all"?{all:true,commandId:clientId()}:{credentialId:confirmation.credential.id,commandId:clientId()})});
      if(response.status===401||response.status===403){onAuthorizationEnd("이 연결의 권한이 만료되었거나 해제되었습니다.");return;}
      if(!response.ok)throw new Error("연결을 해제하지 못했습니다.");
      setConfirmation(null);
      if(current||confirmation.kind==="all")onAuthorizationEnd("선택한 작업실 연결이 해제되었습니다.");
      else await load();
    }catch(cause){setError(cause instanceof Error?cause.message:"연결을 해제하지 못했습니다.");}
    finally{setSubmitting(false);}
  }

  return <section className="live-card credential-panel" data-testid="credential-panel">
    <header><div><h3>연결 관리</h3><p>이 작업실에서 내 브라우저와 AI 연결만 관리합니다.</p></div><button className="destructive-link" disabled={!credentials.some((item)=>statusOf(item)==="활성")} onClick={(event)=>confirm(event,{kind:"all"})}>모든 연결 해제</button></header>
    {error&&<p className="live-error" role="alert">{error}</p>}
    {loading?<div className="panel-loading" aria-label="연결 목록 불러오는 중">{[0,1,2].map((row)=><span key={row}/>)}</div>:credentials.length?<ul className="credential-list">{credentials.map((credential)=><li key={credential.id} data-testid="credential-row"><div className="credential-title"><b>{credential.credentialClass}</b><span>{statusOf(credential)}</span>{credential.current&&<em>현재 연결</em>}</div><dl><div><dt>범위</dt><dd>{credential.scopes.join(", ")||"없음"}</dd></div><div><dt>용도</dt><dd>{credential.purpose||"없음"}</dd></div><div><dt>생성</dt><dd>{displayTime(credential.createdAt)}</dd></div><div><dt>마지막 사용</dt><dd>{displayTime(credential.lastUsedAt)}</dd></div><div><dt>만료</dt><dd>{displayTime(credential.expiresAt)}</dd></div><div><dt>식별자</dt><dd>{redactedId(credential.id)}</dd></div></dl>{statusOf(credential)==="활성"&&<button className="destructive-link" onClick={(event)=>confirm(event,{kind:"one",credential})}>이 연결 해제</button>}</li>)}</ul>:<div className="panel-empty"><h4>연결된 AI 세션이 없어요</h4><p>새 연결을 만들면 여기에 안전한 메타데이터만 표시됩니다.</p></div>}
    {confirmation&&<div className="live-confirm" role="dialog" aria-modal="true" aria-label={confirmation.kind==="one"?"이 연결 해제":"모든 연결 해제"}><h3 ref={headingRef} tabIndex={-1}>{confirmation.kind==="one"?"이 연결 해제":"모든 연결 해제"}</h3><p>{confirmation.kind==="one"?"이 연결 해제: 선택한 세션만 즉시 종료합니다. 다른 연결은 유지됩니다.":"모든 연결 해제: 이 범위의 모든 세션을 종료합니다. 계속할까요?"}</p><div><button disabled={submitting} onClick={cancel}>취소</button><button className="destructive" disabled={submitting} onClick={()=>void revoke()}>{confirmation.kind==="one"?"선택한 연결 해제":"모든 연결 해제"}</button></div></div>}
  </section>;
}
