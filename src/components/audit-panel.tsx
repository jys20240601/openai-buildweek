"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomRequest } from "@/components/credential-panel";

type AuditEvent = {
  id: string;
  sequence: number;
  actorMemberId: string;
  credentialClass: string;
  capability: string;
  targetType: string;
  targetId: string;
  action: string;
  before: Record<string,unknown>|null;
  after: Record<string,unknown>|null;
  outcome: string;
  requestId: string;
  createdAt: string;
};

const short=(value:string)=>value.length>16?`${value.slice(0,12)}…`:value;
const time=(value:string)=>{const parsed=Date.parse(value);return Number.isFinite(parsed)?new Date(parsed).toLocaleString("ko-KR"):"없음";};

export function AuditPanel({ code, request, onAuthorizationEnd }: { code:string; request:RoomRequest; onAuthorizationEnd:(message:string)=>void }) {
  const [events,setEvents]=useState<AuditEvent[]>([]);
  const [cursor,setCursor]=useState<string|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const requestController=useRef<AbortController|null>(null);
  const oldestCursor=useRef<string|null|undefined>(undefined);

  const load=useCallback(async(next?:string)=>{
    if(requestController.current){if(!next)return;requestController.current.abort();requestController.current=null;}
    const controller=new AbortController();requestController.current=controller;
    const showLoading=!!next||oldestCursor.current===undefined;
    if(showLoading)setLoading(true);setError("");
    try{
      const query=new URLSearchParams({limit:"20"});if(next)query.set("cursor",next);
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(5_000)]);
      const response=await request(`/api/rooms/${code}/audit?${query}`,{cache:"no-store",signal});
      if(response.status===401||response.status===403){onAuthorizationEnd("감사 기록을 볼 권한이 없습니다.");return;}
      if(!response.ok)throw new Error("행동 기록을 불러오지 못했습니다.");
      const payload=await response.json() as {events?:AuditEvent[];nextCursor?:string|null};
      setEvents((current)=>{
        const merged=next?[...current,...(payload.events||[])]:[...(payload.events||[]),...current];
        return [...new Map(merged.map((event)=>[event.id,event])).values()].sort((left,right)=>right.sequence-left.sequence);
      });
      if(next||oldestCursor.current===undefined){oldestCursor.current=payload.nextCursor||null;setCursor(oldestCursor.current);}
    }catch(cause){if((cause as {name?:string}).name!=="AbortError")setError(cause instanceof Error?cause.message:"행동 기록을 불러오지 못했습니다.");}
    finally{if(requestController.current===controller){requestController.current=null;if(showLoading)setLoading(false);}}
  },[code,onAuthorizationEnd,request]);

  useEffect(()=>{void load();const timer=window.setInterval(()=>void load(),1_000);return()=>{window.clearInterval(timer);requestController.current?.abort();requestController.current=null;};},[load]);

  return <section className="live-card audit-panel" data-testid="audit-panel"><header><div><h3>행동 기록</h3><p>호스트에게만 보이는 최신순 보안 기록입니다.</p></div><span>{events.length}</span></header>{error&&<p className="live-error" role="alert">{error}</p>}{loading&&!events.length?<div className="panel-loading" aria-label="행동 기록 불러오는 중">{[0,1,2].map((row)=><span key={row}/>)}</div>:events.length?<ol className="audit-list">{events.map((event)=><li key={event.id} data-testid="audit-row"><div><b>{event.action}</b><em>{event.outcome}</em><time dateTime={event.createdAt}>{time(event.createdAt)}</time></div><dl><div><dt>actor</dt><dd>{short(event.actorMemberId)}</dd></div><div><dt>credential</dt><dd>{event.credentialClass}</dd></div><div><dt>target</dt><dd>{event.targetType}:{short(event.targetId)}</dd></div><div><dt>request</dt><dd>{short(event.requestId)}</dd></div></dl>{(event.before||event.after)&&<details><summary>버전 변화</summary><pre>{JSON.stringify({before:event.before,after:event.after},null,2)}</pre></details>}</li>)}</ol>:<div className="panel-empty"><h4>아직 기록된 중요 활동이 없어요</h4><p>멤버, 작업, 연결, 검토 상태가 바뀌면 여기에 기록됩니다.</p></div>}{cursor&&<button className="load-more" disabled={loading} onClick={()=>void load(cursor)}>이전 기록 더 보기</button>}</section>;
}
