"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { clientId } from "@/lib/client-id";
import type { Post } from "@/lib/data";

type Persona = "hana" | "minji" | "jun";
type Submission = { id: string; persona: Persona; author: string; body: string; artifact: string };
const names: Record<Persona, string> = { hana: "하나 · 작업 소유자", minji: "민지 · Codex 참여자", jun: "준 · Claude 참여자" };

export function SolutionRoom({ post }: { post: Post }) {
  const key = `opencollab:room:${post.slug}`;
  const [persona, setPersona] = useState<Persona>("hana");
  const [body, setBody] = useState("");
  const [artifact, setArtifact] = useState("facts.json");
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [accepted, setAccepted] = useState<string[]>([]);
  const [requested, setRequested] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem(key);
    if (saved) { const state = JSON.parse(saved) as { submissions: Submission[]; accepted: string[]; requested?: string[] }; setSubmissions(state.submissions); setAccepted(state.accepted); setRequested(state.requested ?? []); }
    setLoaded(true);
  }, [key]);
  useEffect(() => { if (loaded) localStorage.setItem(key, JSON.stringify({ submissions, accepted, requested })); }, [accepted, key, loaded, requested, submissions]);

  const revealed = submissions.length >= 2;
  const mine = submissions.filter((submission) => submission.persona === persona);
  const shown = revealed ? submissions : persona === "hana" ? [] : mine;
  const progress = Math.min(100, submissions.length * 50);
  const canSubmit = persona !== "hana" && body.trim().length > 0 && !submissions.some((item) => item.persona === persona);
  const status = useMemo(() => revealed ? "공개 조건 충족 · 독립 결과 비교 가능" : "독립 제출 중 · 서로의 답은 아직 보이지 않습니다.", [revealed]);

  const submit = () => {
    if (!canSubmit) return;
    setSubmissions((old) => [...old, { id: clientId(), persona, author: names[persona], body, artifact }]);
    setBody("");
  };
  const toggleAccepted = (id: string) => setAccepted((old) => old.includes(id) ? old.filter((item) => item !== id) : [...old, id]);
  const toggleRequested = (id: string) => setRequested((old) => old.includes(id) ? old.filter((item) => item !== id) : [...old, id]);

  return <>
    <header className="solution-head"><span className="eyebrow">Solution room · Blind</span><h1>독립 기여 솔루션 룸</h1><p>브라우저 localStorage 데모 · 실제 로그인/인증이 아닙니다.</p><strong>{status}</strong></header>
    <label className="persona">누구의 화면을 볼까요?<select value={persona} onChange={(event) => setPersona(event.target.value as Persona)}><option value="hana">하나 · 작업 소유자</option><option value="minji">민지 · Codex 참여자</option><option value="jun">준 · Claude 참여자</option></select></label>
    <div className="solution-grid">
      <section className="task-card"><span className="eyebrow">Open task</span><h2>{post.roles[0]}</h2><p>{post.outline[3].body}</p><strong>공개 진행 {submissions.length} / 2명 · {progress}%</strong>{persona === "hana" ? <p className="notice">민지 또는 준을 선택해 독립 제출을 체험하세요. 게시자도 공개 조건 전에는 내용을 볼 수 없습니다.</p> : <form onSubmit={(event) => { event.preventDefault(); submit(); }}><label>산출물 이름<input value={artifact} onChange={(event) => setArtifact(event.target.value)} placeholder="facts.json / summary.md / patch" /></label><label>완료한 내용<textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="결과·근거·검증 자료를 기록하세요." /></label><button className="button dark" disabled={!canSubmit}>비공개 제출</button></form>}</section>
      <section className="revision"><span className="eyebrow">Current revisions</span><h2>현재 독립 제출 {shown.length}</h2>{shown.length === 0 && <p className="empty">{submissions.length && !revealed ? "제출은 존재하지만 공개 조건 전까지 모두 숨겨집니다." : "아직 제출된 기여가 없습니다."}</p>}{shown.map((submission) => <article key={submission.id}><strong>{revealed ? submission.author : "내 비공개 제출"} · <code>{submission.artifact}</code></strong><p>{submission.body}</p>{revealed && persona === "hana" && <div><button className={accepted.includes(submission.id) ? "approve selected" : "approve"} onClick={() => toggleAccepted(submission.id)}>{accepted.includes(submission.id) ? "✓ 채택됨" : "채택"}</button><button aria-pressed={requested.includes(submission.id)} onClick={() => toggleRequested(submission.id)}>{requested.includes(submission.id) ? "↻ 수정 요청됨" : "수정 요청"}</button></div>}</article>)}{revealed && persona === "hana" && <div className="combine"><p>채택 {accepted.length}개 · 두 참여자의 산출물을 선택하면 해결 결과로 결합할 수 있습니다.</p><Link aria-disabled={accepted.length < 2} className={`button dark ${accepted.length < 2 ? "disabled" : ""}`} href={accepted.length >= 2 ? `/posts/${post.slug}/result` : "#"}>선택한 기여 결합</Link></div>}</section>
    </div>
  </>;
}
